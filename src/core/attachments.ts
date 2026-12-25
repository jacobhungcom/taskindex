import type { Item, Op, State } from './types';

// Task attachments (docs/attachments.md). Files live in R2 by SHA-256; the task field only lists them.
// The whole list is one field, so concurrent edits resolve like any other field (HLC wins, conflict recorded).
export type Attachment = {sha256: string; name: string; type: string; size: number};
export const ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 50;
// Same list as the Worker's inline Content-Disposition: only safe raster images get previews.
export const PREVIEW_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/x-icon'];

const plain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
export function validAttachment(x: unknown): x is Attachment {
  return plain(x) && Object.keys(x).every(k => ['sha256', 'name', 'type', 'size'].includes(k))
    && typeof x.sha256 === 'string' && /^[a-f0-9]{64}$/.test(x.sha256)
    && typeof x.name === 'string' && x.name.length > 0 && x.name.length <= 255
    && typeof x.type === 'string' && x.type.length <= 200
    && typeof x.size === 'number' && Number.isInteger(x.size) && x.size >= 0 && x.size <= ATTACHMENT_MAX_BYTES;
}
export function validAttachments(x: unknown): boolean {
  if (x === null) return true;
  if (!Array.isArray(x) || x.length > ATTACHMENT_MAX_COUNT || !x.every(validAttachment)) return false;
  return new Set(x.map(a => a.sha256)).size === x.length;
}
export function attachmentsOf(item: Item | undefined): Attachment[] {
  const value = item?.fields.attachments?.value;
  return Array.isArray(value) ? value.filter(validAttachment) : [];
}
export const isPreviewable = (a: Attachment) => PREVIEW_TYPES.includes(a.type.split(';')[0].trim().toLowerCase());
// Uploads report the server's real byte count, not the browser's claim.
export function attachmentRejection(size: number, count: number): 'tooLarge' | 'tooMany' | null {
  return size > ATTACHMENT_MAX_BYTES ? 'tooLarge' : count >= ATTACHMENT_MAX_COUNT ? 'tooMany' : null;
}
// Re-adding the same file (same hash) keeps one entry and takes the new name.
export function addAttachmentOps(state: State, taskId: string, added: Attachment[]): Op[] {
  const item = state.entities.task[taskId];
  if (!item || item.deleted || !added.every(validAttachment)) return [];
  const next = [...attachmentsOf(item).filter(a => !added.some(b => b.sha256 === a.sha256)), ...added];
  return validAttachments(next) ? [{op: 'set', entity: 'task', id: taskId, field: 'attachments', value: next}] : [];
}
export function removeAttachmentOps(state: State, taskId: string, sha256: string): Op[] {
  const item = state.entities.task[taskId], current = attachmentsOf(item);
  if (!item || !current.some(a => a.sha256 === sha256)) return [];
  const next = current.filter(a => a.sha256 !== sha256);
  return [{op: 'set', entity: 'task', id: taskId, field: 'attachments', value: next.length ? next : null}];
}
export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

// Photos are shrunk before upload (docs/attachments.md): long side at most 2048 px, JPEG quality 0.8.
// GIF keeps its animation and SVG is never decoded, so only these are compressed.
export const COMPRESS_MAX_SIDE = 2048;
export const COMPRESS_QUALITY = 0.8;
export const COMPRESS_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif', 'image/bmp'];
export function compressedSize(width: number, height: number, max = COMPRESS_MAX_SIDE): {width: number; height: number} {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return {width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale))};
}
// photo.HEIC -> photo.jpg; keeps the base name so the list still reads naturally.
export const jpegName = (name: string) => (name.replace(/\.[^./]{1,8}$/, '') || 'photo') + '.jpg';
