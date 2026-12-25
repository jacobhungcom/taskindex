import {it,expect} from 'vitest';
import {addDefaultRepeat,ruleForFreq,repeatForm,repeatBuild,repeatError,repeatPreview,repeatUpdateOps,repeatLabels,repeatContext,repeatFormForFreq} from '../src/core/repeat-editor';
import {validRepeat} from '../src/core/repeat';
import {replay} from '../src/core/state';
const anchor='2026-10-26T18:00', previous={...addDefaultRepeat(anchor,'s'),occurrence:4,count:10,made:3};
const form=()=>repeatForm(previous,anchor);
it('defaults and six frequency changes use civil anchor weekdays and month days',()=>{
 expect(form().weekdays).toEqual([1]);expect(addDefaultRepeat(null,'s').rule.weekdays).toBeUndefined();
 for(const freq of ['daily','weekly','monthly','yearly','hourly','minutely'] as const){const r=ruleForFreq(freq,2,anchor);expect(validRepeat({...previous,rule:r})).toBe(true);if(freq==='monthly')expect(r.monthDays).toEqual([26]);if(freq==='weekly')expect(r.weekdays).toEqual([1]);}
 expect(ruleForFreq('weekly',1,null).weekdays).toEqual([1]);
});
it('builds all frequencies, both methods and all endings, preserving series and counters',()=>{
 for(const freq of ['daily','weekly','monthly','yearly','hourly','minutely'] as const)for(const method of ['fixed','fromCompletion'])for(const end of ['never','until','count']){
 const raw={...form(),freq,monthDays:[1,15,-1],method,end,until:'2028-02-29',catchUp:true,basedOn:'planned'};
 const next=repeatBuild(raw,previous,'other','zh-TW')!;expect(validRepeat(next)).toBe(true);expect(next.series).toBe('s');expect(next.occurrence).toBe(4);expect(next.made).toBe(end==='count'?3:undefined);expect(next.catchUp).toBe(method==='fixed'?true:undefined);
 }
 const raw={...form(),freq:'monthly',monthMode:'week',ordinal:'2',weekDay:'2'};expect(repeatBuild(raw,previous,'s','en')?.rule.monthWeek).toEqual({ordinal:2,day:2});
 for(const weekDay of ['day','weekday','weekend','1','6'])expect(validRepeat(repeatBuild({...raw,weekDay},previous,'s','en'))).toBe(true);
});
it('preserves web errors and accepts second Sunday with a valid saved rule',()=>{
 // Sunday is numeric zero, not an absent weekday.
 const sunday=repeatBuild({...form(),freq:'monthly',monthMode:'week',ordinal:'2',weekDay:'0'},previous,'s','zh-TW');expect(validRepeat(sunday)).toBe(true);expect(sunday?.rule.monthWeek).toEqual({ordinal:2,day:0});
 expect(validRepeat({...previous,rule:{freq:'monthly',interval:1,monthWeek:{ordinal:2,day:0}}})).toBe(true);
 expect(repeatError({...form(),freq:'monthly',monthMode:'week',ordinal:'2',weekDay:'0'},'zh-TW')).toBeNull();
 for(const patch of [{freq:''},{freq:'x'},{interval:'0'},{interval:'1000'},{weekdays:[]},{freq:'monthly',monthDays:[]},{freq:'monthly',monthMode:'week',ordinal:'0'},{freq:'monthly',monthMode:'week',weekDay:''},{freq:'monthly',monthMode:'week',weekDay:'7'},{method:'x'},{basedOn:'x'},{end:'x'},{end:'until',until:'2026-02-29'},{end:'count',count:'100001'}]){
 for(const lang of ['en','zh-TW'] as const){const raw={...form(),...patch};expect(Object.values(repeatLabels(lang))).toContain(repeatError(raw,lang));expect(repeatBuild(raw,previous,'s',lang)).toBeNull();}
 }
});
it('previews follow selected dates and retain web completion preview behavior',()=>{
 const raw={...form(),freq:'daily',interval:'3',method:'fromCompletion'};
 expect(repeatPreview(raw,previous,'s',anchor,'zh-TW')).toBe('下一期：10/29（週四）');
 expect(repeatPreview({...raw,basedOn:'planned'},previous,'s',anchor,'en',{planned:'2026-11-01T10:00'})).toBe('Next: 11/4 (Wed)');
 expect(repeatPreview({...raw,freq:'hourly'},previous,'s',anchor,'en')).toBe('Next: 10/26 21:00 (Mon)');
 expect(repeatPreview(raw,previous,'s',null,'en')).toBe('');
});
it('no-op, invalid and stop operations are atomic and compare objects independent of key order',()=>{
 const state=replay([]);state.entities.task.a={id:'a',deleted:false,tags:[],fields:{repeat:{value:previous,seq:1,txId:'x',hlc:'0'}}};
 expect(repeatUpdateOps(state,'a',form(),'en',form())).toEqual([]);
 expect(repeatUpdateOps(state,'a',{...form(),weekdays:[]},'en')).toEqual([]);
 expect(repeatUpdateOps(state,'a',null,'en')).toEqual([{op:'set',entity:'task',id:'a',field:'repeat',value:null}]);
 const ops=repeatUpdateOps(state,'a',{...form(),interval:'2'},'en');expect(ops).toHaveLength(1);expect(ops[0].op==='set'&&validRepeat(ops[0].value)).toBe(true);
});

it('creates new defaults but preserves untouched legacy and explicit due forms',()=>{
 const state=replay([]);state.entities.task.a={id:'a',deleted:false,tags:[],fields:{plannedAt:{value:anchor,seq:1,txId:'x',hlc:'0'}}};
 const c=repeatContext(state,'a','en')!;expect(c.anchor).toBe(anchor);expect(c.dates.due).toBeNull();expect(c.form.weekdays).toEqual([1]);
 expect(repeatUpdateOps(state,'a',c.form,'en',c.form)).toHaveLength(1);
 state.entities.task.a.fields.repeat={value:{...previous,basedOn:'due',rule:{freq:'monthly',interval:1,monthDay:15}},seq:1,txId:'x',hlc:'0'};
 const legacy=repeatContext(state,'a','en')!;expect(legacy.form.monthDays).toEqual([15]);expect(repeatUpdateOps(state,'a',legacy.form,'en',legacy.form)).toEqual([]);
 expect(repeatFormForFreq(c.form,'monthly',anchor).monthDays).toEqual([26]);
});
