// Authentication primitives use WebCrypto in both Workers and browsers.
const encoder = new TextEncoder();
export const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (value: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const random = (size = 32): string => b64(crypto.getRandomValues(new Uint8Array(size)));
export const sha256 = async (value: string): Promise<string> => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
export function equal(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}
const derive = async (password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) => {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64(new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, key, 256)));
};
// Detect the runtime ceiling once. Never silently downgrade for an unrelated error.
let iterations: Promise<number> | undefined;
export function passwordIterations(): Promise<number> {
  return iterations ??= (async () => {
    try { await derive('runtime-probe', new Uint8Array(16), 600_000); return 600_000; }
    catch (error) {
      if (!/iteration.*100000|100000.*iteration/i.test(String(error))) throw error;
      await derive('runtime-probe', new Uint8Array(16), 100_000);
      return 100_000;
    }
  })();
}
export async function passwordHash(password: string): Promise<string> {
  const count = await passwordIterations(), salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${count}$${b64(salt)}$${await derive(password, salt, count)}`;
}
export async function passwordMatches(password: string, stored?: string | null): Promise<boolean> {
  const parts = stored?.split('$');
  const valid = parts?.length === 4 && parts[0] === 'pbkdf2' && /^\d+$/.test(parts[1]) && Number(parts[1]) >= 100_000 && Number(parts[1]) <= 600_000;
  const count = valid ? Number(parts![1]) : await passwordIterations();
  const result = await derive(password, valid ? unb64(parts![2]) : new Uint8Array(16), count);
  return Boolean(valid && equal(result, parts![3]));
}
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes: Uint8Array): string {
  let bits = 0, value = 0, result = '';
  for (const byte of bytes) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { bits -= 5; result += alphabet[(value >>> bits) & 31]; } }
  if (bits) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}
export function decode32(value: string): Uint8Array<ArrayBuffer> {
  let bits = 0, buffer = 0; const bytes: number[] = [];
  for (const letter of value.replace(/=+$/, '').toUpperCase()) {
    const index = alphabet.indexOf(letter); if (index < 0) throw Error('Invalid base32');
    buffer = (buffer << 5) | index; bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((buffer >>> bits) & 255); }
  }
  return new Uint8Array(bytes);
}
export async function totp(secret: string, time: number, digits = 6): Promise<string> {
  const counter = BigInt(Math.floor(time / 30_000));
  const bytes = new Uint8Array(8); new DataView(bytes.buffer).setBigUint64(0, counter);
  const key = await crypto.subtle.importKey('raw', decode32(secret), {name: 'HMAC', hash: 'SHA-1'}, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes));
  const offset = mac[mac.length - 1] & 15;
  const number = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(number % 10 ** digits).padStart(digits, '0');
}
export async function verifyTotp(secret: string, code: string, now: number, lastStep = -1): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / 30_000);
  for (const candidate of [step, step - 1, step + 1]) {
    if (candidate >= 0 && candidate > lastStep && equal(await totp(secret, candidate * 30_000), code)) return candidate;
  }
  return null;
}
