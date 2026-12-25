import type { StoredTransaction } from '../protocol';
const FORMAT=1;
type Row={seq:number;format:number;tx:StoredTransaction};
// Origin is isolated by IndexedDB itself, and also present in the database name.
export class TransactionCache {
 private db:Promise<IDBDatabase>|null=null;
 private disabled=false;
 private closed=false;
 constructor(private name:string){}
 static forToken(token:string):TransactionCache|null {
  try{const encoded=token.match(/^u_([^.]+)\./)?.[1];if(!encoded)return null;
   const user=new TextDecoder().decode(Uint8Array.from(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)));
   return new TransactionCache(`gtd-transactions:${location.origin}:${user}`);
  }catch{return null;}
 }
 private open(){
  return this.db??=new Promise<IDBDatabase>((resolve,reject)=>{
   const request=indexedDB.open(this.name,1);
   request.onupgradeneeded=()=>request.result.createObjectStore('transactions',{keyPath:['format','seq']});
   request.onsuccess=()=>{request.result.onversionchange=()=>request.result.close();resolve(request.result);};
   request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error('cache blocked'));
  });
 }
 private async run<T>(mode:IDBTransactionMode,action:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  const db=await this.open();return new Promise((resolve,reject)=>{
   const transaction=db.transaction('transactions',mode),request=action(transaction.objectStore('transactions'));
   transaction.oncomplete=()=>resolve(request.result);transaction.onabort=()=>reject(transaction.error);transaction.onerror=()=>reject(transaction.error);
  });
 }
 async load():Promise<StoredTransaction[]>{
  if(this.disabled||this.closed)return [];
  try{const rows=await this.run<Row[]>('readonly',s=>s.getAll());
   if(rows.some((row,i)=>row.format!==FORMAT||row.seq!==i+1||row.tx?.seq!==row.seq||typeof row.tx.id!=='string'))throw new Error('cache format/gap');
   return rows.map(row=>row.tx);
  }catch{await this.clear();this.disabled=true;return [];}
 }
 async append(transactions:StoredTransaction[]){
  if(this.disabled||this.closed||!transactions.length)return;
  try{const db=await this.open();if(this.closed)return;await new Promise<void>((resolve,reject)=>{
   const transaction=db.transaction('transactions','readwrite'),store=transaction.objectStore('transactions');
   for(const tx of transactions)store.put({seq:tx.seq,format:FORMAT,tx} satisfies Row);
   transaction.oncomplete=()=>resolve();transaction.onabort=()=>reject(transaction.error);transaction.onerror=()=>reject(transaction.error);
  });}catch{this.disabled=true;}
 }
 async clear(){try{await this.run('readwrite',s=>s.clear());}catch{/* Storage unavailable: network remains authoritative. */}}
 async dispose(){this.closed=true;await this.clear();(await this.db?.catch(()=>null))?.close();}
}
