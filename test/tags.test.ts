import { describe,expect,it } from 'vitest';
import { replay } from '../src/core/state';
import { tagKind, tagGlyph } from '../src/core/tags';
import { validatePayload } from '../src/core/payload';
import type { Op } from '../src/core/types';

const log=(ops:Op[])=>replay([{id:'base',seq:1,parents:[],hlc:'1760780000000.0000.dev',deviceId:'dev',payload:{v:1,ops},receivedAt:0} as never]);
describe('tag kinds',()=>{
 it('inherits the nearest explicit kind and defaults to general',()=>{
  const s=log([{op:'create',entity:'tag',id:'people',fields:{name:'People',kind:'person'}},{op:'create',entity:'tag',id:'acme',fields:{name:'ACME',parentId:'people'}},{op:'create',entity:'tag',id:'home',fields:{name:'Home',parentId:'acme',kind:'place'}},{op:'create',entity:'tag',id:'misc',fields:{name:'Misc'}}]);
  expect(tagKind(s,'people')).toBe('person');expect(tagKind(s,'acme')).toBe('person');
  expect(tagKind(s,'home')).toBe('place');expect(tagKind(s,'misc')).toBe('general');expect(tagKind(s,'missing')).toBe('general');
 });
 it('stops on parent cycles',()=>{
  const s=log([{op:'create',entity:'tag',id:'a',fields:{parentId:'b'}},{op:'create',entity:'tag',id:'b',fields:{parentId:'a'}}]);
  expect(tagKind(s,'a')).toBe('general');
 });
 it('validates tag kind separately from project kind',()=>{
  const set=(entity:string,value:unknown)=>validatePayload({v:1,ops:[{op:'set',entity,id:'x',field:'kind',value}]});
  expect(set('tag','person')).toBe(true);expect(set('tag',null)).toBe(true);expect(set('tag','parallel')).toBe(false);
  expect(set('project','parallel')).toBe(true);expect(set('project','person')).toBe(false);
 });
 it('validates tag note and place',()=>{
  const set=(field:string,value:unknown)=>validatePayload({v:1,ops:[{op:'set',entity:'tag',id:'x',field,value}]});
  expect(set('note','說明')).toBe(true);expect(set('place',null)).toBe(true);
  expect(set('place',{address:'台北市信義區市府路1號'})).toBe(true);expect(set('place',{lat:25.03,lng:121.56})).toBe(true);
  expect(set('place',{lat:25.03})).toBe(false);expect(set('place',{lat:91,lng:0})).toBe(false);expect(set('place',{})).toBe(false);
  expect(set('place',{address:'x',zoom:3})).toBe(false);
  expect(validatePayload({v:1,ops:[{op:'set',entity:'task',id:'x',field:'place',value:null}]})).toBe(false);
 });
});

it('shares web glyph selection for inherited kinds, groups, places and deleted children',()=>{
 const s=log([{op:'create',entity:'tag',id:'people',fields:{kind:'person'}},{op:'create',entity:'tag',id:'person',fields:{parentId:'people'}},{op:'create',entity:'tag',id:'place',fields:{kind:'place'}},{op:'create',entity:'tag',id:'general',fields:{}},{op:'create',entity:'tag',id:'child',fields:{parentId:'general'}}]);
 expect(tagGlyph(s,'people')).toBe('people');expect(tagGlyph(s,'person')).toBe('person');expect(tagGlyph(s,'place')).toBe('pin');expect(tagGlyph(s,'general')).toBe('tag-group');expect(tagGlyph(s,'child')).toBe('tag');
 s.entities.tag.person.deleted=true;s.entities.tag.child.deleted=true;
 expect(tagGlyph(s,'people')).toBe('person');expect(tagGlyph(s,'general')).toBe('tag');
});
