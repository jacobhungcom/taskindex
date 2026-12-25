import { expect,it } from 'vitest';
import { replay } from '../src/core/state';
import type { Item } from '../src/core/types';
import { taskUpdateOps,projectChoiceItems,tagChoiceItems,canCreateTag } from '../src/core/task-detail';
import { moveOps } from '../src/core/move';
import { repeatSummary } from '../src/core/repeat-summary';
const item=(id:string,fields:Record<string,unknown>):Item=>({id,deleted:false,tags:[],fields:Object.fromEntries(Object.entries(fields).map(([k,value])=>[k,{value,seq:1,txId:'x',hlc:'0'}]))});
const now='2026-10-26T12:00';
function fixture(){const s=replay([]);s.entities.task.a=item('a',{name:'A',location:{kind:'inbox'},dueAt:now,repeat:{series:'series',occurrence:0,method:'fixed',rule:{freq:'weekly',interval:1}}});s.entities.task.child=item('child',{location:{kind:'task',id:'a'}});s.entities.project.p=item('p',{name:'Project'});return s;}
it('status changes clear opposite timestamps and generate next occurrence for complete and drop',()=>{
 const s=fixture();for(const status of ['completed','dropped']){const ops=taskUpdateOps(s,'a','status',status,now);expect(ops).toContainEqual({op:'set',entity:'task',id:'a',field:status==='completed'?'completedAt':'droppedAt',value:now});expect(ops.some(op=>op.op==='create'&&op.entity==='task')).toBe(true);}
 s.entities.task.a.fields.status={value:'completed',seq:2,txId:'y',hlc:'0'};s.entities.task.a.fields.completedAt={value:now,seq:2,txId:'y',hlc:'0'};
 expect(taskUpdateOps(s,'a','status','completed',now)).toEqual([]);expect(taskUpdateOps(s,'a','status','active',now)).toContainEqual({op:'set',entity:'task',id:'a',field:'completedAt',value:null});expect(taskUpdateOps(s,'a','name','A',now)).toEqual([]);expect(taskUpdateOps(s,'a','note',null,now)).toEqual([]);
});
it('moves append with ranks, repair legacy siblings, and reject cycles and invalid targets',()=>{
 const s=fixture();s.entities.task.old=item('old',{location:{kind:'project',id:'p'}});
 const ops=moveOps(s,{entity:'task',ids:['a']},{entity:'project',id:'p',edge:'center'})!;
 expect(ops).toContainEqual({op:'set',entity:'task',id:'a',field:'location',value:{kind:'project',id:'p'}});
 const ranks=ops.filter(op=>op.op==='set'&&op.field==='rank');expect(ranks).toHaveLength(2);
 expect(moveOps(s,{entity:'task',ids:['a']},{entity:'task',id:'child',edge:'center'})).toBeNull();expect(moveOps(s,{entity:'project',ids:['p']},{entity:'task',id:'a',edge:'center'})).toBeNull();
});
it('choices retain current closed project, sort hierarchy, and reject duplicate tag names',()=>{
 const s=fixture(),label=(i:Item)=>String(i.fields.name?.value??'');s.entities.folder.f=item('f',{name:'Home'});s.entities.project.p.fields.folderId={value:'f',seq:1,txId:'x',hlc:'0'};s.entities.project.done=item('done',{name:'Done',status:'completed'});
 expect(projectChoiceItems(s,undefined,label,'暫停').map(x=>x.path)).toEqual(['Home › Project']);expect(projectChoiceItems(s,'done',label,'暫停')).toHaveLength(2);
 s.entities.tag.t=item('t',{name:'Phone'});s.entities.tag.child=item('child',{name:'Mom',parentId:'t'});
 expect(tagChoiceItems(s,label).map(x=>[x.tag.id,x.trail])).toEqual([['t',[]],['child',['Phone']]]);expect(canCreateTag(s,' phone ')).toBe(false);expect(canCreateTag(s,'Phone › New')).toBe(false);expect(canCreateTag(s,'New')).toBe(true);s.entities.tag.unnamed=item('unnamed',{});expect(canCreateTag(s,'UNNAMED',i=>String(i.fields.name?.value??'Unnamed'))).toBe(false);
});
it('core summaries preserve both languages and all suffixes without locale state',()=>{
 const repeat={series:'s',occurrence:0,method:'fromCompletion' as const,rule:{freq:'weekly' as const,interval:2,weekdays:[1,3]},basedOn:'planned' as const,count:3};
 expect(repeatSummary(repeat,'zh-TW')).toBe('每 2 週的週一、週三（從完成日起算）・依計畫日・做滿 3 次');expect(repeatSummary(repeat,'en')).toBe('Every 2 weeks on Mon, Wed (from completion) · based on planned date · after 3 times');expect(repeatSummary(null,'zh-TW')).toBe('不重複');
});
