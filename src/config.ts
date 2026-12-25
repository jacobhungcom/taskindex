// PUBLIC_APP_URL is the site's origin, without /app/. Invalid values disable links.
export function publicAppOrigin(value?: string): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return '';
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) return '';
    return url.origin;
  } catch { return ''; }
}
