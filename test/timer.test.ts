import { describe,expect,it } from 'vitest';
import { replay } from '../src/core/state';
import { tagGlyph,tagKind } from '../src/core/tags';
import { tagEditOps,tagInfo } from '../src/core/tag-edit';
import { allTaskTimers,taggedSequences,tagTimerUrl,taskTimers,timerNote,timerSequenceId,timerStartUrl,timerTagOps } from '../src/core/timer';
import { isTimerUrl,MAX_URL_LENGTH,noteUrls,normalizeTimerUrl } from '../src/core/url';
import { newTagOps } from '../src/core/task-detail';
import { validatePayload } from '../src/core/payload';
import type { Op } from '../src/core/types';

const log=(ops:Op[])=>replay([{id:'base',seq:1,parents:[],hlc:'1760780000000.0000.dev',deviceId:'dev',payload:{v:1,ops},receivedAt:0} as never]);
const dev='stepwise://start?id=0EC76524-9F83-426F-9C00-5978E531CDCA',write='stepwise://start?id=11111111-2222-4333-8444-555555555555';
const tag=(id:string,fields:Record<string,unknown>):Op=>({op:'create',entity:'tag',id,fields:{name:id,...fields}});
const task=(id:string,name:string,location:unknown,fields:Record<string,unknown>={}):Op=>({op:'create',entity:'task',id,fields:{name,location,...fields}});
const on=(taskId:string,tagId:string):Op=>({op:'tagAdd',taskId,tagId});
const base:Op[]=[{op:'create',entity:'project',id:'p',fields:{name:'Stepwise 開發'}},tag('dev',{kind:'timer',timerUrl:dev}),tag('write',{kind:'timer',timerUrl:write}),tag('pc',{})];
const noteOf=(url:string)=>decodeURIComponent(/[?&]note=([^&#]*)/.exec(url)![1]);

describe('stepwise links',()=>{
 it('accepts only start links that name a sequence',()=>{
  for(const ok of [dev,`${dev}&note=x`,'stepwise://start/?id=1','STEPWISE://start?note=a&id=1'])expect(isTimerUrl(ok)).toBe(true);
  for(const bad of ['stepwise://start','stepwise://start?id=','stepwise://open?id=1','https://example.com/?id=1','stepwise://start?id=a b',null,3])expect(isTimerUrl(bad)).toBe(false);
  expect(normalizeTimerUrl(`  ${dev}\n`)).toBe(dev);expect(normalizeTimerUrl(' ')).toBeNull();expect(normalizeTimerUrl('example.com')).toBeUndefined();
  const set=(entity:string,value:unknown)=>validatePayload({v:1,ops:[{op:'set',entity,id:'x',field:'timerUrl',value}]});
  expect(set('tag',dev)).toBe(true);expect(set('tag',null)).toBe(true);expect(set('tag','https://example.com')).toBe(false);expect(set('task',dev)).toBe(false);
 });
 it('adds project:task, Inbox:task, and the top project for a subtask',()=>{
  const s=log([...base,task('a','修登入問題',{kind:'project',id:'p'}),task('b','寫測試 & 100%',{kind:'task',id:'a'}),task('c','買牛奶',{kind:'inbox'})]);
  expect(timerNote(s,'a')).toBe('Stepwise 開發:修登入問題');expect(timerNote(s,'c')).toBe('Inbox:買牛奶');
  const url=timerStartUrl(s,'b',dev);expect(noteOf(url)).toBe('Stepwise 開發:寫測試 & 100%');expect(url).toContain('%20');expect(url).not.toMatch(/[\s+]/);
 });
 it('keeps a typed note, replaces an empty one, and leaves other links alone',()=>{
  const s=log([...base,task('a','A',{kind:'inbox'})]);
  expect(timerStartUrl(s,'a',`${dev}&note=mine`)).toBe(`${dev}&note=mine`);
  expect(timerStartUrl(s,'a',`${dev}&note=`)).toBe(`${dev}&note=Inbox%3AA`);
  expect(timerStartUrl(s,'a',`${dev}#x`)).toBe(`${dev}&note=Inbox%3AA#x`);
  expect(timerStartUrl(s,'a','https://example.com/?id=1')).toBe('https://example.com/?id=1');
 });
 it('survives half an emoji and stays inside the link length limit',()=>{
  const s=log([task('a','x\ud83d',{kind:'inbox'}),task('b','長😀'.repeat(900),{kind:'inbox'})]);
  expect(noteOf(timerStartUrl(s,'a',dev))).toBe('Inbox:x');
  const url=timerStartUrl(s,'b',dev);expect(url.length).toBeLessThanOrEqual(MAX_URL_LENGTH);expect(url.length).toBeGreaterThan(MAX_URL_LENGTH-30);expect(noteOf(url).startsWith('Inbox:長😀')).toBe(true);
 });
});
describe('timer tags',()=>{
 it('is its own kind and glyph, and children inherit kind and link',()=>{
  const s=log([...base,tag('child',{parentId:'dev'}),tag('plain',{parentId:'dev',kind:'general'})]);
  expect(tagKind(s,'child')).toBe('timer');expect(tagGlyph(s,'child')).toBe('timer');expect(tagGlyph(s,'dev')).toBe('timer');
  expect(tagTimerUrl(s,'child')).toBe(dev);expect(tagTimerUrl(s,'plain')).toBeNull();
 });
 it('ignores the link once the tag is another kind, and stops on parent cycles',()=>{
  const s=log([tag('a',{kind:'place',timerUrl:dev}),tag('b',{kind:'timer',parentId:'c'}),tag('c',{kind:'timer',parentId:'b'})]);
  expect(tagTimerUrl(s,'a')).toBeNull();expect(tagTimerUrl(s,'b')).toBeNull();
 });
 it('lists every timer of an unfinished task next to its web link',()=>{
  const s=log([...base,task('two','T',{kind:'inbox'},{url:'https://example.com'}),on('two','dev'),on('two','write'),on('two','pc'),
   task('own','O',{kind:'inbox'},{url:dev}),on('own','dev'),task('old','L',{kind:'inbox'},{url:write}),task('done','D',{kind:'inbox'},{status:'completed'}),on('done','dev'),task('none','N',{kind:'inbox'}),on('none','pc')]);
  expect(taskTimers(s,'two').map(x=>x.id).sort()).toEqual(['dev','write']);
  expect(taskTimers(s,'own')).toHaveLength(1);expect(taskTimers(s,'old')).toMatchObject([{id:'link',name:''}]);
  expect(taskTimers(s,'done')).toEqual([]);expect(Object.keys(allTaskTimers(s)).sort()).toEqual(['old','own','two']);
 });
 it('drops deleted and dropped tags',()=>{
  const s=log([...base,task('t','T',{kind:'inbox'}),on('t','dev'),on('t','write'),{op:'delete',entity:'tag',id:'dev'},{op:'set',entity:'tag',id:'write',field:'status',value:'dropped'}]);
  expect(taskTimers(s,'t')).toEqual([]);
 });
 it('edits the link through tag info',()=>{
  const s=log(base);
  expect(tagInfo(s,'dev')).toMatchObject({kind:'timer',timerUrl:dev});expect(tagInfo(s,'pc')).toMatchObject({timerUrl:'',parentTimer:false});
  expect(tagEditOps(s,'dev','timerUrl',` ${write} `)).toEqual([{op:'set',entity:'tag',id:'dev',field:'timerUrl',value:write}]);
  expect(tagEditOps(s,'dev','timerUrl','')).toEqual([{op:'set',entity:'tag',id:'dev',field:'timerUrl',value:null}]);
  expect(tagEditOps(s,'dev','timerUrl','example.com')).toEqual([]);expect(tagEditOps(s,'pc','timerUrl','')).toEqual([]);
 });
});
it('finds stepwise links in notes',()=>{expect(noteUrls(`先看 ${dev}。`)).toEqual([dev]);});

describe('tags from the Stepwise list',()=>{
 const A='0EC76524-9F83-426F-9C00-5978E531CDCA',B='22222222-2222-4333-8444-555555555555',C='33333333-2222-4333-8444-555555555555';
 it('reads the sequence of a link in capitals',()=>{
  expect(timerSequenceId(`stepwise://start?note=x&id=${A.toLowerCase()}`)).toBe(A);expect(timerSequenceId('https://example.com/?id=1')).toBeNull();expect(timerSequenceId(null)).toBeNull();
 });
 it('lists sequences that have a tag, not deleted tags or tags of another kind',()=>{
  const link=(id:string)=>`stepwise://start?id=${id}`;
  const s=log([tag('a',{kind:'timer',timerUrl:link(A.toLowerCase())}),tag('b',{kind:'timer',timerUrl:link(B)}),tag('c',{kind:'general',timerUrl:link(C)}),{op:'delete',entity:'tag',id:'b'}]);
  expect(taggedSequences(s)).toEqual([A]);
 });
 it('creates tags in order, skips tagged and repeated sequences, and numbers a name in use',()=>{
  const s=log([tag('寫作',{rank:'V'}),tag('dev',{kind:'timer',timerUrl:dev,rank:'W'})]);
  const ops=timerTagOps(s,[{id:A,name:'開發',tagId:'n0'},{id:B.toLowerCase(),name:' 寫作 ',tagId:'n1'},{id:B,name:'again',tagId:'n2'},{id:C,name:'寫作',tagId:'n3'},{id:'x y',name:'bad',tagId:'n4'}]);
  expect(ops.map(op=>op.op==='create'&&[op.id,op.fields.name,op.fields.kind,op.fields.timerUrl])).toEqual([['n1','寫作 2','timer',`stepwise://start?id=${B}`],['n3','寫作 3','timer',`stepwise://start?id=${C}`]]);
  expect(validatePayload({v:1,ops})).toBe(true);
  const ranks=ops.map(op=>String(op.op==='create'&&op.fields.rank));expect(ranks[0]>'W').toBe(true);expect(ranks[1]>ranks[0]).toBe(true);
  expect(timerTagOps(s,[])).toEqual([]);expect(timerTagOps(s,[{id:A,name:'x',tagId:'n'}])).toEqual([]);
 });
 it('gives a tag without a usable name one',()=>{
  const ops=timerTagOps(log([]),[{id:A,name:'  ',tagId:'a'},{id:B,name:'a › b',tagId:'b'}]);
  expect(ops.map(op=>op.op==='create'&&op.fields.name)).toEqual(['Stepwise','a > b']);
 });
});

describe('new tag on the tags page',()=>{
 it('adds a trimmed top-level tag last, and refuses an empty, taken or split name',()=>{
  const s=log([tag('Home',{rank:'V'})]),ops=newTagOps(s,'n',' 電腦 ');
  expect(ops).toMatchObject([{op:'create',entity:'tag',id:'n',fields:{name:'電腦',status:'active'}}]);
  expect(String(ops[0].op==='create'&&ops[0].fields.rank)>'V').toBe(true);expect(validatePayload({v:1,ops})).toBe(true);
  for(const name of ['  ','home','a › b'])expect(newTagOps(s,'n',name)).toEqual([]);
 });
});
