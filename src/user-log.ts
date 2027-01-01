import { writeBackup, attachmentHashes, exportFiles, type BackupInfo } from './backup';
import { AiNotes, NotesError } from './ai-notes';
import { SecurityStore, metadata, type SecurityNotice } from './auth/security';
import { AuthService } from './auth/service';
import { dueCandidates, notificationPayload, securityPayload, occurrenceKey, quietUntil, type DueTask, type QuietHours } from './notify';
import { validCalendarUrl } from './ical';
import { fetchCalendar, parseCalendar, validCalendarRange, type CalendarEvent } from './ical';
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './worker';
import type { AppendResult, NewTransaction, PullResult, StoredTransaction } from './protocol';
import { applyInPlace, compactProjects, compactTasks, frontier, query as queryTasks, replay } from './core/state';
import { createdAt, recordCreated, withCreated, type CreatedIndex } from './core/created';
import { movedDeviceNumber } from './core/origin';
import { acceptableHlc, nextHlc } from './core/hlc';
import { validatePayload } from './core/payload';
import { safeId } from './core/id';
import { canonical } from './core/canonical';
import { deleteOps, restoreOps } from './core/cascade';
import { placementRank, placeOps, withoutPlacedRank, type Placement } from './core/placement';
import { overview } from './core/overview';
import { tagKind } from './core/tags';
import { nextOccurrenceOps } from './core/repeat';
import { statusDateOps } from './core/task-detail';
import { dependencyCycle, dependents, taskDependencies, taskDependencyChecks } from './core/dependencies';
import { validDependsOn, MAX_DEPENDENCIES, type Dependency } from './core/dependency-shape';
const taipeiNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');
// Next-occurrence ops added by writeOps are not part of the caller's request when comparing retries.
const withoutGenerated=(ops:Op[],supplied:Op[]=[])=>ops.filter(op=>{const id='id' in op?op.id:op.taskId;return !id.includes('~')||supplied.some(s=>canonical(s)===canonical(op));});
import { perspectiveTasks, validRules, type Rules } from './core/perspective';
import { dailyReport } from './core/daily';
import { projectReport } from './core/project-report';
import { criticalPathReport } from './core/critical-path';
import { draftScheduleReport, scopeDraftSchedule, draftFingerprint, draftApplyOps, DRAFT_APPLY_LIMIT } from './core/draft-schedule';
import type { Entity, Op, State, TaskFilter } from './core/types';

const json = (value: unknown, status = 200) => Response.json(value, { status });
const WS_TICKET_TTL_MS = 60_000;
const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');
interface NotifyResult { at: string; status?: number; response?: string; error?: string }
interface NotifySettings { url: string; key: string; header: string; prefix: string; enabled: boolean; enabledAt: number; quiet: QuietHours; last: NotifyResult | null; batches: { tasks: DueTask[]; attempt: number; at: number }[] }
const defaultNotify = (): NotifySettings => ({url:'',key:'',header:'Authorization',prefix:'Bearer ',enabled:false,enabledAt:0,quiet:{enabled:true,start:'23:00',end:'07:00'},last:null,batches:[]});
interface TxRow { seq: number; id: string; device_id: string; request_id: string | null; hlc: string; parents: string; payload: string; received_at: string }
interface TokenRow { id: string; kind: 'device' | 'ai' | 'backup'; revoked_at: string | null }
class Rejection extends Error { constructor(readonly status: number, message: string) { super(message); } }
const validTx = (tx: unknown): tx is NewTransaction => {
  if (!tx || typeof tx !== 'object') return false;
  const t = tx as Record<string, unknown>;
  return safeId(t.id) &&
    typeof t.hlc === 'string' && t.hlc.length > 0 && t.hlc.length <= 200 &&
    Array.isArray(t.parents) && t.parents.length <= 500 && t.parents.every(safeId) &&
    (t.requestId === undefined || t.requestId === null || (typeof t.requestId === 'string' && t.requestId.length <= 200)) &&
    t.payload !== undefined;
};

/** A phone whose edits moved here from iCloud has no token of its own. */
const movedName = (state: State, id: string) => { const n = movedDeviceNumber(state, id); return n === null ? null : `iPhone${n ? ` ${n}` : ''} (iCloud)`; };

