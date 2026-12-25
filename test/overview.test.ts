import { describe, expect, it } from 'vitest';
import { overview } from '../src/core/overview';
import { replay } from '../src/core/state';
import type { Entity, Location, Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const now='2026-10-19T12:00',soonBefore='2026-10-22T12:00';
const create=(entity:Entity,id:string,fields:Record<string,unknown>):Op=>({op:'create',entity,id,fields:{name:id,...fields}});
const task=(id:string,location:Location,fields:Record<string,unknown>={}):Op=>create('task',id,{location,...fields});
const run=(ops:Op[],projectId?:string,options:{details?:boolean;activeOnly?:boolean}={})=>{
 const tx:StoredTransaction={seq:1,id:'base',deviceId:'test',parents:[],hlc:'1',receivedAt:'',payload:{v:1,ops}};
 return overview(replay([tx]),{now,soonBefore,projectId,...options});
};
describe('overview',()=>{
 it('counts remaining leaves, deferrals, due boundaries, flags, and inbox',()=>{
  const result=run([
   create('project','p',{kind:'parallel'}),task('group',{kind:'project',id:'p'}),
   task('late',{kind:'task',id:'group'},{deferAt:'2026-10-20T00:00',dueAt:'2026-10-19T11:59',flagged:true}),
   task('now',{kind:'project',id:'p'},{dueAt:now}),task('soon',{kind:'project',id:'p'},{dueAt:soonBefore}),
   task('inbox',{kind:'inbox'},{dueAt:'2026-10-19T11:59',flagged:true})
  ]);
  expect(result.projects[0]).toMatchObject({remaining:3,available:2,overdue:1,dueSoon:1,flagged:1,nextAction:{id:'now',name:'now'}});
  expect(result.inbox).toMatchObject({remaining:1,available:1,overdue:1,flagged:1,nextAction:{id:'inbox',name:'inbox'}});
 });
 it('respects sequential first subtree, task ancestors, and single actions',()=>{
  const result=run([
   create('project','p',{kind:'sequential'}),create('project','s',{kind:'singleActions'}),
   task('second',{kind:'project',id:'p'},{rank:'b'}),task('first',{kind:'project',id:'p'},{rank:'a'}),
   task('child',{kind:'task',id:'first'}),task('heldChild',{kind:'task',id:'first'},{status:'onHold'}),
   task('single',{kind:'project',id:'s'})
  ]);
  expect(result.projects.find(p=>p.id==='p')).toMatchObject({remaining:3,available:1,nextAction:{id:'child',name:'child'}});
  expect(result.projects.find(p=>p.id==='s')).toMatchObject({available:1});
  expect(result.projects.find(p=>p.id==='s')).not.toHaveProperty('nextAction');
 });
 it('blocks future project defer and held projects without losing remaining',()=>{
  const result=run([create('project','deferred',{deferAt:'2026-10-20T00:00'}),create('project','held',{status:'onHold'}),
   task('a',{kind:'project',id:'deferred'}),task('b',{kind:'project',id:'held'})]);
  for(const project of result.projects)expect(project).toMatchObject({remaining:1,available:0});
 });
 it('blocks held tags and their descendants, and ignores deleted tags',()=>{
  const result=run([
   create('project','p',{}),create('tag','root',{status:'onHold'}),create('tag','child',{parentId:'root'}),
   create('tag','deleted',{}),{op:'delete',entity:'tag',id:'deleted'},
   task('a',{kind:'project',id:'p'}),task('b',{kind:'project',id:'p'}),task('c',{kind:'project',id:'p'}),
   {op:'tagAdd',taskId:'a',tagId:'root'},{op:'tagAdd',taskId:'b',tagId:'child'},{op:'tagAdd',taskId:'c',tagId:'deleted'}
  ]);
  expect(result.projects[0]).toMatchObject({remaining:3,available:1});
  expect(result.tags!.find(t=>t.id==='root')).toMatchObject({status:'onHold',available:0});
  expect(result.tags!.find(t=>t.id==='child')).toMatchObject({available:0});
  expect(result.tags!.some(t=>t.id==='deleted')).toBe(false);
 });
 it('excludes closed, deleted, and nested descendants; scopes one project',()=>{
  const ops:Op[]=[create('project','p',{}),create('project','q',{}),
   task('done',{kind:'project',id:'p'},{completedAt:now}),task('doneChild',{kind:'task',id:'done'}),
   task('dropped',{kind:'project',id:'p'},{status:'dropped'}),task('droppedChild',{kind:'task',id:'dropped'}),
   task('deleted',{kind:'project',id:'p'}),{op:'delete',entity:'task',id:'deleted'},task('deletedChild',{kind:'task',id:'deleted'}),
   task('good',{kind:'project',id:'p'}),task('other',{kind:'project',id:'q'})];
  const result=run(ops,'p');
  expect(result.projects).toHaveLength(1);
  expect(result.projects[0]).toMatchObject({id:'p',remaining:1,available:1,nextAction:{id:'good',name:'good'}});
  expect(result).not.toHaveProperty('inbox');expect(result).not.toHaveProperty('tags');
 });
 it('uses outline order, ancestor defer, project sorting, and descendant tag counts',()=>{
  const result=run([
   create('folder','f',{name:'Folder'}),create('project','z',{rank:'b'}),create('project','a',{folderId:'f'}),
   create('project','d',{status:'dropped'}),create('tag','root',{}),create('tag','child',{parentId:'root'}),
   task('later',{kind:'project',id:'z'},{rank:'b'}),task('parent',{kind:'project',id:'z'},{rank:'a',deferAt:'2026-10-20T00:00'}),
   task('blocked',{kind:'task',id:'parent'}),task('good',{kind:'project',id:'z'},{rank:'c'}),
   task('tagged',{kind:'project',id:'a'}),{op:'tagAdd',taskId:'tagged',tagId:'child'},
   task('hidden',{kind:'project',id:'d'})
  ]);
  expect(result.projects.map(p=>p.id)).toEqual(['z','a']);
  expect(result.projects[0]).toMatchObject({remaining:3,available:2,nextAction:{id:'later',name:'later'}});
  expect(result.tags!.find(t=>t.id==='root')?.available).toBe(1);
 });
 it('adds due and flagged rows only with details',()=>{
  const ops:Op[]=[create('project','p',{name:'Project'}),task('group',{kind:'project',id:'p'},{name:'Group',dueAt:'2026-10-19T09:00'}),
   task('child',{kind:'task',id:'group'},{dueAt:'2026-10-21T09:00',flagged:true}),task('late',{kind:'project',id:'p'},{dueAt:'2026-10-18T09:00'}),
   task('far',{kind:'project',id:'p'},{dueAt:soonBefore,flagged:true}),task('done',{kind:'project',id:'p'},{dueAt:'2026-10-18T09:00',flagged:true,status:'completed'}),
   task('inbox',{kind:'inbox'},{dueAt:'2026-10-20T09:00'})];
  expect(run(ops)).not.toHaveProperty('due');expect(run(ops)).not.toHaveProperty('flagged');
  const result=run(ops,undefined,{details:true});
  expect(result.due).toEqual([
   {id:'late',name:'late',dueAt:'2026-10-18T09:00',projectName:'Project'},
   {id:'inbox',name:'inbox',dueAt:'2026-10-20T09:00'},
   {id:'child',name:'child',dueAt:'2026-10-21T09:00',projectName:'Project',parentName:'Group'}
  ]);
  expect(result.flagged!.map(row=>row.id).sort()).toEqual(['child','far']);
  expect(run(ops,'p',{details:true}).due!.map(row=>row.id)).toEqual(['late','child']);
 });
 it('keeps only projects that need attention and omits tags with activeOnly',()=>{
  const result=run([
   create('project','due',{}),create('project','flag',{}),create('project','next',{}),create('project','single',{kind:'singleActions'}),
   create('project','held',{status:'onHold'}),create('project','empty',{}),create('tag','t',{}),
   task('a',{kind:'project',id:'due'},{dueAt:'2026-10-21T09:00',deferAt:'2026-10-25T00:00'}),task('b',{kind:'project',id:'flag'},{flagged:true,deferAt:'2026-10-25T00:00'}),
   task('c',{kind:'project',id:'next'}),task('d',{kind:'project',id:'single'}),task('e',{kind:'project',id:'held'})
  ],undefined,{activeOnly:true});
  expect(result.projects.map(p=>p.id).sort()).toEqual(['due','flag']);
  expect(result).not.toHaveProperty('tags');expect(result.inbox).toMatchObject({remaining:0});
 });
});
