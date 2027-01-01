import qr from 'qrcode-generator';
import { t, getLanguage } from './i18n';
import { APP_NAME } from '../brand';
import { esc } from './html';
import { b64, unb64 } from '../auth/crypto';
interface Account { username: string; totpEnabled: boolean; resetRequired: boolean; recoveryRemaining: number; passkeys: {credential_id:string;name:string;created_at:string;last_used_at:string|null}[] }
interface Hooks { api:(path:string,init?:RequestInit)=>Promise<Response>; render:()=>void; login:(body:{token:string;id:string;resetRequired?:boolean;recoveryRemaining?:number})=>Promise<void>; loggedIn:()=>boolean; logout:()=>void; unlocked:()=>Promise<void> }
let hooks: Hooks, account:Account|null=null, loading=false, loadedAt=0, setup=false, statusLoaded=false, busy=false, message='', username='', password='', factor=false, recovery=false, reset=false;
const drafts=new Map<string,string>();let passwordOpen=false;
let codes:string[]=[], secret='', uri='', reauthAction:(()=>Promise<void>)|null=null, conditional:AbortController|null=null;
const field=(id:string,key:string,type='text',extra='')=>{
 if(drafts.has(id))extra=extra.replace(/value="[^"]*"/g,'')+` value="${esc(drafts.get(id)!)}"`;
 return `<label for="${id}">${t(key)}</label><input id="${id}" name="${id}" type="${type}" ${extra}>`;
};
const button=(action:string,key:string)=>`<button type="button" data-auth-action="${action}" ${busy?'disabled':''}>${t(key)}</button>`;
const submit=(key:string)=>`<button class="primary" type="submit" ${busy?'disabled':''}>${t(busy?'auth.busy':key)}</button>`;
const form=(action:string,content:string)=>`<form data-auth-form="${action}" class="auth-form">${content}</form>`;
const value=(form:HTMLFormElement,id:string)=>form.querySelector<HTMLInputElement>(`#${id}`)?.value??'';
const supported=()=>Boolean(window.PublicKeyCredential && navigator.credentials);
function errorKey(code:string):string { return ['invalid_credentials','second_factor_required','login_locked','reauth_required','last_passkey_requires_recovery','invalid_password','invalid_username','setup_closed','setup_code_not_configured','password_reset_required','rate_limited'].includes(code)?`auth.${code}`:'auth.failed'; }
function deviceKey():string {
 const stored=localStorage.getItem('gtd-device-key');
 if(stored&&stored.length===43&&/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(stored))return stored;
 const key=b64(crypto.getRandomValues(new Uint8Array(32)));localStorage.setItem('gtd-device-key',key);return key;
}
async function request(path:string,body?:unknown):Promise<any> {
 const response=await hooks.api(path,{method:body===undefined?'GET':'POST',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 const result=await response.json() as any;
 if(!response.ok){const error=new Error(result.error??'failed');Object.assign(error,{result});throw error;}return result;
}
async function refresh(){const next=await request('/v1/account');if(!next?.resetRequired){const nextSessions=await request('/v1/account/devices'),nextEvents=await request('/v1/account/events'),nextBackup=await request('/v1/account/backup');sessions=nextSessions;events=nextEvents;backupInfo=nextBackup;}account=next;loadedAt=Date.now();}
export function clearAuth():void {setup=false;statusLoaded=false;drafts.clear();sessions=[];events=[];backupInfo=null;pairCode=null;aiSecret='';backupSecret='';pairMode=false;passwordOpen=false;account=null;codes=[];secret='';uri='';password='';factor=false;recovery=false;reset=false;reauthAction=null;message='';loadedAt=0;conditional?.abort();conditional=null;}
function ensureAccount():void {
 if(!loading&&Date.now()-loadedAt>60000){loading=true;loadedAt=Date.now();queueMicrotask(()=>refresh().catch(()=>{message=t('auth.failed');}).finally(()=>{loading=false;hooks.render();}));}
}
export function settingsAccountSummary(){
 ensureAccount();
 return {account:account?t('settings.securitySummary',{count:account.passkeys.length,status:t(account.totpEnabled?'auth.enabled':'auth.disabled')}):t(message?'auth.failed':'auth.loading'),devices:account?t('settings.deviceCount',{count:sessions.filter(s=>s.kind==='device').length}):t(message?'auth.failed':'auth.loading'),notice:account?.resetRequired?t('auth.resetRequired'):account&&!account.passkeys.length?t('auth.suggest'):''};
}
function accountFeedback():string {return `<p class="auth-message" role="status">${esc(message)}</p>${reauthAction?`<div class="auth-reauth">${form('reauth',field('reauth-password','auth.reauthPassword','password','autocomplete="current-password" required')+submit('auth.reauth'))}${supported()?button('reauth-passkey','auth.reauthPasskey'):''}${button('cancel-reauth','auth.cancel')}</div>`:''}`;}
export function accountMarkup():string {
 ensureAccount();
 if(!account)return `<section class="settings-section auth-account"><h2>${t('settings.account')}</h2><p>${t('auth.loading')}</p></section>`;
 const a=account;
 return `<section class="settings-section auth-account" aria-labelledby="auth-account-title"><h2 id="auth-account-title">${t('auth.account')}</h2>
 ${!a.passkeys.length?`<p class="auth-notice">${t('auth.suggest')}</p>`:''}${a.resetRequired?`<p class="auth-notice" role="alert">${t('auth.resetRequired')}</p>`:''}
 ${accountFeedback()}
 ${form('username',field('account-username','auth.username','text',`value="${esc(a.username)}" minlength="3" maxlength="32" pattern="[A-Za-z0-9._\\-]{3,32}" autocomplete="username" required`)+submit('auth.saveUsername'))}
 <details data-auth-password ${a.resetRequired||passwordOpen?'open':''}><summary>${t('auth.changePassword')}</summary>${form('password',(!a.resetRequired?field('old-password','auth.oldPassword','password','autocomplete="current-password" required'):'')+field('new-password','auth.newPassword','password','autocomplete="new-password" minlength="12" maxlength="1024" required')+field('confirm-password','auth.confirmPassword','password','autocomplete="new-password" minlength="12" maxlength="1024" required')+`<label class="auth-check"><input id="logout-others" type="checkbox" ${drafts.get('logout-others')==='true'?'checked':''}>${t('auth.logoutOthers')}</label>`+submit('auth.changePassword'))}</details>
 <h3>Passkey</h3><ul class="auth-passkeys">${a.passkeys.map(p=>`<li><strong>${esc(p.name)}</strong><small>${t('auth.created')}: ${esc(p.created_at)}<br>${t('auth.lastUsed')}: ${esc(p.last_used_at??'—')}</small>${form('rename',`<input type="hidden" name="passkey-id" id="passkey-id" value="${esc(p.credential_id)}">`+field('passkey-name-'+p.credential_id,'auth.passkeyName','text',`value="${esc(p.name)}" data-passkey-name maxlength="100" required`)+submit('auth.rename'))}<button type="button" data-auth-delete="${esc(p.credential_id)}">${t('auth.delete')}</button></li>`).join('')}</ul>${supported()?button('register','auth.addPasskey'):''}
 <h3>${t('auth.totp')}</h3><p>${t(a.totpEnabled?'auth.enabled':'auth.disabled')}</p>${a.totpEnabled?form('disable-totp',field('disable-code','auth.code','text','inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required')+submit('auth.disableTotp')):button('setup-totp','auth.setupTotp')}
 ${secret?`<div class="auth-secret"><img src="${qrImage(uri)}" width="220" height="220" alt="${t('auth.qr')}"><p>${t('auth.manualKey')}</p><code id="totp-secret">${esc(secret)}</code>${form('enable-totp',field('enable-code','auth.code','text','inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required')+submit('auth.enableTotp'))}</div>`:''}
 <h3>${t('auth.recovery')}</h3><p>${t('auth.remaining',{count:a.recoveryRemaining})}</p>${button('recovery','auth.generateRecovery')}
 ${codes.length?`<div class="auth-secret"><p>${t('auth.saveCodes')}</p><pre id="recovery-codes">${esc(codes.join('\n'))}</pre>${button('copy-codes','auth.copy')}${button('download-codes','auth.download')}${button('close-codes','auth.saved')}</div>`:''}</section>`;
}
function qrImage(text:string):string {const code=qr(0,'M');code.addData(text);code.make();return code.createDataURL(5,8);}
export function loginMarkup():string {
 const hashCode=/^#\/pair\/([A-Za-z0-9]{6})$/.exec(location.hash)?.[1];if(hashCode){pairMode=true;if(!drafts.has('pair-code'))drafts.set('pair-code',hashCode);}
 if(statusLoaded&&!reset&&!setup&&!pairMode)queueMicrotask(()=>void startConditional());
 if(!statusLoaded){statusLoaded=true;void request('/v1/auth/status').then(b=>{setup=b.setupRequired;hooks.render();startConditional();}).catch(()=>{statusLoaded=false;message=t('auth.failed');});}
 return `<main id="main" class="login-shell"><section class="login-card"><div class="brand-mark" aria-hidden="true">✓</div><h1>${esc(APP_NAME)}</h1><p>${t(setup?'auth.setup':'auth.loginIntro')}</p><button type="button" id="language-switch" class="text-button">${t('language.switch')}</button><p class="error" role="alert">${esc(message)}</p>
 ${pairMode?form('pair',field('pair-code','devices.code','text','maxlength="6" required autocomplete="off"')+field('pair-name','devices.name','text','maxlength="100" required')+submit('auth.login')):reset?form('reset',field('reset-code','auth.resetCode','text','autocomplete="off" required')+submit('auth.login')):form(setup?'setup':'login',field('username','auth.username','text',`value="${esc(username)}" autocomplete="username webauthn" required`)+field('password','auth.password','password',`value="${esc(password)}" autocomplete="${setup?'new-password':'current-password'}" ${setup?'minlength="12"':''} maxlength="1024" required`)+(setup?field('setup-code','auth.setupCode','password','autocomplete="off" maxlength="1024"')+field('setup-confirm','auth.confirmPassword','password','autocomplete="new-password" minlength="12" required'):'')+(factor?field('second-factor',recovery?'auth.recoveryCode':'auth.code','text',`autocomplete="${recovery?'off':'one-time-code'}" required`)+button('factor-switch',recovery?'auth.useTotp':'auth.useRecovery'):'')+submit('auth.login'))}
 ${!setup&&!reset&&supported()?button('passkey','auth.passkeyLogin'):''}${!setup?button('pair-mode',pairMode?'auth.backLogin':'devices.usePair'):''}${!setup?button('reset-mode',reset?'auth.backLogin':'auth.useReset'):''}</section></main>`;
}
async function credential(registration:boolean,reauth=false,signal?:AbortSignal,mediation?:CredentialMediationRequirement):Promise<any> {
 const path=registration?'register':reauth?'reauth':'login';const options=await request(`/v1/passkey/${path}/options`,{});
 options.challenge=unb64(options.challenge);
 if(registration){options.user.id=unb64(options.user.id);options.excludeCredentials=options.excludeCredentials?.map((c:any)=>({...c,id:unb64(c.id)}));}
 else if(options.allowCredentials)options.allowCredentials=options.allowCredentials.map((c:any)=>({...c,id:unb64(c.id)}));
 const result=await (registration?navigator.credentials.create({publicKey:options,signal}):navigator.credentials.get({publicKey:options,signal,mediation})) as PublicKeyCredential|null;
 if(!result)throw Error('cancelled');
 const response=result.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse;
 const packed={id:result.id,rawId:b64(new Uint8Array(result.rawId)),type:result.type,clientExtensionResults:result.getClientExtensionResults(),authenticatorAttachment:result.authenticatorAttachment,response:{clientDataJSON:b64(new Uint8Array(response.clientDataJSON)),...(registration?{attestationObject:b64(new Uint8Array(response.attestationObject)),transports:response.getTransports?.()??[]}:{authenticatorData:b64(new Uint8Array(response.authenticatorData)),signature:b64(new Uint8Array(response.signature)),userHandle:response.userHandle?b64(new Uint8Array(response.userHandle)):null})}};
 return request(`/v1/passkey/${path}/verify`,{credential:packed,name:'Passkey',...(!registration?{deviceKey:deviceKey()}:{})});
}
async function startConditional(){
 if(!supported()||setup||reset||pairMode||hooks.loggedIn()||conditional||!PublicKeyCredential.isConditionalMediationAvailable)return;
 const controller=new AbortController();conditional=controller;
 try{
  if(!await PublicKeyCredential.isConditionalMediationAvailable()||controller.signal.aborted)return;
  const body=await credential(false,false,controller.signal,'conditional');password='';await hooks.login(body);
 }catch{/* optional autofill can be cancelled */}finally{if(conditional===controller)conditional=null;}
}

async function sensitive(action:()=>Promise<void>):Promise<void> {
 try{await action();}catch(error){if((error as Error).message==='reauth_required'){reauthAction=action;message=t('auth.reauthRequired');return;}throw error;}
}
async function work(action:()=>Promise<void>){if(busy)return;busy=true;message='';try{await action();}catch(error){message=t(errorKey((error as Error).message));}finally{busy=false;hooks.render();}}
export function installAuth(next:Hooks){hooks=next;
 document.addEventListener('input',event=>{const input=event.target as HTMLInputElement;if(input.closest('[data-auth-form]')&&input.id)drafts.set(input.id,input.type==='checkbox'?String(input.checked):input.value);},true);
 document.addEventListener('toggle',event=>{const detail=event.target as HTMLDetailsElement;if(detail.isConnected&&detail.hasAttribute('data-auth-password'))passwordOpen=detail.open;},true);

 document.addEventListener('submit',event=>{
  const f=(event.target as HTMLElement).closest<HTMLFormElement>('[data-auth-form]');if(!f)return;event.preventDefault();event.stopImmediatePropagation();
  const action=f.dataset.authForm;
  // Read drafts before any asynchronous re-render. Never queue a closure over replaced DOM.
  const input=Object.fromEntries([...new FormData(f).entries()]);
  const renameName=f.querySelector<HTMLInputElement>('[data-passkey-name]')?.value??'';
  const read=(id:string)=>String(input[id]??'');const checked=f.querySelector<HTMLInputElement>('#logout-others')?.checked??false;
  void work(async()=>{
   if(action==='login'||action==='setup'){conditional?.abort();username=read('username');password=read('password');try{const body=await request(action==='setup'?'/v1/auth/setup':'/v1/login',{username,password,deviceKey:deviceKey(),...(action==='setup'?{confirmPassword:read('setup-confirm'),setupCode:read('setup-code')}:factor?recovery?{recoveryCode:read('second-factor')}:{totp:read('second-factor')}:{})});password='';message='';await hooks.login(body);}catch(error){if((error as Error).message==='second_factor_required'){factor=true;recovery=!(error as any).result.methods.includes('totp');}throw error;}return;}
   if(action==='pair'){conditional?.abort();const result=await request('/v1/pair',{code:read('pair-code'),name:read('pair-name'),deviceKey:deviceKey()});history.replaceState(null,'','#/inbox');await hooks.login(result);return;}
   if(action==='reset'){conditional?.abort();await hooks.login(await request('/v1/auth/reset',{resetCode:read('reset-code'),deviceKey:deviceKey()}));return;}
   if(action==='reauth'){await request('/v1/account/reauth',{password:read('reauth-password')});drafts.delete('reauth-password');const queued=reauthAction;reauthAction=null;if(queued)await queued();return;}
   if(action==='device-rename'){await request('/v1/account/devices/update',{id:read('device-id'),name:read('device-name')});drafts.clear();await refresh();return;}
   if(action==='backup-create'){await sensitive(async()=>{const result=await request('/v1/account/backup-token',{name:read('backup-name')});backupSecret=result.token;await refresh();});return;}
   if(action==='ai-create'){await sensitive(async()=>{const result=await request('/v1/account/ai',{name:read('ai-name'),scope:read('ai-scope')});aiSecret=result.token;await refresh();});return;}
   const execute=async()=>{
    const finishingReset=action==='password'&&account?.resetRequired;
    if(action==='username')await request('/v1/account/username',{username:read('account-username')});
    if(action==='password')await request('/v1/account/password',{oldPassword:read('old-password'),newPassword:read('new-password'),confirmPassword:read('confirm-password'),logoutOthers:checked});
    if(action==='rename')await request('/v1/account/passkey/rename',{id:read('passkey-id'),name:renameName});
    if(action==='enable-totp'){await request('/v1/account/totp/enable',{totp:read('enable-code')});secret='';uri='';}
    if(action==='disable-totp')await request('/v1/account/totp/disable',{totp:read('disable-code')});
    for(const id of Object.keys(input))drafts.delete(id);drafts.delete('logout-others');
    (document.activeElement as HTMLElement)?.blur();await refresh();if(finishingReset)await hooks.unlocked();message=t('auth.saved');
   };await sensitive(execute);
  });
 },true);
 document.addEventListener('click',event=>{
  const target=(event.target as HTMLElement).closest<HTMLElement>('[data-auth-action],[data-auth-delete]');if(!target)return;event.preventDefault();event.stopImmediatePropagation();
  const action=target.dataset.authAction;
  void work(async()=>{
   if(action==='factor-switch'){recovery=!recovery;drafts.delete('second-factor');return;}
   if(action==='pair-mode'){pairMode=!pairMode;reset=false;conditional?.abort();if(!pairMode&&location.hash.startsWith('#/pair/'))history.replaceState(null,'','#/inbox');return;}
   if(action==='reset-mode'){reset=!reset;conditional?.abort();return;}
   if(action==='cancel-reauth'){reauthAction=null;return;}
   if(action==='passkey'){conditional?.abort();await hooks.login(await credential(false));return;}
   if(action==='reauth-passkey'){await credential(false,true);const queued=reauthAction;reauthAction=null;if(queued)await queued();return;}
   if(action==='pair-create'){await sensitive(async()=>{pairCode=await request('/v1/account/pair',{});});return;}
   if(action==='close-pair'){pairCode=null;return;}
   if(action==='close-backup'){backupSecret='';return;}
   if(action==='copy-backup'){await navigator.clipboard.writeText(backupSecret);return;}
   if(action==='export-all'){await sensitive(async()=>{const result=await request('/v1/account/export',{});for(const [name,text] of Object.entries(result.files)){const url=URL.createObjectURL(new Blob([text as string],{type:name.endsWith('.csv')?'text/csv;charset=utf-8':name.endsWith('.md')?'text/markdown;charset=utf-8':'application/x-ndjson'}));const link=document.createElement('a');link.href=url;link.download='TaskIndex-export-'+new Date().toISOString().slice(0,10).replaceAll('-','')+'-'+name;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}});return;}
   if(action==='close-ai'){aiSecret='';return;}
   if(action==='copy-ai'){await navigator.clipboard.writeText(aiSecret);return;}
   if(action==='copy-mcp'){await navigator.clipboard.writeText(location.origin+'/mcp');return;}
   if(action==='events-more'){const last=events.at(-1);if(last)events.push(...await request('/v1/account/events?before='+last.seq));return;}
   if(action==='device-revoke'){
    const id=target.dataset.id??'',current=sessions.find(s=>s.id===id)?.current;
    if(current&&!confirm(t('devices.confirmCurrent')))return;
    if(!current&&!confirm(t('devices.confirmRevoke')))return;
    await sensitive(async()=>{await request('/v1/account/devices/update',{id,revoke:true});if(current){hooks.logout();return;}await refresh();});return;
   }
   if(action==='device-never'){const id=target.dataset.id??'',row=sessions.find(s=>s.id===id);await sensitive(async()=>{await request('/v1/account/devices/update',{id,neverExpire:!row?.never_expire});await refresh();});return;}
   if(action==='devices-logout'){if(!confirm(t('devices.confirmOthers')))return;await sensitive(async()=>{await request('/v1/account/devices/logout-others',{});await refresh();});return;}
   if(action==='copy-codes'){await navigator.clipboard.writeText(codes.join('\n'));message=t('auth.copied');return;}
   if(action==='download-codes'){const url=URL.createObjectURL(new Blob([`TaskIndex recovery codes\n${codes.join('\n')}\n`],{type:'text/plain'}));const link=document.createElement('a');link.href=url;link.download='TaskIndex-recovery-codes.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
   if(action==='close-codes'){codes=[];return;}
   await sensitive(async()=>{
    if(action==='register'){const result=await credential(true);if(result.needsRecovery){codes=(await request('/v1/account/recovery',{})).codes;message=t('auth.saveCodes');}}
    if(action==='recovery')codes=(await request('/v1/account/recovery',{})).codes;
    if(action==='setup-totp'){const result=await request('/v1/account/totp/setup',{});secret=result.secret;uri=result.uri;}
    if(target.dataset.authDelete)await request('/v1/account/passkey/delete',{id:target.dataset.authDelete});
    await refresh();
   });
  });
 },true);
}

interface DeviceSession {id:string;name:string;kind:string;created_at:string;last_used_at:string|null;last_country:string|null;user_agent:string|null;never_expire:boolean;scope:string;created_via:string|null;current:boolean}
interface SecurityEvent {seq:number;at:number;type:string;method:string;country:string;city?:string;region?:string;network?:string;user_agent:string;ip:string;description:string}
let sessions:DeviceSession[]=[], events:SecurityEvent[]=[], pairCode:{code:string;expiresAt:number}|null=null,aiSecret='',pairMode=false;
const deviceButton=(action:string,key:string,id:string)=>`<button type="button" data-auth-action="${action}" data-id="${esc(id)}" ${busy?'disabled':''}>${t(key)}</button>`;
function relativeTime(at:string|null):string {if(!at)return '—';const minutes=Math.max(0,Math.floor((Date.now()-Date.parse(at))/60000));const format=new Intl.RelativeTimeFormat(getLanguage(),{numeric:'auto'});return minutes<60?format.format(-minutes,'minute'):minutes<1440?format.format(-Math.floor(minutes/60),'hour'):format.format(-Math.floor(minutes/1440),'day');}
function sessionList(rows:DeviceSession[]):string{return `<ul class="device-list">${rows.map(row=>`<li data-device-id="${esc(row.id)}"><strong>${esc(row.name)}</strong> ${row.current?`<span class="auth-notice">${t('devices.current')}</span>`:''}<p>${t(row.kind==='backup'?'backup.title':row.kind==='ai'?'devices.ai':'devices.web')} · ${t('devices.via')}: ${row.created_via?t('devices.via.'+row.created_via):'—'}${row.kind==='ai'?' · '+t('devices.'+row.scope):''}</p><small>${t('auth.created')}: ${esc(row.created_at)}<br>${t('auth.lastUsed')}: ${esc(relativeTime(row.last_used_at))} · ${esc(row.last_country??'—')} · ${esc(row.user_agent??'—')}</small>${form('device-rename',`<input type="hidden" name="device-id" value="${esc(row.id)}"><label>${t('devices.name')}<input name="device-name" id="device-name-${esc(row.id)}" value="${esc(drafts.get('device-name-'+row.id)??row.name)}" required maxlength="100"></label>`+submit('auth.rename'))}<p>${t('devices.never')}: ${t(row.never_expire?'auth.enabled':'auth.disabled')}</p>${row.kind==='backup'?'':deviceButton('device-never','devices.toggleNever',row.id)}${deviceButton('device-revoke','devices.revoke',row.id)}</li>`).join('')}</ul>`;}
export function devicesMarkup():string {
 ensureAccount();
 if(!account||account.resetRequired)return accountMarkup();
 const pairUrl=pairCode?`${location.origin}/app/#/pair/${pairCode.code}`:'';
 return `${accountFeedback()}<section class="settings-section" id="device-settings"><h2>${t('devices.title')}</h2>${sessionList(sessions.filter(s=>s.kind==='device'||s.kind==='backup'))}${button('devices-logout','auth.logoutOthers')}${button('pair-create','devices.add')}
 ${pairCode?`<div class="auth-secret" id="pair-panel"><h3>${t('devices.pair')}</h3><img src="${qrImage(pairUrl)}" width="220" height="220" alt="${t('auth.qr')}"><code id="pair-display">${esc(pairCode.code)}</code><p id="pair-countdown" data-expires="${pairCode.expiresAt}">${t('devices.expires',{seconds:Math.max(0,Math.ceil((pairCode.expiresAt-Date.now())/1000))})}</p>${button('close-pair','auth.saved')}</div>`:''}</section>
 <section class="settings-section" id="ai-settings"><h2>${t('devices.ai')}</h2><button type="button" class="text-button ai-log-link" data-view="settings/ai">${t('ai.logLink')}</button><button type="button" class="text-button ai-notes-link" data-view="settings/ai-notes">${t('aiNotes.link')}</button>${sessionList(sessions.filter(s=>s.kind==='ai'))}${form('ai-create',field('ai-name','devices.name','text','required maxlength="100"')+`<label for="ai-scope">${t('devices.scope')}</label><select name="ai-scope" id="ai-scope"><option value="full">${t('devices.full')}</option><option value="readonly">${t('devices.readonly')}</option></select>`+submit('devices.createAi'))}${aiSecret?`<div class="auth-secret" id="ai-secret"><p>${t('devices.once')}</p><code>${esc(aiSecret)}</code>${button('copy-ai','auth.copy')}${button('close-ai','auth.saved')}</div>`:''}<p>${t('devices.mcp')}: <code>${esc(location.origin+'/mcp')}</code>${button('copy-mcp','auth.copy')}</p></section>
 <section class="settings-section" id="backup-settings"><h2>${t('backup.title')}</h2><p>${t('backup.r2')}: <span id="backup-r2">${esc(backupInfo?.r2?.at??'—')}</span> · ${t('backup.bytes',{size:backupInfo?.r2?.size??0})}</p><p>${t('backup.external')}: ${esc(backupInfo?.externalAt??'—')}</p>${form('backup-create',field('backup-name','devices.name','text','required maxlength="100"')+submit('backup.create'))}${backupSecret?`<div class="auth-secret" id="backup-secret"><p>${t('devices.once')}</p><code>${esc(backupSecret)}</code>${button('copy-backup','auth.copy')}${button('close-backup','auth.saved')}</div>`:''}<p>${t('backup.downloadNote')}</p>${button('export-all','backup.export')}</section>
 <section class="settings-section" id="security-events"><h2>${t('devices.events')}</h2><ol>${events.map(e=>`<li><strong>${t('security.'+e.type)}</strong> · ${esc(new Date(e.at).toLocaleString(getLanguage()))}<small>${e.method?t('devices.via.'+e.method):''} · ${esc([e.country,e.city].filter(Boolean).join(' '))} · ${esc(e.ip)} · ${esc(e.user_agent)}</small></li>`).join('')}</ol>${events.length&&events.length%100===0?button('events-more','devices.more'):''}</section>`;
}
// A code lives 5 minutes. While its panel stays open, an expired code is replaced on the spot, so pairing a
// slow device never means asking for a new code by hand. Outside the reauth window it asks to verify first.
let pairRenewing=false;
async function renewPair():Promise<void>{
 if(pairRenewing||!pairCode)return;pairRenewing=true;
 const create=async()=>{pairCode=await request('/v1/account/pair',{});};
 try{await create();}catch(error){if((error as Error).message==='reauth_required'){pairCode=null;reauthAction=create;message=t('auth.reauthRequired');}else message=t(errorKey((error as Error).message));}
 finally{pairRenewing=false;hooks.render();}
}
setInterval(()=>{const el=document.querySelector<HTMLElement>('#pair-countdown');if(!el)return;const left=Math.ceil((Number(el.dataset.expires)-Date.now())/1000);if(left<=0){void renewPair();return;}el.textContent=t('devices.expires',{seconds:left});},1000);

let backupSecret='',backupInfo:{r2:{at:string;size:number}|null;externalAt:string|null}|null=null;
export function clearDeviceSecrets():void {aiSecret='';backupSecret='';pairCode=null;}
