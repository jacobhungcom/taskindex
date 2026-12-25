import { expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { completedItems, completionGroups, completionMetadata, deletedEntityGroups, deletedItems, conflictItems } from '../src/core/settings';
import type { StoredTransaction } from '../src/protocol';
import type { Op } from '../src/core/types';
const create = (entity: 'task'|'project'|'folder'|'tag', id:string, fields:Record<string,unknown>):Op => ({op:'create',entity,id,fields:{name:id,...fields}});
const tx = (seq:number,id:string,parents:string[],ops:Op[]):StoredTransaction => ({seq,id,parents,hlc:`${seq}.0000.d`,deviceId:id,receivedAt:'',payload:{v:1,ops}});
it('settings excludes tombstones and honors explicit status before legacy completedAt; nested metadata and absent dates',()=>{
 const s=replay([tx(1,'base',[],[create('project','p',{}),create('task','parent',{location:{kind:'project',id:'p'}}),create('task','a',{location:{kind:'task',id:'parent'},completedAt:'2026-10-25T10:00'}),create('task','b',{status:'dropped'}),create('task','c',{status:'active',completedAt:'2026-10-24T10:00'}),create('task','d',{status:'completed'}),create('folder','f',{}),create('tag','t',{})]),tx(2,'delete',['base'],[{op:'delete',entity:'task',id:'d'},{op:'delete',entity:'folder',id:'f'},{op:'delete',entity:'tag',id:'t'}])]);
 expect(completedItems(s).map(i=>i.id)).toEqual(['a','b']);
 expect(completionGroups(completedItems(s)).map(g=>g.items.map(i=>i.id))).toEqual([['a'],['b']]);
 expect(completionMetadata(s,s.entities.task.a)).toEqual({projectName:'p',date:'2026-10-25T10:00'});
 expect(completionMetadata(s,s.entities.task.b)).toEqual({projectName:'',date:''});
 expect(deletedEntityGroups(s).map(g=>[g.entity,g.items.length])).toEqual([['project',0],['folder',1],['tag',1]]);
 expect(deletedItems(s,'task').map(i=>i.id)).toEqual(['d']);
});
it('conflicts preserve both versions, device origins, adopted value and missing target fallback without mutations',()=>{
 const s=replay([tx(1,'base',[],[create('task','a',{})]),tx(2,'A',['base'],[{op:'set',entity:'task',id:'a',field:'name',value:'First'}]),tx(3,'B',['base'],[{op:'set',entity:'task',id:'a',field:'name',value:'Second'}])]);
 const before=JSON.stringify(s), rows=conflictItems(s);
 expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({name:'Second',field:'name',loser:{deviceID:'A',value:'"First"'},winner:{deviceID:'B',value:'"Second"'}});
 expect(JSON.stringify(s)).toBe(before);
 s.conflicts.push({entity:'task',id:'missing',field:'location'});
 expect(conflictItems(s)[1]).toMatchObject({name:'missing',winner:{present:false,value:'""'}});
});

it('formats iOS conflict values without JSON, with shared repeat summaries and stable field aliases', async()=>{
 const { conflictFieldKey, conflictValue, settingsConflictItems } = await import('../src/core/settings');
 const { repeatSummary } = await import('../src/core/repeat-summary');
 const repeat = {method:'fixed' as const,series:'series',occurrence:0,rule:{freq:'weekly' as const,interval:1,weekdays:[1,4]}};
 expect(conflictFieldKey('title')).toBe('name');expect(conflictFieldKey('due')).toBe('dueAt');expect(conflictFieldKey('note')).toBe('note');expect(conflictFieldKey('futureField')).toBeNull();
 expect(conflictValue('note','First\nSecond','zh-TW')).toBe('First\nSecond');
 expect(conflictValue('due','2026-10-27T09:30','en')).toBe('2026-10-27 09:30');
 expect(conflictValue('note','2026-10-27T09:30','en')).toBe('2026-10-27T09:30');
 for(const language of ['en','zh-TW'] as const) expect(conflictValue('repeat',repeat,language)).toBe(repeatSummary(repeat,language));
 expect(conflictValue('repeat',{invalid:true},'zh-TW')).toBe('（重複規則）');
 expect(conflictValue('repeat',{invalid:true},'en')).toBe('(Repeat rule)');
 expect(conflictValue('location',{kind:'inbox'},'zh-TW')).toBe('（結構化內容）');
 expect(conflictValue('flagged',false,'en')).toBe('false');expect(conflictValue('repeat',null,'en')).toBe('');
 const s=replay([tx(1,'base',[],[create('task','a',{})]),tx(2,'A',['base'],[{op:'set',entity:'task',id:'a',field:'note',value:'First'}]),tx(3,'B',['base'],[{op:'set',entity:'task',id:'a',field:'note',value:'Second'}])]);
 expect(settingsConflictItems(s,'zh-TW')[0]).toMatchObject({fieldKey:'note',loser:{value:'First',deviceID:'A'},winner:{value:'Second',deviceID:'B'}});
 // The web projection must retain its existing quoted JSON strings.
 expect(conflictItems(s)[0].winner.value).toBe('"Second"');
});
it('iOS conflict rows name a missing item with an empty name and give an unreadable change its own field key', async()=>{
 const { settingsConflictItems } = await import('../src/core/settings');
 const s=replay([tx(1,'base',[],[create('task','a',{})]),tx(2,'A',['base'],[{op:'set',entity:'task',id:'a',field:'note',value:'First'}]),tx(3,'B',['base'],[{op:'set',entity:'task',id:'a',field:'note',value:'Second'}])]);
 expect(settingsConflictItems(s,'en')[0]).toMatchObject({missing:false,fieldKey:'note'});
 s.conflicts.push({entity:'project',id:'project-gone',field:'nextReviewAt'} as never,{entity:'task',id:'',field:'payload',reason:'格式不支援'} as never);
 const rows=settingsConflictItems(s,'en');
 expect(rows[1]).toMatchObject({name:'',missing:true,fieldKey:'nextReviewAt',action:null});
 expect(rows[2]).toMatchObject({name:'',missing:true,fieldKey:'payload',action:null,winner:{present:false},loser:{present:false}});
});
it('deleted subtitles count the exact restore batch including earlier ancestors, excluding the selected item', async()=>{
 const { deletedMetadata } = await import('../src/core/settings');
 const { applyInPlace } = await import('../src/core/state');
 const s=replay([tx(1,'base',[],[create('folder','f',{}),create('project','p',{folderId:'f'}),create('task','a',{location:{kind:'project',id:'p'}}),create('task','b',{location:{kind:'task',id:'a'}}),create('tag','t',{})]),tx(2,'folder-delete',['base'],[{op:'delete',entity:'folder',id:'f'}]),tx(3,'batch-delete',['folder-delete'],[{op:'delete',entity:'project',id:'p'},{op:'delete',entity:'task',id:'a'},{op:'delete',entity:'task',id:'b'},{op:'delete',entity:'tag',id:'t'}])]);
 expect(deletedMetadata(s,'task',s.entities.task.b,{'batch-delete':'2026-10-26T23:45'})).toEqual({deletedAt:'2026-10-26 23:45',childCount:4});
 expect(deletedMetadata(s,'folder',s.entities.folder.f,{})).toEqual({deletedAt:'',childCount:0});
 expect(deletedMetadata(s,'tag',s.entities.tag.t,{'batch-delete':'invalid'})).toEqual({deletedAt:'',childCount:4});
 applyInPlace(s,tx(4,'restore-one',['batch-delete'],[{op:'restore',entity:'tag',id:'t'}]));
 expect(deletedMetadata(s,'task',s.entities.task.b).childCount).toBe(3);
});

it('trash hides deletes older than 30 days by the server time of the delete; pending or undated deletes stay',async()=>{
 const { trashExpired, inTrash, TRASH_DAYS } = await import('../src/core/settings');
 const del=(seq:number,id:string,ids:string[]):StoredTransaction=>tx(seq,id,['base'],ids.map(i=>({op:'delete',entity:'task',id:i}) as Op));
 const s=replay([tx(1,'base',[],[create('project','p',{}),...['old','edge','fresh','pending'].map(i=>create('task',i,{}))]),del(2,'d-old',['old']),del(3,'d-edge',['edge']),del(4,'d-fresh',['fresh']),del(5,'d-pending',['pending'])]);
 const times:Record<string,string>={'d-old':'2026-10-01T23:59:00.000Z','d-edge':'2026-10-04T08:00','d-fresh':'2026-11-02T10:00:00Z'};
 const clock={today:'2026-11-03',date:(id:string)=>times[id]};
 expect(TRASH_DAYS).toBe(30);
 expect(deletedItems(s,'task',clock).map(i=>i.id)).toEqual(['edge','fresh','pending']);
 expect(trashExpired(s.entities.task.old,clock)).toBe(true);
 expect(trashExpired(s.entities.task.edge,clock)).toBe(false);
 expect(deletedItems(s,'task').map(i=>i.id)).toEqual(['old','edge','fresh','pending']);
 expect(deletedItems(s,'task',{today:'bad',date:id=>times[id]})).toHaveLength(4);
 expect(inTrash(s.entities.project.p,clock)).toBe(false);
 expect(deletedEntityGroups(s,clock).every(g=>g.items.length===0)).toBe(true);
});

it('finished log: tasks and projects newest first, own dates before the status write, groups by day, week (Monday) and month', async()=>{
 const { finishedEntries, finishedGroup } = await import('../src/core/settings');
 const s=replay([tx(1,'base',[],[create('project','pDone',{status:'completed',completedAt:'2026-11-20T09:00'}),create('project','pDrop',{status:'dropped'}),create('project','live',{}),create('task','old',{status:'completed',completedAt:'2026-10-02T08:00'}),create('task','legacy',{completedAt:'2026-11-25T21:00'}),create('task','gave',{status:'dropped',droppedAt:'2026-11-26T09:40'}),create('task','open',{})])]);
 const rows=finishedEntries(s,hlc=>hlc==='1.0000.d'?'2026-11-24T12:00':'');
 expect(rows.map(r=>[r.entity,r.item.id,r.status,r.at])).toEqual([['task','gave','dropped','2026-11-26T09:40'],['task','legacy','completed','2026-11-25T21:00'],['project','pDrop','dropped','2026-11-24T12:00'],['project','pDone','completed','2026-11-20T09:00'],['task','old','completed','2026-10-02T08:00']]);
 // 2026-11-26 is a Thursday; that week starts Monday 11-23.
 expect(['2026-11-26T09:40','2026-11-25T21:00','2026-11-23T08:00','2026-11-22T23:00','2025-11-02T08:00',''].map(at=>finishedGroup(at,'2026-11-26'))).toEqual(['today','yesterday','week','2026-11','2025-11','unknown']);
});
