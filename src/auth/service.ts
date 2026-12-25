import { SecurityStore, cleanDeviceName, metadata, type Metadata, type SecurityNotice } from './security';
import { generateRegistrationOptions, generateAuthenticationOptions, verifyRegistrationResponse, verifyAuthenticationResponse, type RegistrationResponseJSON, type AuthenticationResponseJSON } from '@simplewebauthn/server';
import { base32, b64, equal, passwordHash, passwordMatches, random, sha256, unb64, verifyTotp } from './crypto';
import { TOTP_ISSUER, PASSKEY_RP_NAME } from '../brand';
import { failedAttempt, lockedUntil, type Attempt } from './limits';

interface Account { username: string; password_hash: string | null; totp_secret: string | null; totp_enabled: number; totp_step: number }
interface Passkey { credential_id: string; public_key: string; sign_count: number; transports: string; name: string; created_at: string; last_used_at: string | null }
interface Session { reauth_at: number; reset_required: number }
const json = (body: unknown, status = 200) => Response.json(body, {status});
const validUsername = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9._-]{3,32}$/.test(value);
const validPassword = (value: unknown): value is string => typeof value === 'string' && value.length >= 12 && value.length <= 1024;
class AuthError extends Error { constructor(readonly status: number, message: string) { super(message); } }

