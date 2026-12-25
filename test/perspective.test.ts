import { describe,expect,it } from 'vitest';
import { replay } from '../src/core/state';
import { perspectiveTasks, validRules, validDisplay, type Rules } from '../src/core/perspective';
import { validatePayload } from '../src/core/payload';
import type { Op } from '../src/core/types';

const build=(ops:Op[])=>replay([{id:'base',seq:1,parents:[],hlc:'1760780000000.0000.dev',deviceId:'dev',receivedAt:'',payload:{v:1,ops}}]);
const task=(id:string,location:object,fields:object={},rank='a'):Op=>({op:'create',entity:'task',id,fields:{name:id,location,rank,...fields}});
const state=build([
 {op:'create',entity:'folder',id:'acme',fields:{name:'ACME'}},{op:'create',entity:'folder',id:'site',fields:{name:'Site',parentId:'acme'}},
 {op:'create',entity:'project',id:'p1',fields:{name:'P1',folderId:'site',kind:'parallel',rank:'a'}},
 {op:'create',entity:'project',id:'p2',fields:{name:'P2',folderId:null,kind:'sequential',rank:'b'}},
 {op:'create',entity:'tag',id:'people',fields:{name:'People',kind:'person'}},{op:'create',entity:'tag',id:'amy',fields:{name:'Amy',parentId:'people'}},
 {op:'create',entity:'tag',id:'home',fields:{name:'Home',kind:'place'}},
 task('a',{kind:'project',id:'p1'},{dueAt:'2026-10-18T17:00'},'a'),
 task('b',{kind:'project',id:'p1'},{flagged:true},'b'),
 task('c',{kind:'project',id:'p2'},{dueAt:'2026-10-30T17:00'},'a'),
 task('d',{kind:'project',id:'p2'},{note:'call the vendor'},'b'),
 task('e',{kind:'inbox'},{},'a'),
 task('done',{kind:'project',id:'p1'},{status:'completed'},'c'),
 {op:'tagAdd',taskId:'a',tagId:'amy'},{op:'tagAdd',taskId:'c',tagId:'home'},
]);
const now='2026-10-20T10:00';
const run=(rules:Rules)=>perspectiveTasks(state,rules,now);
describe('perspective rules',()=>{
 it('scopes by folder including subfolders, in outline order, skipping completed by default',()=>{
  expect(run({match:'all',conditions:[{type:'folder',id:'acme'}]})).toEqual(['a','b']);
  expect(run({match:'all',conditions:[{type:'availability',value:'everything'},{type:'folder',id:'acme'}]})).toEqual(['a','b','done']);
 });
 it('matches tags with descendants, tag kinds, untagged and inbox',()=>{
  expect(run({match:'all',conditions:[{type:'tag',id:'people'}]})).toEqual(['a']);
  expect(run({match:'all',conditions:[{type:'tagKind',value:'place'}]})).toEqual(['c']);
  expect(run({match:'all',conditions:[{type:'untagged'},{type:'inbox'}]})).toEqual(['e']);
 });
 it('combines any-groups: due within 7 days (overdue included) or flagged',()=>{
  expect(run({match:'all',conditions:[{match:'any',conditions:[{type:'due',withinDays:7},{type:'flagged',value:true}]}]})).toEqual(['a','b']);
  expect(run({match:'any',conditions:[{type:'text',value:'VENDOR'},{type:'inbox'}]})).toEqual(['e','d']);
 });
 it('applies availability: sequential projects block later actions',()=>{
  expect(run({match:'all',conditions:[{type:'availability',value:'available'},{type:'project',id:'p2'}]})).toEqual(['c']);
  expect(run({match:'all',conditions:[{type:'availability',value:'firstAvailable'}]})).toEqual(['e','c','a']);
 });
 it('handles planned, deferred, status, recently completed, estimate, no due and none-groups',()=>{
  const s=build([
   task('p',{kind:'inbox'},{plannedAt:'2026-10-21T09:00',estimateMinutes:15},'a'),
   task('q',{kind:'inbox'},{deferAt:'2026-10-25T09:00',dueAt:'2026-10-26T17:00'},'b'),
   task('r',{kind:'inbox'},{status:'completed',completedAt:'2026-10-19T08:00'},'c'),
   task('old',{kind:'inbox'},{status:'completed',completedAt:'2026-09-01T08:00'},'d'),
   task('h',{kind:'inbox'},{status:'onHold'},'e'),
  ]);
  const go=(rules:Rules)=>perspectiveTasks(s,rules,now);
  expect(go({match:'all',conditions:[{type:'planned',withinDays:1}]})).toEqual(['p']);
  expect(go({match:'all',conditions:[{type:'deferred',value:true}]})).toEqual(['q']);
  expect(go({match:'all',conditions:[{type:'completed',withinDays:7}]})).toEqual(['r']);
  expect(go({match:'all',conditions:[{type:'status',value:'onHold'}]})).toEqual(['h']);
  expect(go({match:'all',conditions:[{type:'estimate',maxMinutes:30}]})).toEqual(['p']);
  expect(go({match:'all',conditions:[{type:'noDue'},{match:'none',conditions:[{type:'status',value:'onHold'}]}]})).toEqual(['p']);
 });
 it('validates rule trees and display settings',()=>{
  expect(validRules({match:'all',conditions:[{type:'folder',id:'x'},{match:'any',conditions:[{type:'flagged',value:true}]}]})).toBe(true);
  expect(validRules({match:'all',conditions:[{type:'folder'}]})).toBe(false);
  expect(validRules({match:'some',conditions:[]})).toBe(false);
  expect(validRules({match:'all',conditions:[{type:'due',withinDays:-1}]})).toBe(false);
  expect(validDisplay({group:'project',layout:'outline'})).toBe(true);expect(validDisplay({group:'color'})).toBe(false);
  expect(validatePayload({v:1,ops:[{op:'create',entity:'perspective',id:'v',fields:{name:'ACME',icon:'briefcase',color:'#30B0C7',rules:{match:'all',conditions:[{type:'folder',id:'acme'}]},display:{group:'project'}}}]})).toBe(true);
  expect(validatePayload({v:1,ops:[{op:'set',entity:'perspective',id:'v',field:'color',value:'blue'}]})).toBe(false);
 });
});

it('B14 walks ranked folders and projects in preorder rather than comparing ranks across folders',()=>{
 const s=build([
  {op:'create',entity:'folder',id:'f1',fields:{name:'First',rank:'A'}},
  {op:'create',entity:'folder',id:'f2',fields:{name:'Second',rank:'B'}},
  {op:'create',entity:'folder',id:'nested',fields:{parentId:'f1',rank:'B'}},
  {op:'create',entity:'project',id:'p1',fields:{folderId:'f1',rank:'A'}},
  {op:'create',entity:'project',id:'p2',fields:{folderId:'f1',rank:'Z'}},
  {op:'create',entity:'project',id:'pn',fields:{folderId:'nested',rank:'A'}},
  {op:'create',entity:'project',id:'p3',fields:{folderId:'f2',rank:'B'}},
  ...['p1','p2','pn','p3'].map(id=>task('t'+id,{kind:'project',id})),
 ]);
 expect(perspectiveTasks(s,{match:'all',conditions:[]},now)).toEqual(['tp1','tpn','tp2','tp3']);
});
