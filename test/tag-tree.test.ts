import { describe,expect,it } from 'vitest';
import { applyInPlace,replay } from '../src/core/state';
import { sortSiblings } from '../src/core/rank';
import { blankTagInfo,tagDeleteCount,tagMoveOps } from '../src/core/tag-edit';
import { TAG_KINDS,tagKind } from '../src/core/tags';
import { newTagOps } from '../src/core/task-detail';
import { validatePayload } from '../src/core/payload';
import type { Op,State } from '../src/core/types';

// The iPhone tag tree: move by drag or "Move to…", add below, delete with everything under it.
const tx=(seq:number,ops:Op[])=>({id:`t${seq}`,seq,parents:seq>1?[`t${seq-1}`]:[],hlc:`176078000000${seq}.0000.dev`,deviceId:'dev',payload:{v:1,ops},receivedAt:0} as never);
const tag=(id:string,parentId:string|null,rank?:string,more:Record<string,unknown>={}):Op=>({op:'create',entity:'tag',id,fields:{name:id,...(parentId?{parentId}:{}),...(rank?{rank}:{}),...more}});
const base=()=>[tag('work',null,'B'),tag('pc','work','B'),tag('call','work','C'),tag('mac','pc','B'),tag('home',null,'C'),tag('read',null,'D',{kind:'timer',timerUrl:'stepwise://start?id=1'})];
const start=(ops=base())=>replay([tx(1,ops)]);
const tree=(s:State,parent:string|null=null):string=>sortSiblings(Object.values(s.entities.tag).filter(t=>!t.deleted&&(t.fields.parentId?.value??null)===parent)).map(t=>{const below=tree(s,t.id);return below?`${t.id}(${below})`:t.id;}).join(' ');
const moved=(id:string,target:string|null,edge:'top'|'bottom'|'center',s=start())=>{const ops=tagMoveOps(s,id,target,edge);if(ops.length){expect(validatePayload({v:1,ops})).toBe(true);applyInPlace(s,tx(2,ops));}return tree(s);};

describe('tag tree',()=>{
 it('reorders, joins another level and nests, taking the tags below along',()=>{
  expect(tree(start())).toBe('work(pc(mac) call) home read');
  expect(moved('read','work','top')).toBe('read work(pc(mac) call) home');
  expect(moved('call','pc','top')).toBe('work(call pc(mac)) home read');
  expect(moved('pc','home','bottom')).toBe('work(call) home pc(mac) read');
  expect(moved('home','pc','top')).toBe('work(home pc(mac) call) read');
  expect(moved('pc','home','center')).toBe('work(call) home(pc(mac)) read');
 });
 it('moves to the top level, last',()=>{expect(moved('pc',null,'center')).toBe('work(call) home read pc(mac)');expect(tagMoveOps(start(),'home',null,'center')).toEqual([]);});
 it('does nothing inside itself, on its own parent, or for a missing tag',()=>{
  const s=start();for(const [id,target] of [['work','work'],['work','pc'],['work','mac'],['pc','work'],['pc','gone'],['gone','pc']])expect(tagMoveOps(s,id,target,'center')).toEqual([]);
  expect(tagMoveOps(s,'work','mac','top')).toEqual([]);
 });
 it('ranks tags that never had one',()=>{const s=start([tag('a',null),tag('b',null),tag('c',null)]);expect(moved('c','a','top',s)).toBe('c a b');});
 it('adds below a tag, last, inheriting its kind',()=>{
  const s=start(),ops=newTagOps(s,'n','新','work');expect(ops).toMatchObject([{fields:{name:'新',parentId:'work'}}]);applyInPlace(s,tx(2,ops));expect(tree(s)).toBe('work(pc(mac) call n) home read');
  expect(newTagOps(s,'x','X','gone')).toEqual([]);
  expect(blankTagInfo(s,'x','read')).toMatchObject({kind:null,effectiveKind:'timer',hasParent:true,parentTimer:true});
  expect(blankTagInfo(s,'x',null)).toMatchObject({kind:'general',effectiveKind:'general',hasParent:false,parentTimer:false});
 });
 it('counts what a delete takes with it',()=>{expect(tagDeleteCount(start(),'work')).toBe(4);expect(tagDeleteCount(start(),'home')).toBe(1);expect(tagDeleteCount(start(),'gone')).toBe(0);});
 it('nests every kind under every kind; a set kind stays, an unset one follows the new parent',()=>{
  const kinds=TAG_KINDS;
  for(const above of kinds)for(const below of [...kinds,null]){
   const s=start([tag('up',null,'B',{kind:above}),tag('down',null,'C',below?{kind:below}:{}),tag('leaf','down','B')]);
   expect(moved('down','up','center',s)).toBe('up(down(leaf))');
   expect([above,below,tagKind(s,'down'),tagKind(s,'leaf')]).toEqual([above,below,below??above,below??above]);
  }
 });
});
