import { describe,it,expect } from 'vitest';
import { replay } from '../src/core/state';
import type { Item } from '../src/core/types';
import { filterPerspectiveScope,projectFolderPath,hashFor,parseHash,notificationResultTime } from '../src/web/view-logic';
const item=(id:string,fields:Record<string,unknown>,tags:string[]=[]):Item=>({id,tags,deleted:false,fields:Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,{value,hlc:'0',txId:'x',seq:1}]))});
describe('perspective selection',()=>{
 it('round trips scope and task independently with encoded IDs',()=>{
  for(const kind of ['folder','project','tag'] as const)for(const selected of [null,'task / 中文']){
   const scope={kind,id:'scope / 中文'},view='perspective:work / 中文';
   expect(parseHash(hashFor(view,selected,scope))).toEqual({view,selected,scope});
  }
  expect(parseHash('#/project/p/scope/folder/f')).toEqual({view:'inbox',selected:null});
 });
 it('intersects only matched tasks, includes descendants and excludes inbox/unrelated projects',()=>{
  const state=replay([]);state.entities.folder.f=item('f',{});state.entities.folder.sub=item('sub',{parentId:'f'});
  state.entities.project.p=item('p',{folderId:'sub'});state.entities.project.q=item('q',{});
  state.entities.tag.tag=item('tag',{});state.entities.tag.subtag=item('subtag',{parentId:'tag'});
  const tasks=[item('parent',{location:{kind:'project',id:'p'}}),item('child',{location:{kind:'task',id:'parent'}},['subtag']),item('other',{location:{kind:'project',id:'q'}}),item('inbox',{location:{kind:'inbox'}})];
  for(const t of tasks)state.entities.task[t.id]=t;
  const before=JSON.stringify(state);
  expect(filterPerspectiveScope(state,tasks,{kind:'folder',id:'f'}).map(t=>t.id)).toEqual(['parent','child']);
  expect(filterPerspectiveScope(state,[tasks[1]],{kind:'project',id:'p'}).map(t=>t.id)).toEqual(['child']);
  expect(filterPerspectiveScope(state,tasks,{kind:'tag',id:'tag'}).map(t=>t.id)).toEqual(['child']);
  expect(projectFolderPath(state,'p').map(f=>f.id)).toEqual(['f','sub']);
  expect(filterPerspectiveScope(state,tasks,{kind:'project',id:'missing'})).toEqual([]);
  expect(JSON.stringify(state)).toBe(before);
  state.entities.tag.tag.deleted=true;expect(filterPerspectiveScope(state,tasks,{kind:'tag',id:'tag'})).toEqual([]);
 });
 it('formats Taipei result time across midnight and year boundaries, regardless of host timezone',()=>{
  const now=new Date('2026-10-20T12:00:00Z');
  expect(notificationResultTime('2026-10-20T12:33:35.152Z',now)).toBe('10/20 20:33');
  expect(notificationResultTime('2025-12-31T17:03:00Z',now)).toBe('1/1 01:03');
  expect(notificationResultTime('2025-01-01T00:01:00Z',now)).toBe('2025/1/1 08:01');
  expect(notificationResultTime('invalid',now)).toBe('invalid');
 });
});
