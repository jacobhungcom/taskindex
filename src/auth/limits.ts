export interface Attempt { failures: number; window_start: number; locked_until: number }
export function failedAttempt(previous: Attempt | undefined, now: number, global = false, recent?: readonly number[]): Attempt {
  // Passkey failures still count while password routes are locked; never clear an active lock.
  if (previous && previous.locked_until > now) return {...previous, failures: previous.failures + 1};
  const window = global ? 900_000 : 300_000, threshold = global ? 50 : 5;
  // After a lock expires start a fresh window, even when the original window overlaps.
  const reuse = previous && previous.locked_until === 0 && now - previous.window_start < window;
  // Persist only the most recent threshold-sized list; this is a rolling window, not a resettable bucket.
  const samples = recent?.filter(at => at > now - window && at <= now);
  const failures = samples ? samples.length + 1 : reuse ? previous.failures + 1 : 1;
  return {failures, window_start: samples?.[0] ?? (reuse ? previous.window_start : now), locked_until: failures >= threshold ? now + 900_000 : 0};
}
export function lockedUntil(ip: Attempt | undefined, global: Attempt | undefined, now: number, method: 'password' | 'recovery' | 'reset' | 'passkey'): number {
  // Passkey stays available even if the source IP has been locked by password guesses.
  return Math.max(method === 'passkey' ? 0 : (ip?.locked_until ?? 0), method === 'password' ? (global?.locked_until ?? 0) : 0, now);
}
