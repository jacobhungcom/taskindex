import { sha256 } from './crypto';
export const IDLE_MS=90*86400000, TOUCH_MS=600000, RETENTION_MS=180*86400000;
export interface Metadata { ip:string; country:string; ua:string; region?:string; city?:string; network?:string; origin?:string }
export interface SecurityNotice {
 id:string; type:string; label:string; at:string; method?:string;
 device?:{name?:string;ua?:string}; ip?:string;
 location?:{country?:string;region?:string;city?:string}; network?:string; url?:string;
}
// Client-chosen names reach the webhook (read by an AI bot), so keep only plain words.
export const cleanDeviceName=(name:unknown):string=>typeof name==='string'?name.replace(/[^\p{L}\p{N} ._-]/gu,'').replace(/\s+/g,' ').trim().slice(0,40):'';
export const validDeviceKey=(key:unknown):key is string=>typeof key==='string'&&key.length===43&&/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(key);
export const taipeiTime=(now:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now).replace(' ','T');
const maskedIP=async(ip:string)=>/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)?ip.split('.').slice(0,3).join('.')+'.x':ip==='unknown'?'unknown':sha256(ip);
export const metadata=(r:Request):Metadata=>{
 const rawUA=r.headers.get('X-Auth-UA')??'';
 return {ip:r.headers.get('X-Auth-IP')??'unknown',country:(r.headers.get('X-Auth-Country')??'').slice(0,2),
  ua:rawUA?browserSummary(rawUA):'',
  region:(r.headers.get('X-Auth-Region')??'').slice(0,200),city:(r.headers.get('X-Auth-City')??'').slice(0,200),
  network:(r.headers.get('X-Auth-ASO')??'').slice(0,200),origin:r.headers.get('X-Auth-Origin')??''};
};
export function browserSummary(ua:string):string {
 if(/GTD.*iOS|iPhone App/i.test(ua))return 'iPhone App · iOS';
 const browser=/Edg\//.test(ua)?'Edge':/Firefox\//.test(ua)?'Firefox':/Chrome\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':'Other';
 const os=/Android/.test(ua)?'Android':/iPhone|iPad/.test(ua)?'iOS':/Windows/.test(ua)?'Windows':/Mac/.test(ua)?'macOS':/Linux/.test(ua)?'Linux':'Other';
 return `${browser} · ${os}`;
}
export const eventLabels:Record<string,string>={backup_failed:'備份失敗',backup_created:'備份連線新增',login_success:'登入成功',login_failed:'登入失敗',locked:'登入被鎖定',new_device:'新裝置',admin_token_created:'管理員建立裝置',token_revoked:'裝置作廢',idle_expired:'閒置失效',passkey_added:'Passkey 新增',passkey_deleted:'Passkey 刪除',totp_enabled:'TOTP 啟用',totp_disabled:'TOTP 停用',recovery_generated:'救援碼重產',recovery_used:'救援碼被使用',reset_generated:'管理員重設碼產生',reset_used:'管理員重設碼被使用',password_changed:'密碼變更',ai_created:'AI 連線新增',ai_revoked:'AI 連線作廢'};
const notifyTypes=new Set(['admin_token_created','backup_failed','new_device','recovery_used','reset_used','locked','password_changed']);
export class SecurityStore {
 constructor(private sql:SqlStorage,private notify:(event:SecurityNotice)=>void=()=>{}) {
  const columns=new Set(sql.exec('PRAGMA table_info(tokens)').toArray().map(c=>c.name));
  const additions:Record<string,string>={last_used_at:'TEXT',last_ip:'TEXT',last_country:'TEXT',user_agent:'TEXT',never_expire:'INTEGER',scope:'TEXT',created_via:'TEXT'};
  // Backfill only on the first schema upgrade, never on every cold start.
  if(!columns.has('last_used_at')) {
   for(const [name,type] of Object.entries(additions))if(!columns.has(name))sql.exec(`ALTER TABLE tokens ADD COLUMN ${name} ${type}`);
   sql.exec('UPDATE tokens SET last_used_at=? WHERE revoked_at IS NULL',new Date().toISOString());
   sql.exec("UPDATE tokens SET never_expire=CASE WHEN kind IN ('ai','backup') THEN 1 ELSE 0 END,scope='full' WHERE never_expire IS NULL");
  }else for(const [name,type] of Object.entries(additions))if(!columns.has(name))sql.exec(`ALTER TABLE tokens ADD COLUMN ${name} ${type}`);
  sql.exec('CREATE TABLE IF NOT EXISTS security_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, type TEXT NOT NULL, method TEXT NOT NULL, ip TEXT NOT NULL, country TEXT NOT NULL, user_agent TEXT NOT NULL, token_id TEXT NOT NULL, description TEXT NOT NULL)');
  const eventColumns=new Set(sql.exec('PRAGMA table_info(security_events)').toArray().map(c=>c.name));
  for(const name of ['region','city','network'])if(!eventColumns.has(name))sql.exec(`ALTER TABLE security_events ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
  sql.exec('CREATE TABLE IF NOT EXISTS known_devices (key_hash TEXT PRIMARY KEY, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, last_token_id TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS device_notice_dedupe (source_hash TEXT PRIMARY KEY, last_notified INTEGER NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS pair_codes (code_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)');
 }
 async loginDevice(key:unknown,tokenId:string,method:string,meta:Metadata):Promise<void> {
  const now=Date.now();
  if(validDeviceKey(key)){
   const digest=await sha256(key),known=this.sql.exec('SELECT key_hash FROM known_devices WHERE key_hash=?',digest).toArray().length>0;
   this.sql.exec('INSERT INTO known_devices VALUES (?,?,?,?) ON CONFLICT(key_hash) DO UPDATE SET last_seen=excluded.last_seen,last_token_id=excluded.last_token_id',digest,now,now,tokenId);
   if(!known)await this.record('new_device',method,tokenId,meta);
   return;
  }
  const source=await sha256(JSON.stringify([await maskedIP(meta.ip),meta.ua]));
  this.sql.exec('DELETE FROM device_notice_dedupe WHERE last_notified<=?',now-600000);
  const notify=!this.sql.exec('SELECT source_hash FROM device_notice_dedupe WHERE source_hash=?',source).toArray().length;
  if(notify)this.sql.exec('INSERT OR REPLACE INTO device_notice_dedupe VALUES (?,?)',source,now);
  await this.record('new_device',method,tokenId,meta,notify);
 }
 async record(type:string,method:string,tokenId:string,meta:Metadata,notify=true):Promise<void> {
  const ip=await maskedIP(meta.ip);
  const now=Date.now();this.sql.exec('DELETE FROM security_events WHERE at<?',now-RETENTION_MS);
  const label=eventLabels[type]??type;
  const row=this.sql.exec('INSERT INTO security_events (at,type,method,ip,country,user_agent,token_id,description,region,city,network) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING seq',now,type,method,ip,meta.country,meta.ua,tokenId,label,meta.region??'',meta.city??'',meta.network??'').one();
  if(notify&&notifyTypes.has(type)){
   const name=String(this.sql.exec('SELECT name FROM tokens WHERE id=?',tokenId).toArray()[0]?.name??'');
   const location={...(meta.country?{country:meta.country}:{}),...(meta.region?{region:meta.region}:{}),...(meta.city?{city:meta.city}:{})};
   this.notify({id:String(row.seq),type,label,at:taipeiTime(now),...(method?{method}:{}),
    ...(name||meta.ua?{device:{...(name?{name}:{}),...(meta.ua?{ua:meta.ua}:{})}}:{}),
    ...(ip!=='unknown'?{ip}:{}),...(Object.keys(location).length?{location}:{}),...(meta.network?{network:meta.network}:{}),
    ...(meta.origin?{url:`${meta.origin}/app/#/settings/devices`}:{})});
  }
 }
 async authenticate(tokenHash:string,meta:Metadata) {
  const row=this.sql.exec('SELECT * FROM tokens WHERE token_hash=?',tokenHash).toArray()[0];
  if(!row||row.revoked_at)return null;
  const now=Date.now(),last=typeof row.last_used_at==='string'?Date.parse(row.last_used_at):NaN;
  if(row.kind==='device'&&!row.never_expire&&Number.isFinite(last)&&now-last>IDLE_MS){
   this.sql.exec('UPDATE tokens SET revoked_at=? WHERE id=?',new Date(now).toISOString(),row.id);
   await this.record('idle_expired','',String(row.id),meta);return null;
  }
  // Missing or malformed legacy activity is conservatively treated as a first use.
  if(!Number.isFinite(last)||now-last>=TOUCH_MS)this.sql.exec('UPDATE tokens SET last_used_at=?,last_ip=?,last_country=?,user_agent=? WHERE id=?',new Date(now).toISOString(),meta.ip,meta.country,meta.ua,row.id);
  return {id:String(row.id),kind:row.kind,scope:row.scope==='readonly'?'readonly':'full'};
 }
 stamp(id:string,via:string,meta:Metadata){this.sql.exec("UPDATE tokens SET last_used_at=?,last_ip=?,last_country=?,user_agent=?,never_expire=CASE WHEN kind IN ('ai','backup') THEN 1 ELSE 0 END,scope=COALESCE(scope,'full'),created_via=? WHERE id=?",new Date().toISOString(),meta.ip,meta.country,meta.ua,via,id);}
 list(currentId:string){return this.sql.exec('SELECT id,name,kind,created_at,last_used_at,last_country,user_agent,never_expire,scope,created_via FROM tokens WHERE revoked_at IS NULL ORDER BY created_at,id').toArray().map(r=>({...r,id:String(r.id),kind:String(r.kind),current:r.id===currentId,never_expire:r.never_expire===null?r.kind==='ai'||r.kind==='backup':Boolean(r.never_expire),scope:r.scope??'full'}));}
}
