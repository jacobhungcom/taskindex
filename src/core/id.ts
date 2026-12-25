// IDs become object keys during replay; a name inherited from Object.prototype (__proto__, constructor…)
// would corrupt state, and the append-only log could never drop it.
export const safeId=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=200&&!(x in Object.prototype);
