import type { StoredTransaction } from './protocol';
import type { Item, State } from './core/types';
import { replay, taskStatus } from './core/state';

export const BACKUP_USERS = ['me'] as const;
export const jsonl = (rows: StoredTransaction[]) => rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
export async function gzip(text: string): Promise<ArrayBuffer> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}
export interface BackupInfo { seq: number; at: string; size: number; objects: { key: string; size: number }[] }
// Full transaction snapshots retain tombstones, conflicts and original causal metadata.
export async function writeBackup(bucket: R2Bucket, userId: string, rows: StoredTransaction[], previous: number, now = new Date(), aiNotes: string | null = null): Promise<BackupInfo> {
  const day = now.toISOString().slice(0, 10).replaceAll('-', ''), prefix = `backups/${userId}/`, objects: BackupInfo['objects'] = [];
  const put = async (key: string, text: string) => {
    const bytes = await gzip(text);
    await bucket.put(key, bytes, { httpMetadata: { contentType: 'application/gzip' } });
    objects.push({ key, size: bytes.byteLength });
  };
  const delta = rows.filter(row => row.seq > previous);
  if (delta.length) await put(`${prefix}tx/${day}-${delta[0].seq}-${delta.at(-1)!.seq}.jsonl.gz`, jsonl(delta));
  await put(`${prefix}snapshot/${day}.json.gz`, JSON.stringify({ format: 'gtd-transactions-v1', transactions: rows }));
  // One file, overwritten every day, so text removed from the notes also leaves the backup. A database that never had
  // notes (a new or lost one) passes null and leaves the last good copy alone.
  if (aiNotes !== null) {
    const key = `${prefix}ai-notes.md`, bytes = new TextEncoder().encode(aiNotes);
    await bucket.put(key, bytes, { httpMetadata: { contentType: 'text/markdown; charset=utf-8' } });
    objects.push({ key, size: bytes.byteLength });
  }
  const cutoff = new Date(now.getTime() - 365 * 86400000).toISOString().slice(0, 10).replaceAll('-', '');
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: `${prefix}snapshot/`, cursor });
    const expired = page.objects.filter(o => /^\d{8}\.json\.gz$/.test(o.key.slice(`${prefix}snapshot/`.length)) && o.key.slice(`${prefix}snapshot/`.length, `${prefix}snapshot/`.length + 8) <= cutoff);
    if (expired.length) await bucket.delete(expired.map(o => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return { seq: rows.at(-1)?.seq ?? 0, at: now.toISOString(), size: objects.reduce((n, o) => n + o.size, 0), objects };
}
// Historical references are retained, including deleted records and superseded fields.
// Payloads are opaque at the transport layer; conservatively recognize SHA-256 values anywhere.
export function attachmentHashes(rows: StoredTransaction[]): string[] {
  const hashes = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)) hashes.add(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  rows.forEach(row => visit(row.payload));
  return [...hashes].sort();
}
export function csv(rows: unknown[][]): string {
  return '\ufeff' + rows.map(row => row.map(value => {
    let text = value == null ? '' : String(value);
    // Keep spreadsheet formulas inert when user-controlled text is opened in Excel.
    if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }).join(',')).join('\r\n') + '\r\n';
}
export function exportFiles(rows: StoredTransaction[], aiNotes: string | null = null): Record<string, string> {
  const state = replay(rows), field = (item: Item | undefined, key: string): any => item?.fields[key]?.value ?? '';
  const live = (entity: keyof State['entities']) => Object.values(state.entities[entity]).filter(item => !item.deleted);
  const folderPath = (id: string): string => {
    const names: string[] = [], seen = new Set<string>();
    while (id && !seen.has(id)) { seen.add(id); const f = state.entities.folder[id]; if (!f) break; names.unshift(field(f, 'name')); id = field(f, 'parentId'); }
    return names.join('/');
  };
  const projectPath = (task: Item): string => {
    let item = task; const seen = new Set<string>();
    while (!seen.has(item.id)) {
      seen.add(item.id); const loc = field(item, 'location');
      if (loc?.kind === 'project') { const p = state.entities.project[loc.id]; return [folderPath(field(p, 'folderId')), field(p, 'name')].filter(Boolean).join('/'); }
      if (loc?.kind !== 'task' || !state.entities.task[loc.id]) break;
      item = state.entities.task[loc.id];
    } return '';
  };
  return {
    'transactions.jsonl': jsonl(rows),
    'tasks.csv': csv([['ID','名稱','狀態','專案路徑','標籤','延後日','計畫日','到期日','完成日','旗標','預估分鐘','備註'], ...live('task').map(item => [item.id, field(item,'name'),taskStatus(item),projectPath(item),item.tags.map(id=>field(state.entities.tag[id],'name')).join(';'),...['deferAt','plannedAt','dueAt','completedAt','flagged','estimateMinutes','note'].map(key=>field(item,key))])]),
    'projects.csv': csv([['ID','名稱','資料夾路徑','狀態','備註'], ...live('project').map(item=>[item.id,field(item,'name'),folderPath(field(item,'folderId')),field(item,'status'),field(item,'note')])]),
    'tags.csv': csv([['ID','名稱','母標籤','狀態','備註'],...live('tag').map(item=>[item.id,field(item,'name'),field(state.entities.tag[field(item,'parentId')],'name'),field(item,'status'),field(item,'note')])]),
    ...(aiNotes === null ? {} : { 'ai-notes.md': aiNotes })
  };
}
