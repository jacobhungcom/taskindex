import { expect, it } from 'vitest';
import { originNoteOps } from '../src/core/origin-notes';
import { replay } from '../src/core/state';
import { validatePayload } from '../src/core/payload';
import type { StoredTransaction } from '../src/protocol';

const make=(entity:string,id:string,extra:Record<string,unknown>={})=>({op:'create',entity,id,fields:{name:id,...(entity==='task'?{location:{kind:'inbox'}}:{}),...extra}});
const build=(ops:unknown[])=>replay([{seq:1,id:'a',parents:[],hlc:'1766000000000.0000.web',deviceId:'web',receivedAt:'2026-12-24T08:00:00.000Z',payload:{v:1,ops}} as StoredTransaction]);
const base=[make('task','plain'),make('task','noted',{note:'bring card\n'}),make('project','p'),make('tag','t'),make('folder','f'),make('task','gone'),{op:'delete',entity:'task',id:'gone'},make('task','server',{note:'by Friday'})];
const moved=['plain','noted','p','t','f','gone'];

it('adds one line to everything from iCloud, keeps the note, and leaves the server and folders alone',()=>{
 const ops=originNoteOps(build(base),moved,[],'2026-12-24','zh-TW');
 expect(Object.fromEntries(ops.map(o=>[o.id,o.value]))).toEqual({plain:'從 iCloud 搬來・2026-12-24',noted:'bring card\n從 iCloud 搬來・2026-12-24',p:'從 iCloud 搬來・2026-12-24',t:'從 iCloud 搬來・2026-12-24'});
 expect(validatePayload({v:1,ops})).toBe(true);
 expect(originNoteOps(build(base),['plain'],[],'2026-12-24','en')[0]!.value).toBe('Moved from iCloud · 2026-12-24');
});
it('never adds it twice, and a second phone marks only what it brought',()=>{
 const first=originNoteOps(build(base),moved,[],'2026-12-24','en');
 expect(originNoteOps(build([...base,...first]),moved,moved,'2026-12-25','zh-TW')).toEqual([]);
 // The user removed the line from "plain"; phone B arrives later with one task of its own.
 const later=build([...base,...first,{op:'set',entity:'task',id:'plain',field:'note',value:''},make('task','late')]);
 expect(originNoteOps(later,[...moved,'late'],['late'],'2026-12-25','en').map(o=>o.id)).toEqual(['late']);
});