export class UserLog extends DurableObject<Env> {
  private state: State | null = null;
  private created: CreatedIndex = new Map();
  private calendarCache = new Map<string, { url: string; text: string; fetchedAt: number; retryAt?: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS notification_settings (id INTEGER PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL)');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS prefs (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS notification_occurrences (task_id TEXT NOT NULL, due_at TEXT NOT NULL, outcome TEXT NOT NULL, PRIMARY KEY(task_id, due_at))');
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS calendars (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, rank INTEGER NOT NULL,
      enabled INTEGER NOT NULL, url TEXT NOT NULL, created_at INTEGER NOT NULL
    )`);
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS transactions (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, device_id TEXT NOT NULL,
      request_id TEXT, hlc TEXT NOT NULL, parents TEXT NOT NULL, payload TEXT NOT NULL,
      received_at TEXT NOT NULL
    )`);
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS tokens (
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, kind TEXT NOT NULL,
      name TEXT NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT
    )`);
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS ws_tickets (
      ticket_hash TEXT PRIMARY KEY, token_id TEXT NOT NULL, expires_at INTEGER NOT NULL
    )`);
    new SecurityStore(this.ctx.storage.sql);
    new AuthService(this.ctx.storage.sql, env.WEB_PASSWORD, callback => this.ctx.storage.transactionSync(callback), undefined, {defaultUsername: env.DEFAULT_USERNAME, setupCode: env.SETUP_CODE});
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS login_attempts (
      id INTEGER PRIMARY KEY CHECK (id = 1), failures INTEGER NOT NULL, window_start INTEGER NOT NULL, locked_until INTEGER NOT NULL
    )`);
  }
  private backupRows(): StoredTransaction[] { return (this.ctx.storage.sql.exec('SELECT * FROM transactions ORDER BY seq ASC').toArray() as unknown as TxRow[]).map(row=>this.rowTx(row)); }
  private head(): number {
    return (this.ctx.storage.sql.exec('SELECT COALESCE(MAX(seq), 0) AS head FROM transactions').one() as { head: number }).head;
  }
  private rowTx(row: TxRow): StoredTransaction {
    return { seq: row.seq, id: row.id, deviceId: row.device_id, requestId: row.request_id, hlc: row.hlc, parents: JSON.parse(row.parents), payload: JSON.parse(row.payload), receivedAt: row.received_at };
  }
  private getState(): State {
    if (!this.state) {
      const log = (this.ctx.storage.sql.exec('SELECT * FROM transactions ORDER BY seq ASC').toArray() as unknown as TxRow[]).map(row => this.rowTx(row));
      this.created = new Map();
      for (const tx of log) recordCreated(this.created, tx);
      this.state = replay(log);
    }
    return this.state;
  }
  private notify(head: number, lastTxId: string): void {
    const notice = JSON.stringify({ type: 'head', head, lastTxId });
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(notice); } catch { try { ws.close(1011, 'Send failed'); } catch { /* already closed */ } }
    }
  }
  // A revoked or expired device must lose its open WebSocket at once, not on its next pull.
  private closeRevokedSockets(): void {
    const sockets = this.ctx.getWebSockets();
    if (!sockets.length) return;
    const revoked = new Set(this.ctx.storage.sql.exec('SELECT id FROM tokens WHERE revoked_at IS NOT NULL').toArray().map(row => String(row.id)));
    for (const ws of sockets) {
      const tokenId = this.ctx.getTags(ws)[0];
      if (tokenId && revoked.has(tokenId)) { try { ws.close(4401, 'Revoked'); } catch { /* already closed */ } }
    }
  }
  async fetch(request: Request): Promise<Response> {
    const response = await this.handle(request);
    this.closeRevokedSockets();
    return response;
  }
  private async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/internal/pitr/bookmark' && request.method === 'GET') {
      const at=url.searchParams.get('at')??'';
      if(!/^\d{4}-\d{2}-\d{2}T/.test(at)||!Number.isFinite(Date.parse(at))||Date.parse(at)>Date.now()||Date.parse(at)<Date.now()-30*86400000)return json({error:'Invalid timestamp'},400);
      try{return json({at,bookmark:await this.ctx.storage.getBookmarkForTime(new Date(at))});}
      catch{return json({error:'PITR unavailable; validate after deployment'},501);}
    }
    if (url.pathname === '/internal/backup/run' && request.method === 'POST') return this.ctx.blockConcurrencyWhile(async()=>{
      const {userId}=await request.json() as {userId:string};
      if(!/^[A-Za-z0-9_-]{1,64}$/.test(userId))return json({error:'Invalid userId'},400);
      try {
        const previous=await this.ctx.storage.get<BackupInfo>('backup-info');
        const result=await writeBackup(this.env.ATTACHMENTS,userId,this.backupRows(),previous?.seq??0,new Date(),new AiNotes(this.ctx.storage.sql).markdown());
        await this.ctx.storage.put('backup-info',result);return json(result);
      }catch{
        await new SecurityStore(this.ctx.storage.sql,text=>this.securityNotice(text)).record('backup_failed','cron','',{ip:'unknown',country:'',ua:''});
        return json({error:'Backup failed'},500);
      }
    });
    if(url.pathname === '/internal/backup/status' && request.method==='GET') {
      const external=this.ctx.storage.sql.exec("SELECT MAX(last_used_at) AS at FROM tokens WHERE kind='backup'").one().at;
      return json({r2:await this.ctx.storage.get<BackupInfo>('backup-info')??null,externalAt:external??null});
    }
    if(url.pathname === '/internal/backup/export' && request.method==='GET')return json({files:exportFiles(this.backupRows(),new AiNotes(this.ctx.storage.sql).markdown())});
    if(url.pathname === '/internal/backup/attachments' && request.method==='GET') {
      const after=url.searchParams.get('after')??'',raw=url.searchParams.get('limit')??'100';
      if((after&&!/^[a-f0-9]{64}$/.test(after))||!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>500)return json({error:'Invalid cursor or limit'},400);
      const hashes=attachmentHashes(this.backupRows()).filter(sha=>sha>after),selected=hashes.slice(0,Number(raw)),attachments=[];
      for(const sha256 of selected){const object=await this.env.ATTACHMENTS.head(`${request.headers.get('X-Backup-User')}/${sha256}`);attachments.push({sha256,size:object?.size??null});}
      return json({attachments,hasMore:hashes.length>selected.length,cursor:selected.at(-1)??after});
    }
    if (url.pathname.startsWith('/internal/security/')) return this.ctx.blockConcurrencyWhile(() => new AuthService(this.ctx.storage.sql, request.headers.has('X-Auth-Legacy') ? new TextDecoder().decode(Uint8Array.from(atob(request.headers.get('X-Auth-Legacy')!), c => c.charCodeAt(0))) : this.env.WEB_PASSWORD, callback => this.ctx.storage.transactionSync(callback), text => this.securityNotice(text), {defaultUsername: this.env.DEFAULT_USERNAME, setupCode: this.env.SETUP_CODE}).handle(request));
    if (url.pathname === '/internal/onboarding') return this.onboardingRequest(request);
    if (url.pathname === '/internal/ai-notes') return this.aiNotesRequest(request);
    // Only the '__users' object answers these: the list of userIds /admin/tokens has created (see registered() in worker.ts).
    if (url.pathname === '/internal/registry/add' || url.pathname === '/internal/registry/has') {
      const { userId } = await request.json() as { userId?: unknown };
      if (typeof userId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(userId)) return Response.json({ error: 'Invalid userId' }, { status: 400 });
      if (url.pathname === '/internal/registry/add') this.ctx.storage.sql.exec("INSERT INTO prefs (key, value) VALUES (?, '1') ON CONFLICT(key) DO NOTHING", `user:${userId}`);
      return Response.json({ known: this.ctx.storage.sql.exec('SELECT 1 FROM prefs WHERE key = ?', `user:${userId}`).toArray().length > 0 });
    }
    if (url.pathname === '/internal/notifications' || url.pathname === '/internal/notifications/test') return this.ctx.blockConcurrencyWhile(() => this.notificationRequest(request, url));
    if (url.pathname === '/internal/calendars' || url.pathname.startsWith('/internal/calendars/') || url.pathname === '/internal/calendar-events') return this.calendarRequest(request, url);
    if (url.pathname === '/internal/devices' && request.method === 'GET') {
      return json(this.ctx.storage.sql.exec('SELECT id, name, kind, revoked_at FROM tokens ORDER BY created_at, id').toArray().map(row => ({ id: row.id, name: row.name, kind: row.kind, revoked: row.revoked_at !== null })));
    }
    if (url.pathname === '/internal/auth' && request.method === 'POST') {
      const { token } = await request.json() as { token: string };
      const row = await new SecurityStore(this.ctx.storage.sql, text => this.securityNotice(text)).authenticate(await hash(token),metadata(request));
      return row ? json({ ...row, resetRequired: Boolean(this.ctx.storage.sql.exec('SELECT reset_required FROM auth_sessions WHERE token_id=?', row.id).toArray()[0]?.reset_required) }) : json({ error: 'Unauthorized' }, 401);
    }
    if (url.pathname === '/internal/admin/create' && request.method === 'POST') {
      const { token, kind, name, scope='full' } = await request.json() as { token: string; kind: 'device' | 'ai' | 'backup'; name: string;scope:string };
      const id = crypto.randomUUID();
      this.ctx.storage.sql.exec('INSERT INTO tokens (id, token_hash, kind, name, created_at) VALUES (?, ?, ?, ?, ?)', id, await hash(token), kind, name, new Date().toISOString());
      const security=new SecurityStore(this.ctx.storage.sql,text=>this.securityNotice(text));
      security.stamp(id,'admin',metadata(request));
      this.ctx.storage.sql.exec('UPDATE tokens SET scope=? WHERE id=?',scope,id);
      await security.record('admin_token_created','admin',id,metadata(request));
      return json({ id, kind, name }, 201);
    }
    const revoke = /^\/internal\/admin\/revoke\/([A-Za-z0-9-]+)$/.exec(url.pathname);
    if (revoke && request.method === 'POST') {
      const row = this.ctx.storage.sql.exec('SELECT id,kind,revoked_at FROM tokens WHERE id = ?', revoke[1]).toArray()[0];
      if (!row) return json({ error: 'Not found' }, 404);
      this.ctx.storage.sql.exec('UPDATE tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?', new Date().toISOString(), revoke[1]);
      if(!row.revoked_at)await new SecurityStore(this.ctx.storage.sql,text=>this.securityNotice(text)).record(row.kind==='ai'?'ai_revoked':'token_revoked','admin',String(row.id),metadata(request));
      return json({ revoked: true });
    }
    if (url.pathname === '/internal/tx' && request.method === 'POST') return this.append(request);
    if (url.pathname === '/internal/tx' && request.method === 'GET') return this.pull(url);
    if (url.pathname === '/internal/query' && request.method === 'POST') return this.query(request);
    if (url.pathname === '/internal/write-ops' && request.method === 'POST') return this.writeOps(request);
    if (url.pathname === '/internal/ws-ticket' && request.method === 'POST') {
      const { ticket, tokenId } = await request.json() as { ticket: string; tokenId: string };
      const expiresAt = Date.now() + WS_TICKET_TTL_MS;
      this.ctx.storage.sql.exec('DELETE FROM ws_tickets WHERE expires_at < ?', Date.now());
      this.ctx.storage.sql.exec('INSERT INTO ws_tickets (ticket_hash, token_id, expires_at) VALUES (?, ?, ?)', await hash(ticket), tokenId, expiresAt);
      return json({ ticket, expiresAt: new Date(expiresAt).toISOString() }, 201);
    }
    if (url.pathname === '/internal/ws' && request.method === 'GET') {
      // Single use: the ticket is deleted on first presentation, and its token must still be live.
      const ticketHash = await hash(url.searchParams.get('ticket') ?? '');
      const row = this.ctx.storage.sql.exec('SELECT t.expires_at, t.token_id, k.revoked_at,k.token_hash FROM ws_tickets t JOIN tokens k ON k.id = t.token_id WHERE t.ticket_hash = ?', ticketHash).toArray()[0] as { expires_at: number; revoked_at: string | null;token_hash:string } | undefined;
      this.ctx.storage.sql.exec('DELETE FROM ws_tickets WHERE ticket_hash = ?', ticketHash);
      if (!row || row.revoked_at || row.expires_at < Date.now()) return json({ error: 'Unauthorized' }, 401);
      if(!await new SecurityStore(this.ctx.storage.sql,text=>this.securityNotice(text)).authenticate(row.token_hash,metadata(request)))return json({error:'Unauthorized'},401);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [String((row as { token_id?: unknown }).token_id ?? '')]);
      return new Response(null, { status: 101, webSocket: client });
    }
    return json({ error: 'Not found' }, 404);
  }
  // Notes for AI clients. X-Token-Kind comes from the Worker: an AI reads both parts but writes only its own.
  private async aiNotesRequest(request: Request): Promise<Response> {
    const respond = (value: unknown, status = 200) => Response.json(value, {status, headers:{'Cache-Control':'no-store'}});
    const ai = request.headers.get('X-Token-Kind') !== 'device', tokenId = request.headers.get('X-Token-Id') ?? '';
    const notes = new AiNotes(this.ctx.storage.sql), show = () => respond(ai ? notes.forAi() : notes.forWeb());
    if (request.method === 'GET') return show();
    if (request.method !== 'PUT' && (request.method !== 'DELETE' || ai)) return respond({error:'Not found'},404);
    let input: Record<string, unknown> | null;
    try { input = await request.json() as Record<string, unknown> | null; } catch { return respond({error:'Invalid JSON'},400); }
    const section = input?.section;
    try {
      if (request.method === 'DELETE') notes.forget(input?.version);
      else if (section !== 'notes' && (section !== 'rules' || ai)) return respond({error:'invalid',message:'Unknown section'},400);
      else this.ctx.storage.transactionSync(() => notes.save(section, input?.content, input?.baseVersion, input?.summary, tokenId));
    } catch (error) {
      if (error instanceof NotesError) return respond({error:error.code,message:error.message},error.status);
      throw error;
    }
    return show();
  }
  // Whether this account has finished or skipped the first-run guide, shared by the web and the iPhone.
  private async onboardingRequest(request: Request): Promise<Response> {
    const respond = (value: unknown, status = 200) => Response.json(value, {status, headers:{'Cache-Control':'no-store'}});
    const read = () => this.ctx.storage.sql.exec("SELECT value FROM prefs WHERE key = 'onboardingSeen'").toArray()[0]?.value === 'true';
    if (request.method === 'GET') return respond({seen: read()});
    if (request.method !== 'PUT') return respond({error:'Not found'},404);
    let input: unknown;
    try { input = await request.json(); } catch { return respond({error:'Invalid JSON'},400); }
    const seen = (input as {seen?: unknown} | null)?.seen;
    if (typeof seen !== 'boolean') return respond({error:'seen must be a boolean'},400);
    this.ctx.storage.sql.exec("INSERT INTO prefs (key, value) VALUES ('onboardingSeen', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(seen));
    return respond({seen});
  }
  private securityNotice(text:SecurityNotice):void {
    const settings=this.notificationSettings();
    if(settings.url&&settings.key)this.ctx.waitUntil(this.sendNotification(settings,null,text).then(()=>{}).catch(()=>{}));
  }
  private notificationSettings(): NotifySettings {
    const row = this.ctx.storage.sql.exec('SELECT data FROM notification_settings WHERE id = 1').toArray()[0];
    return row ? JSON.parse(row.data as string) : defaultNotify();
  }
  private saveNotifications(settings: NotifySettings) {
    this.ctx.storage.sql.exec('INSERT INTO notification_settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data', JSON.stringify(settings));
  }
  private notificationCandidates(settings: NotifySettings) {
    const excluded = new Set(this.ctx.storage.sql.exec('SELECT task_id, due_at FROM notification_occurrences').toArray().map(row => occurrenceKey(String(row.task_id), String(row.due_at))));
    for (const task of settings.batches.flatMap(batch=>batch.tasks)) excluded.add(occurrenceKey(task.id, task.dueAt));
    return dueCandidates(this.getState(), settings.enabledAt, settings.quiet, excluded, this.env.PUBLIC_APP_URL);
  }
  private async scheduleNotifications() {
    const settings = this.notificationSettings();
    if (!settings.enabled || !settings.url || !settings.key) { await this.ctx.storage.deleteAlarm(); return; }
    const times = this.notificationCandidates(settings).map(c => c.at);
    for (const batch of settings.batches) times.push(quietUntil(batch.at, settings.quiet));
    if (times.length) await this.ctx.storage.setAlarm(quietUntil(Math.max(Date.now() + 1, Math.min(...times)), settings.quiet));
    else await this.ctx.storage.deleteAlarm();
  }
  private async notificationRequest(request: Request, url: URL): Promise<Response> {
    const respond = (value: unknown, status = 200) => Response.json(value, {status, headers:{'Cache-Control':'no-store'}});
    let settings = this.notificationSettings();
    if (url.pathname.endsWith('/test')) {
      if (request.method !== 'POST') return respond({error:'Not found'},404);
      if (!settings.url || !settings.key) return respond({error:'Webhook is not configured'},400);
      settings.last = await this.sendNotification(settings, null);
      this.saveNotifications(settings); await this.scheduleNotifications(); return respond(settings.last);
    }
    if (request.method === 'GET') { const {url: _url, key: _key, batches: _batches, enabledAt: _at, ...publicSettings} = settings; return respond({...publicSettings, configured:!!settings.url && !!settings.key}); }
    if (request.method === 'DELETE') { settings = defaultNotify(); this.saveNotifications(settings); await this.scheduleNotifications(); return respond({ok:true}); }
    if (request.method !== 'PUT') return respond({error:'Not found'},404);
    let input: Record<string, unknown>;
    try { input = await request.json() as Record<string, unknown>; } catch { return respond({error:'Invalid JSON'},400); }
    const allowLocal = this.env.ALLOW_HTTP_NOTIFY === '1';
    if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).some(k => !['url','key','header','prefix','enabled','quiet'].includes(k)) ||
      ('url' in input && !validCalendarUrl(input.url,allowLocal)) ||
      ('key' in input && (typeof input.key !== 'string' || !input.key || input.key.length > 4096 || /[\r\n\x00-\x1f\x7f-\uffff]/.test(input.key))) ||
      ('header' in input && (typeof input.header !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/.test(input.header) || /^(content-type|x-gtd-signature|host|content-length|connection|transfer-encoding|cookie|set-cookie|proxy-.*|sec-.*)$/i.test(input.header))) ||
      ('prefix' in input && (typeof input.prefix !== 'string' || input.prefix.length > 200 || /[\x00-\x1f\x7f-\uffff]/.test(input.prefix))) ||
      ('enabled' in input && typeof input.enabled !== 'boolean')) return respond({error:'Invalid notification settings'},400);
    if ('quiet' in input) {
      const q = input.quiet as QuietHours;
      if (!q || typeof q !== 'object' || Object.keys(q).some(k=>!['enabled','start','end'].includes(k)) || typeof q.enabled !== 'boolean' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(q.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(q.end)) return respond({error:'Invalid quiet hours'},400);
    }
    const wasEnabled = settings.enabled;
    settings = {...settings, ...input} as NotifySettings;
    if (settings.enabled && (!settings.url || !settings.key)) return respond({error:'Webhook is not configured'},400);
    if (!wasEnabled && settings.enabled) settings.enabledAt = Date.now();
    // A new endpoint/key or disabling invalidates the pending delivery; eligible tasks are reconsidered.
    if (!settings.enabled || 'url' in input || 'key' in input) settings.batches = [];
    this.saveNotifications(settings); await this.scheduleNotifications(); return respond({ok:true});
  }
  private async sendNotification(settings: NotifySettings, tasks: DueTask[] | null, securityText?:SecurityNotice): Promise<NotifyResult> {
    const at = new Date().toISOString(), controller = new AbortController(), timer = setTimeout(()=>controller.abort(),10000);
    // Never retain a response that echoes either credential or its encoded form.
    const redact = (text: string) => { for (const secret of [settings.url,settings.key,encodeURIComponent(settings.url),encodeURIComponent(settings.key)]) if(secret) text=text.split(secret).join('[redacted]'); return text.slice(0,200); };
    try {
      const body = JSON.stringify(securityText?securityPayload(securityText,Date.now()):notificationPayload(tasks,Date.now())), bytes = new TextEncoder();
      const key = await crypto.subtle.importKey('raw', bytes.encode(settings.key), {name:'HMAC',hash:'SHA-256'},false,['sign']);
      const signature = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes.encode(body))),b=>b.toString(16).padStart(2,'0')).join('');
      const response = await fetch(settings.url,{method:'POST',redirect:'manual',signal:controller.signal,headers:{'Content-Type':'application/json',[settings.header]:settings.prefix+settings.key,'X-GTD-Signature':'sha256='+signature},body});
      // Read at most 8 KiB; the timeout also covers a stalled response body.
      const reader = response.body?.getReader(); let text='', size=0;
      if(reader)try { const decoder=new TextDecoder(); while(size<8192){const next=await reader.read();if(next.done)break;const chunk=next.value.subarray(0,8192-size);size+=chunk.length;text+=decoder.decode(chunk,{stream:true});} } finally { void reader.cancel().catch(()=>{}); }
      return {at,status:response.status,response:redact(text),...(!response.ok?{error:'HTTP '+response.status}:{})};
    } catch { return {at,error:controller.signal.aborted?'Timeout (10s)':'Webhook request failed'}; }
    finally { clearTimeout(timer); }
  }
  async alarm() {
    await this.ctx.blockConcurrencyWhile(async () => {
      const settings = this.notificationSettings(), now=Date.now();
      if (!settings.enabled || !settings.url || !settings.key) { await this.ctx.storage.deleteAlarm(); return; }
      if (quietUntil(now,settings.quiet)>now) { await this.scheduleNotifications(); return; }
      const eligible = dueCandidates(this.getState(),settings.enabledAt,settings.quiet,new Set(),this.env.PUBLIC_APP_URL);
      for (const batch of settings.batches) batch.tasks=batch.tasks.filter(t=>eligible.some(c=>c.task.id===t.id&&c.task.dueAt===t.dueAt));
      settings.batches=settings.batches.filter(b=>b.tasks.length);
      const fresh=this.notificationCandidates(settings).filter(c=>c.at<=now).map(c=>c.task);
      if(fresh.length)settings.batches.push({tasks:fresh,attempt:0,at:now});
      const ready=settings.batches.filter(b=>quietUntil(b.at,settings.quiet)<=now);
      if(ready.length){
        // Persist before network I/O; a process failure can retry the outstanding batches.
        this.saveNotifications(settings);await this.ctx.storage.setAlarm(now+60000);
        settings.last=await this.sendNotification(settings,ready.flatMap(b=>b.tasks));
        for(const batch of ready){
          if(!settings.last.error||batch.attempt>=3){
            for(const task of batch.tasks)this.ctx.storage.sql.exec('INSERT OR IGNORE INTO notification_occurrences (task_id,due_at,outcome) VALUES (?,?,?)',task.id,task.dueAt,settings.last.error?'abandoned':'sent');
            settings.batches=settings.batches.filter(b=>b!==batch);
          }else{
            const defaults=[60000,300000,900000], retries=this.env.ALLOW_HTTP_NOTIFY==='1'&&this.env.NOTIFY_RETRY_MS?this.env.NOTIFY_RETRY_MS.split(',').map(Number):defaults;
            batch.at=Date.now()+(retries[batch.attempt]>0?retries[batch.attempt]:defaults[batch.attempt]);batch.attempt++;
          }
        }
      }
      this.saveNotifications(settings); await this.scheduleNotifications();
    });
  }
  private async calendarRequest(request: Request, url: URL): Promise<Response> {
    const response = (value: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
    const allowLocal = this.env.ALLOW_HTTP_CALENDAR === '1';
    if (url.pathname === '/internal/calendar-events' && request.method === 'GET') {
      const from = url.searchParams.get('from') ?? '', to = url.searchParams.get('to') ?? '';
      if (!validCalendarRange(from, to)) return response({ error: 'Invalid range (maximum 62 days)' }, 400);
      const rows = this.ctx.storage.sql.exec('SELECT id, url FROM calendars WHERE enabled = 1 ORDER BY rank, created_at, id').toArray() as { id: string; url: string }[];
      const events: CalendarEvent[] = [], stale: string[] = [], errors: string[] = [];
      let parseMs = 0;
      const parseFeed = (text: string, id: string) => { const start = performance.now(); try { return parseCalendar(text, id, from, to); } finally { parseMs += performance.now() - start; } };
      await Promise.all(rows.map(async row => {
        let cached = this.calendarCache.get(row.id);
        if (cached?.url !== row.url) cached = undefined;
        try {
          if (cached?.retryAt && cached.retryAt > Date.now()) throw new Error('Retry later');
          if (!cached || Date.now() - cached.fetchedAt >= 900000) {
            const text = await fetchCalendar(row.url, allowLocal);
            // Validate before replacing the last known good feed.
            const parsed = parseFeed(text, row.id);
            // A delete or URL replacement can interleave with the network request.
            if (this.ctx.storage.sql.exec('SELECT url FROM calendars WHERE id = ? AND enabled = 1', row.id).toArray()[0]?.url !== row.url) return;
            this.calendarCache.set(row.id, { url: row.url, text, fetchedAt: Date.now() });
            events.push(...parsed); return;
          }
          events.push(...parseFeed(cached.text, row.id));
        } catch {
          errors.push(row.id);
          if (cached) {
            cached.retryAt = Date.now() + 60000;
            try { events.push(...parseFeed(cached.text, row.id)); stale.push(row.id); } catch { /* no usable old feed */ }
          }
        }
      }));
      const ranks = new Map(rows.map((row, index) => [row.id, index]));
      events.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start) || ranks.get(a.calendarId)! - ranks.get(b.calendarId)!);
      return response(events, 200, { 'Server-Timing': `calendarParse;dur=${parseMs.toFixed(3)}`, 'X-Calendar-Stale': stale.join(','), 'X-Calendar-Errors': errors.join(',') });
    }
    const match = /^\/internal\/calendars\/([A-Za-z0-9-]+)$/.exec(url.pathname), id = match?.[1];
    if (url.pathname === '/internal/calendars' && request.method === 'GET') {
      return response(this.ctx.storage.sql.exec('SELECT id, name, color, rank, enabled FROM calendars ORDER BY rank, created_at, id').toArray().map(row => ({ ...row, enabled: !!row.enabled })));
    }
    if (id && request.method === 'DELETE') {
      this.ctx.storage.sql.exec('DELETE FROM calendars WHERE id = ?', id); this.calendarCache.delete(id);
      return response({ ok: true });
    }
    if ((id && request.method === 'PATCH') || (!id && url.pathname === '/internal/calendars' && request.method === 'POST')) {
      let input: Record<string, unknown>;
      try { input = await request.json() as Record<string, unknown>; } catch { return response({ error: 'Invalid JSON' }, 400); }
      if (!input || Array.isArray(input) || typeof input !== 'object') return response({ error: 'Invalid calendar' }, 400);
      const create = !id;
      if (Object.keys(input).some(key => !['name', 'url', 'color', 'rank', 'enabled'].includes(key)) ||
        ((create || 'name' in input) && (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100)) ||
        ((create || 'url' in input) && !validCalendarUrl(input.url, allowLocal)) ||
        ((create || 'color' in input) && (typeof input.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(input.color))) ||
        ('rank' in input && (!Number.isSafeInteger(input.rank) || Math.abs(Number(input.rank)) > 1000000000)) ||
        ('enabled' in input && typeof input.enabled !== 'boolean')) return response({ error: 'Invalid calendar' }, 400);
      if (id) {
        if (!this.ctx.storage.sql.exec('SELECT id FROM calendars WHERE id = ?', id).toArray().length) return response({ error: 'Not found' }, 404);
        for (const key of ['name', 'url', 'color', 'rank', 'enabled']) if (key in input) this.ctx.storage.sql.exec(`UPDATE calendars SET ${key} = ? WHERE id = ?`, key === 'enabled' ? Number(input[key]) : input[key] as string | number, id);
        if ('url' in input) this.calendarCache.delete(id);
      } else {
        const rank = Number(this.ctx.storage.sql.exec('SELECT COALESCE(MAX(rank), -1) + 1 AS rank FROM calendars').one().rank);
        if (this.ctx.storage.sql.exec('SELECT COUNT(*) AS n FROM calendars').one().n as number >= 32) return response({ error: 'Calendar limit' }, 400);
        this.ctx.storage.sql.exec('INSERT INTO calendars (id, name, color, rank, enabled, url, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)', crypto.randomUUID(), (input.name as string).trim(), input.color as string, rank, input.url as string, Date.now());
      }
      return response({ ok: true }, create ? 201 : 200);
    }
    return response({ error: 'Not found' }, 404);
  }
  private async append(request: Request): Promise<Response> {
    let input: unknown;
    try { input = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    const transactions = (input as { transactions?: unknown })?.transactions;
    if (!Array.isArray(transactions) || transactions.length < 1 || transactions.length > 500 || !transactions.every(tx => validTx(tx) && validatePayload(tx.payload))) return json({ error: 'Invalid transactions or payload (1–500 required)' }, 400);
    const deviceId = request.headers.get('X-Token-Id');
    if (!deviceId) return json({ error: 'Unauthorized' }, 401);
    let outcome: AppendResult;
    let lastInserted: string | null = null;
    const nowMs = Date.now();
    try {
      outcome = this.ctx.storage.transactionSync(() => {
        const results: AppendResult['results'] = [];
        const prior = new Set<string>();
        for (const tx of transactions as NewTransaction[]) {
          const parents = canonical(tx.parents);
          const payload = canonical(tx.payload);
          const requestId = tx.requestId ?? null;
          const old = this.ctx.storage.sql.exec('SELECT * FROM transactions WHERE id = ?', tx.id).toArray()[0] as unknown as TxRow | undefined;
          if (old) {
            if (old.device_id !== deviceId || old.request_id !== requestId || old.hlc !== tx.hlc || old.parents !== parents || old.payload !== payload) throw new Rejection(409, `Transaction ID conflict: ${tx.id}`);
            results.push({ id: tx.id, status: 'duplicate', seq: old.seq });
          } else {
            if (!acceptableHlc(tx.hlc, nowMs)) throw new Rejection(400, 'Invalid HLC or more than 5 minutes in the future');
            for (const parent of tx.parents) {
              if (parent === tx.id) throw new Rejection(400, `Unknown parent: ${parent}`);
              if (!prior.has(parent) && !this.ctx.storage.sql.exec('SELECT id FROM transactions WHERE id = ?', parent).toArray()[0]) throw new Rejection(400, `Unknown parent: ${parent}`);
            }
            this.ctx.storage.sql.exec('INSERT INTO transactions (id, device_id, request_id, hlc, parents, payload, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)', tx.id, deviceId, requestId, tx.hlc, parents, payload, new Date().toISOString());
            const row = this.ctx.storage.sql.exec('SELECT seq FROM transactions WHERE id = ?', tx.id).one() as { seq: number };
            results.push({ id: tx.id, status: 'inserted', seq: row.seq });
            lastInserted = tx.id;
          }
          prior.add(tx.id);
        }
        return { results, head: this.head() };
      });
    } catch (error) {
      if (error instanceof Rejection) return json({ error: error.message }, error.status);
      throw error;
    }
    if (lastInserted) {
      if (this.state) for (const result of outcome.results.filter(r => r.status === 'inserted')) {
        const row = this.ctx.storage.sql.exec('SELECT * FROM transactions WHERE id = ?', result.id).one() as unknown as TxRow;
        const tx = this.rowTx(row);
        applyInPlace(this.state, tx); recordCreated(this.created, tx);
      }
      this.notify(outcome.head, lastInserted);
    }
    await this.scheduleNotifications();
    return json(outcome);
  }
  private async writeOps(request: Request): Promise<Response> {
    const { ops: suppliedOps, cascade, placement, draftApply, dependsOnEdit, tokenId, requestId, txId } = await request.json() as { ops?: Op[]; cascade?: {op:'delete'|'restore';entity:Entity;id:string}; placement?:Placement; draftApply?:{kind:'project'|'folder';id:string;fingerprint:string}; dependsOnEdit?:{taskId:string;add:Dependency[];remove:string[]}; tokenId: string; requestId: string; txId: string };
    const create=placement&&suppliedOps?.find((op):op is Extract<Op,{op:'create'}>=>op.op==='create'&&op.entity===placement.entity&&op.id===placement.id);
    const move=placement?.entity==='task'&&suppliedOps?.find((op):op is Extract<Op,{op:'set'}>=>op.op==='set'&&op.entity==='task'&&op.id===placement.id&&op.field==='location');
    const validPlacement=!placement||(!cascade&&(placement.at===undefined||placement.at==='start'&&!!create)&&((create&&(placement.entity==='task'||!(placement.before||placement.after))&&
      (placement.entity==='task'?canonical(create.fields.location)===canonical(placement.container):
        (create.fields[placement.entity==='project'?'folderId':'parentId']??null)===placement.container))||
      (move&&canonical(move.value)===canonical(placement.container))));
    // Add or remove single dependency links: merged here against the latest value, so concurrent edits do not overwrite each other.
    const validDepEdit=!dependsOnEdit||(!cascade&&!draftApply&&safeId(dependsOnEdit.taskId)&&validDependsOn(dependsOnEdit.add)&&Array.isArray(dependsOnEdit.remove)&&dependsOnEdit.remove.length<=MAX_DEPENDENCIES&&dependsOnEdit.remove.every(id=>typeof id==='string')&&
      (dependsOnEdit.add.length>0||dependsOnEdit.remove.length>0)&&!(suppliedOps??[]).some(op=>op.op==='set'&&op.entity==='task'&&op.id===dependsOnEdit.taskId&&op.field==='dependsOn'));
    if (!tokenId || !txId || !requestId || !validPlacement || !validDepEdit || (draftApply ? cascade || placement || !['project','folder'].includes(draftApply.kind) || !safeId(draftApply.id) || typeof draftApply.fingerprint !== 'string' : cascade ? !['delete','restore'].includes(cascade.op) || !['task','project','folder','tag'].includes(cascade.entity) || !safeId(cascade.id) : !(dependsOnEdit && Array.isArray(suppliedOps) && suppliedOps.length === 0) && !validatePayload({ v: 1, ops: suppliedOps }))) return json({ error: 'Invalid write' }, 400);
    let stored: StoredTransaction;
    let inserted = false;
    try {
      stored = this.ctx.storage.transactionSync(() => {
        const old = this.ctx.storage.sql.exec('SELECT * FROM transactions WHERE id = ?', txId).toArray()[0] as unknown as TxRow | undefined;
        if (old) {
          const existing = JSON.parse(old.payload) as {ops:Op[]};
          if (draftApply && old.device_id === tokenId) return this.rowTx(old);
          if (dependsOnEdit && old.device_id === tokenId) {
            // A retry of a dependency edit: the stored merge must contain the added links and none of the removed ones.
            const isEdit=(op:Op)=>op.op==='set'&&op.entity==='task'&&op.id===dependsOnEdit.taskId&&op.field==='dependsOn';
            const merged=existing.ops.find(isEdit);
            const links=merged&&merged.op==='set'&&Array.isArray(merged.value)?merged.value as Dependency[]:null;
            const rest=existing.ops.filter(op=>!isEdit(op));
            if(links&&dependsOnEdit.add.every(a=>links.some(l=>canonical(l)===canonical(a)))&&!links.some(l=>dependsOnEdit.remove.includes(l.taskId)&&!dependsOnEdit.add.some(a=>a.taskId===l.taskId))&&
              canonical({v:1,ops:withoutGenerated(rest,suppliedOps)})===canonical({v:1,ops:suppliedOps}))return this.rowTx(old);
            throw new Rejection(409, 'Transaction ID conflict');
          }
          if (old.device_id !== tokenId || (cascade ? !existing.ops.some(op => op.op === cascade.op && 'entity' in op && op.entity === cascade.entity && op.id === cascade.id) : canonical({v:1,ops:placement?withoutPlacedRank(withoutGenerated(existing.ops,suppliedOps),placement):withoutGenerated(existing.ops,suppliedOps)}) !== canonical({ v: 1, ops: suppliedOps }))) throw new Rejection(409, 'Transaction ID conflict');
          return this.rowTx(old);
        }
        const state = this.getState();
        // AI clients sometimes pass a tag name instead of its id; reject instead of storing a dangling tag.
        const createdTags = new Set((suppliedOps ?? []).flatMap(op => op.op === 'create' && op.entity === 'tag' ? [op.id] : []));
        if (!cascade && !draftApply) for (const op of suppliedOps!) {
          if (op.op !== 'tagAdd') continue;
          const tag = state.entities.tag[op.tagId];
          if ((!tag || tag.deleted) && !createdTags.has(op.tagId)) throw new Rejection(400, `Unknown tag id: ${op.tagId}; call list_tags for ids`);
        }
        // Apply a draft schedule: recomputed here, in the same transaction, and only when it still matches the preview.
        let draftOps: Op[] | null = null;
        if (draftApply) {
          const target = state.entities[draftApply.kind][draftApply.id];
          if (!target || target.deleted) throw new Rejection(400, `${draftApply.kind} not found`);
          const drafts = scopeDraftSchedule(state, taipeiNow(), {kind: draftApply.kind, id: draftApply.id});
          if (!drafts.size) throw new Rejection(400, 'Nothing to apply: no drafted actions');
          if (drafts.size > DRAFT_APPLY_LIMIT) throw new Rejection(400, `More than ${DRAFT_APPLY_LIMIT} drafts; apply one project at a time`);
          if (draftFingerprint(drafts) !== draftApply.fingerprint) throw new Rejection(409, 'The draft changed since the preview; call draft_schedule again and apply its fingerprint');
          draftOps = draftApplyOps(drafts);
        }
        let ops = draftOps ?? (cascade ? (cascade.op === 'delete' ? deleteOps(state,cascade.entity,cascade.id) : restoreOps(state,cascade.entity,cascade.id)) : suppliedOps!);
        if(dependsOnEdit){
          const task=state.entities.task[dependsOnEdit.taskId];
          if(!task||task.deleted)throw new Rejection(400,`Task not found: ${dependsOnEdit.taskId}`);
          const replaced=new Set([...dependsOnEdit.remove,...dependsOnEdit.add.map(d=>d.taskId)]);
          const value=[...taskDependencies(task).filter(d=>!replaced.has(d.taskId)),...dependsOnEdit.add];
          if(value.length>MAX_DEPENDENCIES)throw new Rejection(400,`At most ${MAX_DEPENDENCIES} predecessors per task`);
          ops=[...ops,{op:'set',entity:'task',id:dependsOnEdit.taskId,field:'dependsOn',value}];
        }
        if(placement){
          try{ops=placeOps(ops,placement,placementRank(state,placement));}
          catch(error){throw new Rejection(400,error instanceof Error?error.message:'Invalid placement');}
        }
        // Completing or dropping a repeating task or project creates its next occurrence in the same transaction (same rule as the web).
        if(!cascade&&!draftApply){const now=taipeiNow();ops=statusDateOps(state,ops,now);for(const op of [...ops])if(op.op==='set'&&(op.entity==='task'||op.entity==='project')&&op.field==='status'&&(op.value==='completed'||op.value==='dropped')){
          const doneAt=ops.find((o):o is Extract<Op,{op:'set'}>=>o.op==='set'&&o.entity===op.entity&&o.id===op.id&&(o.field==='completedAt'||o.field==='droppedAt'))?.value;
          ops=[...ops,...nextOccurrenceOps(state,op.id,typeof doneAt==='string'?doneAt:now,now,op.entity)];
        }}
        if (!validatePayload({v:1,ops})) throw new Rejection(400, 'No items to change or too many items');
        // Validate structural moves against the same state used to allocate this write.
        const probe = structuredClone(state);
        const probeTx: StoredTransaction = { seq: this.head() + 1, id: txId, deviceId: tokenId, requestId,
          hlc: '9999999999999.9999.probe', parents: frontier(state), payload: { v: 1, ops }, receivedAt: '' };
        applyInPlace(probe, probeTx);
        if (probe.conflicts.slice(state.conflicts.length).some(c => c.reason === '移動會形成迴圈'))
          throw new Rejection(400, '移動會形成迴圈');
        // Dependencies: predecessors must be existing tasks, and a new link must not close a loop (name the loop).
        for (const op of ops) {
          const value = op.op === 'create' && op.entity === 'task' ? op.fields.dependsOn : op.op === 'set' && op.entity === 'task' && op.field === 'dependsOn' ? op.value : undefined;
          if (!Array.isArray(value) || !('id' in op)) continue;
          const deps = taskDependencies(probe.entities.task[op.id]);
          const unknown = deps.find(d => !probe.entities.task[d.taskId]);
          if (unknown) throw new Rejection(400, `Unknown task id in dependsOn: ${unknown.taskId}; call list_tasks for ids`);
          const cycle = dependencyCycle(probe, op.id, deps.map(d => d.taskId));
          if (cycle) throw new Rejection(400, `Dependency loop: ${cycle.map(id => String(probe.entities.task[id]?.fields.name?.value ?? id)).join(' → ')}`);
        }
        const parents = frontier(state);
        const last = this.ctx.storage.sql.exec('SELECT hlc FROM transactions ORDER BY seq DESC LIMIT 1').toArray()[0] as { hlc: string } | undefined;
        const hlc = nextHlc(last?.hlc ?? null, Date.now(), tokenId);
        const receivedAt = new Date().toISOString();
        this.ctx.storage.sql.exec('INSERT INTO transactions (id, device_id, request_id, hlc, parents, payload, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)', txId, tokenId, requestId, hlc, canonical(parents), canonical({ v: 1, ops }), receivedAt);
        const seq = (this.ctx.storage.sql.exec('SELECT seq FROM transactions WHERE id = ?', txId).one() as { seq: number }).seq;
        inserted = true;
        return { seq, id: txId, deviceId: tokenId, requestId, hlc, parents, payload: { v: 1, ops }, receivedAt };
      });
    } catch (error) {
      if (error instanceof Rejection) return json({ error: error.message }, error.status);
      throw error;
    }
    if (inserted) { applyInPlace(this.getState(), stored); recordCreated(this.created, stored); this.notify(stored.seq, stored.id); }
    await this.scheduleNotifications();
    return json({ id: stored.id, seq: stored.seq, status: inserted ? 'inserted' : 'duplicate' });
  }
  private async query(request: Request): Promise<Response> {
    const started = performance.now();
    const timedJson = (value:unknown,status=200):Response => {
      const response=json(value,status);
      response.headers.set('X-Query-Ms',(performance.now()-started).toFixed(3));
      return response;
    };
    const input = await request.json() as { kind: 'tasks' | 'task' | 'projects' | 'tags' | 'folders' | 'perspectives' | 'perspectiveTasks' | 'conflicts' | 'overview' | 'daily' | 'projectReport' | 'criticalPath' | 'draftSchedule'; filter?: TaskFilter & { id?: string; includeDeleted?: boolean; fields?: 'full' | 'compact'; details?: boolean; activeOnly?: boolean; projectIds?: string[]; tagId?: string } };
    const state = this.getState();
    const filter = input.filter ?? {};
    if(input.kind==='overview'||input.kind==='daily'||input.kind==='projectReport'||input.kind==='perspectiveTasks'||input.kind==='criticalPath'||input.kind==='draftSchedule'){
      const current=new Date();
      const format=(date:Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date).replace(' ','T');
      if(input.kind==='daily'){
        const now=format(current),[y,m,d]=now.slice(0,10).split('-').map(Number);
        const days=[0,1,2,3,4].map(offset=>new Date(Date.UTC(y,m-1,d+offset)).toISOString().slice(0,10));
        return timedJson({text:dailyReport(state,{now,days})});
      }
      if(input.kind==='projectReport'){
        try{return timedJson({text:projectReport(state,{now:format(current),projectIds:filter.projectIds,folderId:filter.folderId,tagId:filter.tagId})});}
        catch(error){return timedJson({error:error instanceof Error?error.message:'Invalid report'},400);}
      }
      if(input.kind==='criticalPath'){
        const kind=filter.projectId?'project':filter.folderId?'folder':null,id=filter.projectId??filter.folderId;
        const entity=kind&&id?state.entities[kind][id]:undefined;
        if(!kind||!id||!entity||entity.deleted)return timedJson({error:`${kind??'project'} not found`},400);
        return timedJson(criticalPathReport(state,format(current),{kind,id}));
      }
      // Draft schedule: the same layout as the web timeline's dashed bars, read only.
      if(input.kind==='draftSchedule'){
        const kind=filter.projectId?'project':filter.folderId?'folder':null,id=filter.projectId??filter.folderId;
        const entity=kind&&id?state.entities[kind][id]:undefined;
        if(!kind||!id||(filter.projectId&&filter.folderId)||!entity||entity.deleted)return timedJson({error:'Pass exactly one existing projectId or folderId'},400);
        return timedJson(draftScheduleReport(state,taipeiNow(),{kind,id}));
      }
      if(input.kind==='perspectiveTasks'){
        const view=filter.id?state.entities.perspective[filter.id]:undefined;
        if(!view||view.deleted)return timedJson({error:'Perspective not found'},400);
        const rules=view.fields.rules?.value;
        if(!validRules(rules))return timedJson({error:'Perspective has no valid rules'},400);
        const ids=perspectiveTasks(state,rules as Rules,format(current)),order=new Map(ids.map((id,index)=>[id,index]));
        const views=queryTasks(state,{includeCompleted:true}).filter(task=>order.has(task.id)).sort((a,b)=>order.get(a.id)!-order.get(b.id)!);
        return timedJson({id:view.id,name:view.fields.name?.value??'',tasks:filter.fields==='full'?views:compactTasks(state,views)});
      }
      return timedJson(overview(state,{now:format(current),soonBefore:format(new Date(current.getTime()+3*24*60*60*1000)),projectId:filter.projectId,details:filter.details,activeOnly:filter.activeOnly}));
    }
    if (input.kind === 'tasks') {
      const views=queryTasks(state,filter);
      return timedJson(withCreated(filter.fields==='compact'?compactTasks(state,views,filter.includeDeleted) as {id:string}[]:views,state.entities.task,this.created,filter.createdBefore));
    }
    if (input.kind === 'conflicts') return timedJson(state.conflicts);
    if (input.kind === 'task') {
      const item = filter.id ? state.entities.task[filter.id] : undefined;
      if (!item) return timedJson(null);
      const fields = Object.fromEntries(Object.entries(item.fields).filter(([key]) => key !== 'originCreatedAt').map(([key, version]) => [key, version.value]));
      const latest = Object.values(item.fields).reduce((previous, current) => current.seq > (previous?.seq ?? -1) ? current : previous, undefined as typeof item.fields[string] | undefined);
      const deviceId = latest && state.transactions[latest.txId]?.deviceId;
      const name = deviceId ? (this.ctx.storage.sql.exec('SELECT name FROM tokens WHERE id = ?', deviceId).toArray()[0] as { name: string } | undefined)?.name ?? movedName(state, deviceId) : null;
      // Dependencies with their check result, and the tasks that wait on this one.
      const checks = taskDependencyChecks(state, item), waiting = dependents(state).get(item.id) ?? [];
      return timedJson({ id: item.id, fields, tags: item.tags, deleted: item.deleted, createdAt: createdAt(item, this.created), lastModifiedBy: name,
        ...(checks.length ? { dependencies: checks } : {}), ...(waiting.length ? { dependents: waiting.map(w => ({ taskId: w.taskId, type: w.dep.type, lagDays: w.dep.lagDays })) } : {}) });
    }
    if(input.kind==='projects'&&filter.fields==='compact')return timedJson(compactProjects(state,filter.includeDeleted));
    const entities: Record<string, Entity> = { projects: 'project', tags: 'tag', folders: 'folder', perspectives: 'perspective' };
    const entity = entities[input.kind];
    if (!entity) return timedJson({ error: 'Invalid query kind' }, 400);
    return timedJson(Object.values(state.entities[entity]).filter(item => filter.includeDeleted || !item.deleted).map(item => ({ id: item.id, deleted: item.deleted, fields: Object.fromEntries(Object.entries(item.fields).map(([key, version]) => [key, version.value])), ...(entity === 'tag' ? { kind: tagKind(state, item.id) } : {}) })));
  }
  private pull(url: URL): Response {
    const afterRaw = url.searchParams.get('after') ?? '0';
    const limitRaw = url.searchParams.get('limit') ?? '100';
    if (!/^(0|[1-9]\d*)$/.test(afterRaw) || !/^[1-9]\d*$/.test(limitRaw)) return json({ error: 'Invalid cursor or limit' }, 400);
    const after = Number(afterRaw), limit = Number(limitRaw);
    if (!Number.isSafeInteger(after) || !Number.isSafeInteger(limit) || limit > 500) return json({ error: 'Invalid cursor or limit' }, 400);
    const head = this.head();
    const rows = this.ctx.storage.sql.exec('SELECT * FROM transactions WHERE seq > ? ORDER BY seq ASC LIMIT ?', after, limit + 1).toArray() as unknown as TxRow[];
    const result: PullResult = {
      snapshot: null,
      transactions: rows.slice(0, limit).map(row => this.rowTx(row)),
      head, hasMore: rows.length > limit
    };
    return json(result);
  }
  webSocketMessage(_ws: WebSocket, _message: string | ArrayBuffer): void { /* notification-only connection */ }
  webSocketClose(_ws: WebSocket, _code: number, _reason: string): void { /* runtime completes the close handshake */ }
}
