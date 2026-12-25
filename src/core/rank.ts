import type { Entity, Item, State } from './types';

const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const base = BigInt(alphabet.length);
const cmp = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;
const valid = (value:string) => value.length > 0 && [...value].every(ch => alphabet.includes(ch));
const decode = (value:string) => [...value].reduce((n,ch) => n * base + BigInt(alphabet.indexOf(ch)),0n);
const encode = (value:bigint,width:number) => {
  let result = '';
  for(let i=0;i<width;i++){result=alphabet[Number(value%base)]+result;value/=base;}
  return result;
};
const top = (width:number) => base ** BigInt(width)-1n;

/** Stable base-62 ordering keys. Existing keys are never rewritten by this function. */
export function rankBetween(before:string|null,after:string|null):string {
  if(before!==null&&!valid(before) || after!==null&&!valid(after))throw new Error('Invalid rank');
  if(before!==null&&after!==null&&cmp(before,after)>=0)throw new Error('Rank bounds are reversed');
  if(before===null&&after===null)return encode(top(10)/2n,10);
  if(before===null){
    const width=Math.max(10,after!.length),n=decode(after!.padEnd(width,'0'));
    if(n>1n)return encode(n-1n,width);
    throw new Error('No rank before lower bound');
  }
  if(after===null){
    const width=Math.max(10,before.length),n=decode(before.padEnd(width,'0'));
    if(n+1n<top(width))return encode(n+1n,width);
    return before+'U001';
  }
  if(after.startsWith(before)){
    const suffix=after.slice(before.length),n=decode(suffix);
    if(n>1n)return before+encode(n-1n,suffix.length);
    return before+'0000U001';
  }
  const width=Math.max(10,before.length,after.length);
  const low=decode(before.padEnd(width,'0')),high=decode(after.padEnd(width,'0'));
  if(low+1n<high)return encode(low+1n,width);
  const candidate=before+'U001';
  if(cmp(candidate,after)<0)return candidate;
  throw new Error('No rank between bounds');
}
export function rankSequence(count:number,before:string|null=null,after:string|null=null):string[] {
  if(!Number.isSafeInteger(count)||count<0)throw new Error('Invalid rank count');
  const result:string[]=[];
  for(let i=0;i<count;i++){before=rankBetween(before,after);result.push(before);}
  return result;
}
export function sortSiblings(items:Item[]):Item[] {
  return [...items].sort((a,b)=>{
    const ar=a.fields.rank?.value,br=b.fields.rank?.value;
    if(typeof ar==='string'&&typeof br==='string')return cmp(ar,br)||cmp(a.id,b.id);
    if(typeof ar==='string')return -1;if(typeof br==='string')return 1;
    const created=(item:Item)=>Math.min(...Object.values(item.fields).map(v=>v.seq));
    return created(a)-created(b)||cmp(a.id,b.id);
  });
}
export function wouldCycle(state:State,entity:Entity,id:string,parent:string|null):boolean {
  if(parent===null)return false;
  const seen=new Set<string>([id]);let cursor:string|null=parent;
  while(cursor){if(seen.has(cursor))return true;seen.add(cursor);
    const item:Item|undefined=state.entities[entity][cursor];
    if(!item)return false;
    const next:unknown=item.fields[entity==='task'?'location':'parentId']?.value;
    cursor=entity==='task'?(next&&typeof next==='object'&&'kind' in next&&next.kind==='task'&&'id' in next?String(next.id):null):typeof next==='string'?next:null;
  }
  return false;
}
