import { rankBetween } from './rank';
import type { Entity, Location, Op, State } from './types';

/** `at: 'start'` puts the item before every ranked sibling (new top-level tasks); otherwise it goes last. */
export type Placement = {entity:Entity;id:string;container:Location|string|null;before?:string;after?:string;at?:'start'};

const sameLocation=(a:unknown,b:Location)=>{
  if(!a||typeof a!=='object'||!('kind' in a)||a.kind!==b.kind)return false;
  return b.kind==='inbox'||('id' in a&&a.id===b.id);
};

export function placementRank(state:State,placement:Placement):string|undefined {
  const {entity,id,container,before,after,at}=placement;
  if(before&&after)throw new Error('Choose before or after, not both');
  if(at&&(before||after))throw new Error('Choose at or before/after, not both');
  const field=entity==='project'?'folderId':'parentId';
  const siblings=Object.values(state.entities[entity]).filter(item=>!item.deleted&&item.id!==id&&
    (entity==='task'?sameLocation(item.fields.location?.value,container as Location):(item.fields[field]?.value??null)===container));
  const rows=siblings.map(item=>({id:item.id,rank:item.fields.rank?.value as string|undefined}));
  if(before||after){
    if(entity!=='task')throw new Error('Only tasks support before or after');
    rows.sort((a,b)=>String(a.rank??'~')<String(b.rank??'~')?-1:String(a.rank??'~')>String(b.rank??'~')?1:0);
    const index=rows.findIndex(row=>row.id===(before??after));
    if(index<0)throw new Error('Sibling not found in target container');
    const left=before?rows[index-1]:rows[index],right=before?rows[index]:rows[index+1];
    if((left&&!left.rank)||(right&&!right.rank))throw new Error('Sibling has no rank; reorder in the web app first');
    return rankBetween(left?.rank??null,right?.rank??null);
  }
  // Unranked (legacy) siblings sort after ranked ones, so a rank below the lowest one is still first.
  if(at==='start')return rankBetween(null,rows.map(row=>row.rank).filter((rank):rank is string=>!!rank).sort()[0]??null);
  if(rows.some(row=>!row.rank))return undefined;
  return rankBetween(rows.map(row=>row.rank!).sort().at(-1)??null,null);
}

export function placeOps(ops:Op[],placement:Placement,rank:string|undefined):Op[]{
  const index=ops.findIndex(op=>op.op==='create'&&op.entity===placement.entity&&op.id===placement.id);
  if(index>=0){
    const result=[...ops];
    const create=ops[index] as Extract<Op,{op:'create'}>;
    result[index]={...create,fields:{...create.fields,...(rank?{rank}:{})}};
    return result;
  }
  return rank?[...ops,{op:'set',entity:'task',id:placement.id,field:'rank',value:rank}]:ops;
}

export function withoutPlacedRank(ops:Op[],placement:Placement):Op[]{
  return ops.flatMap(op=>{
    if(op.op==='create'&&op.entity===placement.entity&&op.id===placement.id){
      const {rank,...fields}=op.fields;
      return [{...op,fields}];
    }
    if(op.op==='set'&&op.entity==='task'&&op.id===placement.id&&op.field==='rank')return [];
    return [op];
  });
}
