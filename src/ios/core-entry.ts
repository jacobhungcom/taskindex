import { perspectiveGroups, perspectiveSections, perspectiveRuleScope, perspectiveCounts, perspectiveDestinations, perspectiveDefaultProject } from '../core/perspective-view';
import { validDisplay, type Display } from '../core/perspective-rules';
import { projectFolderPath, filterPerspectiveScope } from '../core/scope';
import * as dates from '../core/dates';
import { indentOps, outdentOps, outlineContexts, outlineCreateOps, taskDropOps } from '../core/outline';
import { completedItems, completionMetadata, completionGroups, deletedEntityGroups, deletedItems, settingsConflictItems, deletedMetadata, conflictOps, conflictKeepAllOps, conflictFieldKey, conflictValue } from '../core/settings';
import { inverseOps } from '../core/history';
import { destinationTasks, perspectiveSummary, perspectiveRules } from '../core/more';
import { timelineWindow, timelineSegment, taskDates, dayDistance, timelineEvents, shiftDay, timelineFit, timelineSpan, timelineOffsetForDay, TIMELINE_RANGE_MAX_DAYS, timelineDragFields, timelineRows, timelineAxis } from '../core/timeline';
import { taskDependencies, dependencyCycle, taskDependencyChecks, dependents, checkDependency } from '../core/dependencies';
import { MAX_DEPENDENCIES, MAX_LAG_DAYS } from '../core/dependency-shape';
import { timelineLayout } from '../core/timeline-layout';
import { scopeCriticalPath, HANDS_ON_LIMIT } from '../core/critical-path';
import { duplicatePreview, duplicateTaskOps, duplicateTooLarge, nextRoundName } from '../core/duplicate';
import { conversionFolder, taskToProjectOps } from '../core/convert';
import { newProjectReviewOps } from '../core/review';
import * as repeatEditor from '../core/repeat-editor';
import { validRepeat } from '../core/repeat';
import { taskUpdateOps, taskTagOps, newTagOps, projectChoiceItems, tagChoiceItems, canCreateTag, latestTaskVersion, pickerMatches } from '../core/task-detail';
import { moveOps } from '../core/move';
import { repeatSummary } from '../core/repeat-summary';
import type { Repeat } from '../core/repeat';
import { overview } from '../core/overview';
import { taskOutline, projectOutline, projectUpdateOps } from '../core/projects';
import * as core from '../core/state';
import * as calendarView from '../core/calendar-view';
import { canonical } from '../core/canonical';
import * as rank from '../core/rank';
import { nextHlc, selectHlc } from '../core/hlc';
import { movedDeviceNumber, writtenAt } from '../core/origin';
import { sameNames } from '../core/same-names';
import { originNoteOps } from '../core/origin-notes';
import { deleteOps, restoreOps } from '../core/cascade';
import { nextOccurrenceOps } from '../core/repeat';
import { perspectiveTasks } from '../core/perspective';
import { createdAt } from '../core/created';
import { taskAvailability } from '../core/availability';
import { validatePayload } from '../core/payload';
import { overdueCount } from '../core/scope-counts';
import { dueReminderRows } from '../core/due-reminders';
import { markReviewedOps, projectReviewRule, reviewInfo, reviewOffOps, reviewProjects, reviewRuleEditOps } from '../core/review';
import { tagKind, tagGlyph } from '../core/tags';
import { aiBatchList, trackBatch, undoPlan, undoRequestId, UNDO_PREFIX, type BatchChange, type BatchIndex } from '../core/ai-undo';
// Second line of an inbox / flagged row (iPhone, option A 2026-11-12): project, a future defer day, tags with their kind.
function rowExtra(state:State,view:{id:string;tags?:string[];deferAt?:string}|undefined,now:string,withProject:boolean){
 if(!view)return undefined;
 const chips=(view.tags??[]).filter(t=>state.entities.tag[t]&&!state.entities.tag[t].deleted).map(t=>({name:String(state.entities.tag[t].fields.name?.value??''),glyph:tagGlyph(state,t)}));
 const root=withProject?core.taskContainerChain(state,view.id,new Map()).root:undefined;
 return {defer:view.deferAt&&view.deferAt>now?view.deferAt:null,tags:chips,project:root?.kind==='project'?String(state.entities.project[root.id]?.fields.name?.value??''):null};
}
import { searchGroups } from '../core/search';
import { isTimerUrl, normalizeTimerUrl, normalizeUrl, noteUrls, urlLabel } from '../core/url';
import { allTaskTimers, taskTimers, timerStartUrl, taggedSequences, timerTagOps, type StepwiseSequence } from '../core/timer';
import { formatDistance, placeLayout, placeEntries, type LocatedPlace } from '../core/places';
import { blankTagInfo, tagDeleteCount, tagEditOps, tagInfo, tagMoveOps } from '../core/tag-edit';
import { viewChoices, viewCheck, viewEditData, viewSaveOps } from '../core/perspective-edit';
import { moreMessages } from '../core/more';
import { addAttachmentOps, attachmentsOf, formatBytes, isPreviewable, removeAttachmentOps, type Attachment } from '../core/attachments';
import type { State, Entity, Item, Op } from '../core/types';

// State includes optional undefined properties in conflicts. JSON cloning would lose them.
// Core State is an acyclic tree of plain objects/arrays/primitives (no Map/Set).
function clone<T>(value:T):T {
  if(Array.isArray(value))return value.map(clone) as T;
  if(value!==null&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,clone(v)])) as T;
  return value;
}
if(typeof globalThis.structuredClone!=='function')globalThis.structuredClone=clone;

