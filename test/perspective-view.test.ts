import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { perspectiveGroups, perspectiveSections, perspectiveCounts, perspectiveDestinations, perspectiveDefaultProject } from '../src/core/perspective-view';
import type { Op } from '../src/core/types';
const days={today:'2026-11-05',tomorrow:'2026-11-06',weekEnd:'2026-11-08'};
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const make=(ops:Op[])=>replay([{id:'seed',seq:1,deviceId:'d',receivedAt:'',parents:[],hlc:'1.0000.d',payload:{v:1,ops}}]);
const task=(id:string,name:string,location:unknown,extra:object={}):Op=>({op:'create',entity:'task',id,fields:{name,location,...extra}});
const state=make([
 {op:'create',entity:'folder',id:'root',fields:{name:'Root'}},{op:'create',entity:'folder',id:'sub',fields:{name:'Sub',parentId:'root'}},
 {op:'create',entity:'project',id:'p',fields:{name:'P',folderId:'sub'}},{op:'create',entity:'project',id:'q',fields:{name:'Q'}},
 {op:'create',entity:'project',id:'done',fields:{name:'Done',status:'completed'}},
 {op:'create',entity:'tag',id:'t',fields:{name:'T'}},{op:'create',entity:'tag',id:'u',fields:{name:'U'}},
 task('parent','Z parent',{kind:'project',id:'p'},{dueAt:'2026-11-04T17:00'}),
 task('child','A child',{kind:'task',id:'parent'},{dueAt:'2026-11-05T17:00'}),
 task('sibling','B sibling',{kind:'project',id:'p'},{dueAt:'2026-11-06T17:00'}),
 task('other','C other',{kind:'project',id:'q'},{dueAt:'2026-11-07T17:00'}),
 task('later','D later',{kind:'inbox'},{dueAt:'2026-12-01T17:00'}),task('none','E none',{kind:'inbox'}),
 task('finished','Finished',{kind:'project',id:'done'}),
 {op:'tagAdd',taskId:'child',tagId:'t'},{op:'tagAdd',taskId:'child',tagId:'u'},{op:'tagAdd',taskId:'sibling',tagId:'t'},
]);
const items=['parent','child','sibling','other','later','none'].map(id=>state.entities.task[id]);
describe('shared perspective presentation',()=>{
 it('groups projects and sorts siblings by name without detaching children',()=>{
  const groups=perspectiveGroups(state,items,{group:'project',sort:'name'},days,compare);
  expect(groups[0].rows.map(r=>[r.item.id,r.depth])).toEqual([['sibling',0],['parent',0],['child',1]]);
  expect(groups.map(g=>g.key)).toEqual(['p','q','inbox']);
 });
 it('keeps missing-parent context per tag group and counts unique tasks',()=>{
  const groups=perspectiveGroups(state,items,{group:'tag'},days,compare);
  const child=groups.find(g=>g.key==='t')!.rows.find(r=>r.item.id==='child')!;
  expect(child.depth).toBe(0);expect(child.parentName).toBe('Z parent');
  expect(perspectiveCounts(state,groups)).toEqual({taskCount:6,projectCount:2});
 });
 it('buckets due dates using host calendar boundaries and supports no grouping',()=>{
  expect(perspectiveGroups(state,items,{group:'due'},days,compare).map(g=>g.key)).toEqual(['overdue','today','tomorrow','week','later','noDue']);
  expect(perspectiveGroups(state,items,{group:'none'},days,compare).map(g=>g.key)).toEqual(['none']);
 });
 it('flat layout keeps leaves, sorted by due, and retains parent context',()=>{
  const groups=perspectiveGroups(state,items,{group:'none',layout:'flat',sort:'due'},days,compare);
  expect(groups[0].rows.map(r=>r.item.id)).toEqual(['child','sibling','other','later','none']);
  expect(groups[0].rows[0]).toMatchObject({depth:0,parentName:'Z parent'});
 });
 it('folding does not change complete-result counts and scoped sections omit ancestors',()=>{
  const all=perspectiveGroups(state,items,{group:'project'},days,compare);
  const folded=perspectiveGroups(state,items,{group:'project'},days,compare,new Set(['parent']));
  expect(folded[0].rows.some(r=>r.item.id==='child')).toBe(false);
  expect(perspectiveCounts(state,all).taskCount).toBe(6);
  expect(perspectiveSections(state,[all[0]],{kind:'project',id:'p'})).toEqual([{id:'group:p',kind:'group',name:'P',depth:0,groupKey:'p'}]);
  expect(perspectiveSections(state,[all[0]],{kind:'folder',id:'root'}).map(s=>[s.id,s.depth])).toEqual([['folder:sub',0],['group:p',1]]);
  expect(perspectiveSections(state,[all[0]],null).map(s=>s.id)).toEqual(['folder:root','folder:sub','group:p']);
 });
 it('new actions default to the inbox unless the rules name a project or folder, like the web',()=>{
  const rules=(conditions:unknown[],match:'all'|'any'='all')=>({match,conditions}) as Parameters<typeof perspectiveDefaultProject>[1];
  expect(perspectiveDefaultProject(state,rules([{type:'flagged',value:true}]))).toBeNull();
  expect(perspectiveDefaultProject(state,rules([{type:'tag',id:'t'}]))).toBeNull();
  expect(perspectiveDefaultProject(state,rules([{type:'project',id:'q'}]))).toBe('q');
  expect(perspectiveDefaultProject(state,rules([{type:'project',id:'done'}]))).toBeNull();
  expect(perspectiveDefaultProject(state,rules([{type:'folder',id:'root'}]))).toBe('p');
  expect(perspectiveDefaultProject(state,rules([{type:'project',id:'q'}],'any'))).toBeNull();
 });
 it('destinations use outline order, deduplicate, exclude finished projects and keep full paths',()=>{
  expect(perspectiveDestinations(state,[items[0]],perspectiveGroups(state,[items[0]],{layout:'flat'},days,compare))).toEqual([]);
  expect(perspectiveDestinations(state,[...items,state.entities.task.finished])).toEqual([{id:'p',name:'P',path:'Root › Sub › P'},{id:'q',name:'Q',path:'Q'}]);
 });
});
