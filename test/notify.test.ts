import { expect, it } from 'vitest';
import { dueCandidates, localInstant, notificationPayload, occurrenceKey, quietUntil } from '../src/notify';
import { replay } from '../src/core/state';
import type { Op } from '../src/core/types';
const quiet={enabled:true,start:'23:00',end:'07:00'};
it('converts floating dates using IANA zones, rejects impossible dates, and observes quiet boundaries',()=>{
 expect(localInstant('2026-10-20T17:00')).toBe(Date.parse('2026-10-20T09:00Z'));
 expect(localInstant('2026-07-01T09:00','America/New_York')).toBe(Date.parse('2026-07-01T13:00Z'));
 expect(Number.isNaN(localInstant('2026-02-30T09:00'))).toBe(true);
 for(const [date,expected] of [['2026-10-20T23:00','2026-10-21T07:00'],['2026-10-21T06:59','2026-10-21T07:00'],['2026-10-21T07:00','2026-10-21T07:00'],['2026-10-20T22:59','2026-10-20T22:59']])expect(quietUntil(localInstant(date),quiet)).toBe(localInstant(expected));
 const at=localInstant('2026-10-20T23:30');expect(quietUntil(at,{...quiet,enabled:false})).toBe(at);expect(quietUntil(at,{...quiet,end:quiet.start})).toBe(at);
 expect(quietUntil(localInstant('2026-10-20T13:00'),{enabled:true,start:'12:00',end:'14:00'})).toBe(localInstant('2026-10-20T14:00'));
});
it('selects active tasks, excludes old/sent periods, ignores defer dates, and produces nested breadcrumb paths/links',()=>{
 const ops:Op[]=[{op:'create',entity:'folder',id:'f',fields:{name:'Alex'}},{op:'create',entity:'folder',id:'g',fields:{name:'Life',parentId:'f'}},{op:'create',entity:'project',id:'p',fields:{name:'採買清單',folderId:'g',dueAt:'2026-10-20T23:00'}}];
 for(const [id,fields] of Object.entries({a:{},b:{status:'completed'},c:{status:'onHold'},d:{status:'dropped'},e:{completedAt:'2026-10-20T01:00'},parent:{name:'母任務'}}))ops.push({op:'create',entity:'task',id,fields:{name:id,location:{kind:'project',id:'p'},dueAt:'2026-10-20T23:00',...fields}});
 ops.push({op:'delete',entity:'task',id:'d'},{op:'create',entity:'task',id:'nested',fields:{name:'卡費',location:{kind:'task',id:'parent'},dueAt:'2026-10-20T23:00',deferAt:'2027-01-01T09:00',repeat:{series:'nested',occurrence:0,rule:{freq:'weekly',interval:1},method:'fixed'}}});
 const state=replay([{seq:1,id:'tx',deviceId:'d',requestId:null,hlc:'1.0000.d',parents:[],receivedAt:'',payload:{v:1,ops}}]);
 const selected=dueCandidates(state,localInstant('2026-10-20T22:00'),quiet,new Set([occurrenceKey('a','2026-10-20T23:00')]),'https://local.test');
 expect(selected.map(c=>c.task.id)).toEqual(['nested','parent']);expect(selected[0].at).toBe(localInstant('2026-10-21T07:00'));
 expect(selected[0].task).toMatchObject({projectPath:'Alex / Life / 採買清單 / 母任務',url:'https://local.test/app/#/project/p/task/nested',repeating:true});
 expect(dueCandidates(state,localInstant('2026-10-20T23:01'),quiet,new Set(),'')).toEqual([]);
 expect(notificationPayload(selected.map(c=>c.task),localInstant('2026-10-21T07:00'))).toMatchObject({type:'due',timezone:'Asia/Taipei',sentAt:'2026-10-21T07:00:00+08:00',text:expect.stringContaining('- 23:00 卡費')});
 expect(notificationPayload(null,localInstant('2026-10-21T07:00'))).toMatchObject({type:'test',text:'TaskIndex 測試通知'});
});