let state=core.replay([]);
// AI batches (docs/ai-undo.md): recorded while applying, kept in the snapshot because the iPhone has no full log.
let batches:BatchIndex=new Map();
const applyTracked=(tx:any)=>{trackBatch(batches,state,tx);core.applyInPlace(state,tx);};
// Keep a batch and its undo chain while its newest write is within 31 days of the newest batch.
function keptBatches(){
  const day=(b:{receivedAt:string})=>/^\d{4}-\d{2}-\d{2}/.test(b.receivedAt)?b.receivedAt.slice(0,10):'';
  const newest=[...batches.values()].map(day).filter(Boolean).sort().pop();if(!newest)return [...batches.entries()];
  const root=(rid:string)=>{let r=rid;while(r.startsWith(UNDO_PREFIX))r=r.slice(UNDO_PREFIX.length);return r;};
  const keep=new Set([...batches.values()].filter(b=>{const d=day(b);return !d||dayDistance(d,newest)<=31;}).map(b=>root(b.requestId)));
  return [...batches.entries()].filter(([rid])=>keep.has(root(rid)));
}
const itemName=(entity:Entity,id:string)=>String(state.entities[entity]?.[id]?.fields.name?.value??'');
// One row of a batch for the iPhone list; Swift localizes kind, fieldKey and valueKind.
function aiChangeRow(c:BatchChange,language:'en'|'zh-TW'){
  const name=itemName(c.entity,c.id);
  if(c.kind==='create'){const at=state.entities[c.entity]?.[c.id]?.fields.location?.value as {kind?:string;id?:string}|undefined;
    return {kind:'create',name,project:c.entity==='project',where:at?.kind==='project'||at?.kind==='task'?itemName(at.kind,at.id??''):''};}
  if(c.kind==='delete'||c.kind==='restore')return {kind:c.kind,name};
  if(c.kind==='tagAdd'||c.kind==='tagRemove')return {kind:c.kind,name,tag:itemName('tag',c.tagId??'')};
  if(c.field==='status'&&c.value==='completed')return {kind:'complete',name};
  let value='',valueKind='text';
  if(c.field==='location'){const at=c.value as {kind?:string;id?:string}|undefined;if(at?.kind==='inbox')valueKind='inbox';else if(at?.id)value=itemName(at.kind==='project'?'project':'task',at.id);}
  else if(typeof c.value==='boolean')valueKind=c.value?'yes':'no';
  else value=conflictValue(c.field??'',c.value,language);
  return {kind:'change',name,field:c.field??'',fieldKey:conflictFieldKey(c.field??''),value,valueKind};
}
const item=(entity:Entity,id:string)=>{
  const found=state.entities[entity]?.[id];
  if(!found)throw new Error(`Unknown ${entity}: ${id}`);
  return found;
};
// UI orchestration for the mixed folder/project library. Ordering and cycle checks
// stay in the shared core; dropping beside an item joins that item's folder.
function libraryMoveOps(a:any):Op[] {
  const entity=a.entity as 'project'|'folder';
  if(entity!=='project'&&entity!=='folder')return [];
  const moving=state.entities[entity][a.id];if(!moving||moving.deleted)return [];
  const parent=(i:Item,kind:'project'|'folder')=>i.fields[kind==='project'?'folderId':'parentId']?.value??null;
  const current=parent(moving,entity);
  let destination:unknown=a.folderID??null,target:Item|undefined;
  if(a.target){
    if(!['project','folder'].includes(a.targetEntity)||!['top','bottom'].includes(a.edge))return [];
    target=state.entities[a.targetEntity as 'project'|'folder'][a.target];
    if(!target||target.deleted||target===moving)return [];
    destination=parent(target,a.targetEntity);
  }else if(destination===current)return [];
  if(destination!==null&&(typeof destination!=='string'||!state.entities.folder[destination]||state.entities.folder[destination].deleted))return [];
  if(entity==='folder'&&rank.wouldCycle(state,'folder',moving.id,destination as string|null))return [];
  const group=rank.sortSiblings([
    ...Object.values(state.entities.folder).filter(i=>!i.deleted&&parent(i,'folder')===destination),
    ...Object.values(state.entities.project).filter(i=>!i.deleted&&parent(i,'project')===destination)
  ]),peers=group.filter(i=>i!==moving);
  // Dropped where it already is.
  if(target&&current===destination&&group.indexOf(moving)===group.indexOf(target)+(a.edge==='bottom'?1:-1))return [];
  const index=target?peers.indexOf(target)+(a.edge==='bottom'?1:0):peers.length;
  if(index<0)return [];
  const ops:Op[]=[];
  if(current!==destination)ops.push({op:'set',entity,id:moving.id,field:entity==='project'?'folderId':'parentId',value:destination});
  const resulting=[...peers.slice(0,index),moving,...peers.slice(index)];
  const setRank=(i:Item,value:string)=>{if(i.fields.rank?.value!==value)ops.push({op:'set',entity:state.entities.folder[i.id]===i?'folder':'project',id:i.id,field:'rank',value});};
  if(resulting.some(i=>typeof i.fields.rank?.value!=='string')){
    const ranks=rank.rankSequence(resulting.length);resulting.forEach((i,n)=>setRank(i,ranks[n]));
  }else setRank(moving,rank.rankBetween((peers[index-1]?.fields.rank?.value as string|undefined)??null,(peers[index]?.fields.rank?.value as string|undefined)??null));
  return ops;
}
// Map -> entry arrays, Set -> arrays, undefined object properties omitted at the JSON boundary.
function wire(value:unknown):unknown {
  if(value instanceof Map)return [...value].map(([k,v])=>[k,wire(v)]);
  if(value instanceof Set)return [...value].map(wire);
  if(Array.isArray(value))return value.map(wire);
  if(value!==null&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).map(([k,v])=>[k,wire(v)]));
  return value===undefined?null:value;
}
// Tagged nodes preserve own undefined properties without colliding with user objects.
function pack(value:unknown):unknown {
  if(value===undefined)return ['u'];
  if(Array.isArray(value))return ['a',value.map(pack)];
  if(value!==null&&typeof value==='object')return ['o',Object.entries(value).map(([k,v])=>[k,pack(v)])];
  return ['v',value];
}
function unpack(node:any):any {
  if(!Array.isArray(node))throw new Error('Invalid snapshot node');
  if(node[0]==='u'&&node.length===1)return undefined;
  if(node.length!==2)throw new Error('Invalid snapshot node');
  if(node[0]==='v'&&(node[1]===null||['string','number','boolean'].includes(typeof node[1])))return node[1];
  if(node[0]==='a'&&Array.isArray(node[1]))return node[1].map(unpack);
  if(node[0]==='o'&&Array.isArray(node[1]))return Object.fromEntries(node[1].map((e:any)=>{
    if(!Array.isArray(e)||e.length!==2||typeof e[0]!=='string')throw new Error('Invalid snapshot entry');
    return [e[0],unpack(e[1])];
  }));
  throw new Error('Invalid snapshot node');
}
function dispatch(method:string,json:string):string {
  const a=JSON.parse(json);
  let result:unknown;
  // The task ids inside a project or folder scope ({kind,id}), or null when there is no scope.
  const scopeIds=(scope:unknown):Set<string>|null=>{const sc=scope as {kind?:string;id?:string}|undefined;if(!sc||(sc.kind!=='project'&&sc.kind!=='folder')||typeof sc.id!=='string')return null;
    return new Set(filterPerspectiveScope(state,Object.values(state.entities.task).filter(t=>!t.deleted),{kind:sc.kind,id:sc.id}).map(t=>t.id));};
  switch(method){
    case 'dateParse': { const value=dates.parseDateInput(a.raw,dates.DEFAULT_TIMES[a.field],a.year);result={valid:value!==undefined,value:value??null};break; }
    case 'dateShortcut': result=dates.shortcutDate(a.raw,a.action,a.today,dates.DEFAULT_TIMES[a.field]);break;
    case 'dateCalendar': result=dates.calendarDate(a.day,a.raw,dates.DEFAULT_TIMES[a.field]);break;
    case 'replay': state=core.replay([]);batches=new Map();for(const tx of [...a.transactions].sort((x:any,y:any)=>x.seq-y.seq))applyTracked(tx);result={transactionCount:Object.keys(state.transactions).length};break;
    case 'applyInPlace': for(const tx of a.transactions)applyTracked(tx);result={transactionCount:Object.keys(state.transactions).length};break;
    case 'exportState': result={format:1,coreVersion:a.coreVersion,state:pack(state),batches:pack(keptBatches())};break;
    case 'importState': {
      const snapshot=a.snapshot;
      if(snapshot?.format!==1||typeof a.coreVersion!=='string'||snapshot.coreVersion!==a.coreVersion)throw new Error('Incompatible snapshot');
      const restored=unpack(snapshot.state) as State;
      if(!restored?.entities||!restored.transactions||!restored.tips||!restored.tagVersions||!Array.isArray(restored.conflicts)||typeof restored.linear!=='boolean'||!(restored.lastTxId===null||typeof restored.lastTxId==='string'))throw new Error('Invalid snapshot State');
      for(const entity of ['task','project','folder','tag','perspective'] as const)if(!restored.entities[entity])throw new Error('Invalid snapshot entities');
      const saved=snapshot.batches===undefined?[]:unpack(snapshot.batches);
      if(!Array.isArray(saved)||!saved.every((e:any)=>Array.isArray(e)&&typeof e[0]==='string'&&e[1]&&Array.isArray(e[1].txIds)&&Array.isArray(e[1].changes)))throw new Error('Invalid snapshot batches');
      state=restored;batches=new Map(saved);result={transactionCount:Object.keys(state.transactions).length};break;
    }
    // Settings › Devices › AI changes (docs/ai-undo.md).
    case 'aiBatches': {const ai=new Set<string>(a.aiDeviceIDs??[]),language=a.language==='en'?'en':'zh-TW';
      result=aiBatchList(batches,id=>ai.has(id),String(a.today)).map(({batch,undone,counts})=>({id:batch.requestId,deviceID:batch.deviceId,ms:Number(batch.hlc.slice(0,13))||0,undone,counts,
        changes:batch.changes.filter(c=>!(c.field==='completedAt'||c.kind==='set'&&c.field==='rank')).map(c=>aiChangeRow(c,language))}));break;}
    case 'aiUndoPlan': {const plan=undoPlan(state,batches,a.requestId);
      result={edits:plan.ops.length,deleted:plan.deleted,kept:plan.kept,reverted:plan.reverted,skipped:plan.skipped.map(x=>x.field.startsWith('tag:')?{name:itemName(x.entity,x.id),field:'tags',fieldKey:'tags',tag:itemName('tag',x.field.slice(4))}:{name:itemName(x.entity,x.id),field:x.field,fieldKey:conflictFieldKey(x.field),tag:''})};break;}
    case 'aiUndoOps': {const plan=undoPlan(state,batches,a.requestId);result={ops:plan.ops,requestId:undoRequestId(batches,a.requestId)};break;}
    // The AI batch that last wrote a field of this task (task detail link), or null.
    case 'aiBatchOf': {const item=state.entities.task[a.id],ai=new Set<string>(a.aiDeviceIDs??[]);result=null;
      const owner=new Map<string,string>();for(const b of batches.values())if(!b.requestId.startsWith(UNDO_PREFIX)&&ai.has(b.deviceId))for(const id of b.txIds)owner.set(id,b.requestId);
      if(item)for(const v of Object.values(item.fields).sort((x,y)=>y.seq-x.seq)){const rid=owner.get(v.txId);if(rid){result=rid;break;}}
      break;}
    case 'snapshot': result={state:canonical(state),conflicts:canonical(state.conflicts)};break;
    // Moving from iCloud to a self-hosted server.
    case 'writtenTimes': result=Object.fromEntries(a.transactions.map((tx:any)=>[tx.id,writtenAt(tx)]));break;
    case 'movedDeviceNumber': result=movedDeviceNumber(state,String(a.id??''));break;
    case 'moveSummary': result={tasks:Object.values(state.entities.task).filter(i=>!i.deleted).length,
      finished:Object.values(state.entities.task).filter(i=>!i.deleted&&['completed','dropped'].includes(core.taskStatus(i))).length,
      taskIDs:Object.keys(state.entities.task),
      ids:(['tag','project','folder'] as const).flatMap(entity=>Object.keys(state.entities[entity])),
      attachments:[...new Map(Object.values(state.entities.task).flatMap(i=>attachmentsOf(i)).map(x=>[x.sha256,{sha256:x.sha256,type:x.type}])).values()]};break;
    case 'sameNames': result=sameNames(state,a.moved);break;
    case 'originNoteOps': result=originNoteOps(state,a.moved,a.sent,a.date,a.language==='en'?'en':'zh-TW');break;
    case 'transactionIDs': result=Object.keys(state.transactions);break;
    // What the user sees, without per-device bookkeeping (seq, txId); two devices with the same log must match.
    case 'contentView': result=canonical(Object.fromEntries((['task','project','folder','tag','perspective'] as const).map(entity=>[entity,Object.fromEntries(Object.values(state.entities[entity]).map(item=>[item.id,{fields:Object.fromEntries(Object.entries(item.fields).map(([k,v])=>[k,v.value])),tags:item.tags,deleted:item.deleted}]))])));break;
    case 'frontier': result=core.frontier(state);break;
    case 'query': result=core.query(state,a.filter);break;
    case 'timelineEvents': result=timelineEvents(a.events,a.from,a.to);break;
    case 'inverseOps': result=inverseOps(state,a.ops);break;
    case 'settingsData': {
      const views=new Map(core.query(state,{includeCompleted:true,includeDeleted:true}).map(i=>[i.id,i]));
      const dates=(a.deletionDates??{}) as Record<string,string>,trash=typeof a.today==='string'?{today:a.today,date:(id:string)=>dates[id]}:undefined;
      result={completed:completionGroups(completedItems(state)).map(g=>({status:g.status,rows:g.items.map(i=>({task:views.get(i.id),...completionMetadata(state,i)}))})),deleted:[...deletedEntityGroups(state,trash),{entity:'task' as const,items:deletedItems(state,'task',trash)}].map(g=>({entity:g.entity,rows:g.items.map(i=>({id:i.id,name:String(i.fields.name?.value??''),...deletedMetadata(state,g.entity,i,a.deletionDates??{})}))})),conflicts:settingsConflictItems(state,a.language==='en'?'en':'zh-TW')};break;
    }
    case 'moreData': {
      const now=a.now,language=a.language==='en'?'en':'zh-TW';
      const perspectives=rank.sortSiblings(Object.values(state.entities.perspective).filter(i=>!i.deleted)).map(i=>({id:'perspective:'+i.id,name:String(i.fields.name?.value??''),glyph:String(i.fields.icon?.value??'list'),color:/^#[0-9a-f]{6}$/i.test(String(i.fields.color?.value??''))?String(i.fields.color?.value):'#29B3C8',...(ids=>({count:ids.length,overdue:overdueCount(state,ids,now)}))(perspectiveTasks(state,perspectiveRules(i),now))}));
      result={destinations:[{id:'calendar',name:language==='en'?'Calendar':'日曆',glyph:'calendar',color:'',count:a.calendarViewCount??0},{id:'tags',name:language==='en'?'Tags':'標籤',glyph:'tag',color:'',count:Object.values(state.entities.tag).filter(i=>!i.deleted&&i.fields.status?.value!=='dropped').length},{id:'flagged',name:language==='en'?'Flagged':'旗標',glyph:'flag',color:'',count:destinationTasks(state,'flagged',now).length},{id:'review',name:language==='en'?'Review':'回顧',glyph:'calendar-check',color:'',count:reviewProjects(state,String(now).slice(0,10)).length},{id:'timeline',name:language==='en'?'Timeline':'時間軸',glyph:'timeline',color:'',count:0},{id:'places',name:language==='en'?'Places':'地點',glyph:'pin',color:'',count:placeEntries(state,now).length},...perspectives],tags:tagChoiceItems(state,i=>String(i.fields.name?.value??'')).filter(({tag})=>tag.fields.status?.value!=='dropped').map(({tag,trail})=>({id:tag.id,name:String(tag.fields.name?.value??''),depth:trail.length,glyph:tagGlyph(state,tag.id),parentId:tag.fields.parentId?.value??null}))};break;
    }
    case 'destinationRows': {
      const p=a.view.startsWith('perspective:')?state.entities.perspective[a.view.slice(12)]:undefined;
      const ids=p&&!p.deleted?perspectiveTasks(state,perspectiveRules(p),a.now):destinationTasks(state,a.view,a.now,a.option??'remaining').map(i=>i.id);
      const views=new Map(core.query(state,{includeCompleted:true}).map(i=>[i.id,i]));
      const taskView=(id:string)=>{const latest=latestTaskVersion(state,state.entities.task[id]);return {...views.get(id),extra:rowExtra(state,views.get(id),String(a.now??''),!p),ai:latest?(a.aiDeviceIDs??[]).includes(state.transactions[latest.txId]?.deviceId):false};};
      const items=ids.filter((id:string)=>views.has(id)).map((id:string)=>state.entities.task[id]);
      if(p&&!p.deleted){
        const display:Display=validDisplay(p.fields.display?.value)?p.fields.display.value as Display:{};
        const today=String(a.now).slice(0,10),week=timelineWindow(today,'week',0);
        const allGroups=perspectiveGroups(state,items,display,{today,tomorrow:shiftDay(today,1),weekEnd:week.to},(a,b)=>a.localeCompare(b));
        // Without folded tasks the folded grouping equals allGroups; the rule scope is the same for every row.
        const groups=(a.collapsedTasks??[]).length?perspectiveGroups(state,items,display,{today,tomorrow:shiftDay(today,1),weekEnd:week.to},(a,b)=>a.localeCompare(b),new Set(a.collapsedTasks)):allGroups;
        const ruleScope=perspectiveRuleScope(perspectiveRules(p));
        const rootName=(id:string)=>{const root=core.taskContainerChain(state,id,new Map()).root;return root?.kind==='project'?String(state.entities.project[root.id!]?.fields.name?.value??''):a.language==='en'?'Inbox':'收件匣';};
        result={summary:perspectiveSummary(state,perspectiveRules(p),a.language==='en'?'en':'zh-TW'),tasks:items.map(i=>taskView(i.id)),...perspectiveCounts(state,allGroups),grouping:display.group??'project',
          destinations:perspectiveDestinations(state,items,allGroups),defaultProject:perspectiveDefaultProject(state,perspectiveRules(p)),
          sections:(display.group??'project')==='project'?perspectiveSections(state,groups,ruleScope):groups.map(g=>({id:'group:'+g.key,kind:'group',name:g.title,depth:0,groupKey:g.key})),
          groups:groups.map(g=>{
            const childCounts=new Map<string,number>();
            for(const row of allGroups.find(x=>x.key===g.key)?.rows??[]){const loc=row.item.fields.location?.value as {kind:string;id?:string}|undefined;if(loc?.kind==='task'&&loc.id)childCounts.set(loc.id,(childCounts.get(loc.id)??0)+1);}
            return {...g,projectPath:projectFolderPath(state,g.key).map(f=>String(f.fields.name?.value??'')).join(' › '),projectID:(display.group??'project')==='project'&&g.key!=='inbox'?g.key:null,rows:g.rows.map(r=>({id:r.item.id,task:taskView(r.item.id),depth:r.depth,parentName:display.group==='tag'||ruleScope?.kind==='tag'?r.parentName:undefined,projectName:display.group==='tag'?rootName(r.item.id):undefined,childCount:display.layout==='flat'?0:childCounts.get(r.item.id)??0}))};
          })};
      }else result={summary:'',tasks:items.map(i=>taskView(i.id))};break;
    }
    case 'timelinePage': {
      // Same rows and relations as the web (core timelineLayout): completed and dropped actions, brackets, the project
      // line, sequential and predecessor arrows, folding (a.collapsed), undated parents drawn as their subtasks' span.
      // A custom range (a.range {from,to}, at most a year) replaces the zoom's window, like the web (docs/timeline.md).
      const custom=a.range&&typeof a.range.from==='string'&&typeof a.range.to==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(a.range.from)&&/^\d{4}-\d{2}-\d{2}$/.test(a.range.to)&&a.range.from<=a.range.to&&dayDistance(a.range.from,a.range.to)<TIMELINE_RANGE_MAX_DAYS?{from:a.range.from as string,to:a.range.to as string}:null;
      // One segment (closed actions included) feeds the layout, the rows and the undated list (open ones only).
      const range=custom??timelineWindow(a.anchor,a.zoom,a.offset),views=new Map(core.query(state,{includeCompleted:true}).map(i=>[i.id,i]));
      const fullSegment=timelineSegment(state,a.now,range.from,range.to,a.scope??null,true),segment=fullSegment;
      const layout=timelineLayout(state,a.now,range.from,range.to,a.scope??null,Array.isArray(a.collapsed)?a.collapsed:[],fullSegment),layoutGroups=new Map(layout.groups.map(g=>[g.id,g]));
      const row=(i:typeof state.entities.task[string],depth:number)=>{const d=taskDates(i,a.now);return {task:views.get(i.id),depth,...d,startOffset:dayDistance(range.from,d.start||d.end||range.from),endOffset:dayDistance(range.from,d.overdue&&d.kind==='bar'&&d.end<a.now.slice(0,10)?a.now.slice(0,10):d.end||d.start||range.from),planOffset:d.plannedDay?dayDistance(range.from,d.plannedDay):-9999,dueOffset:d.dueDay?dayDistance(range.from,d.dueDay):-9999,deferOffset:d.deferDay&&d.deferDay<d.start?dayDistance(range.from,d.deferDay):-9999};};
      const head=(g:typeof segment.groups[number])=>({id:g.id,name:g.project?String(g.project.fields.name?.value??''):(a.language==='en'?'Inbox':'收件匣'),path:g.path.map(i=>String(i.fields.name?.value??'')).join(' › ')});
      const groups=(gs:typeof segment.groups)=>gs.map(g=>({...head(g),rows:g.tasks.map(i=>row(i,segment.depth.get(i.id)??0))}));
      // Critical path (a.critical, only with a scope; docs/timeline.md 要徑): per row critical / float / slackTo (day offset
      // of the latest finish) / noDuration, per project the earliest finish, and the busy days of the window.
      const cp=a.critical&&a.scope?scopeCriticalPath(state,a.now,a.scope):null;
      const crit=(id:string)=>{const c=cp?.tasks.get(id);return c&&!c.done?{critical:c.critical&&!c.summary,float:c.float,slackTo:dayDistance(range.from,c.lf!),noDuration:c.noDuration}:{};};
      const dated=fullSegment.groups.map(g=>{const l=layoutGroups.get(g.id)!;return {...head(g),sequential:l.sequential,collapsed:l.collapsed,summary:l.summary,done:l.done,total:l.total,hiddenConflicts:l.hiddenConflicts,pieces:l.pieces,
        ...(cp?.finish.has(g.id)?{finish:cp.finish.get(g.id)}:{}),
        rows:l.rows.filter(r=>views.has(r.id)).map(r=>({...row(state.entities.task[r.id],r.depth),...r,...crit(r.id)}))};});
      const busy=cp?[...cp.load].filter(([day,n])=>n>HANDS_ON_LIMIT&&day>=range.from&&day<=range.to).map(([day,count])=>({offset:dayDistance(range.from,day),count})):[];
      const days=dayDistance(range.from,range.to)+1;
      result={...range,days,...timelineAxis(range.from,range.to,a.language),todayOffset:dayDistance(range.from,a.now.slice(0,10)),groups:dated,links:layout.links,busy,unscheduled:groups(segment.unscheduled)};break;
    }
    // Entering a scope: the zoom and page that show its open work (null = nothing dated yet).
    case 'timelineFit': {const fit=timelineFit(state,a.now,a.scope??null);result=fit?{zoom:fit.zoom,offset:timelineOffsetForDay(a.now.slice(0,10),fit.zoom,fit.day)}:null;break;}
    // 整個範圍: the scope's open work with 3 days either side, at most a year.
    case 'timelineSpan': result=timelineSpan(state,a.now,a.scope??null);break;
    // Timeline gestures on the iPhone (docs/timeline.md). Each returns ops for taskOps, [] when nothing changes.
    // Long-press drag: the same rule as the web (plan only; the due icon moves due).
    case 'timelineDragOps': {const item=state.entities.task[a.id];const fields=item&&!item.deleted?timelineDragFields(item,a.now,a.mode,Number(a.days)||0):null;
      result=fields?Object.entries(fields).map(([field,value])=>({op:'set',entity:'task',id:a.id,field,value})):[];break;}
    // 設前置任務: a.pred becomes a predecessor of a.id (type, lag); refused when it is already there or makes a loop.
    case 'timelineLinkOps': {const item=state.entities.task[a.id];if(!item||item.deleted||!state.entities.task[a.pred]||a.pred===a.id){result=[];break;}
      const type=['FS','SS','FF','SF'].includes(a.type)?a.type:'FS',lag=Math.max(-MAX_LAG_DAYS,Math.min(MAX_LAG_DAYS,Math.round(Number(a.lag)||0))),current=taskDependencies(item);
      // At most MAX_DEPENDENCIES links, like the web (a 51st would not pass payload validation).
      if(current.length>=MAX_DEPENDENCIES||current.some(d=>d.taskId===a.pred&&d.type===type)||dependencyCycle(state,a.id,[...current.map(d=>d.taskId),a.pred])){result=[];break;}
      result=[{op:'set',entity:'task',id:a.id,field:'dependsOn',value:[...current,{taskId:a.pred,type,lagDays:lag}]}];break;}
    // 放進…: a.id becomes the last subtask of a.target (the same moveOps rules as everywhere else).
    case 'timelinePlaceOps': result=moveOps(state,{entity:'task',ids:[a.id]},{entity:'task',id:a.target,edge:'center'})??[];break;
    // The actions in the timeline's scope that can be picked for a.id: as a predecessor (no loops, not already one
    // of that type) or as a new parent (not itself, not its own subtask, not its current parent).
    case 'timelineCandidates': {const item=state.entities.task[a.id];if(!item||item.deleted){result=[];break;}
      const current=taskDependencies(item),parent=(item.fields.location?.value as {kind?:string;id?:string}|undefined);
      result=timelineRows(state,a.now,a.scope??null,true).map(r=>r.item).filter(t=>t.id!==a.id&&(a.kind==='place'
        ?!(parent?.kind==='task'&&parent.id===t.id)&&(moveOps(state,{entity:'task',ids:[a.id]},{entity:'task',id:t.id,edge:'center'})?.length??0)>0
        :core.taskStatus(t)!=='dropped'&&!dependencyCycle(state,a.id,[...current.map(d=>d.taskId),t.id]))).map(t=>({id:t.id,name:String(t.fields.name?.value??''),status:String(t.fields.status?.value??'active')}));break;}
    // Edit one link in a.owner's dependsOn (the predecessor a.pred of type a.type): a.remove, a.lag or a.newType
    // (refused when the owner already has that type with a.pred). Used from both sides of the detail.
    case 'dependencyEditOps': {const owner=state.entities.task[a.owner];if(!owner||owner.deleted){result=[];break;}
      const deps=taskDependencies(owner),at=deps.findIndex(d=>d.taskId===a.pred&&d.type===a.type);if(at<0){result=[];break;}
      let next=[...deps];
      if(a.remove)next.splice(at,1);
      else if(a.newType){if(!['FS','SS','FF','SF'].includes(a.newType)||deps.some(d=>d.taskId===a.pred&&d.type===a.newType)){result=[];break;}next[at]={...deps[at],type:a.newType};}
      else if(a.lag!==undefined)next[at]={...deps[at],lagDays:Math.max(-MAX_LAG_DAYS,Math.min(MAX_LAG_DAYS,Math.round(Number(a.lag)||0)))};
      result=JSON.stringify(next)===JSON.stringify(deps)?[]:[{op:'set',entity:'task',id:a.owner,field:'dependsOn',value:next}];break;}
    // Tasks that can become a.id's predecessor, from its own project (the inbox: all): no loops, not itself.
    case 'dependencyCandidates': {const item=state.entities.task[a.id];if(!item||item.deleted){result=[];break;}
      const root=core.taskContainerChain(state,a.id,new Map()).root,current=taskDependencies(item);
      result=timelineRows(state,a.now,root?.kind==='project'&&root.id?{kind:'project',id:root.id}:null,true).map(r=>r.item)
        .filter(t=>t.id!==a.id&&core.taskStatus(t)!=='dropped'&&!current.some(d=>d.taskId===t.id)&&!dependencyCycle(state,a.id,[...current.map(d=>d.taskId),t.id]))
        .map(t=>({id:t.id,name:String(t.fields.name?.value??''),status:String(t.fields.status?.value??'active')}));break;}
    // Duplicate and convert, as on the web task detail (src/web/main.ts duplicateMarkup/convertMarkup).
    case 'duplicateData': {const i=state.entities.task[a.id];if(!i||i.deleted){result=null;break;}const months=Number(a.months)||0,rows=duplicatePreview(state,a.id,months);
      result={name:nextRoundName(String(i.fields.name?.value??''),months),count:rows.length-1,tooLarge:duplicateTooLarge(state,a.id),rows:rows.slice(1,41).map(r=>({id:r.id,name:r.name,depth:r.depth,from:r.from,to:r.to}))};break;}
    case 'duplicateOps': {const ids=[...(a.ids??[]) as string[]];let n=0;const made=duplicateTaskOps(state,a.id,Number(a.months)||0,String(a.name??''),()=>ids[n++]??`${a.id}-copy-${n}`);result=made&&n<=ids.length?made.ops:[];break;}
    case 'convertData': {const i=state.entities.task[a.id];if(!i||i.deleted){result=null;break;}const folder=conversionFolder(state,a.id),plan=taskToProjectOps(state,a.id,'preview',folder);
      result={name:String(i.fields.name?.value??''),folder:folder?String(state.entities.folder[folder]?.fields.name?.value??''):null,tooLarge:!plan||plan.ops.length+newProjectReviewOps('preview',a.today).length>500,children:plan?.children??0,dependents:plan?.dependents??0,lost:plan?.lost??[]};break;}
    // One transaction (the project, its review date, the moves and the delete) so a single undo puts everything back.
    case 'convertOps': {const plan=taskToProjectOps(state,a.id,a.projectId,conversionFolder(state,a.id));const ops=plan?[...plan.ops,...newProjectReviewOps(a.projectId,a.today)]:[];result=ops.length&&ops.length<=500?ops:[];break;}
    case 'repeatContext': result=repeatEditor.repeatContext(state,a.id,a.language);break;
    case 'repeatDefault': result=repeatEditor.addDefaultRepeat(a.anchor,a.series);break;
    case 'repeatForFreq': result=repeatEditor.repeatFormForFreq(a.form,a.freq,a.anchor);break;
    case 'repeatBuild': result=repeatEditor.repeatBuild(a.form,a.previous,a.series,a.language);break;
    case 'repeatError': result=repeatEditor.repeatError(a.form,a.language);break;
    case 'repeatPreview': result=repeatEditor.repeatPreview(a.form,a.previous,a.series,a.anchor,a.language,a.dates);break;
    case 'repeatUpdateOps': result=repeatEditor.repeatUpdateOps(state,a.id,a.form,a.language,a.initial);break;
    case 'validRepeat': result=validRepeat(a.repeat);break;
    case 'taskDetail': {
      const i=state.entities.task[a.id];if(!i||i.deleted){result=null;break;}
      const label=(i:typeof state.entities.task[string])=>String(i.fields.name?.value??'');
      const loc=i.fields.location?.value as {kind:string;id?:string}|undefined;
      const projects=projectChoiceItems(state,loc?.kind==='project'?loc.id:undefined,label,a.language==='en'?'On Hold':'暫停');
      const locations=[{id:'inbox',path:a.language==='en'?'Inbox':'收件匣',kind:'inbox',disabled:false},...(loc?.kind==='task'&&state.entities.task[loc.id??'']?[{id:`task:${loc!.id}`,path:label(state.entities.task[loc!.id!]),kind:'task',disabled:true}]:[]),...projects.map(({project,path})=>({id:project.id,path,kind:String(project.fields.kind?.value??'parallel'),disabled:false}))];
      const locationID=loc?.kind==='project'?loc.id:loc?.kind==='task'?`task:${loc.id}`:'inbox';
      const tags=tagChoiceItems(state,label).map(({tag,trail})=>({id:tag.id,name:label(tag),path:[...trail,label(tag)].join(' › '),glyph:tagGlyph(state,tag.id)}));
      const version=(v:typeof i.fields[string]|undefined)=>v?{txId:v.txId,deviceId:state.transactions[v.txId]?.deviceId??'',seq:v.seq}:null;
      const nameOf=(id:string)=>String(state.entities.task[id]?.fields.name?.value??'');
      // Predecessors and successors like the web detail (src/web/dependency-editor.ts): both sides editable.
      const dependencies={predecessors:taskDependencyChecks(state,i).map(c=>({taskId:c.taskId,name:nameOf(c.taskId),type:c.type,lagDays:c.lagDays,state:c.state})),
        successors:(dependents(state).get(i.id)??[]).filter(x=>state.entities.task[x.taskId]&&!state.entities.task[x.taskId].deleted).map(x=>({taskId:x.taskId,name:nameOf(x.taskId),type:x.dep.type,lagDays:x.dep.lagDays,state:checkDependency(state,state.entities.task[x.taskId],x.dep).state}))};
      result={dependencies,id:i.id,fields:Object.fromEntries(Object.entries(i.fields).map(([k,v])=>[k,v.value])),status:core.taskStatus(i),tags:i.tags.filter(id=>!state.entities.tag[id]?.deleted).map(id=>tags.find(t=>t.id===id)??{id,name:label(state.entities.tag[id]??i),path:'',glyph:tagGlyph(state,id)}),tagChoices:tags,placeTag:i.tags.some(id=>!state.entities.tag[id]?.deleted&&tagKind(state,id)==='place'),locations,locationID,repeatSummary:repeatSummary((i.fields.repeat?.value??null) as Repeat|null,a.language==='en'?'en':'zh-TW'),urlLabel:typeof i.fields.url?.value==='string'?urlLabel(i.fields.url.value):null,timers:taskTimers(state,i.id).filter(x=>x.id!=='link'),urlStart:isTimerUrl(i.fields.url?.value)?timerStartUrl(state,i.id,i.fields.url.value):null,noteLinks:noteUrls(String(i.fields.note?.value??'')).map(url=>({url:timerStartUrl(state,i.id,url),label:urlLabel(url),timer:isTimerUrl(url)})),attachments:attachmentsOf(i).map(x=>({...x,sizeText:formatBytes(x.size),preview:isPreviewable(x)})),created:version(Object.values(i.fields).sort((a,b)=>a.seq-b.seq)[0]),last:version(latestTaskVersion(state,i))};break;
    }
    // receivedAt is the server time of the task's create transaction; the core decides precedence and timezone.
    case 'taskCreatedAt': {const i=state.entities.task[a.id];result=i?createdAt(i,new Map(a.receivedAt?[[a.id,a.receivedAt]]:[])):null;break;}
    case 'taskUpdateOps': result=taskUpdateOps(state,a.id,a.key,a.value,a.now);break;
    case 'taskMoveOps': {
      const i=item('task',a.id),destination=a.destination==='inbox'?{kind:'inbox'}:{kind:'project',id:a.destination};
      result=canonical(i.fields.location?.value??null)===canonical(destination)?[]:moveOps(state,{entity:'task',ids:[a.id]},{entity:a.destination==='inbox'?'inbox':'project',id:a.destination,edge:'center'})??[];break;
    }
    case 'newTagOps': result=newTagOps(state,a.id,String(a.name??''),a.parentID||null);break;
    case 'blankTagInfo': result=blankTagInfo(state,a.id,a.parentID||null);break;
    case 'tagMoveOps': result=tagMoveOps(state,a.id,a.target||null,a.edge==='top'||a.edge==='bottom'?a.edge:'center');break;
    case 'tagDeleteCount': result=tagDeleteCount(state,a.id);break;
    case 'taskTagOps': result=taskTagOps(state,a.id,a.tagID,a.name);break;
    // Places (docs/places.md): the phone resolves chain branches and addresses, the core sorts and groups.
    // In focus (a.scope): only the focused project's or folder's actions, like the web (docs/design.md).
    case 'placeEntries': {const keep=scopeIds(a.scope);result=placeEntries(state,a.now,{all:a.all===true}).map(p=>keep?{...p,tasks:p.tasks.filter(t=>keep.has(t.id))}:p).filter(p=>!keep||p.tasks.length);break;}
    case 'tagInfo': result=tagInfo(state,a.id);break;
    case 'tagEditOps': result=tagEditOps(state,a.id,a.key,a.value);break;
    // Views (saved perspectives) edited on the iPhone; the labels come from the same strings the web uses.
    case 'viewEditData': result=viewEditData(state,a.id);break;
    case 'viewChoices': result=viewChoices(state);break;
    case 'viewCheck': result=viewCheck(state,a.rules,a.display,a.now);break;
    case 'viewSaveOps': result=viewSaveOps(state,{id:a.id,isNew:a.isNew===true,name:String(a.name??''),icon:String(a.icon??''),color:String(a.color??''),rules:a.rules,display:a.display??{}});break;
    case 'viewLabels': { const strings=(moreMessages as Record<string,Record<string,string>>)[a.language==='en'?'en':'zh-TW'];result=Object.fromEntries(Object.entries(strings).filter(([k])=>/^(editor\.|perspective\.status\.|tagKind\.(general|person|place|timer)$|viewOptions\.|perspective\.(icon|color|new|delete)$)/.test(k)));break; }
    case 'placeLayout': {const lang=a.language==='en'?'en':'zh-TW',layout=placeLayout((a.places??[]) as LocatedPlace[],a.here??null,Number(a.radius)||1000);const text=(rows:typeof layout.inside)=>rows.map(r=>({...r,distanceText:r.distance===null?'':formatDistance(r.distance,lang)}));result={inside:text(layout.inside),outside:text(layout.outside),missing:text(layout.missing)};break;}
    case 'attachmentAddOps': result=addAttachmentOps(state,a.id,(a.attachments??[]) as Attachment[]);break;
    case 'attachmentRemoveOps': result=removeAttachmentOps(state,a.id,String(a.sha256??''));break;
    case 'canCreateTag': result=canCreateTag(state,a.name);break;
    case 'filterDetailChoices': result=a.choices.filter((c:{id:string;path:string})=>a.kind==='location'&&c.id==='inbox'||pickerMatches(c.path,a.query));break;
    case 'pickerMatches': result=pickerMatches(a.path,a.query,a.aliases??[]);break;
    case 'tagChoices': result=rank.sortSiblings(Object.values(state.entities.tag).filter(i=>!i.deleted)).map(i=>({id:i.id,name:String(i.fields.name?.value??'')}));break;
    case 'inboxRows': {
      const tasks=core.query(state,{includeCompleted:true});
      const byID=new Map(tasks.map(t=>[t.id,t]));
      result=taskOutline(state,{kind:'inbox'},a.option??'everything',taskAvailability(state,{now:a.now??''}),new Set(),new Set(a.justCompletedIDs??[])).map(({item:i,depth})=>{
        const task=byID.get(i.id)!;
        const versions=Object.values(i.fields);
        for(const [key,record] of Object.entries(state.tagVersions))if(key.startsWith(`${i.id}\u0000`)){if(record.add)versions.push(record.add);if(record.remove)versions.push(record.remove);}
        const latest=versions.sort((a,b)=>b.seq-a.seq)[0];
        return {...task,depth,extra:rowExtra(state,task,String(a.now??''),false),ai:latest?(a.aiDeviceIDs??[]).includes(state.transactions[latest.txId]?.deviceId):false};
      });break;
    }
    case 'normalizeUrl': {const value=normalizeUrl(a.raw??'');result={valid:value!==undefined,value:value??null};break;}
    case 'taskTimers': result=allTaskTimers(state);break;
    // Sequences picked from the list Stepwise shares on this iPhone.
    case 'taggedSequences': result=taggedSequences(state);break;
    case 'timerTagOps': result=timerTagOps(state,(a.sequences??[]) as StepwiseSequence[]);break;
    case 'normalizeTimerUrl': {const value=normalizeTimerUrl(String(a.raw??''));result={valid:value!==undefined,value:value??null};break;}
    case 'urlLabel': result=urlLabel(a.url,a.withPath!==false);break;
    case 'searchRows': {
      const views=new Map(core.query(state,{includeCompleted:true}).map(i=>[i.id,i]));
      result=searchGroups(state,a.query??'',a.option==='everything'?'everything':'remaining',a.language==='en'?'Inbox':'收件匣').map(g=>({id:g.id,kind:g.kind,path:g.path,tasks:g.taskIds.filter(id=>views.has(id)).map(id=>views.get(id))}));break;
    }
    case 'projectTree': {
      const counts=new Map(overview(state,{now:a.now,soonBefore:a.now}).projects.map(p=>[p.id,p.remaining]));
      const folders=rank.sortSiblings(Object.values(state.entities.folder).filter(i=>!i.deleted));
      const projects=rank.sortSiblings(Object.values(state.entities.project).filter(i=>!i.deleted));
      const today=String(a.now).slice(0,10),language=a.language==='en'?'en':'zh-TW';
      const project=(i:typeof projects[number])=>({id:i.id,name:String(i.fields.name?.value??''),status:core.taskStatus(i),kind:String(i.fields.kind?.value??'parallel'),folderId:i.fields.folderId?.value??null,note:i.fields.note?.value??'',deferAt:i.fields.deferAt?.value??null,dueAt:i.fields.dueAt?.value??null,remaining:counts.get(i.id)??0,review:reviewInfo(i,today,language)});
      const rows:unknown[]=[],seen=new Set<string>();
      const walk=(parent:unknown,depth:number)=>{for(const i of rank.sortSiblings([...folders.filter(i=>(i.fields.parentId?.value??null)===parent),...projects.filter(i=>(i.fields.folderId?.value??null)===parent&&!['completed','dropped'].includes(core.taskStatus(i)))])){
        if(seen.has(i.id))continue;seen.add(i.id);
        if(state.entities.folder[i.id]===i){rows.push({id:i.id,name:String(i.fields.name?.value??''),entity:'folder',depth,parentId:parent});walk(i.id,depth+1);}
        else rows.push({...project(i),entity:'project',depth,parentId:parent});
      }};walk(null,0);
      const moveTargets=Object.fromEntries([...folders,...projects].map(i=>[i.id,folders.filter(f=>state.entities.folder[i.id]!==i||!rank.wouldCycle(state,'folder',i.id,f.id)).map(f=>({id:f.id,name:String(f.fields.name?.value??'')}))]));
      result={rows,moveTargets,review:reviewProjects(state,today).map(r=>r.id),projects:projects.map(project),folders:folders.map(i=>({id:i.id,name:String(i.fields.name?.value??'')})),finished:projects.filter(i=>['completed','dropped'].includes(core.taskStatus(i))).map(project)};break;
    }
    case 'projectOutline': {
      const views=new Map(core.query(state,{includeCompleted:true}).map(t=>[t.id,t]));
      result=projectOutline(state,a.id,a.now,a.option??'remaining',new Set(a.collapsed??[])).map(({item:i,...row})=>{
        const latest=Object.values(i.fields).sort((a,b)=>b.seq-a.seq)[0];
        return {...row,task:{...views.get(i.id),ai:latest?(a.aiDeviceIDs??[]).includes(state.transactions[latest.txId]?.deviceId):false}};
      });break;
    }
    case 'libraryMoveOps': result=libraryMoveOps(a);break;
    case 'markReviewedOps': {const p=state.entities.project[a.id];result=p&&!p.deleted?markReviewedOps(a.id,projectReviewRule(p),a.today):[];break;}
    case 'reviewOffOps': result=state.entities.project[a.id]?reviewOffOps(a.id,a.off,a.today):[];break;
    case 'reviewRuleEditOps': result=reviewRuleEditOps(state,a.id,a.part,String(a.raw),a.today,a.language==='en'?'en':'zh-TW');break;
    case 'projectUpdateOps': result=projectUpdateOps(state,a.id,a.key,a.value,a.now);break;
    case 'outlineContexts': result=outlineContexts(state);break;
    case 'indentOps': result=indentOps(state,a.id)??[];break;
    case 'outdentOps': result=outdentOps(state,a.id)??[];break;
    case 'outlineMoveOps': result=taskDropOps(state,a.id,a.target,a.edge==='top'||a.edge==='bottom'?a.edge:'center');break;
    case 'outlineCreateOps': result=outlineCreateOps(state,a.id,a.fields,a.placement);break;
    case 'newTaskRank': {
      const siblings=Object.values(state.entities.task).filter(i=>{const loc=i.fields.location?.value as {kind:string;id?:string}|undefined;return !i.deleted&&loc?.kind===a.location.kind&&loc?.id===a.location.id;});
      const ranks=siblings.map(i=>i.fields.rank?.value).filter((r):r is string=>typeof r==='string').sort();
      result=rank.rankBetween(null,ranks[0]??null);break;
    }
    case 'calendarViewRows': {
      const keep=scopeIds(a.scope),tasks=core.query(state,{includeCompleted:true}).filter(t=>!keep||keep.has(t.id));
      const views=new Map(tasks.map(t=>[t.id,t]));
      result=calendarView.calendarView(tasks.map(t=>{const i=item('task',t.id);return (a.justCompletedIDs??[]).includes(i.id)?{...i,fields:{...i.fields,status:{...i.fields.status,value:'active'}}}:i;}),a.context,a.filter??'').map(({item:i,...row})=>{
        const chain=core.taskContainerChain(state,i.id,new Map());
        const root=chain.root;
        const projectName=root?.kind==='project'?String(state.entities.project[root.id]?.fields.name?.value??''):'';
        const versions=Object.values(i.fields).sort((a,b)=>b.seq-a.seq);
        return {...row,task:{...views.get(i.id),projectName,ai:versions[0]?(a.aiDeviceIDs??[]).includes(state.transactions[versions[0].txId]?.deviceId):false}};
      });break;
    }
    case 'calendarViewDays': {
      const keep=scopeIds(a.scope),counts=calendarView.calendarViewDays(core.query(state,{includeCompleted:true}).filter(t=>!keep||keep.has(t.id)).map(t=>item('task',t.id)),a.context);
      result={...counts,loads:Object.fromEntries([...Object.entries(counts.days).map(([day,count])=>[day,calendarView.calendarViewLoad(count.total)]),['past',calendarView.calendarViewLoad(counts.past)],['future',calendarView.calendarViewLoad(counts.future)]])};break;
    }
    case 'calendarViewNewDueAt': result=calendarView.calendarViewNewDueAt(a.filter??'',a.context);break;
    case 'calendarViewLoad': result=calendarView.calendarViewLoad(a.total);break;
    case 'dueReminderRows': result=dueReminderRows(state,a.from,a.until,a.limit??50);break;
    case 'taskStatus': result=core.taskStatus(item('task',a.id));break;
    case 'taskContainerChain': result=core.taskContainerChain(state,a.id,new Map());break;
    case 'folderDescendants': result=core.folderDescendants(state,a.id);break;
    case 'tagDescendants': result=core.tagDescendants(state,a.id);break;
    case 'deleteOps': result=deleteOps(state,a.entity,a.id);break;
    case 'restoreOps': result=restoreOps(state,a.entity,a.id);break;
    case 'conflictOps': result=conflictOps(state,Number(a.index),a.choice==='other'?'other':'keep');break;
    case 'conflictKeepAllOps': result=conflictKeepAllOps(state);break;
    case 'nextOccurrenceOps': result=nextOccurrenceOps(state,a.id,a.doneAt,a.now,a.entity);break;
    case 'selectHlc': result=selectHlc(a.values,a.nowMs);break;
    case 'nextHlc': result=nextHlc(a.last,a.nowMs,a.deviceId);break;
    case 'rankBetween': result=rank.rankBetween(a.before,a.after);break;
    case 'rankSequence': result=rank.rankSequence(a.count,a.before,a.after);break;
    case 'sortSiblings': result=rank.sortSiblings(a.ids.map((id:string)=>item(a.entity,id))).map(i=>i.id);break;
    case 'wouldCycle': result=rank.wouldCycle(state,a.entity,a.id,a.parent);break;
    case 'perspectiveTasks': result=perspectiveTasks(state,a.rules,a.now);break;
    case 'taskAvailability': result=taskAvailability(state,{now:a.now,projectIds:a.projectIds?new Set(a.projectIds):undefined});break;
    case 'validatePayload': result=validatePayload(a.payload);break;
    case 'tagKind': result=tagKind(state,a.id);break;
    default: throw new Error(`Unknown method: ${method}`);
  }
  return canonical(wire(result));
}
(globalThis as typeof globalThis & {GTDCore:unknown}).GTDCore={version:1,dispatch};
