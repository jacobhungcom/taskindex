import { COMPRESS_QUALITY, COMPRESS_TYPES, compressedSize, jpegName, PREVIEW_TYPES, type Attachment } from '../core/attachments';

type Api = (path: string, init?: RequestInit) => Promise<Response>;
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}
// Photos become a JPEG before upload: always when the long side is over 2048 px, otherwise only when that is smaller.
// Anything that fails to decode uploads as is.
// Re-encoding also drops EXIF, including the photo's location.
export async function compressImage(file: File): Promise<File> {
  if (!COMPRESS_TYPES.includes(file.type.toLowerCase())) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const size = compressedSize(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas'); canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext('2d'); if (!context) return file;
    context.fillStyle = '#fff'; context.fillRect(0, 0, size.width, size.height); // JPEG has no transparency
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', COMPRESS_QUALITY));
    const oversized = size.width < bitmap.width || size.height < bitmap.height; bitmap.close?.();
    return blob && (oversized || blob.size < file.size) ? new File([blob], jpegName(file.name), {type: 'image/jpeg'}) : file;
  } catch { return file; }
}
// Content-addressed: the same file uploads once (the server answers "exists").
export async function uploadAttachment(api: Api, file: File): Promise<Attachment> {
  const bytes = await file.arrayBuffer(), sha256 = await sha256Hex(bytes), type = file.type || 'application/octet-stream';
  const response = await api(`/v1/attachments/${sha256}`, {method: 'PUT', headers: {'Content-Type': type}, body: bytes});
  if (!response.ok) throw new Error(`upload ${response.status}`);
  return {sha256, name: file.name.slice(0, 255) || 'file', type, size: bytes.byteLength};
}
// Downloads need the Authorization header, so files come back as blob URLs (kept for the session).
const blobs = new Map<string, Promise<string>>(), ready = new Map<string, string>();
export const readyUrl = (sha256: string) => ready.get(sha256);
export function attachmentUrl(api: Api, sha256: string): Promise<string> {
  let url = blobs.get(sha256);
  if (!url) {
    url = api(`/v1/attachments/${sha256}`).then(async response => {
      if (!response.ok) throw new Error(`download ${response.status}`);
      // Blob URLs run on the app origin, so never trust the stored Content-Type: only a safe raster type can
      // render, everything else (HTML, SVG, a mislabeled upload) becomes an inert download.
      const stored = (response.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
      const type = PREVIEW_TYPES.includes(stored) ? stored : 'application/octet-stream';
      const href = URL.createObjectURL(new Blob([await response.arrayBuffer()], {type}));
      ready.set(sha256, href);
      return href;
    });
    url.catch(() => blobs.delete(sha256));
    blobs.set(sha256, url);
  }
  return url;
}
export function clearAttachmentUrls() {
  for (const href of ready.values()) URL.revokeObjectURL(href);
  blobs.clear(); ready.clear();
}
