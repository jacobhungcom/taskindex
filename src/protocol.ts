/** Transport contract. This module intentionally has no Cloudflare imports. */
export interface NewTransaction {
  id: string;
  hlc: string;
  parents: string[];
  requestId?: string | null;
  payload: unknown;
}
export interface StoredTransaction extends NewTransaction {
  seq: number;
  deviceId: string;
  receivedAt: string;
}
export interface AppendResult {
  results: Array<{ id: string; status: 'inserted' | 'duplicate'; seq: number }>;
  head: number;
}
export interface PullResult {
  snapshot: null;
  transactions: StoredTransaction[];
  head: number;
  hasMore: boolean;
}
export interface HeadNotice {
  type: 'head';
  head: number;
  lastTxId: string;
}
export interface TokenCreated {
  id: string;
  token: string;
  userId: string;
  kind: 'device' | 'ai';
  name: string;
}
