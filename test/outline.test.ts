import { describe, expect, it } from 'vitest';
import { replay, applyInPlace, frontier } from '../src/core/state';
import { indentAvailability, indentOps, outdentOps, outlineCreateOps, taskDropOps } from '../src/core/outline';
import { moveOps, undoOps } from '../src/core/move';
import { sortSiblings } from '../src/core/rank';
import type { Op, Location, State } from '../src/core/types';

const create = (id: string, location: Location, rank?: string): Op => ({op:'create',entity:'task',id,fields:{name:id,location,...(rank?{rank}:{})}});
const seed = () => {
  const s = replay([]);
  apply(s,[create('a',{kind:'inbox'},'A'),create('b',{kind:'inbox'},'B'),create('c',{kind:'inbox'},'C'),create('a1',{kind:'task',id:'a'},'A'),create('b1',{kind:'task',id:'b'},'A')]);
  return s;
};
function apply(s: State, ops: Op[]) {
  const seq = Object.keys(s.transactions).length + 1;
  applyInPlace(s,{seq,id:`tx${seq}`,parents:frontier(s),hlc:`${seq}.0000.d`,deviceId:'d',receivedAt:'',payload:{v:1,ops}});
}
const order = (s: State) => sortSiblings(Object.values(s.entities.task).filter(i => (i.fields.location.value as Location).kind==='inbox')).map(i=>i.id);

describe('shared outline operations',()=>{
  it('disables first sibling indent and top-level outdent',()=>{
    const s=seed();expect(indentAvailability(s,'a')).toEqual({indent:false,outdent:false});
    expect(indentAvailability(s,'a1')).toEqual({indent:false,outdent:true});
    expect(indentOps(s,'a1')).toBeNull();expect(outdentOps(s,'a')).toBeNull();
    expect(indentAvailability(s,'missing')).toEqual({indent:false,outdent:false});
  });
  it('indents under previous active sibling, carrying children, then outdents back to where it was',()=>{
    const s=seed();apply(s,indentOps(s,'b')!);
    expect(s.entities.task.b.fields.location.value).toEqual({kind:'task',id:'a'});
    expect(s.entities.task.b1.fields.location.value).toEqual({kind:'task',id:'b'});
    expect(String(s.entities.task.b.fields.rank.value) > String(s.entities.task.a1.fields.rank.value)).toBe(true);
    apply(s,outdentOps(s,'b')!);expect(order(s)).toEqual(['a','b','c']);
    expect(s.entities.task.b1.fields.location.value).toEqual({kind:'task',id:'b'});
  });
  it('skips finished siblings for indent exactly like the web',()=>{
    const s=seed();apply(s,[{op:'set',entity:'task',id:'b',field:'status',value:'completed'}]);
    apply(s,indentOps(s,'c')!);expect(s.entities.task.c.fields.location.value).toEqual({kind:'task',id:'a'});
  });
  it('moves across parents between rows, rejects cycles, and restores location and rank',()=>{
    const s=seed();expect(moveOps(s,{entity:'task',ids:['a']},{entity:'task',id:'a1',edge:'bottom'})).toBeNull();
    const ops=moveOps(s,{entity:'task',ids:['b']},{entity:'task',id:'a1',edge:'bottom'})!;
    const undo=undoOps(s,ops);apply(s,ops);
    expect(s.entities.task.b.fields.location.value).toEqual({kind:'task',id:'a'});
    apply(s,undo);expect(order(s)).toEqual(['a','b','c']);
  });
  it('drops an iPhone row beside or under another, never inside itself or where it already is',()=>{
    const at=(s:State,id:string)=>s.entities.task[id].fields.location.value;
    let s=seed();apply(s,taskDropOps(s,'b','a1','top'));
    expect(at(s,'b')).toEqual({kind:'task',id:'a'});expect(at(s,'b1')).toEqual({kind:'task',id:'b'});
    expect(String(s.entities.task.b.fields.rank.value)<String(s.entities.task.a1.fields.rank.value)).toBe(true);
    apply(s,taskDropOps(s,'b','a','bottom'));expect(order(s)).toEqual(['a','b','c']);
    apply(s,taskDropOps(s,'c','b','center'));expect(at(s,'c')).toEqual({kind:'task',id:'b'});expect(order(s)).toEqual(['a','b']);
    s=seed();apply(s,taskDropOps(s,'b','a','top'));expect(order(s)).toEqual(['b','a','c']);
    s=seed();
    for(const [id,target,edge] of [['a','a1','bottom'],['a','a1','center'],['a','a','top'],['a1','a','center'],['b','c','top'],['b','a','bottom'],['b','missing','top'],['missing','b','top']] as const)expect(taskDropOps(s,id,target,edge)).toEqual([]);
    apply(s,[{op:'delete',entity:'task',id:'a'}]);expect(taskDropOps(s,'b','a','top')).toEqual([]);
  });
  it('creates consecutive tasks after an anchor, last child, and at top',()=>{
    const s=seed();apply(s,outlineCreateOps(s,'x',{name:'X'},{at:'after',anchor:'a'}));
    apply(s,outlineCreateOps(s,'y',{name:'Y'},{at:'after',anchor:'x'}));
    expect(order(s)).toEqual(['a','x','y','b','c']);
    apply(s,outlineCreateOps(s,'child',{}, {at:'child',anchor:'a'}));
    expect(String(s.entities.task.child.fields.rank.value) > String(s.entities.task.a1.fields.rank.value)).toBe(true);
    apply(s,outlineCreateOps(s,'top',{}, {at:'top',location:{kind:'inbox'}}));expect(order(s)[0]).toBe('top');
  });
  it('assigns legacy and tied ranks atomically and rejects deleted anchors',()=>{
    const s=replay([]);apply(s,[create('a',{kind:'inbox'}),create('b',{kind:'inbox'})]);
    apply(s,outlineCreateOps(s,'x',{}, {at:'after',anchor:'a'}));expect(order(s)).toEqual(['a','x','b']);
    apply(s,[{op:'set',entity:'task',id:'b',field:'rank',value:s.entities.task.a.fields.rank.value}]);
    apply(s,outlineCreateOps(s,'y',{}, {at:'after',anchor:'a'}));expect(order(s).slice(0,3)).toEqual(['a','y','b']);
    apply(s,[{op:'delete',entity:'task',id:'a'}]);expect(()=>outlineCreateOps(s,'z',{}, {at:'child',anchor:'a'})).toThrow('Missing anchor');
  });
});