// Called under the DO input gate: credential consumption and updates cannot race across awaits.
export class AuthService {
  private security:SecurityStore;
  private meta:Metadata={ip:'unknown',country:'',ua:''};
  private method='';
  private deviceKey:unknown;
  private deviceName='';
  private events:{type:string;method:string;id:string}[]=[];
  private audit(type:string,method='',id=''){this.events.push({type,method,id});}
  private async flush(){
    for(const e of this.events){
      if(e.type==='new_device')await this.security.loginDevice(this.deviceKey,e.id,e.method,this.meta);
      else await this.security.record(e.type,e.method,e.id,this.meta);
    }
    this.events=[];
  }
  private usedRecovery = false;
  private writes: (() => void)[] = [];
  private stage(callback: () => void): void { this.writes.push(callback); }
  constructor(private sql: SqlStorage, private fallback?: string, private atomic: (callback: () => void) => void = callback => callback(), notify:(event:SecurityNotice)=>void=()=>{}, private config: {defaultUsername?: string; setupCode?: string} = {}) {
    this.security=new SecurityStore(sql,notify);
    sql.exec(`CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL, password_hash TEXT, totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0, totp_step INTEGER NOT NULL DEFAULT -1, updated_at TEXT NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS passkeys (credential_id TEXT PRIMARY KEY, public_key TEXT NOT NULL, sign_count INTEGER NOT NULL, transports TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS recovery_codes (code_hash TEXT PRIMARY KEY, used_at INTEGER)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS auth_challenges (challenge_hash TEXT PRIMARY KEY, purpose TEXT NOT NULL, token_id TEXT NOT NULL, expires_at INTEGER NOT NULL)`);
    // Leave the legacy single-row table untouched; no data or token migration is needed.
    sql.exec(`CREATE TABLE IF NOT EXISTS auth_attempts (source TEXT PRIMARY KEY, failures INTEGER NOT NULL, window_start INTEGER NOT NULL, locked_until INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS auth_attempt_windows (source TEXT PRIMARY KEY, last_at INTEGER NOT NULL, times TEXT NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS auth_sessions (token_id TEXT PRIMARY KEY, reauth_at INTEGER NOT NULL, reset_required INTEGER NOT NULL DEFAULT 0)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS auth_reset_codes (code_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)`);
  }
  private defaultUsername(): string { return this.config.defaultUsername || 'admin'; }
  private account(): Account | undefined { return this.sql.exec('SELECT * FROM auth WHERE id=1').toArray()[0] as unknown as Account | undefined; }
  private passkeys(): Passkey[] { return this.sql.exec('SELECT * FROM passkeys ORDER BY created_at, credential_id').toArray() as unknown as Passkey[]; }
  private remaining(): number { return Number(this.sql.exec('SELECT COUNT(*) AS n FROM recovery_codes WHERE used_at IS NULL').one().n); }
  private firstSetup(): boolean {
    return !this.fallback && !this.account() && !this.passkeys().length && !this.sql.exec('SELECT id FROM tokens WHERE revoked_at IS NULL LIMIT 1').toArray().length;
  }
  private setPassword(username: string, passwordHash: string): void {
    this.stage(() => this.sql.exec(`INSERT INTO auth (id,username,password_hash,updated_at) VALUES (1,?,?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username,password_hash=excluded.password_hash,updated_at=excluded.updated_at`, username, passwordHash, new Date().toISOString()));
  }
  private attempt(source: string): Attempt | undefined { return this.sql.exec('SELECT * FROM auth_attempts WHERE source=?', source).toArray()[0] as unknown as Attempt | undefined; }
  private checkLock(ip: string, method: 'password' | 'recovery' | 'reset' | 'passkey'): void {
    const now = Date.now(), until = lockedUntil(this.attempt(`ip:${ip}`), this.attempt('global'), now, method);
    if (until > now) throw new AuthError(429, `locked:${Math.ceil((until-now)/1000)}`);
  }
  private fail(ip: string, global = false): never {
    const now = Date.now();
    this.sql.exec('DELETE FROM auth_attempts WHERE locked_until <= ? AND window_start < ?', now, now - 900_000);
    this.sql.exec('DELETE FROM auth_attempt_windows WHERE last_at < ?', now - 900_000);
    for (const source of [`ip:${ip}`, ...(global ? ['global'] : [])]) {
      const stored = this.sql.exec('SELECT times FROM auth_attempt_windows WHERE source=?', source).toArray()[0];
      const recent: number[] = stored ? JSON.parse(String(stored.times)) : [];
      const row = failedAttempt(this.attempt(source), now, source === 'global', recent);
      const times = [...recent.filter(at => at > now - (source === 'global' ? 900_000 : 300_000)), now].slice(source === 'global' ? -50 : -5);
      this.sql.exec('INSERT OR REPLACE INTO auth_attempt_windows VALUES (?,?,?)', source, now, JSON.stringify(times));
      if(row.locked_until>now && !(Number(this.attempt(source)?.locked_until??0)>now))this.audit('locked',this.method);
      this.sql.exec('INSERT OR REPLACE INTO auth_attempts VALUES (?,?,?,?)', source, row.failures, row.window_start, row.locked_until);
    }
    this.audit('login_failed',this.method);
    throw new AuthError(401, 'invalid_credentials');
  }
  private async consumeRecovery(code: unknown): Promise<boolean> {
    if (typeof code !== 'string' || code.length > 128) return false;
    const digest = await sha256(code.trim().toLowerCase());
    const row = this.sql.exec('SELECT used_at FROM recovery_codes WHERE code_hash=?', digest).toArray()[0];
    if (!row || row.used_at !== null) return false;
    this.usedRecovery = true;
    this.stage(() => this.sql.exec('UPDATE recovery_codes SET used_at=? WHERE code_hash=? AND used_at IS NULL', Date.now(), digest));
    return true;
  }
  private async code(account: Account | undefined, value: unknown): Promise<boolean> {
    if (!account?.totp_secret || !account.totp_enabled || typeof value !== 'string') return false;
    const step = await verifyTotp(account.totp_secret, value, Date.now(), account.totp_step);
    if (step === null) return false;
    this.stage(() => this.sql.exec('UPDATE auth SET totp_step=? WHERE id=1', step)); return true;
  }
  private async issue(method: string, reset = false): Promise<Response> {
    const token = `u_bWU.${random()}`, id = crypto.randomUUID(), now = new Date().toISOString();
    const date = new Date().toLocaleDateString('en-CA', {timeZone:'Asia/Taipei'}), name = `${this.deviceName || '網頁'} ${date}（${method}）`;
    const digest = await this.tokenHash(token);
    this.stage(() => {
      this.sql.exec('INSERT INTO tokens (id,token_hash,kind,name,created_at) VALUES (?,?,?,?,?)', id, digest, 'device', name, now);
      this.security.stamp(id,method==='setup'?'password':method,this.meta);
      this.sql.exec('INSERT INTO auth_sessions VALUES (?,?,?)', id, method==='pair'?0:Date.now(), reset ? 1 : 0);
    });
    this.audit('login_success',method,id);this.audit('new_device',method,id);
    if(this.usedRecovery)this.audit('recovery_used',method,id);
    if(reset)this.audit('reset_used',method,id);
    return json({token,id,kind:'device',name,resetRequired:reset,...(method==='recovery'?{recoveryRemaining:Math.max(0,this.remaining()-Number(this.usedRecovery))}:{})},201);
  }
  // Existing transport token hashes are hex, while auth-specific hashes are base64url.
  private async tokenHash(token: string): Promise<string> { return Array.from(unb64(await sha256(token)), x=>x.toString(16).padStart(2,'0')).join(''); }
  private session(tokenId: string): Session | undefined { return this.sql.exec('SELECT * FROM auth_sessions WHERE token_id=?',tokenId).toArray()[0] as unknown as Session | undefined; }
  private recent(tokenId: string): void {
    const session = this.session(tokenId);
    if (!session || Date.now()-session.reauth_at > 600_000) throw new AuthError(403,'reauth_required');
  }
  private async challenge(value: string, purpose: string, tokenId: string): Promise<void> {
    this.sql.exec('DELETE FROM auth_challenges WHERE expires_at<=?', Date.now());
    this.sql.exec('INSERT INTO auth_challenges VALUES (?,?,?,?)',await sha256(value),purpose,tokenId,Date.now()+300_000);
  }
  private async consumeChallenge(value: string, purpose: string, tokenId: string): Promise<boolean> {
    const digest = await sha256(value), row = this.sql.exec('SELECT * FROM auth_challenges WHERE challenge_hash=?',digest).toArray()[0];
    if (!row || row.purpose!==purpose || row.token_id!==tokenId) return false;
    this.sql.exec('DELETE FROM auth_challenges WHERE challenge_hash=?',digest);
    return Number(row.expires_at)>Date.now();
  }
  async handle(request: Request): Promise<Response> {
    this.meta=metadata(request);this.method=new URL(request.url).pathname.includes('/passkey/')?'passkey':new URL(request.url).pathname.endsWith('/pair')?'pair':new URL(request.url).pathname.endsWith('/reset')?'reset':'password';
    try {
      const response = await this.route(request);
      if (response.ok) this.atomic(() => { for (const write of this.writes) write(); });
      await this.flush();
      return response;
    }
    catch (error) {
      if (!(error instanceof AuthError)) throw error;
      await this.flush();
      if (error.message.startsWith('locked:')) return json({error:'login_locked',retryAfterSeconds:Number(error.message.slice(7))},error.status);
      return json({error:error.message},error.status);
    }
  }
  private async route(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname.replace('/internal/security',''), tokenId=request.headers.get('X-Token-Id')??'', ip=request.headers.get('X-Auth-IP')??'unknown';
    const rpID=request.headers.get('X-Auth-RP')??'', origin=request.headers.get('X-Auth-Origin')??'';
    let body: Record<string, unknown> = {};
    if (request.method!=='GET') {
      try { body=await request.json(); if (!body || typeof body!=='object' || Array.isArray(body)) throw Error(); }
      catch { throw new AuthError(400,'invalid_request'); }
    }
    this.deviceKey=body.deviceKey;
    this.deviceName=cleanDeviceName(body.name);
    const account=this.account();
    if (path==='/status' && request.method==='GET') return json({setupRequired:this.firstSetup()});
    if (path==='/setup' && request.method==='POST') {
      if (!this.firstSetup()) throw new AuthError(409,'setup_closed');
      this.checkLock(ip,'password');
      if (this.config.setupCode) {
        const code = typeof body.setupCode === 'string' && body.setupCode.length <= 1024 ? body.setupCode : '';
        // Hash first: compare fixed-size digests without early exit or length-dependent comparison.
        if (!equal(await sha256(code), await sha256(this.config.setupCode))) this.fail(ip,true);
      } else {
        let local = false;
        try { local = ['localhost','127.0.0.1'].includes(new URL(origin).hostname); } catch { /* no trusted origin */ }
        if (!local) throw new AuthError(403,'setup_code_not_configured');
      }
      if (!validUsername(body.username)||!validPassword(body.password)||body.password!==body.confirmPassword) throw new AuthError(400,'invalid_request');
      this.setPassword(body.username,await passwordHash(body.password)); return this.issue('setup');
    }
    if (path==='/login' && request.method==='POST') {
      const password=typeof body.password==='string' && body.password.length<=1024 ? body.password : '';
      // Always execute one PBKDF2, including unknown usernames, lockout and legacy migration.
      const hashedCorrect=await passwordMatches(password,account?.password_hash);
      const fallbackCorrect=!account?.password_hash && Boolean(this.fallback) && equal(await sha256(password),await sha256(this.fallback??''));
      const recovery=typeof body.recoveryCode==='string';
      // Only a real unused recovery code bypasses the global password lock.
      const recoveryHash = recovery ? await sha256(String(body.recoveryCode).trim().toLowerCase()) : '';
      const validRecovery = recovery && this.sql.exec('SELECT code_hash FROM recovery_codes WHERE code_hash=? AND used_at IS NULL', recoveryHash).toArray().length > 0;
      this.checkLock(ip,validRecovery?'recovery':'password');
      if (body.username!==(account?.username??this.defaultUsername()) || !(hashedCorrect||fallbackCorrect)) this.fail(ip,!validRecovery);
      // Any enrolled factor (passkey or TOTP) makes the password alone insufficient.
      if (this.passkeys().length || account?.totp_enabled || recovery) {
        if (!body.totp && !body.recoveryCode) return json({error:'second_factor_required',methods:[...(account?.totp_enabled?['totp']:[]),...(this.remaining()?['recovery']:[])]},401);
        if (!(recovery ? await this.consumeRecovery(body.recoveryCode) : await this.code(account,body.totp))) this.fail(ip,!validRecovery);
      }
      if (fallbackCorrect) this.setPassword(account?.username??this.defaultUsername(),await passwordHash(password));
      return this.issue(recovery?'recovery':'password');
    }
    if (path==='/admin-recovery' && request.method==='POST') {
      const code=random(24), digest=await sha256(code);
      this.stage(() => { this.sql.exec('DELETE FROM auth_reset_codes'); this.sql.exec('INSERT INTO auth_reset_codes VALUES (?,?)',digest,Date.now()+900_000); });
      this.audit('reset_generated','admin');
      return json({resetCode:code,expiresInSeconds:900},201);
    }
    if (path==='/reset' && request.method==='POST') {
      await passwordMatches('reset-dummy',account?.password_hash); this.checkLock(ip,'reset');
      const digest=await sha256(typeof body.resetCode==='string'?body.resetCode:'');
      const row=this.sql.exec('SELECT expires_at FROM auth_reset_codes WHERE code_hash=?',digest).toArray()[0];
      if (!row || Number(row.expires_at)<=Date.now()) this.fail(ip);
      this.stage(() => this.sql.exec('DELETE FROM auth_reset_codes WHERE code_hash=?',digest));
      return this.issue('reset',true);
    }
    if (path==='/pair' && request.method==='POST') {
      this.checkLock(ip,'reset');
      const raw=typeof body.code==='string'?body.code.trim().toUpperCase():'';
      const digest=await sha256(raw), row=this.sql.exec('SELECT expires_at FROM pair_codes WHERE code_hash=?',digest).toArray()[0];
      if(!/^[A-Z0-9]{6}$/.test(raw)||!row||Number(row.expires_at)<=Date.now())this.fail(ip);
      // The name reaches the security webhook, so it gets the same cleaning as a login device name.
      const name=typeof body.name==='string'&&body.name.length<=100?cleanDeviceName(body.name):'';
      if(!name)throw new AuthError(400,'invalid_request');
      this.stage(()=>this.sql.exec('DELETE FROM pair_codes WHERE code_hash=?',digest));
      const response=await this.issue('pair'), result=await response.json() as {id:string};
      this.stage(()=>this.sql.exec('UPDATE tokens SET name=? WHERE id=?',name,result.id));
      return json({...result,name},201);
    }
    const passkeyLogin=path.startsWith('/passkey/login/');
    if (!tokenId && !passkeyLogin) throw new AuthError(401,'Unauthorized');
    if (tokenId && !this.sql.exec("SELECT id FROM tokens WHERE id=? AND kind='device' AND revoked_at IS NULL",tokenId).toArray().length) throw new AuthError(401,'Unauthorized');
    if (tokenId && this.session(tokenId)?.reset_required && !['/account','/account/password'].includes(path)) throw new AuthError(403,'password_reset_required');
    if (path==='/account' && request.method==='GET') return json({username:account?.username??this.defaultUsername(),totpEnabled:Boolean(account?.totp_enabled),passkeys:this.passkeys().map(({public_key,sign_count,transports,...safe})=>safe),recoveryRemaining:this.remaining(),resetRequired:Boolean(this.session(tokenId)?.reset_required)});
    if(path==='/account/devices' && request.method==='GET')return json(this.security.list(tokenId));
    if(path==='/account/events' && request.method==='GET'){
      const before=Number(new URL(request.url).searchParams.get('before')??Number.MAX_SAFE_INTEGER);
      if(!Number.isSafeInteger(before)||before<1)throw new AuthError(400,'invalid_request');
      return json(this.sql.exec('SELECT * FROM security_events WHERE seq<? AND at>=? ORDER BY seq DESC LIMIT 100',before,Date.now()-180*86400000).toArray());
    }
    if(path==='/account/pair' && request.method==='POST'){
      this.recent(tokenId);
      // Rejection sampling gives six independent base-36 characters, without modulo bias.
      const alphabet='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';let code='';
      while(code.length<6){const n=crypto.getRandomValues(new Uint8Array(1))[0];if(n<252)code+=alphabet[n%36];}
      const digest=await sha256(code),expiresAt=Date.now()+300000;
      this.stage(()=>{this.sql.exec('DELETE FROM pair_codes WHERE expires_at<=?',Date.now());this.sql.exec('INSERT INTO pair_codes VALUES (?,?)',digest,expiresAt);});
      return json({code,expiresAt},201);
    }
    if(path==='/account/export-check' && request.method==='POST'){this.recent(tokenId);return json({ok:true});}
    if((path==='/account/ai'||path==='/account/backup-token') && request.method==='POST'){
      this.recent(tokenId);
      if(typeof body.name!=='string'||!body.name.trim()||body.name.length>100||(path==='/account/ai'&&!['full','readonly'].includes(String(body.scope))))throw new AuthError(400,'invalid_request');
      const kind=path==='/account/backup-token'?'backup':'ai',scope=kind==='backup'?'readonly':String(body.scope);
      const token=`u_bWU.${random()}`,id=crypto.randomUUID(),digest=await this.tokenHash(token);
      this.stage(()=>{this.sql.exec('INSERT INTO tokens (id,token_hash,kind,name,created_at,scope) VALUES (?,?,?,?,?,?)',id,digest,kind,String(body.name).trim(),new Date().toISOString(),scope);this.security.stamp(id,'settings',this.meta);});
      this.audit(kind==='backup'?'backup_created':'ai_created','settings',id);return json({token,id,scope},201);
    }
    if(path==='/account/devices/logout-others' && request.method==='POST'){
      this.recent(tokenId);
      for(const row of this.security.list(tokenId).filter(r=>r.kind==='device'&&!r.current)){
        this.stage(()=>this.sql.exec('UPDATE tokens SET revoked_at=? WHERE id=?',new Date().toISOString(),row.id));this.audit('token_revoked','settings',String(row.id));
      }return json({ok:true});
    }
    if(path==='/account/devices/update' && request.method==='POST'){
      if(typeof body.id!=='string')throw new AuthError(400,'invalid_request');
      const row=this.sql.exec('SELECT kind FROM tokens WHERE id=? AND revoked_at IS NULL',body.id).toArray()[0];
      if(!row)throw new AuthError(404,'Not found');
      if(body.revoke===true||'neverExpire' in body)this.recent(tokenId);
      if('name' in body){if(typeof body.name!=='string'||!body.name.trim()||body.name.length>100)throw new AuthError(400,'invalid_request');this.stage(()=>this.sql.exec('UPDATE tokens SET name=? WHERE id=?',String(body.name).trim(),String(body.id)));}
      if('neverExpire' in body){if(typeof body.neverExpire!=='boolean'||(row.kind==='backup'&&!body.neverExpire))throw new AuthError(400,'invalid_request');this.stage(()=>this.sql.exec('UPDATE tokens SET never_expire=? WHERE id=?',body.neverExpire?1:0,String(body.id)));}
      if(body.revoke===true){this.stage(()=>this.sql.exec('UPDATE tokens SET revoked_at=? WHERE id=?',new Date().toISOString(),String(body.id)));this.audit(row.kind==='ai'?'ai_revoked':'token_revoked','settings',body.id);}
      return json({ok:true});
    }
    if (path==='/account/reauth' && request.method==='POST') {
      const correct=await passwordMatches(typeof body.password==='string'?body.password:'',account?.password_hash);
      this.checkLock(ip,'password');
      const legacy=!account?.password_hash && Boolean(this.fallback) && equal(await sha256(String(body.password??'')),await sha256(this.fallback??''));
      if (!correct && !legacy) this.fail(ip,true);
      this.stage(() => this.sql.exec('INSERT OR REPLACE INTO auth_sessions VALUES (?,?,0)',tokenId,Date.now())); return json({ok:true});
    }
    if (path==='/account/username' && request.method==='POST') {
      this.recent(tokenId); if (!validUsername(body.username)) throw new AuthError(400,'invalid_username');
      if (!account) this.sql.exec('INSERT INTO auth (id,username,updated_at) VALUES (1,?,?)',body.username,new Date().toISOString());
      else this.sql.exec('UPDATE auth SET username=?,updated_at=? WHERE id=1',body.username,new Date().toISOString());
      return json({ok:true});
    }
    if (path==='/account/password' && request.method==='POST') {
      // The old password typed into this form is itself the re-verification, so it is not asked for twice.
      // A reset session has no old password and keeps the recent-verification rule.
      if (this.session(tokenId)?.reset_required) this.recent(tokenId);
      if (!validPassword(body.newPassword)||body.newPassword!==body.confirmPassword) throw new AuthError(400,'invalid_password');
      if (!this.session(tokenId)?.reset_required) {
        const old=typeof body.oldPassword==='string'?body.oldPassword:''; this.checkLock(ip,'password');
        const correct=await passwordMatches(old,account?.password_hash);
        const legacy=!account?.password_hash && Boolean(this.fallback) && equal(await sha256(old),await sha256(this.fallback??''));
        if (!correct&&!legacy) this.fail(ip,true);
      }
      this.audit('password_changed','password',tokenId);
      this.setPassword(account?.username??this.defaultUsername(),await passwordHash(body.newPassword));
      this.stage(() => this.sql.exec('UPDATE auth_sessions SET reset_required=0,reauth_at=? WHERE token_id=?',Date.now(),tokenId));
      if (body.logoutOthers===true) {
        for(const row of this.security.list(tokenId).filter(row=>row.kind==='device'&&!row.current))this.audit('token_revoked','password',row.id);
        this.stage(() => this.sql.exec("UPDATE tokens SET revoked_at=? WHERE kind='device' AND id<>? AND revoked_at IS NULL",new Date().toISOString(),tokenId));
      }
      return json({ok:true});
    }
    if (path==='/account/recovery' && request.method==='POST') {
      this.recent(tokenId);
      // 64 bits of entropy per code; hashes only, returned exactly once.
      const codes=Array.from({length:10},()=>{const raw=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>x.toString(16).padStart(2,'0')).join('');return `${raw.slice(0,4)}-${raw.slice(4,8)}-${raw.slice(8,12)}-${raw.slice(12)}`;});
      const hashes=await Promise.all(codes.map(sha256));
      this.stage(() => { this.sql.exec('DELETE FROM recovery_codes'); for (const digest of hashes) this.sql.exec('INSERT INTO recovery_codes (code_hash) VALUES (?)',digest); });
      this.audit('recovery_generated','',tokenId);return json({codes});
    }
    if (path==='/account/totp/setup' && request.method==='POST') {
      this.recent(tokenId); if (account?.totp_enabled) throw new AuthError(409,'totp_already_enabled');
      const secret=base32(crypto.getRandomValues(new Uint8Array(20)));
      if (!account) this.sql.exec('INSERT INTO auth (id,username,totp_secret,updated_at) VALUES (1,?,?,?)',this.defaultUsername(),secret,new Date().toISOString());
      else this.sql.exec('UPDATE auth SET totp_secret=?,totp_step=-1 WHERE id=1',secret);
      return json({secret,uri:`otpauth://totp/${encodeURIComponent(TOTP_ISSUER)}:${encodeURIComponent(account?.username??this.defaultUsername())}?secret=${secret}&issuer=${encodeURIComponent(TOTP_ISSUER)}&algorithm=SHA1&digits=6&period=30`});
    }
    if (path==='/account/totp/enable' && request.method==='POST') {
      this.recent(tokenId);
      if (!account?.totp_secret || account.totp_enabled) throw new AuthError(400,'invalid_request');
      this.checkLock(ip,'password');
      const step=await verifyTotp(account.totp_secret,String(body.totp??''),Date.now(),account.totp_step);
      if (step===null) this.fail(ip,true);
      this.sql.exec('UPDATE auth SET totp_enabled=1,totp_step=? WHERE id=1',step);this.audit('totp_enabled','',tokenId); return json({ok:true});
    }
    if (path==='/account/totp/disable' && request.method==='POST') {
      this.recent(tokenId); this.checkLock(ip,'password');
      if (!await this.code(account,body.totp)) this.fail(ip,true);
      this.stage(() => this.sql.exec('UPDATE auth SET totp_enabled=0,totp_secret=NULL,totp_step=-1 WHERE id=1'));this.audit('totp_disabled','',tokenId); return json({ok:true});
    }
    if (path==='/account/passkey/rename' && request.method==='POST') {
      if (typeof body.name!=='string'||!body.name.trim()||body.name.length>100||typeof body.id!=='string') throw new AuthError(400,'invalid_request');
      this.sql.exec('UPDATE passkeys SET name=? WHERE credential_id=?',body.name.trim(),body.id); return json({ok:true});
    }
    if (path==='/account/passkey/delete' && request.method==='POST') {
      this.recent(tokenId);
      if (this.passkeys().length===1 && !account?.totp_enabled && !this.remaining()) throw new AuthError(409,'last_passkey_requires_recovery');
      this.sql.exec('DELETE FROM passkeys WHERE credential_id=?',String(body.id??''));this.audit('passkey_deleted','',tokenId); return json({ok:true});
    }
    if (path.startsWith('/passkey/')) {
      if (!rpID||!origin) throw new AuthError(400,'invalid_origin');
      const registration=path.startsWith('/passkey/register/'), reauth=path.startsWith('/passkey/reauth/');
      if (!registration&&!reauth&&!passkeyLogin) throw new AuthError(404,'Not found');
      const purpose=registration?'register':reauth?'reauth':'login', bound=passkeyLogin?'':tokenId;
      if (registration) this.recent(tokenId);
      if (path.endsWith('/options') && request.method==='POST') {
        const options=registration ? await generateRegistrationOptions({rpName:PASSKEY_RP_NAME,rpID,userID:new TextEncoder().encode('me'),userName:account?.username??this.defaultUsername(),attestationType:'none',supportedAlgorithmIDs:[-7,-257],excludeCredentials:this.passkeys().map(p=>({id:p.credential_id})),authenticatorSelection:{residentKey:'required',userVerification:'preferred'}}) : await generateAuthenticationOptions({rpID,userVerification:'preferred'});
        await this.challenge(options.challenge,purpose,bound); return json(options);
      }
      if (path.endsWith('/verify') && request.method==='POST') {
        try {
          const response=body.credential as RegistrationResponseJSON & AuthenticationResponseJSON;
          const expectedChallenge=(value:string)=>this.consumeChallenge(value,purpose,bound);
          if (registration) {
            const result=await verifyRegistrationResponse({response,expectedChallenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:false,supportedAlgorithmIDs:[-7,-257]});
            if (!result.verified||!result.registrationInfo) throw Error();
            const credential=result.registrationInfo.credential;
            this.sql.exec('INSERT INTO passkeys VALUES (?,?,?,?,?,?,NULL)',credential.id,b64(credential.publicKey),credential.counter,JSON.stringify(credential.transports??[]),typeof body.name==='string'?body.name.slice(0,100):'Passkey',new Date().toISOString());
            this.audit('passkey_added','',tokenId);return json({ok:true,needsRecovery:this.remaining()===0});
          }
          if (response.response.userHandle && !equal(response.response.userHandle,b64(new TextEncoder().encode('me')))) throw Error();
          const stored=this.passkeys().find(p=>p.credential_id===response.id); if (!stored) throw Error();
          const result=await verifyAuthenticationResponse({response,expectedChallenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:false,credential:{id:stored.credential_id,publicKey:unb64(stored.public_key),counter:stored.sign_count}});
          if (!result.verified) throw Error();
          this.stage(() => this.sql.exec('UPDATE passkeys SET sign_count=?,last_used_at=? WHERE credential_id=?',result.authenticationInfo.newCounter,new Date().toISOString(),stored.credential_id));
          if (reauth) { this.stage(() => this.sql.exec('INSERT OR REPLACE INTO auth_sessions VALUES (?,?,0)',tokenId,Date.now()));return json({ok:true}); }
          return this.issue('passkey');
        } catch { await passwordMatches('passkey-dummy',account?.password_hash); this.fail(ip); }
      }
    }
    throw new AuthError(404,'Not found');
  }
}
