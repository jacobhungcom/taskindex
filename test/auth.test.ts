import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { passwordHash, passwordMatches, base32, totp, verifyTotp, b64, unb64, sha256 } from '../src/auth/crypto';
import { failedAttempt, lockedUntil } from '../src/auth/limits';
import { encodeCBOR as encode } from '@levischuck/tiny-cbor';
import worker, { type Env } from '../src/worker';
const password='legacy-password-123';
function isolated() {
 const ns=(env as Env).USER_LOG, stub=ns.get(ns.idFromName(`auth-${crypto.randomUUID()}`));
 const call=async(path:string,body?:unknown,tokenId='',ip='test-ip',legacy=password)=>stub.fetch(new Request(`https://internal/internal/security${path}`,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-Token-Id':tokenId,'X-Auth-IP':ip,'X-Auth-Legacy':btoa(legacy),'X-Auth-RP':'localhost','X-Auth-Origin':'http://localhost:8787'},body:body===undefined?undefined:JSON.stringify(body)}));
 const login=async()=>{const r=await call('/login',{username:'owner',password});expect(r.status).toBe(201);return await r.json() as {id:string;token:string};};
 const sql=async(callback:(sql:SqlStorage)=>unknown)=>runInDurableObject(stub,(_instance,ctx)=>callback(ctx.storage.sql));
 return {call,login,sql,stub};
}
describe('S2 primitives',()=>{
 it('hashes with random salts and verifies passwords including dummy path',async()=>{
  const a=await passwordHash(password),b=await passwordHash(password);expect(a).not.toBe(b);expect(a).toMatch(/^pbkdf2\$(600000|100000)\$/);
  expect(await passwordMatches(password,a)).toBe(true);expect(await passwordMatches('wrong',a)).toBe(false);expect(await passwordMatches(password)).toBe(false);
 });
 it('matches RFC 6238 SHA1 vectors and rejects reused/outside-window codes',async()=>{
  const secret=base32(new TextEncoder().encode('12345678901234567890'));
  for(const [time,code] of [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']] as const)expect(await totp(secret,time*1000,8)).toBe(code);
  const now=1234567890000,step=Math.floor(now/30000),code=await totp(secret,now);
  expect(await verifyTotp(secret,code,now)).toBe(step);expect(await verifyTotp(secret,code,now,step)).toBeNull();expect(await verifyTotp(secret,code,now+30000)).toBe(step);expect(await verifyTotp(secret,code,now+60000)).toBeNull();
 });
 it('separates source and global limits, expiry and passkey availability',()=>{
  let ip;for(let i=0;i<5;i++)ip=failedAttempt(ip,1000);expect(ip!.locked_until).toBe(901000);expect(failedAttempt(ip,1001).locked_until).toBe(901000);
  let global;for(let i=0;i<50;i++)global=failedAttempt(global,1000,true);
  expect(lockedUntil(undefined,global,1001,'password')).toBe(901000);expect(lockedUntil(undefined,global,1001,'recovery')).toBe(1001);
  expect(lockedUntil(ip,global,1001,'passkey')).toBe(1001);expect(lockedUntil(ip,undefined,1001,'reset')).toBe(901000);
  expect(failedAttempt(ip,902000).failures).toBe(1);
  const boundary=failedAttempt({failures:4,window_start:0,locked_until:0},300001,false,[0,299997,299998,299999,300000]);expect(boundary.locked_until).toBe(1200001);expect(failedAttempt({failures:3,window_start:0,locked_until:0},300001).failures).toBe(1);
 });
});
describe('S2 credential storage and routing',()=>{
 it('migrates once, ignores later secret changes, preserves old tokens and hides hashes',async()=>{
  const {call,login,sql,stub}=isolated();
  const legacyToken='u_bWU.'+'a'.repeat(43), legacyHash=Array.from(unb64(await sha256(legacyToken)),x=>x.toString(16).padStart(2,'0')).join('');
  await sql(s=>s.exec("INSERT INTO tokens (id,token_hash,kind,name,created_at,revoked_at) VALUES ('legacy',?,'device','legacy','now',NULL)",legacyHash));
  const first=await login();expect((await stub.fetch('https://internal/internal/auth',{method:'POST',body:JSON.stringify({token:legacyToken})})).status).toBe(200);
  expect((await call('/account/recovery',{},'legacy')).status).toBe(403);
  expect(await sql(s=>s.exec('SELECT password_hash FROM auth').one().password_hash)).toMatch(/^pbkdf2\$/);
  expect((await call('/login',{username:'owner',password},'','test-ip','changed-secret')).status).toBe(201);
  expect((await call('/login',{username:'owner',password:'changed-secret'},'','test-ip','changed-secret')).status).toBe(401);
  const account=await (await call('/account',undefined,first.id)).json();expect(account).not.toHaveProperty('password_hash');expect(account).not.toHaveProperty('totp_secret');
 });
 it('closes first setup, including with existing device credentials',async()=>{
  const {call,sql}=isolated();expect(await (await call('/status',undefined,'','ip','')).json()).toEqual({setupRequired:true});
  const body={username:'selfhost',password:'new-password-123',confirmPassword:'new-password-123'};
  expect((await call('/setup',body,'','ip','')).status).toBe(201);expect((await call('/setup',body,'','ip','')).status).toBe(409);
  expect(await sql(s=>s.exec('SELECT COUNT(*) AS n FROM transactions').one().n)).toBe(0);
  const other=isolated();await other.sql(s=>s.exec("INSERT INTO tokens (id,token_hash,kind,name,created_at,revoked_at) VALUES ('old','hash','device','old','now',NULL)"));expect(await (await other.call('/status',undefined,'','ip','')).json()).toEqual({setupRequired:false});
 });
 it('consumes recovery codes once, serializes concurrent attempts, requires MFA and guards last passkey',async()=>{
  const {call,login,sql}=isolated(),session=await login();
  await sql(s=>s.exec("INSERT INTO passkeys VALUES ('fake','key',0,'[]','fake','now',NULL)"));
  const required=await call('/login',{username:'owner',password});expect(required.status).toBe(401);expect(await required.json()).toMatchObject({error:'second_factor_required'});
  expect((await call('/account/passkey/delete',{id:'fake'},session.id)).status).toBe(409);
  const {codes}=await (await call('/account/recovery',{},session.id)).json() as {codes:string[]};expect(codes).toHaveLength(10);
  const results=await Promise.all([1,2].map(()=>call('/login',{username:'owner',password,recoveryCode:codes[0]})));expect(results.map(r=>r.status).sort()).toEqual([201,401]);
  expect(await results.find(r=>r.status===201)!.json()).toMatchObject({recoveryRemaining:9});
  const newCodes=await (await call('/account/recovery',{},session.id)).json() as {codes:string[]};expect(newCodes.codes).not.toContain(codes[0]);expect((await call('/login',{username:'owner',password,recoveryCode:codes[1]})).status).toBe(401);
 });
 it('enables TOTP only with a real code, enforces replay rejection and reauth expiry',async()=>{
  const {call,login,sql}=isolated(),session=await login();const setup=await (await call('/account/totp/setup',{},session.id)).json() as {secret:string};
  const code=await totp(setup.secret,Date.now());expect((await call('/account/totp/enable',{totp:code},session.id)).status).toBe(200);
  // TOTP alone, no passkey: the password by itself must not log in.
  const onlyPassword=await call('/login',{username:'owner',password});expect(onlyPassword.status).toBe(401);expect(await onlyPassword.json()).toMatchObject({error:'second_factor_required',methods:['totp']});
  expect((await call('/account/totp/disable',{totp:code},session.id)).status).toBe(401);
  expect((await call('/account/totp/disable',{totp:await totp(setup.secret,Date.now()+30000)},session.id)).status).toBe(200);
  expect(await (await call('/account',undefined,session.id)).json()).toMatchObject({totpEnabled:false});
  await sql(s=>s.exec('UPDATE auth_sessions SET reauth_at=0'));
  expect((await call('/account/recovery',{},session.id)).status).toBe(403);
  expect((await call('/account/reauth',{password},session.id)).status).toBe(200);expect((await call('/account/recovery',{},session.id)).status).toBe(200);
  // Changing the password asks for the old one, which already counts as re-verification: no second prompt.
  await sql(s=>s.exec('UPDATE auth_sessions SET reauth_at=0'));
  expect((await call('/account/password',{oldPassword:'wrong-password',newPassword:'replacement-1234',confirmPassword:'replacement-1234'},session.id)).status).toBe(401);
  expect((await call('/account/password',{oldPassword:password,newPassword:'replacement-1234',confirmPassword:'replacement-1234'},session.id)).status).toBe(200);
 });
 it('resets once, rejects expiry, restricts reset tokens and revokes only other devices',async()=>{
  const {call,login,sql,stub}=isolated(),first=await login(),other=await login();
  await sql(s=>s.exec("INSERT INTO tokens (id,token_hash,kind,name,created_at,revoked_at) VALUES ('ai','ai-hash','ai','AI','now',NULL)"));
  const reset=await (await call('/admin-recovery',{})).json() as {resetCode:string};
  const response=await call('/reset',{resetCode:reset.resetCode});expect(response.status).toBe(201);const session=await response.json() as {id:string};
  expect((await call('/reset',{resetCode:reset.resetCode})).status).toBe(401);expect((await call('/account/recovery',{},session.id)).status).toBe(403);
  expect((await call('/account/password',{newPassword:'replacement-1234',confirmPassword:'replacement-1234',logoutOthers:true},session.id)).status).toBe(200);
  const auth=async(token:string)=>stub.fetch('https://internal/internal/auth',{method:'POST',body:JSON.stringify({token})});
  expect((await auth(first.token)).status).toBe(401);expect((await auth(other.token)).status).toBe(401);expect(await sql(s=>s.exec("SELECT revoked_at FROM tokens WHERE id='ai'").one().revoked_at)).toBeNull();
  const next=await (await call('/admin-recovery',{})).json() as {resetCode:string};await sql(s=>s.exec('UPDATE auth_reset_codes SET expires_at=0'));expect((await call('/reset',{resetCode:next.resetCode})).status).toBe(401);
 });
 it('locks only the offending IP, and a global lock cannot be bypassed with a fake recovery field',async()=>{
  const {call,login,sql}=isolated();await login();
  for(let i=0;i<5;i++)expect((await call('/login',{username:'wrong',password:'wrong'},'','attacker')).status).toBe(401);
  expect((await call('/login',{username:'owner',password},'','attacker')).status).toBe(429);expect((await call('/login',{username:'owner',password},'','other')).status).toBe(201);
  await sql(s=>s.exec("INSERT OR REPLACE INTO auth_attempts VALUES ('global',50,?,?)",Date.now(),Date.now()+900000));
  expect((await call('/login',{username:'owner',password,recoveryCode:'fake'},'','other')).status).toBe(429);
 });
 it('verifies ES256 and RS256 assertions, rejecting signature/origin/rp/counter/challenge replay',async()=>{
  for(const rsa of [false,true]){
   const {call,login,sql}=isolated();await login();
   const algorithm=rsa?{name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'}:{name:'ECDSA',namedCurve:'P-256'};
   const keys=await crypto.subtle.generateKey(algorithm,true,['sign','verify']) as CryptoKeyPair;
   const jwk=await crypto.subtle.exportKey('jwk',keys.publicKey);
   const cose=new Map<number,any>(rsa?[[1,3],[3,-257],[-1,unb64(jwk.n!)],[-2,unb64(jwk.e!)]]:[[1,2],[3,-7],[-1,1],[-2,unb64(jwk.x!)],[-3,unb64(jwk.y!)]]);
   const id=b64(new TextEncoder().encode('test-credential'));
   await sql(s=>s.exec('INSERT INTO passkeys VALUES (?,?,0,?,?,?,NULL)',id,b64(encode(cose)),'[]','test','now'));
   async function assertion(origin='http://localhost:8787',rp='localhost',counter=1,bad=false){
    const options=await (await call('/passkey/login/options',{})).json() as {challenge:string};
    const clientDataJSON=b64(new TextEncoder().encode(JSON.stringify({type:'webauthn.get',challenge:options.challenge,origin,crossOrigin:false})));
    const data=new Uint8Array(37);data.set(unb64(await sha256(rp)));data[32]=1;new DataView(data.buffer).setUint32(33,counter);
    const signed=new Uint8Array(69);signed.set(data);signed.set(unb64(await sha256Bytes(unb64(clientDataJSON))),37);
    let sig=new Uint8Array(await crypto.subtle.sign(rsa?'RSASSA-PKCS1-v1_5':{name:'ECDSA',hash:'SHA-256'},keys.privateKey,signed));
    if(!rsa){const integer=(v:Uint8Array)=>{let a=[...v];while(a.length>1&&a[0]===0)a.shift();if(a[0]&128)a.unshift(0);return [2,a.length,...a];};const parts=[...integer(sig.slice(0,32)),...integer(sig.slice(32))];sig=new Uint8Array([48,parts.length,...parts]);}
    if(bad)sig[sig.length-1]^=1;
    return {deviceKey:'A'.repeat(43),credential:{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON,authenticatorData:b64(data),signature:b64(sig),userHandle:b64(new TextEncoder().encode('me'))}}};
   }
   const valid=await assertion();expect((await call('/passkey/login/verify',valid)).status).toBe(201);expect((await call('/passkey/login/verify',valid)).status).toBe(401);
   expect((await call('/passkey/login/verify',await assertion('https://evil.test'))).status).toBe(401);
   expect((await call('/passkey/login/verify',await assertion(undefined,'evil.test'))).status).toBe(401);
   expect((await call('/passkey/login/verify',await assertion(undefined,undefined,2,true))).status).toBe(401);
   expect((await call('/passkey/login/verify',await assertion(undefined,undefined,1))).status).toBe(401);
   expect((await call('/passkey/login/verify',await assertion(undefined,undefined,2))).status).toBe(201);
   expect(await sql(s=>s.exec("SELECT COUNT(*) AS n FROM security_events WHERE type='new_device' AND method='passkey'").one().n)).toBe(1);
   expect(await sql(s=>s.exec('SELECT COUNT(*) AS n FROM known_devices').one().n)).toBe(1);
   const expired=await assertion(undefined,undefined,3);await sql(s=>s.exec('UPDATE auth_challenges SET expires_at=0'));expect((await call('/passkey/login/verify',expired)).status).toBe(401);
  }
 });
 it('requires admin authentication and confines reset sessions at the Worker boundary',async()=>{
  const send=(path:string,body:unknown,token='',legacy=password)=>worker.fetch(new Request(`https://localhost${path}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)}),{...env,WEB_PASSWORD:legacy} as Env);
  expect((await send('/admin/recovery',{})).status).toBe(401);
  const reset=await (await send('/admin/recovery',{},'test-admin-token')).json() as {resetCode:string};const login=await (await send('/v1/auth/reset',{resetCode:reset.resetCode})).json() as {token:string};
  expect((await send('/v1/ws-ticket',{},login.token)).status).toBe(403);
  expect((await send('/v1/account/password',{newPassword:'restore-password',confirmPassword:'restore-password'},login.token)).status).toBe(200);
  expect((await send('/v1/ws-ticket',{},login.token)).status).toBe(201);
 });
});
async function sha256Bytes(bytes:Uint8Array<ArrayBuffer>){return b64(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));}
