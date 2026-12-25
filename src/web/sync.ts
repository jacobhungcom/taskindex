import { perfStart, perfEnd } from './perf';
import { applyInPlace, frontier } from '../core/state';
import { nextHlc } from '../core/hlc';
import type { Op, State } from '../core/types';
import type { NewTransaction, StoredTransaction } from '../protocol';

export type Pending = { tx: NewTransaction; action: string };
export function visibleState(confirmed: State, pending: Pending[], deviceId: string): State {
  const cloneStart=perfStart();
  const result = structuredClone(confirmed);
  perfEnd('clone',cloneStart);
  const projectionStart=perfStart();
  let seq = Math.max(0, ...Object.values(result.transactions).map(tx => tx.seq));
  for (const { tx } of pending) applyInPlace(result, { ...tx, seq: ++seq, deviceId, receivedAt: '' } as StoredTransaction);
  perfEnd('pending',projectionStart);
  return result;
}
export function dependentDrop(pending: Pending[], rejectedId: string): { kept: Pending[]; dropped: Pending[] } {
  const rejected = new Set([rejectedId]);
  const kept: Pending[] = [], dropped: Pending[] = [];
  for (const entry of pending) {
    if (rejected.has(entry.tx.id) || entry.tx.parents.some(id => rejected.has(id))) { rejected.add(entry.tx.id); dropped.push(entry); }
    else kept.push(entry);
  }
  return { kept, dropped };
}
export function makeTransaction(state: State, ops: Op[], lastHlc: string | null, nowMs: number, deviceId: string, requestId?: string): NewTransaction {
  return { id: crypto.randomUUID(), parents: frontier(state), hlc: nextHlc(lastHlc, nowMs, deviceId), ...(requestId ? { requestId } : {}), payload: { v: 1, ops } };
}
