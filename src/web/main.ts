import { TransactionCache } from './tx-cache';
import { perfStart, perfEnd, perfRecord, perfEnabled, perfFirstLoad } from './perf';
import { isTimerUrl, normalizeTimerUrl, normalizeUrl, urlLabel } from '../core/url';
import { isOverdue, overdueCount, scopeCounts, scopeOverdue } from '../core/scope-counts';
import { markReviewedOps, newProjectReviewOps, nextReviewDay, projectReviewRule, reviewForm, reviewOffOps, reviewProjects, reviewRuleEditOps, reviewSummary, validDay } from '../core/review';
import { scopeDraftSchedule, draftApplyOps, draftEstimate, draftState } from '../core/draft-schedule';
import { timelineWindow, timelineSegment, taskDates, timelineDragFields, timelineScheduleFields, plannedStartFields, plannedEndFields, timelineShowRows, timelineFit, timelineSpan, subtaskSpans, hasOwnDates, TIMELINE_RANGE_MAX_DAYS, shiftDay, dayDistance, type TimelineDrag } from '../core/timeline';
import { convertShift, duplicatePreview, duplicateProjectOps, duplicateTaskOps, nextRoundName, projectPreview, type Shift } from '../core/duplicate';
import { conversionFolder, taskToProjectOps } from '../core/convert';
import { aboutMarkup } from './about';
import { indentTarget, indentAvailability } from '../core/outline';
import { selectHlc, parseHlc } from '../core/hlc';
import { createdAt, recordCreated, type CreatedIndex } from '../core/created';
import { movedDeviceNumber, writtenAt } from '../core/origin';
import { addAttachmentOps, attachmentRejection, attachmentsOf, formatBytes, isPreviewable, removeAttachmentOps, ATTACHMENT_MAX_BYTES, PREVIEW_TYPES, type Attachment } from '../core/attachments';
import { attachmentUrl, clearAttachmentUrls, compressImage, readyUrl, uploadAttachment } from './attachments';
import { formatDistance, placeLayout, placeEntries, PLACES_RADII, DEFAULT_PLACE_REMINDER, type PlaceEntry, type PlaceReminder } from '../core/places';
import { PLACE_REMINDER_METERS } from '../core/payload';
import { completedItems, finishedEntries, finishedGroup, type FinishedEntry, deletedItems, deletedEntityGroups, inTrash, type TrashClock, completionGroups, conflictRecords, conflictAction, conflictOps, conflictKeepAllOps, conflictValue, conflictFieldKey, conflictMs } from '../core/settings';
import { filterPerspectiveScope, projectFolderPath } from '../core/scope';
import { rulesSummary as coreRulesSummary, destinationCandidates } from '../core/more';
import { taskUpdateOps, projectChoiceItems, tagChoiceItems, canCreateTag } from '../core/task-detail';
import { taskOutline, projectUpdateOps } from '../core/projects';
import { installAuth, loginMarkup, accountMarkup, devicesMarkup, settingsAccountSummary, clearAuth, clearDeviceSecrets } from './auth';
import { bindTimelineDetails, timelinePointerDrag, timelineMarkup, CRITICAL_KEY, OTHERS_KEY, timelineCsv, timelineRows, refreshTimelineVirtual, expandTimelineForPrint, restoreTimelineAfterPrint, timelineOffsetForDay, calendarChunks, dayWidth, dayX, offscreenSide, type Zoom } from './timeline';
import type { Calendar as ICalSource, CalendarEvent as ICalEvent } from '../ical';
import { addDefaultRepeat, repeatEditorMarkup, repeatFromForm, repeatFormError, repeatSummary, ruleForFreq } from './repeat-editor';
import type { RepeatDateChoices } from './repeat-editor';
import type { Repeat, RepeatRule } from '../core/repeat';
import { perspectiveTasks, validRules, type Rules, type Condition, type Display } from '../core/perspective';
import { taskContainerChain } from '../core/state';
import { applyInPlace, replay, taskStatus, tagDescendants, folderDescendants } from '../core/state';
import { tagKind, tagGlyph, TAG_KINDS } from '../core/tags';
import { tagTimerUrl, timerStartUrl } from '../core/timer';
import { taskAvailability, type AvailabilityResult } from '../core/availability';
import type { Entity, Item, Op, State, TaskStatus, Version, Location as TaskLocation } from '../core/types';
import type { PullResult, StoredTransaction } from '../protocol';
import { dependentDrop, makeTransaction, visibleState, type Pending } from './sync';
import { aiBatchList, trackBatch, undoPlan, undoRequestId, type BatchChange, type BatchIndex } from '../core/ai-undo';
import { icon, perspectiveIcons, projectIcon } from './icons';
import { PerspectiveEditor } from './perspective-editor';
import { inspectorDateSummary, inspectorNoteSummary, pickerMatches, notificationResultTime, type PerspectiveSelection, perspectiveGroups, field, filterViewTasks, calendarView, calendarViewDays, calendarViewFilter, calendarViewNewDueAt, calendarViewLoad, isCalendarView, localDay, hashFor, scopeKey, itemUrl, projectTaskDeepLink, parseHash as parseViewHash, searchItems, shortcut, shortcutDefinitions, type ViewOption } from './view-logic';
import { rankBetween, rankSequence, sortSiblings } from '../core/rank';
import { deleteOps, restoreOps, opCounts } from '../core/cascade';
import { APP_NAME } from '../brand';
import { isDragging, moveOps, setupDrag, undoOps, watchDrags } from './drag';
import { calendarViewZh, calendarViewLabel, calendarViewDateLabel, getLanguage, setLanguage, itemCount, cascadeCount, t } from './i18n';
import { shortcutDate, type DateShortcut } from './date-shortcuts';
import { dueLabel } from './due-label';
import { History } from './history';
import { nextOccurrenceOps, laterOccurrence } from '../core/repeat';
import { DEFAULT_TIMES, calendarDay, calendarMarkup, monthDays, noteUrls, parseDateInput, pickerTime, shiftMonth, type Picker } from './date-picker';
import { isSwiping, setupSwipe } from './swipe';
import './style.css';
import { mountPlaceMap, placeMapBusy } from './place-map';

type Device = { id:string; name:string; kind:'device'|'ai'; revoked:boolean };
const app=document.querySelector<HTMLDivElement>('#app')!;
setLanguage(getLanguage());
const tokenKey='gtd-web-token',deviceKey='gtd-web-device',pendingKey='gtd-web-pending';
const read=(key:string)=>{try{return localStorage.getItem(key)??'';}catch{return '';}};
const save=(key:string,value:string)=>{try{value?localStorage.setItem(key,value):localStorage.removeItem(key);}catch{/* private storage */}};
const boundedWidth=(raw:string,fallback:number,min:number,max:number)=>{const n=Number(raw);return Number.isFinite(n)&&n>=min&&n<=max?n:fallback;};
import { esc } from './html';
import { addPredecessor, dependencySection, predecessorActive, removePredecessor, setPredecessorLag, setPredecessorType } from './dependency-editor';
import { installOnboarding } from './onboarding';
import { installAiNotes, openAiNotes, clearAiNotes, aiNotesMarkup } from './ai-notes';
const label=(item:Item)=>String(field(item,'name')??t('ui_main_001'));
const date=(raw:unknown)=>typeof raw==='string'&&raw?new Date(raw).toLocaleString(getLanguage()==='en'?'en-US':'zh-TW',{dateStyle:'medium',timeStyle:'short'}):t('ui_main_002');
const relative=(raw?:string)=>{if(!raw)return '';const n=Math.max(0,Math.floor((Date.now()-new Date(raw).getTime())/60000));return n<1?t('ui_main_003'):n<60?`${n}${t('ui_main_004')}`:n<1440?`${Math.floor(n/60)}${t('ui_main_005')}`:`${Math.floor(n/1440)}${t('ui_main_006')}`;};
const floatingNow=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;};
let token=read(tokenKey),deviceId=read(deviceKey),confirmed:State=replay([]),state:State=replay([]);
let pending:Pending[]=[];try{const stored=JSON.parse(read(pendingKey)||'[]');if(Array.isArray(stored))pending=stored;}catch{/* malformed cache */}
let cursor=0,offsetMs=0,lastHlc:string|null=null;
let txCache=TransactionCache.forToken(token),cacheLoaded=false,cacheTail:StoredTransaction|null=null;
let devices=new Map<string,Device>(),txTimes=new Map<string,string>();
// AI batches (core ai-undo): rebuilt with `confirmed`; the settings page lists them and undoes one at a time.
const batches:BatchIndex=new Map(),batchOfTx=new Map<string,string>();let openBatch:string|null=null,confirmBatch:string|null=null;
const createdTimes:CreatedIndex=new Map();
const settingsPages=['account','devices','calendars','notifications','ai','ai-notes'] as const;
type SettingsPage=typeof settingsPages[number];
// Renamed views keep their old links working: Forecast became Calendar, Nearby became Places and Perspectives became Views (2026-11-06).
function migrateLegacyHash(){for(const [old,next] of [['forecast','calendar'],['nearby','places'],['perspective','views']]){const pattern=new RegExp(`^#\\/${old}(?=\\/|$)`);if(pattern.test(location.hash)){location.replace(location.hash.replace(pattern,`#/${next}`));return;}}}
migrateLegacyHash();
function parseHash(hash:string){const page=/^#\/settings\/(account|devices|calendars|notifications|ai|ai-notes)$/.exec(hash)?.[1] as SettingsPage|undefined;return page?{view:'settings',selected:null,scope:undefined,page}:{...parseViewHash(hash),page:undefined};}
let settingsPage:SettingsPage|undefined=parseHash(location.hash).page;
const settingsTitle=()=>t('settings.'+(settingsPage??'title'));
const initial=parseHash(location.hash);
let scopeSelection:PerspectiveSelection|null=initial.scope??null;
let lastRenderedView='';
let scopeDestinationKey='',scopeDestinationId='',scopeDestinationOpen=false,scopeNewTaskDraft='';
let view=initial.view,selected:string|null=initial.selected,socket:WebSocket|null=null,reconnect:number|null=null;
let pulling:Promise<void>|null=null,sending:Promise<void>|null=null;
// Review session (docs/review.md): the queue is fixed when it starts so marking one does not reshuffle "x of y".
// While reviewing, view is the current project's view and the review bar sits above its outline.
let review:{queue:string[];index:number;done:number}|null=null;
// 「逾期 N」：點了只看逾期的任務，換檢視就關掉。
let overdueOnly=false;
function overdueChip(count:number,toggle=true){if(!count)return '';const text=esc(t('count.overdue',{count}));return toggle?`<button type="button" class="overdue-chip" data-overdue-only="1" aria-pressed="${overdueOnly}" title="${esc(t(overdueOnly?'count.overdueAll':'count.overdueOnly'))}">${text}</button>`:`<span class="overdue-chip">${text}</span>`;}
const perspectiveOverdue=(item:Item)=>overdueCount(state,perspectiveTasks(state,perspectiveRules(item),floatingNow()),floatingNow());
const reviewToday=()=>localDay(new Date());
const reviewDue=()=>reviewProjects(state,reviewToday());
const reviewCurrent=()=>review&&view===`project:${review.queue[review.index]}`?review.queue[review.index]:null;
function startReview(){const queue=reviewDue().map(row=>row.id);if(!queue.length){review=null;navigate('review');return;}review={queue,index:0,done:0};navigate(`project:${queue[0]}`);}
function reviewGo(step:number){if(!review)return;const index=review.index+step;if(index<0||index>=review.queue.length)return;review.index=index;navigate(`project:${review.queue[index]}`);}
function markReviewed(){const id=reviewCurrent();if(!id||!review)return;const project=state.entities.project[id];if(!project)return;enqueue(markReviewedOps(id,projectReviewRule(project),reviewToday()),t('review.marked',{name:label(project)}));review.done++;if(review.index+1<review.queue.length)reviewGo(1);else{review=null;navigate('review');}}
const shortDay=(day:unknown)=>validDay(day)?`${Number(String(day).slice(5,7))}/${Number(String(day).slice(8,10))}`:'';
function reviewBar(){const id=reviewCurrent();if(!id||!review)return '';const project=state.entities.project[id];const last=field(project,'lastReviewedAt');const meta=[t('review.position',{index:review.index+1,total:review.queue.length}),t('review.every',{rule:reviewSummary(projectReviewRule(project),getLanguage())}),validDay(last)?t('review.last',{day:shortDay(last)}):t('review.never')];
 return `<div class="review-bar" role="region" aria-label="${t('review.title')}"><span class="review-meta">${meta.map(esc).join(' · ')}</span><div class="review-actions"><button type="button" class="icon-button" data-review="prev" aria-label="${t('review.prev')}" ${review.index===0?'disabled':''}>${icon('chevron-left',16)}</button><button type="button" class="icon-button" data-review="next" aria-label="${t('review.next')}" ${review.index+1>=review.queue.length?'disabled':''}>${icon('chevron-right',16)}</button><button type="button" class="review-mark" data-review="mark" title="⇧⌘R">${icon('check',14)}${t('review.mark')}</button></div></div>`;}
function reviewPage(){const due=reviewDue().length;return `<div class="review-empty">${icon('calendar-check',28)}<p>${due?t('review.waiting',{count:due}):t('review.clear')}</p>${due?`<button type="button" class="review-mark" data-review="start">${t('review.start')}</button>`:''}</div>`;}
const timelineActive=()=>view==='timeline'&&!searchQuery;
let timelineUnscheduledOpen=localStorage.getItem('gtd-timeline-unscheduled-open')==='true';
// Desktop column of undated actions: open unless closed last time.
let timelineTrayOpen=localStorage.getItem('gtd-timeline-tray')!=='closed';
// Draft schedule: undated actions drawn from their working days and dependencies.
let timelineDraft=localStorage.getItem('gtd-timeline-draft')==='on';
const timelineDrafts=()=>timelineDraft&&timelineActive()?scopeDraftSchedule(state,floatingNow(),scopeSelection):new Map();
const draftProject=()=>scopeSelection?.kind==='project'?state.entities.project[scopeSelection.id]:undefined;
const timelineUnscheduledGroupsOpen=new Set<string>();
// Collapsed parent actions and projects on the timeline (task:<id> / project:<id>), per device.
const timelineCollapsed=new Set<string>();
try{const saved=JSON.parse(localStorage.getItem('gtd-timeline-collapsed')??'[]');if(Array.isArray(saved))for(const key of saved)if(typeof key==='string')timelineCollapsed.add(key);}catch{/* Ignore damaged display preferences. */}
try{const saved=JSON.parse(localStorage.getItem('gtd-timeline-unscheduled-groups-open')??'[]');if(Array.isArray(saved))for(const id of saved)if(typeof id==='string')timelineUnscheduledGroupsOpen.add(id);}catch{/* Ignore damaged display preferences. */}
const timelinePreference=(key:string)=>{try{const ids=JSON.parse(localStorage.getItem(key)??'[]');return new Set<string>(Array.isArray(ids)?ids.filter(id=>typeof id==='string'):[]);}catch{return new Set<string>();}};
const timelineHiddenCalendars=timelinePreference('gtd-timeline-hidden-calendars'),timelineCollapsedCalendars=timelinePreference('gtd-timeline-collapsed-calendars');
let timelineIcalMenuOpen=false;
let currentTimelineZoom:Zoom='week';
let timelineOffset=0;
let timelineSelectionKey='',timelineRevealPending:string|null=null;
const timelineZoom=()=>currentTimelineZoom;
const timelineAvailable=()=>Math.max(150,(app.querySelector<HTMLElement>('.content')?.clientWidth??innerWidth)-(compactLayout()?130:258));
const timelineScrolls=new Map<string,{left:number;top:number;from:string;zoom:Zoom;width:number}>();
// Custom range: typed from the date label, kept per scope on this device; any zoom button leaves it.
const TIMELINE_RANGE_KEY='gtd-timeline-range',dayPattern=/^\d{4}-\d{2}-\d{2}$/;
const timelineRangeScope=()=>scopeKey(scopeSelection);
function timelineRanges():Record<string,{from:string;to:string}>{try{const all=JSON.parse(localStorage.getItem(TIMELINE_RANGE_KEY)??'{}');return all&&typeof all==='object'&&!Array.isArray(all)?all:{};}catch{return {};}}
function timelineCustom():{from:string;to:string}|null{const r=timelineRanges()[timelineRangeScope()];return r&&dayPattern.test(r.from)&&dayPattern.test(r.to)&&r.from<=r.to&&dayDistance(r.from,r.to)<TIMELINE_RANGE_MAX_DAYS?{from:r.from,to:r.to}:null;}
function setTimelineCustom(range:{from:string;to:string}|null){const all=timelineRanges(),key=timelineRangeScope();if(range)all[key]=range;else delete all[key];try{localStorage.setItem(TIMELINE_RANGE_KEY,JSON.stringify(all));}catch{/* private storage */}}
const timelineSpanNow=()=>timelineCustom()??timelineWindow(localDay(new Date()),timelineZoom(),timelineOffset);
let timelineRangeCard:{from:string;to:string;error:string}|null=null;
// Parent actions without dates of their own show their subtasks' span; recomputed each render.
let parentSpans=new Map<string,{from:string;to:string}>();
const undatedSpan=(item:Item)=>!hasOwnDates(item)?parentSpans.get(item.id)??null:null;
const spanDays=(span:{from:string;to:string})=>{const d=(day:string)=>`${Number(day.slice(5,7))}/${Number(day.slice(8,10))}`;return span.from===span.to?d(span.from):`${d(span.from)} – ${d(span.to)}`;};
const spanText=(span:{from:string;to:string})=>t('subtaskSpan.label',{span:spanDays(span)});
const timelineKey=()=>{const custom=timelineCustom();return `${view}:${scopeKey(scopeSelection)}:${custom?`${custom.from}~${custom.to}`:`${timelineOffset}:${timelineZoom()}`}`;};
const scopedView=()=>view==='timeline'||view.startsWith('perspective:');
function timelineIcon(size=23){return icon('timeline',size);}
function rememberTimeline(){const el=app.querySelector<HTMLElement>('.timeline-scroll');if(el)timelineScrolls.set(el.dataset.timelineKey!,{left:el.scrollLeft,top:el.scrollTop,from:el.dataset.timelineFrom!,zoom:el.dataset.timelineZoom as Zoom,width:Number(el.dataset.timelineCellWidth)||dayWidth(el.dataset.timelineZoom as Zoom)});}
function updateTimelineEdges(el:HTMLElement){
 const labelWidth=el.querySelector<HTMLElement>('.timeline-label')!.offsetWidth,right=el.scrollLeft+el.clientWidth-labelWidth;
 for(const edge of el.querySelectorAll<HTMLElement>('.timeline-range-edge')){const start=Number(edge.dataset.rangeStart),end=Number(edge.dataset.rangeEnd),before=edge.classList.contains('before');edge.hidden=!(start<right&&end>el.scrollLeft&&(before?start<el.scrollLeft:end>right));edge.style.left=`${before?el.scrollLeft+2:right-12}px`;}

 const label=el.querySelector<HTMLElement>('.timeline-label')!.offsetWidth,available=el.clientWidth-label;
 for(const cue of el.querySelectorAll<HTMLButtonElement>('[data-timeline-edge]')){
  const side=offscreenSide(Number(cue.dataset.edgeStart),Number(cue.dataset.edgeEnd),el.scrollLeft,available);cue.hidden=!side;if(!side)continue;
  cue.textContent=side==='before'?`← ${cue.dataset.edgeBefore}`:`${cue.dataset.edgeAfter} →`;
  cue.style.left=`${side==='before'?el.scrollLeft+6:el.scrollLeft+available-cue.offsetWidth-6}px`;
 }
}

// Entering the timeline for a project, folder or tag picks the zoom that shows its open work; after that the user's
// own zoom stays until the scope changes.
let timelineFitScope='';
function fitTimelineToScope(){
 if(!timelineActive()){timelineFitScope='';return;}
 const key=scopeKey(scopeSelection);if(key===timelineFitScope)return;
 if(!key){timelineFitScope='';return;}
 if(timelineCustom()){timelineFitScope=key;return;} // A range the user typed for this scope wins.
 const fit=timelineFit(state,floatingNow(),scopeSelection);if(!fit)return; // Nothing dated yet, or the first pull has not arrived.
 timelineFitScope=key;currentTimelineZoom=fit.zoom;timelineOffset=timelineOffsetForDay(localDay(new Date()),fit.zoom,fit.day);
}
function prepareTimelineSelection(){
 if(!timelineActive()||!selected){timelineSelectionKey='';timelineRevealPending=null;return;}
 const key=JSON.stringify([selected,scopeSelection]);if(key===timelineSelectionKey)return;
 const item=state.entities.task[selected];if(!item)return; // A deep link may precede the first pull.
 timelineSelectionKey=key;
 if(!shownTimelineRows().some(row=>row.item.id===selected))return;
 const today=localDay(new Date()),d=taskDates(item,floatingNow()),range=timelineSpanNow();
 const end=d.overdue&&d.kind==='bar'&&d.end<today?today:d.end||d.start;
 if(!timelineCustom()&&d.kind!=='unscheduled'&&((d.start||d.end)>range.to||end<range.from))timelineOffset=timelineOffsetForDay(today,timelineZoom(),d.start||d.end);
 const window=timelineSpanNow(),segment=timelineSegment(state,floatingNow(),window.from,window.to,scopeSelection,true);
 const group=segment.unscheduled.find(group=>group.tasks.some(task=>task.id===selected));
 // A deep link to an undated action shows it: the desktop column opens (this time only), the phone section expands.
 if(group){timelineUnscheduledOpen=true;timelineUnscheduledGroupsOpen.add(group.id);timelineTrayOpen=true;}
 timelineRevealPending=selected;
}
function timelineBody(tasks:Item[]){timelineDrawnWidth=timelineAvailable();const today=localDay(new Date()),range=timelineSpanNow(),chunks=calendarChunks(range.from,range.to,today),entries=chunks.map(r=>eventCache.get(`${r.from}/${r.to}`)),events=[...new Map(entries.flatMap(e=>e?.events??[]).map(e=>[JSON.stringify(e),e])).values()];return timelineMarkup({othersIn:focusOthersIn(),keep:viewOptions.timeline==='everything'?undefined:new Set(tasks.map(item=>item.id)),state,tasks,depth:taskDepth,offset:timelineOffset,scope:scopeSelection,scrollTop:timelineScrolls.get(timelineKey())?.top??0,zoom:timelineZoom(),range:timelineCustom(),rangeOpen:!!timelineRangeCard,rangeCard:timelineRangeCardMarkup(),availableWidth:timelineAvailable(),now:floatingNow(),icals:icals??[],events,selected,loading:icalsLoading||chunks.some(r=>eventLoading.has(`${r.from}/${r.to}`)),error:icalLoadError||entries.some(e=>e?.errors.length),hiddenCalendars:timelineHiddenCalendars,collapsedCalendars:timelineCollapsedCalendars,calendarMenuOpen:timelineIcalMenuOpen,unscheduledOpen:timelineUnscheduledOpen,unscheduledGroupsOpen:timelineUnscheduledGroupsOpen,collapsed:timelineCollapsed,tray:!compactLayout(),trayOpen:timelineTrayOpen,drafts:timelineDrafts(),draftOn:timelineDraft,draftStart:draftProject()?String(field(draftProject()!,'plannedAt')??'').slice(0,10):undefined});}

let status='connecting',lastSync:string|null=null,menuOpen=false,loginMessage='',errorMessage='',searchQuery='',paletteOpen=false,paletteQuery='',paletteIndex=0,helpOpen=false,tagPicker=false,createMenu=false,quickOpen=false,loginBusy=false,showPassword=false;
let picker:Picker|null=null;
let locationPicker=false,pickerOwner:string|null=null;
const choiceDraft={location:{query:'',active:''},tag:{query:'',active:''}};
let predecessorPicker={open:false,query:'',active:''};
type ChoiceKind='location'|'tag';
type Choice={id:string;path:string;disabled?:boolean};
function choiceRows(kind:ChoiceKind):Choice[]{
 const item=selected?state.entities.task[selected]:null;if(!item)return [];
 const loc=field(item,'location') as {kind:string;id?:string}|undefined;
 const choices:Choice[]=kind==='location'?[{id:'inbox',path:t('ui_main_012')},...(loc?.kind==='task'&&state.entities.task[loc.id??'']?[{id:`task:${loc.id}`,path:label(state.entities.task[loc.id!]),disabled:true}]:[]),...projectChoices(loc?.kind==='project'?loc.id:undefined).map(({project,path})=>({id:project.id,path}))]:tagChoices().filter(({tag})=>!item.tags.includes(tag.id)).map(({tag,trail})=>({id:tag.id,path:[...trail,label(tag)].join(' › ')}));
 const rows=choices.filter(c=>kind==='location'&&c.id==='inbox'||pickerMatches(c.path,choiceDraft[kind].query,c.id==='inbox'?['inbox','收件匣']:[]));
 const name=choiceDraft.tag.query.trim();
 if(kind==='tag'&&canCreateTag(state,name,label,text=>text.toLocaleLowerCase()))rows.push({id:NEW_TAG,path:name});
 return rows;
}
// Typing a tag name that does not exist offers to create it; Enter on that row creates the tag and adds it to the task.
const NEW_TAG='new-tag';
function choicePanel(kind:ChoiceKind,current=''){
 const draft=choiceDraft[kind],rows=choiceRows(kind);if(!rows.some(c=>c.id===draft.active&&!c.disabled))draft.active=(rows.find(c=>!c.disabled&&pickerMatches(c.path,draft.query,c.id==='inbox'?['inbox','收件匣']:[]))??rows.find(c=>!c.disabled))?.id??'';
 const title=t(kind==='location'?'inspector.searchProjects':'inspector.searchTags'),filter=kind==='location'?'location-filter':'tag-filter';
 return `<div class="choice-picker ${kind==='tag'?'tag-picker':''}" data-choice-picker="${kind}"><input id="${filter}" role="combobox" aria-label="${title}" placeholder="${title}…" autocomplete="off" aria-autocomplete="list" aria-expanded="true" aria-controls="${kind}-options" ${draft.active?`aria-activedescendant="${kind}-option-${esc(draft.active)}"`:''} value="${esc(draft.query)}"><div class="choice-options ${kind==='tag'?'tag-options':''}" id="${kind}-options" role="listbox" aria-label="${title}">${rows.map(c=>{if(c.id===NEW_TAG)return `<button type="button" role="option" tabindex="-1" id="tag-option-${NEW_TAG}" data-create-tag="${esc(c.path)}" aria-selected="false" class="${c.id===draft.active?'active':''}"><span class="choice-check" aria-hidden="true"></span><span class="choice-symbol">${icon('plus',14)}</span><span>${esc(getLanguage()==='en'?`${t('inspector.createTag')} “${c.path}”`:`${t('inspector.createTag')}「${c.path}」`)}</span></button>`;const split=c.path.lastIndexOf(' › ');return `<button type="button" role="option" tabindex="-1" id="${kind}-option-${esc(c.id)}" data-choice-kind="${kind}" data-choice-id="${esc(c.id)}" ${kind==='tag'?`data-add-tag="${esc(c.id)}"`:''} aria-selected="${c.id===current}" ${c.disabled?'disabled aria-disabled="true"':''} class="${c.id===draft.active?'active':''}"><span class="choice-check" aria-hidden="true">${c.id===current?'✓':''}</span><span class="choice-symbol">${kind==='tag'?tagSymbol(c.id,14):icon(c.id==='inbox'?'inbox':c.id.startsWith('task:')?'list':projectIcon(field(state.entities.project[c.id]??{fields:{}} as Item,'kind')),14)}</span><span>${split<0?esc(c.path):`<span class="tag-path">${esc(c.path.slice(0,split+3))}</span>${esc(c.path.slice(split+3))}`}</span></button>`;}).join('')||`<p class="muted">${t('inspector.noMatches')}</p>`}</div></div>`;
}
// Typing , or ， in the tag search adds the highlighted match (or creates the typed tag) and keeps the picker open for the next one.
function addTagsAndContinue(value:string){const draft=choiceDraft.tag,parts=value.split(/[,，]/),rest=parts.pop()!.trimStart();for(const part of parts){const query=part.trim();if(!query||!selected)continue;const keep=query===draft.query.trim()?draft.active:'';draft.query=query;const rows=choiceRows('tag').filter(c=>!c.disabled),choice=rows.find(c=>c.id===keep)??rows[0];if(!choice)continue;if(choice.id===NEW_TAG){const id=crypto.randomUUID(),rank=lastRank('tag',null);enqueue([{op:'create',entity:'tag',id,fields:{name:choice.path,status:'active',...(rank?{rank}:{})}},{op:'tagAdd',taskId:selected,tagId:id}],t('ui_main_255'));}else enqueue([{op:'tagAdd',taskId:selected,tagId:choice.id}],t('ui_main_255'));}draft.query=rest;draft.active='';tagPicker=true;render();const input=document.querySelector<HTMLInputElement>('#tag-filter');if(input){input.value=rest;input.focus({preventScroll:true});input.setSelectionRange(rest.length,rest.length);}}
function closeChoice(kind:ChoiceKind,restore=true){if(kind==='location')locationPicker=false;else tagPicker=false;if(restore)(document.activeElement as HTMLElement|null)?.blur();render();if(restore)document.getElementById(kind==='location'?'location':'add-tag')?.focus({preventScroll:true});}
function chooseLocation(id:string){locationPicker=false;const input=document.createElement('input');input.dataset.field='location';input.value=id;saveField(input);render();document.getElementById('location')?.focus({preventScroll:true});}

type TagPlace={address?:string;lat?:number;lng?:number;chain?:boolean;query?:string};
let tagMenu:{id:string;x:number;y:number;source:string}|null=null;
const invalidCoordinates=new Map<string,string>();
// Timer tags whose typed text is not a Stepwise link: keep what was typed next to the error.
const invalidTimers=new Map<string,string>();
// Address → coordinates through the Worker (src/geocode.ts, OpenStreetMap). The address is the source of truth.
const geocodeStatus=new Map<string,'pending'|'street'|'failed'|'moved'|'reverseFailed'>();
// Only the newest lookup per tag may write or set the status. One that comes back after the address or the point
// changed meanwhile (typed here, or synced from another device) drops its answer and clears 'pending'.
const placeLookups=new Map<string,number>();
function startPlaceLookup(id:string){const n=(placeLookups.get(id)??0)+1;placeLookups.set(id,n);return ()=>placeLookups.get(id)===n;}
function placeLookupStale(id:string,before:TagPlace){
 const now=state.entities.tag[id],place=now&&!now.deleted?tagPlace(now):null;
 if(place&&place.address===before.address&&place.lat===before.lat&&place.lng===before.lng)return false;
 geocodeStatus.delete(id);return true;
}
// A pin moved on the map: write the point now, then put the street address back (src/geocode.ts reverse).
async function pinTag(id:string,point:{lat:number;lng:number}){
 const tag=state.entities.tag[id];if(!tag||tag.deleted)return;
 const lat=Number(point.lat.toFixed(6)),lng=Number(point.lng.toFixed(6)),latest=startPlaceLookup(id),before={...tagPlace(tag),lat,lng};
 invalidCoordinates.delete(id);writePlace(id,before);geocodeStatus.set(id,'pending');render();
 try{
  const response=await api('/v1/geocode/reverse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lat,lng})});
  if(!latest()||placeLookupStale(id,before))return;
  if(!response.ok){geocodeStatus.set(id,'reverseFailed');return;}
  const {address}=await response.json() as {address:string};
  if(!latest()||placeLookupStale(id,before))return;
  writePlace(id,{...tagPlace(state.entities.tag[id]!),address});geocodeStatus.set(id,'moved');
 }catch{if(latest())geocodeStatus.set(id,'reverseFailed');}
 finally{render();}
}
async function geocodeTag(id:string,address:string){
 const start=state.entities.tag[id],latest=startPlaceLookup(id),before={...(start?tagPlace(start):{}),address};
 geocodeStatus.set(id,'pending');render();
 try{
  const response=await api('/v1/geocode',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({address})});
  if(!latest()||placeLookupStale(id,before))return;
  if(!response.ok){geocodeStatus.set(id,'failed');return;}
  const hit=await response.json() as {lat:number;lng:number;precision:'address'|'street'};
  if(!latest()||placeLookupStale(id,before))return;
  invalidCoordinates.delete(id);writePlace(id,{...tagPlace(state.entities.tag[id]!),lat:Number(hit.lat.toFixed(6)),lng:Number(hit.lng.toFixed(6))});
  if(hit.precision==='street')geocodeStatus.set(id,'street');else geocodeStatus.delete(id);
 }catch{if(latest())geocodeStatus.set(id,'failed');}
 finally{render();}
}
const tagPlace=(tag:Item):TagPlace=>(field(tag,'place') as TagPlace|null)??{};
function writePlace(id:string,place:TagPlace){setField('tag',id,'place',Object.keys(place).length?place:null);}
function coordinates(raw:string):{lat:number;lng:number}|null|undefined {
 if(!raw.trim())return null;
 let text=raw.trim();
 if(/^https?:\/\//i.test(text)){try{const url=new URL(text);text=url.pathname.match(/@([^/]+)/)?.[1]?.split(',').slice(0,2).join(',')??url.searchParams.get('q')??url.searchParams.get('ll')??'';}catch{return undefined;}}
 const match=text.match(/^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*$/);
 if(!match)return undefined;const lat=Number(match[1]),lng=Number(match[2]);return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:undefined;
}
function openEntityInfo(next:string){tagMenu=null;navigate(next);entityInfoOpen=true;inspectorHidden=false;save('gtd-inspector-hidden','false');render();document.querySelector<HTMLElement>('.entity-inspector input')?.focus({preventScroll:true});}
function tagChipAttrs(id:string){const tag=state.entities.tag[id],address=tag?tagPlace(tag).address:'';return `data-tag-chip="${esc(id)}" tabindex="0" role="button" aria-haspopup="menu" title="${esc([tag?label(tag):id,address].filter(Boolean).join(' · '))}"`;}
function closeTagMenu(restore=true){const source=tagMenu?.source;tagMenu=null;document.querySelector('.tag-context-menu')?.remove();if(restore&&source)document.querySelector<HTMLElement>(source)?.focus({preventScroll:true});}
function openTagMenu(chip:HTMLElement,x?:number,y?:number){const id=chip.dataset.tagChip!,tag=state.entities.tag[id];if(!tag||tag.deleted)return;const box=chip.getBoundingClientRect();const source=`${chip.closest('.inspector-tags')?'.inspector-tags':'.task-row'} [data-tag-chip="${CSS.escape(id)}"]`;tagMenu={id,x:x??box.left,y:y??box.bottom,source};render();document.querySelector<HTMLElement>('.tag-context-menu button')?.focus({preventScroll:true});}
function tagMenuMarkup(){if(!tagMenu)return '';const tag=state.entities.tag[tagMenu.id];if(!tag||tag.deleted){tagMenu=null;return '';}const kind=tagKind(state,tag.id),explicit=TAG_KINDS.includes(field(tag,'kind') as typeof TAG_KINDS[number]);return `<div class="tag-context-menu" role="menu" aria-label="${t('tagKind.title')}" style="left:${Math.max(8,Math.min(tagMenu.x,innerWidth-208))}px;top:${Math.max(8,Math.min(tagMenu.y,innerHeight-276))}px">${TAG_KINDS.map(value=>`<button id="tag-menu-${value}" role="menuitemradio" aria-checked="${kind===value}" data-tag-kind-value="${value}" data-tag-id="${esc(tag.id)}"><span>${kind===value?'✓':''}</span>${t(`tagKind.${value}`)}</button>`).join('')}${explicit&&field(tag,'parentId')?`<button id="tag-menu-inherit" role="menuitem" data-tag-inherit="${esc(tag.id)}">${t('tagKind.inherit')}</button>`:''}<hr><button id="tag-menu-info" role="menuitem" data-sidebar-info="tag:${esc(tag.id)}">${t('tagInfo.title')}</button></div>`;}
// Single place vs chain (docs/places.md): a chain needs no coordinates; the iPhone finds its nearest branch by search text.
function placeKindEditor(tag:Item,place:TagPlace){const chain=place.chain===true;return `<fieldset class="place-kind" id="place-kind"><legend>${t('placeKind.title')}</legend><div class="place-kind-options">${(['single','chain'] as const).map(kind=>`<label><input type="radio" name="place-kind-${esc(tag.id)}" id="place-kind-${kind}" value="${kind}" data-tag-place-kind="${esc(tag.id)}" ${(kind==='chain')===chain?'checked':''}><span>${t(`placeKind.${kind}`)}</span></label>`).join('')}</div><p class="muted">${t(chain?'placeKind.chainHint':'placeKind.singleHint')}</p>${chain?`<label for="tag-place-query">${t('placeKind.query')}</label><input id="tag-place-query" maxlength="100" data-tag-place="query" data-id="${esc(tag.id)}" value="${esc(place.query??'')}" placeholder="${esc(label(tag))}">`:''}</fieldset>`;}
// A timer tag's Stepwise link. The computer only sets it: Stepwise runs on the iPhone.
function tagTimerEditor(tag:Item){
 if(tagKind(state,tag.id)!=='timer')return '';
 const error=invalidTimers.get(tag.id),own=String(field(tag,'timerUrl')??''),inherited=!own&&tagTimerUrl(state,tag.id);
 return `<div class="tag-info-fields tag-timer"><label for="tag-timer-url">${t('tagTimer.title')}</label><input id="tag-timer-url" type="url" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2048" data-tag-timer="${esc(tag.id)}" value="${esc(error??own)}" placeholder="stepwise://start?id=…" aria-invalid="${error!==undefined}" aria-describedby="tag-timer-hint${error!==undefined?' tag-timer-error':''}">${error!==undefined?`<p id="tag-timer-error" class="date-error" role="alert">${t('tagTimer.invalid')}</p>`:''}<p id="tag-timer-hint" class="tag-kind-note">${inherited?`${t('tagTimer.inherited')} `:''}${t('tagTimer.hint')}</p></div>`;
}
function saveTagTimer(input:HTMLInputElement){
 const id=input.dataset.tagTimer!,tag=state.entities.tag[id];if(!tag||tag.deleted)return;
 const value=normalizeTimerUrl(input.value);
 if(value===undefined)invalidTimers.set(id,input.value);
 else{invalidTimers.delete(id);if((field(tag,'timerUrl')??null)!==value)setField('tag',id,'timerUrl',value);}
 window.setTimeout(()=>render(),0);
}
function tagInfoEditor(tag:Item){const place=tagPlace(tag),error=invalidCoordinates.get(tag.id),coords=place.lat===undefined?'':`${place.lat}, ${place.lng}`,query=place.address||(place.lat===undefined?'':`${place.lat},${place.lng}`),geo=geocodeStatus.get(tag.id);return `<div class="detail-section tag-info-fields"><h3><label for="tag-note">${t('tagInfo.note')}</label></h3><textarea id="tag-note" data-entity="tag" data-id="${esc(tag.id)}" data-property="note">${esc(field(tag,'note')??'')}</textarea></div><div class="detail-section tag-info-fields"><h3>${t('tagInfo.place')}</h3>${tagKind(state,tag.id)==='place'?placeKindEditor(tag,place):''}<label for="tag-address">${t('tagInfo.address')}</label><input id="tag-address" maxlength="500" data-tag-place="address" data-id="${esc(tag.id)}" value="${esc(place.address??'')}" ${geo?'aria-describedby="tag-geocode-status"':''}>${geo?`<p id="tag-geocode-status" class="${geo==='failed'?'date-error':'muted'}" role="status" data-geocode="${geo}">${t(`tagInfo.geocode.${geo}`)}</p>`:''}${tagKind(state,tag.id)==='place'&&place.chain!==true?`<div class="place-map" data-place-map="${esc(tag.id)}" ${place.lat===undefined?'':`data-lat="${place.lat}" data-lng="${place.lng}"`}><p class="place-map-hint">${t(place.lat===undefined?'tagInfo.mapEmpty':'tagInfo.mapHint')}</p></div>`:''}<label for="tag-coordinates">${t('tagInfo.coordinates')}</label><input id="tag-coordinates" data-tag-place="coordinates" data-id="${esc(tag.id)}" value="${esc(error??coords)}" placeholder="25.0375, 121.5637" aria-invalid="${error!==undefined}" aria-describedby="tag-coordinate-hint${error!==undefined?' tag-coordinate-error':''}"><p id="tag-coordinate-hint" class="muted">${t('tagInfo.hint')}</p>${error!==undefined?`<p id="tag-coordinate-error" class="date-error" role="alert">${t('tagInfo.invalid')}</p>`:''}<div class="tag-place-actions"><button type="button" class="text-button" data-tag-locate="${esc(tag.id)}">${t('tagInfo.locate')}</button>${query?`<a id="tag-map" href="https://maps.google.com/?q=${esc(encodeURIComponent(query))}" target="_blank" rel="noopener noreferrer">${t('tagInfo.map')}</a>`:''}<button type="button" class="text-button" data-tag-clear-place="${esc(tag.id)}">${t('tagInfo.clear')}</button></div></div>`;}


const perspectiveColors=['#29B3C8','#0D9488','#DC4735','#F59E0B','#A855F7','#64748B','#2563EB','#DB2777','#3B6CFF','#1F8A4C','#7A5AF8','#D9480F'];
let perspectiveDraft:{name:string;icon:string;color:string;rules:Rules;id?:string;original?:Record<string,unknown>}|null=null;
let perspectiveEditor:PerspectiveEditor|null=null;
const perspectiveRules=(item:Item):Rules=>validRules(field(item,'rules'))?field(item,'rules') as Rules:{match:'all',conditions:[]};
const perspectiveAvailability=(rules:Rules):ViewOption=>(rules.conditions.find(c=>'type' in c&&c.type==='availability') as Extract<Condition,{type:'availability'}>|undefined)?.value??'remaining';
function rulesSummary(rules:Rules){return coreRulesSummary(state,rules,t);}
function perspectiveGlyphColor(item:Item){const color=String(field(item,'color')??'');return /^#[0-9a-f]{6}$/i.test(color)?color:perspectiveColors[0];}
function perspectiveAppearance(item:Item){
 const color=String(field(item,'color')??'');return `style="background:${/^#[0-9a-f]{6}$/i.test(color)?color:perspectiveColors[0]}"`;
}
function appearanceEditor(value:{icon:string;color:string},id?:string){return `<fieldset class="perspective-appearance" style="--perspective-color:${/^#[0-9a-f]{6}$/i.test(value.color)?value.color:perspectiveColors[0]}"><legend>${t('perspective.icon')}</legend><div class="perspective-choices">${perspectiveIcons.map(glyph=>`<button type="button" title="${t(`perspective.icon.${glyph}`)}" data-perspective-icon="${glyph}" ${id?`data-perspective-id="${esc(id)}"`:''} aria-label="${t(`perspective.icon.${glyph}`)}" aria-pressed="${value.icon===glyph}">${icon(glyph,20)}</button>`).join('')}</div></fieldset><fieldset class="perspective-appearance"><legend>${t('perspective.color')}</legend><div class="perspective-choices">${perspectiveColors.map((color,index)=>`<button type="button" data-perspective-color="${color}" ${id?`data-perspective-id="${esc(id)}"`:''} aria-label="${t(`perspective.color.${index}`)}" aria-pressed="${value.color.toLowerCase()===color.toLowerCase()}" style="--swatch:${color}" class="perspective-swatch"></button>`).join('')}</div></fieldset>`;}
function openPerspectiveDialog(fromView:boolean){
 const kind0=viewKind(),kind=kind0==='timeline'?null:kind0,entity=kind&&['project','folder','tag'].includes(kind)?state.entities[kind as Entity][view.split(':')[1]]:null;
 const conditions:Condition[]=fromView&&kind?[kind==='inbox'?{type:'inbox'}:kind==='flagged'?{type:'flagged',value:true}:{type:kind,id:view.split(':')[1]} as Condition,{type:'availability',value:selectedViewOption()}]:[{type:'availability',value:'available'}];
 perspectiveDraft={name:fromView?(entity?label(entity):t(kind==='flagged'?'ui_main_160':'ui_main_158')):t('perspective.new'),icon:'list',color:perspectiveColors[0],rules:{match:'all',conditions}};
 perspectiveEditor=new PerspectiveEditor(perspectiveDraft.rules,{group:'project',layout:'outline'});
 viewOptionsOpen=false;sidebarMoreOpen=false;returnFocus=document.activeElement as HTMLElement;render();document.querySelector<HTMLInputElement>('#perspective-name')?.select();
}
function editPerspective(id:string){const item=state.entities.perspective[id];if(!item||item.deleted)return;const rules=perspectiveRules(item),display=(field(item,'display')??{}) as Display;perspectiveDraft={id,name:label(item),icon:String(field(item,'icon')??'list'),color:String(field(item,'color')??perspectiveColors[0]),rules,original:{name:label(item),icon:field(item,'icon'),color:field(item,'color'),rules,display}};perspectiveEditor=new PerspectiveEditor(rules,display);returnFocus=document.activeElement as HTMLElement;render();document.querySelector<HTMLElement>('#pe-availability')?.focus();}
function closePerspectiveEditor(){perspectiveEditor?.dispose();perspectiveEditor=null;perspectiveDraft=null;}
function perspectiveDialog(){if(!perspectiveDraft||!perspectiveEditor)return '';const editor=perspectiveEditor,tasks=editor.valid()?perspectiveTasks(state,editor.rules,floatingNow()).map(id=>state.entities.task[id]):[];return `<div class="perspective-scrim"><section class="perspective-dialog perspective-rule-dialog" role="dialog" aria-modal="true" aria-labelledby="perspective-dialog-title"><h2 id="perspective-dialog-title">${t(perspectiveDraft.id?'editor.title':'perspective.save')}</h2><form id="perspective-form">${editor.markup(state,perspectiveBody(tasks,editor.display,true),new Set(perspectiveGroups(state,tasks,editor.display,new Date()).flatMap(group=>group.rows.map(row=>row.item.id))).size,`<div class="perspective-editor-name"><label for="perspective-name">${t('ui_main_065')}</label><input autocomplete="off" data-1p-ignore data-lpignore="true" id="perspective-name" maxlength="200" required value="${esc(perspectiveDraft.name)}">${appearanceEditor(perspectiveDraft)}</div>`)}<div class="perspective-dialog-actions"><button type="button" id="cancel-perspective">${t('perspective.cancel')}</button><button type="submit" id="perspective-save" class="primary" ${editor.valid()&&perspectiveDraft.name.trim()?'':'disabled'}>${t('perspective.saveButton')}</button></div></form></section></div>`;}
function perspectiveInfo(item:Item){const rules=perspectiveRules(item);return `<section class="detail entity-inspector" role="region" aria-label="${t('perspective.info')}"><div class="detail-top"><button id="close-entity" class="icon-button" aria-label="${t('shortcuts.close')}">${icon('x')}</button><span>${t('perspective.info')}</span><button id="close-entity-alt" class="icon-button" aria-label="${t('shortcuts.close')}">${icon('x')}</button></div><h2 class="entity-inspector-title">${esc(label(item))}</h2><div class="detail-section"><div class="inspector-row"><label for="entity-name">${t('ui_main_065')}</label><input id="entity-name" maxlength="200" data-entity="perspective" data-id="${esc(item.id)}" data-property="name" value="${esc(label(item))}"></div>${appearanceEditor({icon:String(field(item,'icon')),color:String(field(item,'color'))},item.id)}<div class="inspector-row"><label for="perspective-availability">${t('viewOptions.title')}</label><select id="perspective-availability" data-perspective-id="${esc(item.id)}">${(['firstAvailable','available','remaining','everything'] as ViewOption[]).map(value=>`<option value="${value}" ${perspectiveAvailability(rules)===value?'selected':''}>${t(`viewOptions.${value}`)}</option>`).join('')}</select></div><button type="button" class="text-button" data-edit-perspective="${esc(item.id)}">${t('editor.title')}</button><h3>${t('perspective.rules')}</h3><p class="perspective-rule-summary">${esc(rulesSummary(rules))}</p></div><div class="detail-actions"><button class="danger-link" data-delete-perspective="${esc(item.id)}">${t('perspective.delete')}</button></div></section>`;}
function perspectiveRail(){return `${sortSiblings(live('perspective')).map(item=>`<div class="perspective-nav" data-nav-line="perspective:${esc(item.id)}"><button class="rail-item ${view===`perspective:${item.id}`?'active':''}" data-view="perspective:${esc(item.id)}" ${view===`perspective:${item.id}`?'aria-current="page"':''} aria-label="${esc(label(item))}" title="${esc(label(item))}"><span class="perspective-glyph" style="color:${esc(perspectiveGlyphColor(item))}">${icon(String(field(item,'icon')??'list'),20)}</span><span>${esc(label(item))}</span>${(()=>{const n=perspectiveOverdue(item);return n?`<small class="overdue-badge" data-overdue-count="${n}" aria-label="${esc(t('count.overdue',{count:n}))}">${n}</small>`:'';})()}</button>${sidebarActions===`perspective:${item.id}`?`<div class="sidebar-actions" role="menu"><button role="menuitem" data-sidebar-info="perspective:${esc(item.id)}">${t('sidebar.info')}</button><button role="menuitem" data-copy-link="perspective:${esc(item.id)}">${copyLinkIcon(14)}${t('links.copy')}</button><button role="menuitem" data-delete-perspective="${esc(item.id)}">${t('perspective.delete')}</button></div>`:''}</div>`).join('')}`;}
function perspectiveMatchedTasks():Item[]{
 const item=state.entities.perspective[view.slice(12)];if(!item||item.deleted)return [];
 if(overdueOnly){const now=floatingNow();return perspectiveMatchedTasksAll(item).filter(task=>isOverdue(task,now));}
 return perspectiveMatchedTasksAll(item);
}
function perspectiveMatchedTasksAll(item:Item):Item[]{
 const rules=perspectiveRules(item),now=floatingNow(),ids=new Set(perspectiveTasks(state,rules,now));
 if(cleanupEnabled()&&justCompleted.size)for(const id of perspectiveTasks(cleanupQueryState(),rules,now))if(justCompleted.has(id))ids.add(id);
 // The core's complete outline keeps retained rows in their original sibling order.
 const order=perspectiveTasks(state,{match:'all',conditions:[{type:'availability',value:'everything'}]},now);
 return filterPerspectiveScope(state,order.filter(id=>ids.has(id)).map(id=>state.entities.task[id]),scopeSelection);
}
// Only visible ancestors may hide a project. A scoped-away ancestor must not hide its contents.
function projectSectionPath(projectId:string):Item[]{
 const scope=view.startsWith('folder:')?view:scopeSelection?`${scopeSelection.kind}:${scopeSelection.id}`:perspectiveScope(view);
 if(scope===`project:${projectId}`)return [];
 const path=projectFolderPath(state,projectId),root=scope?.startsWith('folder:')?scope.slice(7):null;
 return path.slice(root?path.findIndex(f=>f.id===root)+1:0);
}
function groupHidden(projectId:string){return collapsedGroups.has(`project:${projectId}`)||projectSectionPath(projectId).some(f=>collapsedGroups.has(`folder:${f.id}`));}
function perspectiveRows():Item[]{
 const item=state.entities.perspective[view.slice(12)];if(!item||item.deleted)return [];
 const display=(field(item,'display')??{}) as Display;
 return [...new Map(perspectiveGroups(state,perspectiveMatchedTasks(),display,new Date(),collapsedTasks).filter(group=>(display.group??'project')!=='project'||!groupHidden(group.key)).flatMap(group=>group.rows.map(({item,depth})=>{taskDepth.set(item.id,depth);return [item.id,item] as const;}))).values()];
}
function groupFold(key:string,title:string){return `<button class="group-fold" data-group-fold="${esc(key)}" aria-expanded="${!collapsedGroups.has(key)}">${icon(collapsedGroups.has(key)?'chevron-right':'chevron-down',16)}<span>${esc(title)}</span></button>`;}
function projectSections<T>(groups:T[],projectId:(g:T)=>string,body:(g:T,depth:number)=>string):string{
 type Node={folder?:Item;entries:Map<string,Node|{group:T}>};
 const tree:Node={entries:new Map()};
 for(const group of groups){
  const path=projectSectionPath(projectId(group));
  let node=tree;
  for(const folder of path){
   const key=`folder:${folder.id}`;let child=node.entries.get(key) as Node|undefined;
   if(!child){child={folder,entries:new Map()};node.entries.set(key,child);}node=child;
  }
  node.entries.set(`project:${projectId(group)}`,{group});
 }
 const renderNode=(node:Node,depth:number):string=>[...node.entries.values()].map(entry=>{
  if('group' in entry)return body(entry.group,depth);
  const folder=entry.folder!,key=`folder:${folder.id}`;
  return `<section class="folder-section" data-folder-section="${esc(folder.id)}" style="--folder-depth:${depth}"><h2 class="folder-group-heading">${groupFold(key,label(folder))}${focusGroupButton('folder',folder.id)}</h2>${collapsedGroups.has(key)?'':renderNode(entry,depth+1)}</section>`;
 }).join('');
 return renderNode(tree,0);
}

function perspectiveBody(tasks:Item[],display:Display=(field(state.entities.perspective[view.slice(12)]??{fields:{}} as Item,'display')??{}) as Display,preview=false){
 const groups=perspectiveGroups(state,preview?tasks:perspectiveMatchedTasks(),display,new Date(),preview?new Set():collapsedTasks);
 const markup=(group:typeof groups[number],depth=0)=>{
  const title=group.labelKey?t(group.labelKey):group.title,project=!preview&&(display.group??'project')==='project'&&group.key!=='inbox';
  const projectItem=state.entities.project[group.key],heading=project?`${groupFold(`project:${group.key}`,title)}${projectItem?`<span class="kind-mark">${icon(projectIcon(field(projectItem,'kind')),14)}</span>${focusGroupButton('project',group.key)}<button type="button" class="icon-button info-button" data-sidebar-info="project:${esc(group.key)}" aria-label="${t('ui_main_061')}">ⓘ</button>`:''}`:esc(title);
  return `<section class="folder-task-group" data-perspective-group="${esc(group.key)}" style="--project-depth:${depth};--outline-base:${project?depth+1:0}">${title?`<h2>${heading}</h2>`:''}${project&&collapsedGroups.has(`project:${group.key}`)?'':group.rows.map(({item,depth,parentName})=>perspectiveTaskRow(item,depth,display,preview,parentName)).join('')}</section>`;
 };
 return (!preview&&(display.group??'project')==='project'?projectSections(groups,g=>g.key,markup):groups.map(group=>markup(group)).join(''))||empty();
}
function perspectiveShown():Item[]{
 const item=state.entities.perspective[view.slice(12)];if(!item&&view!=='timeline')return [];
 const tasks=view==='timeline'?[]:perspectiveMatchedTasks(),display=(item?field(item,'display')??{}:{}) as Display;
 return view==='timeline'?shownTimelineRows().map(r=>r.item):[...new Map(perspectiveGroups(state,tasks,display,new Date()).flatMap(g=>g.rows.map(r=>[r.item.id,r.item] as const))).values()];
}
function perspectiveCountMarkup(){
 const shown=perspectiveShown(),availability=(availabilityResult??taskAvailability(state,{now:floatingNow()})).availability;
 const remaining=shown.filter(item=>!finishedTask(item)),available=remaining.filter(item=>availability.get(item.id)==='available');
 return `<span class="item-count" id="perspective-count" data-available="${available.length}" data-remaining="${remaining.length}">${t('count.availableRemaining',{available:available.length,remaining:remaining.length})}</span>`+(()=>{const item=state.entities.perspective[view.slice(12)];return item?overdueChip(overdueCount(state,filterPerspectiveScope(state,perspectiveTasks(state,perspectiveRules(item),floatingNow()).map(id=>state.entities.task[id]),scopeSelection).map(task=>task.id),floatingNow())):'';})();
}
function perspectiveSelectionSummary(){
 const item=state.entities.perspective[view.slice(12)];if(!item&&view!=='timeline')return '';
 return `<div class="perspective-selection">${outlineFoldBar()}${scopeSelection?`<${scopeIsFocus()?'span':'button id="clear-perspective-scope"'} class="scope-chip">${esc(t('perspective.scope',{name:label((scopeSelection.task?state.entities.task[scopeSelection.task]:undefined)??state.entities[scopeSelection.kind][scopeSelection.id]??{id:scopeSelection.id,fields:{},tags:[],deleted:false})}))}${scopeIsFocus()?'</span>':` ${icon('x',14)}</button>`}`:''}</div>`;
}
function perspectiveTaskRow(item:Item,depth:number,display:Display,preview:boolean,parentName?:string){const html=row(item,false,{depth,flat:display.layout==='flat',preview,parentName:scopeSelection?.kind==='tag'||display.group==='tag'?parentName:undefined});return preview?html.replace(/<button\b/g,'<span').replaceAll('</button>','</span>').replace(/\s(?:data-(?!row\b)[\w-]+|tabindex|role|aria-haspopup)="[^"]*"/g,'').replace('data-row=','data-preview-row='):html;}
function deletePerspective(id:string){const item=state.entities.perspective[id];if(!item||item.deleted)return;sidebarActions=null;enqueue([{op:'delete',entity:'perspective',id}],t('perspective.delete'));if(view===`perspective:${id}`)navigate('inbox');notify(`${t('perspective.delete')}: ${label(item)}`,()=>enqueue([{op:'restore',entity:'perspective',id}],t('perspective.restore')));}


const copyLinkIcon=(size=16)=>icon('link',size);
let taskMenu:{id:string;x:number;y:number}|null=null,manualLink:string|null=null;
let taskHold:{row:HTMLElement;id:string;x:number;y:number;timer:number}|null=null,suppressTaskClickUntil=0;
function cancelTaskHold(){if(taskHold)clearTimeout(taskHold.timer);taskHold=null;}
function closeTaskMenu(restore=true){const id=taskMenu?.id;taskMenu=null;document.querySelector('.task-context-menu')?.remove();if(restore&&id)document.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"] .task-open`)?.focus({preventScroll:true});}
function openTaskMenu(row:HTMLElement,x?:number,y?:number){const id=row.dataset.row!,item=state.entities.task[id];if(!item)return;tagMenu=null;sidebarActions=null;const box=row.getBoundingClientRect();taskMenu={id,x:x??box.left+24,y:y??box.bottom};render();document.querySelector<HTMLElement>('.task-context-menu button')?.focus({preventScroll:true});}
function taskMenuMarkup(){if(!taskMenu||!state.entities.task[taskMenu.id])return '';return `<div class="task-context-menu" role="menu" aria-label="${t('links.taskMenu')}" style="left:${Math.max(8,Math.min(taskMenu.x,innerWidth-210))}px;top:${Math.max(8,Math.min(taskMenu.y,innerHeight-60))}px"><button role="menuitem" data-copy-link="task:${esc(taskMenu.id)}">${copyLinkIcon(16)}${t('links.copy')}</button></div>`;}
function manualLinkMarkup(){return manualLink===null?'':`<div class="link-scrim"><section class="manual-link-dialog" role="dialog" aria-modal="true" aria-labelledby="manual-link-title"><h2 id="manual-link-title">${t('links.copy')}</h2><p>${t('links.manualHint')}</p><label class="sr-only" for="manual-link">${t('links.url')}</label><input id="manual-link" type="text" readonly value="${esc(manualLink)}"><button type="button" class="primary" id="close-manual-link">${t('shortcuts.close')}</button></section></div>`;}
async function copyLink(url:string){taskMenu=null;sidebarActions=null;paletteOpen=false;render();try{if(!navigator.clipboard?.writeText)throw new Error('clipboard unavailable');await navigator.clipboard.writeText(url);notify(t('links.copied'));}catch{manualLink=url;render();document.querySelector<HTMLInputElement>('#manual-link')?.select();}}
function currentItemUrl(){return selected?itemUrl(location.origin,'task',selected,state):`${location.origin}/app/${hashFor(view,null,scopeSelection)}`;}
function resolveTaskDeepLink(){const next=projectTaskDeepLink(location.hash,state);if(!next)return;view=next.view;selected=next.selected;libraryMode=libraryFor(view)??libraryMode;libraryBrowsing=false;history.replaceState(history.state,'',hashFor(view,selected,scopeSelection)+(focusEdit?'/focus':''));}


let mobileMore=false;
let mobilePinned=localStorage.getItem('gtd-mobile-pinned')||'calendar';
if(mobilePinned==='forecast'){mobilePinned='calendar';localStorage.setItem('gtd-mobile-pinned',mobilePinned);}
let mobileCapture:{source:string;inbox:boolean;menu:boolean}|null=null,mobileDraft='';
function mobilePin(){if(['calendar','flagged','timeline','tags'].includes(mobilePinned))return mobilePinned;if(mobilePinned.startsWith('perspective:')&&live('perspective').some(p=>p.id===mobilePinned.slice(12)))return mobilePinned;return 'calendar';}
function mobileDestination(id:string){const item=id.startsWith('perspective:')?state.entities.perspective[id.slice(12)]:null;return {name:item?label(item):id==='tags'?t('sidebar.tags'):id==='timeline'?t('timeline.title'):id==='flagged'?t('ui_main_160'):t('ui_main_159'),glyph:item?String(field(item,'icon')??'list'):id==='tags'?'tag':id==='timeline'?'timeline':id==='flagged'?'flag':'calendar',item};}

// The badge follows the Inbox view option, so it matches the list (Everything still counts only what is left to do).
const inboxBadge=()=>{const inbox=activeTasks().filter(item=>taskLocation(item)?.kind==='inbox');if(viewOptions.inbox!=='available')return inbox.length;const result=availabilityResult??taskAvailability(state,{now:floatingNow()});return inbox.filter(item=>result.availability.get(item.id)==='available').length;};
// Like Inbox, Everything counts remaining tasks; availability options follow the perspective.
const flaggedBadge=()=>{const tasks=activeTasks().filter(item=>field(item,'flagged')===true);const result=availabilityResult??taskAvailability(state,{now:floatingNow()});return filterViewTasks(tasks,result,viewOptions.flagged==='everything'?'remaining':viewOptions.flagged,false,()=>undefined).length;};
const calendarViewBadge=()=>calendarView(items('task'),new Date()).filter(row=>!row.planned&&(row.group===calendarViewZh.overdue||row.group===calendarViewZh.today)).length;
function mobileCurrentTab(){const pin=mobilePin();return mobileMore?'more':menuOpen&&libraryBrowsing?libraryMode:view==='inbox'?'inbox':view===pin||pin==='calendar'&&isCalendarView(view)?pin:view.startsWith('project:')||view.startsWith('folder:')?'projects':'more';}
function mobileBarMarkup(){
 if(!compactLayout()||mobileCapture||(view!=='settings'&&(selected||entityInfoOpen))||menuOpen)return '';
 const current=mobileCurrentTab(),pin=mobilePin(),p=mobileDestination(pin);
 const tab=(id:string,name:string,glyph:string,count=0)=>`<button type="button" data-mobile-tab="${esc(id)}" ${current===id?'aria-current="page"':''} ${id==='more'?`aria-expanded="${mobileMore}" aria-haspopup="dialog"`:''}><span class="mobile-tab-icon">${glyph==='timeline'?timelineIcon(20):icon(glyph,20)}${count?`<small data-mobile-badge="${id}">${count}</small>`:''}</span><span>${esc(name)}</span></button>`;
 return `<nav class="mobile-bar" aria-label="${t('mobile.navigation')}"><div class="mobile-bar-tabs">${tab('inbox',t('ui_main_158'),'inbox',inboxBadge())}${tab(pin,p.name,p.glyph,pin==='calendar'?calendarViewBadge():pin==='flagged'?flaggedBadge():0)}<button type="button" class="mobile-add" data-mobile-action="new" aria-label="${t('mobile.new')}"><span>${icon('plus',22)}</span></button>${tab('projects',t('sidebar.projects'),'list')}${tab('more',t('mobile.more'),'more-horizontal')}</div></nav>`;
}
// Kept local because Settings is not a new perspective in the icon rail.
function settingsIcon(size=20){return icon('gear',size);}
function syncAbnormal(){return status!=='live'||pending.length>0;}
function syncStatusMarkup(includeLive=false){if(!includeLive&&!syncAbnormal())return '';return `${icon(status==='live'?'refresh':'cloud-off',14)}<span>${t(`sync.${status}`)}</span><span class="pending-count">${pending.length?`${pending.length}${t('ui_main_176')}`:''}</span>`;}
// A socket opening changes status chrome, not task data. Keep the list and IME intact.
function refreshSyncStatus(){
 document.body.dataset.sync=status;
 const sync=syncStatusMarkup(),bottom=app.querySelector('.sidebar-bottom');
 bottom?.querySelector('.sync-line')?.remove();
 if(sync)bottom?.insertAdjacentHTML('afterbegin',`<div class="sync-line">${sync}</div>`);
 app.querySelector('.mobile-sync')?.remove();
 if(compactLayout()&&sync)app.querySelector('.content')?.insertAdjacentHTML('afterbegin',`<div class="mobile-sync" role="status">${syncStatusMarkup(true)}</div>`);
 const settings=app.querySelector('.settings-sync .sync-line');
 if(settings)settings.innerHTML=syncAbnormal()?syncStatusMarkup(true):`<span>${t('settings.noPending')}</span>`;
}

let icals:ICalSource[]|null=null,icalsLoading=false,icalLoadError=false,icalLoadedAt=0,icalBusy=false,icalReplace:string|null=null,icalDelete:string|null=null;
const eventCache=new Map<string,{events:ICalEvent[];errors:string[];at:number}>(),eventLoading=new Set<string>();
let icalGeneration=0,icalDraft={name:'',url:'',color:perspectiveColors[0]},icalReplacementUrl='';
const calendarDayShift=(day:string,n:number)=>{const d=new Date(`${day}T12:00`);d.setDate(d.getDate()+n);return localDay(d);};
async function loadIcals(){
 if(icalsLoading||!token)return;icalsLoading=true;const generation=icalGeneration;
 try{const response=await api('/v1/calendars');if(!response.ok)throw Error();const value=await response.json() as ICalSource[];if(generation!==icalGeneration)return;icals=value;icalLoadError=false;}catch{if(generation===icalGeneration)icalLoadError=true;}finally{if(generation===icalGeneration){icalLoadedAt=Date.now();icalsLoading=false;render();}}
}
function ensureCalendars(){
 if(!token||view!=='settings'&&!isCalendarView(view)&&!timelineActive())return;
 if(!icalsLoading&&Date.now()-icalLoadedAt>60000)void loadIcals();
 if(!icals?.some(c=>c.enabled))return;
 if(timelineActive()){const today=localDay(new Date()),range=timelineSpanNow();for(const chunk of calendarChunks(range.from,range.to,today))ensureCalendarRange(chunk.from,chunk.to);return;}
 if(!isCalendarView(view))return;
 const filter=calendarViewFilter(view);if(filter==='past'||filter==='future')return;
 const day=/^\d{4}-/.test(filter)?filter:localDay(new Date()),from=calendarDayShift(day,-1),to=calendarDayShift(day,7);
 ensureCalendarRange(from,to);
}
function ensureCalendarRange(from:string,to:string){
 const key=`${from}/${to}`;
 if(eventLoading.has(key)||Date.now()-(eventCache.get(key)?.at??0)<900000)return;
 eventLoading.add(key);const generation=icalGeneration;
 void (async()=>{try{const response=await api(`/v1/calendar-events?from=${from}&to=${to}`);if(!response.ok)throw Error();const events=await response.json() as ICalEvent[];if(generation!==icalGeneration)return;eventCache.set(key,{events,errors:(response.headers.get('X-Calendar-Errors')??'').split(',').filter(Boolean),at:Date.now()});}catch{if(generation===icalGeneration)eventCache.set(key,{events:eventCache.get(key)?.events??[],errors:icals?.filter(c=>c.enabled).map(c=>c.id)??[],at:Date.now()-840000});}finally{if(generation===icalGeneration){eventLoading.delete(key);render();}}})();
}
function icalSettings(){
 return `<section class="settings-section" aria-labelledby="settings-calendars"><h2 id="settings-calendars">${t('calendars.title')}</h2><div class="settings-group ical-settings">${icalLoadError?`<p role="alert">${t('calendars.loadError')}</p>`:''}${(icals??[]).map((c,i)=>`<div class="ical-config" data-calendar-id="${esc(c.id)}"><div class="ical-config-info"><i class="ical-dot" style="--ical-color:${esc(c.color)}"></i><strong>${esc(c.name)}</strong><small>${t('calendars.configured')}</small><label><input type="checkbox" data-ical-toggle="${esc(c.id)}" ${c.enabled?'checked':''} ${icalBusy?'disabled':''}>${t('calendars.enabled')}</label><label class="ical-color-edit">${t('calendars.color')}<select data-ical-color="${esc(c.id)}" ${icalBusy?'disabled':''}>${perspectiveColors.includes(c.color.toUpperCase())?'':`<option value="${esc(c.color)}" selected>${t('calendars.currentColor')}</option>`}${perspectiveColors.map((color,k)=>`<option value="${color}" ${c.color.toUpperCase()===color?'selected':''}>${t(`perspective.color.${k}`)}</option>`).join('')}</select></label></div><div class="ical-config-actions"><button type="button" data-ical-up="${esc(c.id)}" ${i===0||icalBusy?'disabled':''}>${t('calendars.up')}</button><button type="button" data-ical-down="${esc(c.id)}" ${i===(icals?.length??0)-1||icalBusy?'disabled':''}>${t('calendars.down')}</button><button type="button" data-ical-replace="${esc(c.id)}">${t('calendars.replace')}</button><button type="button" data-ical-delete="${esc(c.id)}">${t('calendars.delete')}</button></div>${icalReplace===c.id?`<form class="ical-replace-form" data-ical-replace-form="${esc(c.id)}"><label>${t('calendars.url')}<input name="url" type="url" autocomplete="off" maxlength="2048" value="${esc(icalReplacementUrl)}" required></label><button type="submit" ${icalBusy?'disabled':''}>${t('calendars.save')}</button><button type="button" data-ical-cancel="1">${t('calendars.cancel')}</button></form>`:''}</div>`).join('')}<form id="ical-add-form"><label for="ical-name">${t('calendars.name')}</label><input id="ical-name" name="name" maxlength="100" value="${esc(icalDraft.name)}" required><label for="ical-url">${t('calendars.url')}</label><input id="ical-url" name="url" type="url" autocomplete="off" maxlength="2048" value="${esc(icalDraft.url)}" required><label for="ical-color">${t('calendars.color')}</label><select id="ical-color" name="color">${perspectiveColors.map((color,i)=>`<option value="${color}" ${icalDraft.color===color?'selected':''}>${t(`perspective.color.${i}`)}</option>`).join('')}</select><button type="submit" class="primary" ${icalBusy?'disabled':''}>${t('calendars.add')}</button></form><p class="muted">${t('calendars.hint')}</p></div></section>`;
}
// Duplicate a task with its subtasks, or a whole project, dates N months or weeks later (src/core/duplicate.ts).
type DuplicateUnit='months'|'weeks';
let duplicateDialog:{entity:'task'|'project';id:string;unit:DuplicateUnit;count:number;name:string;edited:boolean}|null=null;
// Turn an action into a project (core convert.ts): from the task detail, or by dropping the action on a sidebar folder.
let convertDialog:{taskId:string;folderId:string|null}|null=null;
function convertMarkup(){const d=convertDialog,item=d?state.entities.task[d.taskId]:null;if(!d||!item||item.deleted)return '';
 const plan=taskToProjectOps(state,d.taskId,'preview',d.folderId);if(!plan)return `<div class="modal-scrim delete-scrim"><section class="logout-dialog convert-dialog" role="dialog" aria-modal="true" aria-labelledby="convert-title"><h2 id="convert-title">${t('convert.title')}</h2><p class="convert-warning">${t('convert.tooLarge')}</p><div><button type="button" id="convert-cancel">${t('convert.cancel')}</button></div></section></div>`;
 const folder=d.folderId?label(state.entities.folder[d.folderId]):'';
 const lines=[t(folder?'convert.into':'convert.top',{name:label(item),folder}),plan.children?t('convert.children',{count:plan.children}):'',plan.lost.length?t('convert.lost',{list:plan.lost.map(key=>t(`convert.field.${key}`)).join('、')}):'',plan.dependents?t('convert.dependents',{count:plan.dependents}):'',t('convert.deleted')].filter(Boolean);
 return `<div class="modal-scrim delete-scrim"><section class="logout-dialog convert-dialog" role="dialog" aria-modal="true" aria-labelledby="convert-title"><h2 id="convert-title">${t('convert.title')}</h2>${lines.map(line=>`<p${plan.dependents&&line===t('convert.dependents',{count:plan.dependents})?' class="convert-warning"':''}>${esc(line)}</p>`).join('')}<div><button type="button" id="convert-cancel">${t('convert.cancel')}</button><button type="button" id="convert-confirm" class="primary-button">${t('convert.confirm')}</button></div></section></div>`;}
function openConvert(taskId:string,folderId?:string|null){const item=state.entities.task[taskId];if(!item||item.deleted)return;convertDialog={taskId,folderId:folderId===undefined?conversionFolder(state,taskId):folderId};render();document.querySelector<HTMLButtonElement>('#convert-confirm')?.focus();}
function closeConvert(){convertDialog=null;render();document.getElementById('to-project')?.focus();}
function confirmConvert(){const d=convertDialog;if(!d)return;const id=crypto.randomUUID(),item=state.entities.task[d.taskId],plan=taskToProjectOps(state,d.taskId,id,d.folderId);convertDialog=null;if(!item||!plan){render();return;}
 const name=label(item);enqueue(plan.ops,t('convert.title'));enqueue(newProjectReviewOps(id,reviewToday()),t('review.title'),false);
 selected=null;navigate(`project:${id}`);notify(t('convert.done',{name}),()=>enqueue(plan.undo,t('ui_main_020')));}
const DUPLICATE_MAX={months:120,weeks:520};
const duplicateUnitSaved=():DuplicateUnit=>read('gtd-duplicate-unit')==='weeks'?'weeks':'months';
const duplicateCountSaved=(unit:DuplicateUnit)=>{const raw=read(`gtd-duplicate-${unit}`),first=unit==='weeks'?13:3;if(!raw)return first;const n=Number(raw);return Number.isInteger(n)&&n>=0&&n<=DUPLICATE_MAX[unit]?n:first;};
const md=(v:string)=>v?`${Number(v.slice(5,7))}/${Number(v.slice(8,10))}`:'';
const duplicateItem=()=>{const d=duplicateDialog,item=d?state.entities[d.entity][d.id]:null;return item&&!item.deleted?item:null;};
const duplicateShift=():Shift=>({unit:duplicateDialog!.unit,count:duplicateDialog!.count});
const duplicateMake=(name:string)=>{const d=duplicateDialog!;if(d.entity==='project'){const made=duplicateProjectOps(state,d.id,duplicateShift(),name,()=>crypto.randomUUID());return made&&{ops:made.ops,id:made.projectId};}
 const made=duplicateTaskOps(state,d.id,duplicateShift(),name,()=>crypto.randomUUID());return made&&{ops:made.ops,id:made.rootId};};
// A project lists itself first (its own due date moves too); a task lists only its subtasks.
function duplicateRows(){const d=duplicateDialog;if(!d)return '';const project=d.entity==='project',rows=project?projectPreview(state,d.id,duplicateShift()).slice(0,501):duplicatePreview(state,d.id,duplicateShift()).slice(1,41);
 return rows.map(r=>`<li style="--depth:${project?r.depth:r.depth-1}"><span>${esc(r.name)}</span><small>${r.from?`${md(r.from)} → ${md(r.to)}${r.from.slice(0,4)!==r.to.slice(0,4)?` (${r.to.slice(0,4)})`:''}`:t('duplicate.noDate')}</small></li>`).join('');}
function duplicateMarkup(){const d=duplicateDialog,item=duplicateItem();if(!d||!item)return '';
 const project=d.entity==='project',count=(project?projectPreview(state,d.id,0):duplicatePreview(state,d.id,0)).length-1,tooLarge=!duplicateMake(d.name);
 return `<div class="modal-scrim delete-scrim"><section class="logout-dialog duplicate-dialog" role="dialog" aria-modal="true" aria-labelledby="duplicate-title"><h2 id="duplicate-title">${t(project?'duplicate.projectTitle':'duplicate.title')}</h2><div class="duplicate-months"><label for="duplicate-count">${t('duplicate.months')}</label><input id="duplicate-count" type="number" inputmode="numeric" min="0" max="${DUPLICATE_MAX[d.unit]}" step="1" value="${d.count}"><select id="duplicate-unit" aria-label="${t('duplicate.unit')}">${(['months','weeks'] as const).map(u=>`<option value="${u}" ${d.unit===u?'selected':''}>${t(`duplicate.unit.${u}`)}</option>`).join('')}</select></div><p class="duplicate-hint" id="duplicate-hint" ${d.unit==='weeks'?'':'hidden'}>${t('duplicate.weeksHint')}</p><label class="duplicate-name" for="duplicate-name">${t('duplicate.name')}</label><input id="duplicate-name" value="${esc(d.name)}">${count||project?`<p>${t(project?'duplicate.tasks':'duplicate.children',{count})}</p><ul class="duplicate-preview" id="duplicate-preview">${duplicateRows()}</ul>`:''}${tooLarge?`<p class="convert-warning" role="alert">${t(project?'duplicate.projectTooLarge':'duplicate.tooLarge')}</p>`:''}<div><button type="button" id="duplicate-cancel">${t('duplicate.cancel')}</button><button type="button" id="duplicate-confirm" class="primary-button" ${tooLarge?'disabled':''}>${t('duplicate.confirm')}</button></div></section></div>`;}
function openDuplicate(entity:'task'|'project',id:string){const item=state.entities[entity][id];if(!item||item.deleted)return;const unit=duplicateUnitSaved(),count=duplicateCountSaved(unit);duplicateDialog={entity,id,unit,count,name:nextRoundName(label(item),{unit,count}),edited:false};render();document.querySelector<HTMLInputElement>('#duplicate-count')?.select();}
function closeDuplicate(){const entity=duplicateDialog?.entity;duplicateDialog=null;render();(document.getElementById(`duplicate-${entity}`)??document.getElementById('entity-info'))?.focus();}
// The parts of the open dialog that follow the distance: the name (until edited by hand) and the dates.
function refreshDuplicate(){const d=duplicateDialog,item=duplicateItem();if(!d||!item)return;
 if(!d.edited){d.name=nextRoundName(label(item),duplicateShift());const name=document.querySelector<HTMLInputElement>('#duplicate-name');if(name)name.value=d.name;}
 const list=document.getElementById('duplicate-preview');if(list)list.innerHTML=duplicateRows();}
function confirmDuplicate(){const d=duplicateDialog,item=duplicateItem();if(!d)return;if(!item){closeDuplicate();return;}const name=d.name.trim()||label(item);
 const result=duplicateMake(name);if(!result){notify(t(d.entity==='project'?'duplicate.projectTooLarge':'duplicate.tooLarge'),undefined,true);return;}duplicateDialog=null;
 save('gtd-duplicate-unit',d.unit);save(`gtd-duplicate-${d.unit}`,String(d.count));const message=t('duplicate.done',{name});enqueue(result.ops,message);
 if(d.entity==='project'){const rule=projectReviewRule(item);enqueue([{op:'set',entity:'project',id:result.id,field:'nextReviewAt',value:nextReviewDay(rule,reviewToday())}],t('review.title'),false);selected=null;navigate(`project:${result.id}`);}
 else navigate(view,result.id);
 // Undoing a project copy goes back to the original instead of staying on the deleted copy.
 notify(message,()=>{undoRedo('undo');if(d.entity==='project'&&view===`project:${result.id}`)navigate(`project:${d.id}`);});}
function icalDeleteMarkup(){const c=icals?.find(c=>c.id===icalDelete);return c?`<div class="modal-scrim delete-scrim"><section class="logout-dialog" role="dialog" aria-modal="true" aria-labelledby="ical-delete-title"><h2 id="ical-delete-title">${esc(t('calendars.confirmDelete').replace('{name}',c.name))}</h2><div><button type="button" data-ical-cancel="1">${t('calendars.cancel')}</button><button type="button" data-ical-confirm="${esc(c.id)}" class="danger-button">${t('calendars.delete')}</button></div></section></div>`:'';}
async function changeIcal(path:string,method:string,body?:unknown){
 const response=await api(`/v1/calendars${path}`,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!response.ok)throw Error();
}
async function icalMutation(action:()=>Promise<void>){if(icalBusy)return;icalBusy=true;try{await action();icalReplace=null;icalDelete=null;icalReplacementUrl='';icalGeneration++;eventCache.clear();eventLoading.clear();icalsLoading=false;await loadIcals();}catch{notify(t('calendars.error'),undefined,true);}finally{icalBusy=false;render();}}
function icalViewEntry(){const filter=calendarViewFilter(view),day=/^\d{4}-/.test(filter)?filter:localDay(new Date());return eventCache.get(`${calendarDayShift(day,-1)}/${calendarDayShift(day,7)}`);}
function eventsForDay(day:string){
 const enabled=new Map((icals??[]).filter(c=>c.enabled).map(c=>[c.id,c])),found:ICalEvent[]=[];
 for(const e of icalViewEntry()?.events??[])if(enabled.has(e.calendarId)&&e.start.slice(0,10)<=day&&(e.end>(`${day}${e.allDay?'':'T00:00'}`)||e.start===e.end&&e.start.slice(0,10)===day))found.push(e);
 return found.sort((a,b)=>Number(b.allDay)-Number(a.allDay)||a.start.localeCompare(b.start)||(enabled.get(a.calendarId)!.rank-enabled.get(b.calendarId)!.rank));
}
function icalEventTime(event:ICalEvent,day:string){
 const shortDate=(date:string)=>date.slice(5,10).split('-').map(Number).join('/'),startDay=event.start.slice(0,10),endDay=event.end.slice(0,10);
 if(event.allDay)return calendarDayShift(startDay,1)===endDay?t('calendars.allDay'):t('calendars.allDayRange',{from:shortDate(startDay),to:shortDate(calendarDayShift(endDay,-1))});
 const start=startDay===day?event.start.slice(11):`${startDay===calendarDayShift(day,-1)?t('calendars.yesterday'):shortDate(startDay)} ${event.start.slice(11)}`;
 const end=endDay===day?event.end.slice(11):`${endDay===calendarDayShift(day,1)?t('calendars.nextDay'):shortDate(endDay)} ${event.end.slice(11)}`;
 return `${start} – ${end}`;
}
function icalEventsMarkup(day:string){
 if(!icals?.some(c=>c.enabled))return '';
 const events=eventsForDay(day);if(!events.length)return '';
 return `<section class="ical-events" data-event-day="${day}"><h3>${t('calendars.events')}</h3>${events.map(e=>{const c=icals!.find(c=>c.id===e.calendarId)!,time=icalEventTime(e,day);return `<article class="ical-event" data-event-ical="${esc(c.id)}" title="${esc(e.title)}"><i class="ical-dot" style="--ical-color:${esc(c.color)}"></i><time>${esc(time)}</time><div><span>${esc(e.title)}</span>${e.location?`<small>${esc(e.location)}</small>`:''}</div></article>`;}).join('')}</section>`;
}
function icalWarnings(){if(!icals?.length||['past','future'].includes(calendarViewFilter(view)))return '';const ids=new Set(icalViewEntry()?.errors??[]);return [...ids].map(id=>icals?.find(c=>c.id===id&&c.enabled)).filter((c):c is ICalSource=>!!c).map(c=>`<p class="muted ical-warning" role="status">${esc(t('calendars.unavailable').replace('{name}',c.name))}</p>`).join('');}
interface NotificationSettings { configured:boolean; header:string; prefix:string; enabled:boolean; quiet:{enabled:boolean;start:string;end:string}; last:{at:string;status?:number;response?:string;error?:string}|null }
let notificationSettings:NotificationSettings|null=null,notificationLoading=false,notificationBusy=false,notificationAt=0,notificationError=false;
let notificationDraft:Record<string,string|boolean>|null=null;
async function loadNotifications(){
 if(!token||notificationLoading)return;notificationLoading=true;const generation=icalGeneration;
 try{const response=await api('/v1/notifications');if(!response.ok)throw Error();const settings=await response.json() as NotificationSettings;if(generation===icalGeneration){notificationSettings=settings;notificationError=false;}}
 catch{if(generation===icalGeneration)notificationError=true;}
 finally{if(generation===icalGeneration){notificationLoading=false;notificationAt=Date.now();render();}}
}
function notificationMarkup(){
 const s=notificationSettings,d=notificationDraft??{url:'',key:'',header:s?.header??'Authorization',prefix:s?.prefix??'Bearer ',enabled:s?.enabled??false,quiet:s?.quiet.enabled??true,start:s?.quiet.start??'23:00',end:s?.quiet.end??'07:00'};
 const input=(name:string,type:string,max:number)=>`<label for="notify-${name}">${t('notifications.'+name)}</label><input id="notify-${name}" name="${name}" type="${type}" autocomplete="off" maxlength="${max}" value="${esc(String(d[name]))}">`;
 const check=(name:string)=>`<label class="notification-check"><input id="notify-${name}" name="${name}" type="checkbox" ${d[name]?'checked':''}>${t('notifications.'+name)}</label>`;
 return `<section class="settings-section" aria-labelledby="settings-notifications"><h2 id="settings-notifications">${t('notifications.title')}</h2><div class="settings-group notification-settings">${notificationError?`<p role="alert">${t('notifications.error')}</p>`:''}<p id="notification-configured">${t(s?.configured?'calendars.configured':'notifications.unconfigured')}</p><form id="notification-form"><fieldset ${notificationBusy||!s?'disabled':''}>${input('url','url',2048)}${input('key','password',4096)}${input('header','text',100)}${input('prefix','text',200)}${check('enabled')}${check('quiet')}<div class="notification-times">${input('start','time',5)}${input('end','time',5)}</div><button class="primary" type="submit">${t('calendars.save')}</button></fieldset></form><p class="muted">${t('notifications.hint')}</p><div class="notification-actions"><button id="notification-test" type="button" ${notificationBusy||!s?.configured?'disabled':''}>${t('notifications.test')}</button><button id="notification-delete" type="button" ${notificationBusy||!s?.configured?'disabled':''}>${t('notifications.delete')}</button></div><p id="notification-result" role="status">${s?.last?esc([notificationResultTime(s.last.at),s.last.status,s.last.error,s.last.response].filter(v=>v!==undefined).join(' · ')):t('notifications.noResult')}</p></div></section>`;
}
async function notificationMutation(method:string,body?:unknown,test=false){
 if(notificationBusy)return;notificationBusy=true;notificationError=false;const generation=icalGeneration;render();
 try{const response=await api('/v1/notifications'+(test?'/test':''),{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});if(!response.ok)throw Error();if(generation!==icalGeneration)return;notificationDraft=null;(document.activeElement as HTMLElement)?.blur();await loadNotifications();}
 catch{if(generation===icalGeneration)notificationError=true;}
 finally{if(generation===icalGeneration){notificationBusy=false;render();}}
}
function settingsBody(){
 const summary=settingsAccountSummary();
 if(settingsPage)return `<div class="settings-page settings-subpage">${settingsPage==='account'?accountMarkup():settingsPage==='devices'?devicesMarkup():settingsPage==='calendars'?icalSettings():settingsPage==='ai'?aiChangesMarkup():settingsPage==='ai-notes'?aiNotesPage():notificationMarkup()}</div>`;
 const destination=(view:string,title:string,glyph:string,summary='')=>`<button type="button" class="settings-row" data-view="${view}">${icon(glyph,19)}<span>${esc(title)}${summary?`<small class="settings-summary">${esc(summary)}</small>`:''}</span>${view==='conflicts'?`<small class="settings-conflict-count ${state.conflicts.length?'has-conflicts':''}">${state.conflicts.length}</small>`:''}${icon('chevron-right',16)}</button>`;
 return `<div class="settings-page settings-home"><section class="settings-section"><div class="settings-group"><div class="settings-row settings-sync"><span>${t('settings.sync')}</span><div class="sync-line" role="status">${syncAbnormal()?syncStatusMarkup(true):`<span>${t('settings.noPending')}</span>`}</div><button id="refresh" class="icon-button" type="button" aria-label="${t('sidebar.refresh')}">${icon('refresh',16)}</button></div></div></section>
 <section class="settings-section" aria-labelledby="settings-data"><h2 id="settings-data">${t('settings.data')}</h2><div class="settings-group">${destination('completed',t('ui_main_172'),'check-circle')}${destination('deleted',t('ui_main_173'),'trash')}${destination('conflicts',t('ui_main_174'),'alert-triangle')}</div></section>
 <section class="settings-section" aria-labelledby="settings-general"><h2 id="settings-general">${t('settings.general')}</h2><div class="settings-group">${destination('settings/ai-notes',t('settings.ai-notes'),'sparkles',t('aiNotes.homeSummary'))}<div class="settings-row">${icon('globe',19)}<span>${t('settings.language')}<small class="settings-summary">${t('language.current')}</small></span><button id="language-switch" class="text-button" type="button">${t('language.switchAria')}</button></div><button type="button" class="settings-row" id="settings-help">${icon('command',19)}<span>${t('shortcuts.title')}</span>${icon('chevron-right',16)}</button><button type="button" class="settings-row" id="settings-guide">${icon('book-open',19)}<span>${t('settings.guide')}<small class="settings-summary">${t('settings.guideSummary')}</small></span>${icon('chevron-right',16)}</button></div></section>
 <section class="settings-section" aria-labelledby="settings-advanced"><h2 id="settings-advanced">${t('settings.advanced')}</h2><div class="settings-group">${destination('settings/account',t('settings.account'),'person',summary.account+(summary.notice?' · '+summary.notice:''))}${destination('settings/devices',t('settings.devices'),'globe',summary.devices)}${destination('settings/calendars',t('settings.calendars'),'calendar',icals?t('settings.calendarCount',{count:icals.filter(c=>c.enabled).length}):t(icalLoadError?'calendars.loadError':'auth.loading'))}${destination('settings/notifications',t('settings.notifications'),'bolt',notificationSettings?t(notificationSettings.configured?'calendars.configured':'notifications.unconfigured'):t(notificationError?'notifications.error':'auth.loading'))}</div></section>
 <section class="settings-section"><div class="settings-group"><button id="logout" class="settings-row settings-logout" type="button">${icon('log-out',19)}<span>${t('sidebar.logout')}</span></button></div></section>${aboutMarkup()}</div>`;
}

function openNewTask(){siblingAfter=null;searchQuery='';if(view==='settings'||(view==='timeline'&&!scopeSelection)||view==='deleted'||view==='conflicts')navigate('inbox');quickOpen=true;render();document.querySelector<HTMLInputElement>('#new-task')?.focus();}
function mobileMoreMarkup(){
 if(!mobileMore||!compactLayout())return '';
 const destination=(id:string)=>{const d=mobileDestination(id);return `<div class="mobile-destination-row"><button type="button" data-mobile-destination="${esc(id)}"><span class="mobile-perspective-tile" ${d.item?`style="--perspective-color:${perspectiveGlyphColor(d.item)}"`:''}>${d.glyph==='timeline'?timelineIcon(20):icon(d.glyph,20)}</span><span>${esc(d.name)}</span></button><button type="button" class="mobile-pin" data-mobile-pin="${esc(id)}" aria-label="${esc(t(mobilePin()===id?'mobile.unpin':'mobile.pin',{name:d.name}))}" aria-pressed="${mobilePin()===id}">${t(mobilePin()===id?'mobile.pinned':'mobile.pinShort')}</button></div>`;};
 return `<div class="mobile-sheet-scrim" data-close-mobile-more="1"><section class="mobile-sheet" role="dialog" aria-modal="true" aria-labelledby="mobile-more-title"><div class="mobile-sheet-handle" aria-hidden="true"></div><div class="section-heading"><h2 id="mobile-more-title">${t('mobile.more')}</h2><button type="button" id="close-mobile-more" class="icon-button" aria-label="${t('shortcuts.close')}">${icon('x',18)}</button></div><div class="mobile-sheet-options"><div class="mobile-history"><button type="button" data-undo-redo="undo" ${undoHistory.canUndo?'':'disabled'}>${icon('undo',18)}<span>${t('history.undo')}</span></button><button type="button" data-undo-redo="redo" ${undoHistory.canRedo?'':'disabled'}>${icon('redo',18)}<span>${t('history.redo')}</span></button></div>${mobilePin()!=='calendar'?destination('calendar'):''}${destination('tags')}${destination('flagged')}${destination('timeline')}${sortSiblings(live('perspective')).map(item=>destination('perspective:'+item.id)).join('')}<hr><button type="button" data-mobile-destination="settings">${settingsIcon()}<span>${t('settings.title')}</span></button></div></section></div>`;
}
function mobileCreate(inbox=false){
 mobileMore=false;menuOpen=false;searchQuery='';selectedTasks.clear();
 if(selected)navigate(view);
 const source=['timeline','completed','deleted','conflicts','settings'].includes(view)||view.startsWith('folder:')?'inbox':view;
 if(source==='inbox'&&view!=='inbox')navigate('inbox');siblingAfter=null;mobileDraft='';mobileCapture={source,inbox,menu:false};render();document.querySelector<HTMLInputElement>('#new-task')?.focus();
}
function captureName(){const source=mobileCapture?.source??view;if(source==='timeline'&&scopeSelection){const to=creationDefaults(source).location;if(to.kind==='project'&&state.entities.project[to.id!])return label(state.entities.project[to.id!]);if(to.kind==='task'&&state.entities.task[to.id!])return label(state.entities.task[to.id!]);}if(source.startsWith('project:')||source.startsWith('tag:')||source.startsWith('perspective:')){const [kind,id]=source.split(':');return label(state.entities[kind as Entity][id]);}if(isCalendarView(source)){const due=calendarViewNewDueAt(source,new Date());return t('mobile.calendarViewTarget',{date:due?.slice(5,10).replace('-','/')??localDay(new Date()).slice(5).replace('-','/')});}return source==='flagged'?t('ui_main_160'):t('ui_main_158');}
function mobileCaptureMarkup(){if(!mobileCapture||!compactLayout())return '';const fixed=mobileCapture.source==='inbox',name=mobileCapture.inbox?t('ui_main_158'):captureName();return `<section class="mobile-capture" aria-label="${t('mobile.new')}"><div class="capture-heading">${fixed?`<span class="capture-fixed">${esc(t('mobile.addTo',{name}))}</span>`:`<button id="capture-target" type="button" aria-expanded="${mobileCapture.menu}" aria-haspopup="menu" class="capture-target ${mobileCapture.inbox?'inbox-selected':''}">${mobileCapture.inbox?'✓ ':''}${esc(t('mobile.addTo',{name}))} ${icon('chevron-down',12)}</button>`}<button id="close-capture" type="button" class="icon-button" aria-label="${t('shortcuts.close')}">${icon('x',16)}</button></div>${!mobileCapture.inbox?scopeDestinationMarkup(mobileCapture.source):''}${mobileCapture.menu&&!fixed?`<div class="capture-menu" role="menu" aria-label="${t('mobile.destination')}"><small>${t('mobile.destination')}</small><button type="button" role="menuitemradio" aria-checked="${!mobileCapture.inbox}" data-capture-target="current"><span>${esc(t('mobile.currentPage',{name:captureName()}))}<small>${t('mobile.currentHint')}</small></span>${!mobileCapture.inbox?'✓':''}</button><button type="button" role="menuitemradio" aria-checked="${mobileCapture.inbox}" data-capture-target="inbox"><span>${t('ui_main_158')}<small>${t('mobile.inboxHint')}</small></span>${mobileCapture.inbox?'✓':''}</button></div>`:''}<form id="new-task-form"><input id="new-task" aria-label="${t('newTask.label')}" placeholder="${t('newTask.placeholder')}" autocomplete="off" required value="${esc(mobileDraft)}"><button type="submit" class="primary">${t('mobile.add')}</button></form></section>`;}
function firstProjectInFolder(folderId:string):Item|undefined {
 const seen=new Set<string>();
 const walk=(id:string):Item|undefined=>{
  if(seen.has(id))return;seen.add(id);
  const children=sortSiblings([...live('project').filter(p=>field(p,'folderId')===id&&!['completed','dropped'].includes(String(field(p,'status')))),...live('folder').filter(f=>field(f,'parentId')===id)]);
  for(const child of children){if(state.entities.project[child.id]===child)return child;const project=walk(child.id);if(project)return project;}
 };
 return walk(folderId);
}
function folderDestinationProjects(source:string):Item[]{
 // Leaving a folder view must drop its destination and draft too, or they follow into the inbox or a project.
 if(!source.startsWith('perspective:')&&!source.startsWith('folder:')){if(scopeDestinationKey){scopeDestinationKey='';scopeDestinationId='';scopeDestinationOpen=false;scopeNewTaskDraft='';}return [];}
 const scope=source.startsWith('folder:')?source:scopeSelection?`${scopeSelection.kind}:${scopeSelection.id}`:perspectiveScope(source);
 const folderId=scope?.startsWith('folder:')?scope.slice(7):null,key=folderId?`${source}:${folderId}`:'';
 const projects:Item[]=[],seen=new Set<string>();
 const walk=(id:string)=>{if(seen.has(id))return;seen.add(id);for(const child of sortSiblings([...live('project').filter(p=>field(p,'folderId')===id&&!['completed','dropped'].includes(String(field(p,'status')))),...live('folder').filter(f=>field(f,'parentId')===id)])){if(state.entities.project[child.id]===child)projects.push(child);else walk(child.id);}};
 if(folderId)walk(folderId);
 if(scopeDestinationKey!==key){scopeDestinationKey=key;scopeDestinationId=projects[0]?.id??'';scopeDestinationOpen=false;scopeNewTaskDraft='';}
 if(!projects.some(p=>p.id===scopeDestinationId))scopeDestinationId=projects[0]?.id??'';
 return projects;
}
function scopeDestinationMarkup(source:string):string{
 const projects=folderDestinationProjects(source);if(projects.length<2)return '';
 return `<div class="scope-new-destination"><button type="button" id="scope-destination" aria-haspopup="listbox" aria-expanded="${scopeDestinationOpen}" aria-controls="scope-destination-options"><span>${esc(t('mobile.addTo',{name:label(state.entities.project[scopeDestinationId])}))}</span> ${icon('chevron-down',14)}</button>${scopeDestinationOpen?`<div id="scope-destination-options" role="listbox" aria-label="${t('mobile.destination')}">${projects.map(project=>`<button type="button" role="option" id="scope-option-${esc(project.id)}" data-scope-destination="${esc(project.id)}" aria-selected="${project.id===scopeDestinationId}"><strong>${esc(label(project))}</strong><small title="${esc(projectChoices().find(choice=>choice.project.id===project.id)?.path??label(project))}">${esc(projectChoices().find(choice=>choice.project.id===project.id)?.path??label(project))}</small></button>`).join('')}</div>`:''}</div>`;
}
app.addEventListener('click',event=>{
 const button=(event.target as HTMLElement).closest<HTMLElement>('[data-batch-open],[data-batch-undo],[data-batch-confirm],[data-batch-cancel],[data-batch-link]');if(!button)return;
 const d=button.dataset;
 if(d.batchLink){openBatch=d.batchLink;confirmBatch=null;navigate('settings/ai');return;}
 if(d.batchOpen)openBatch=openBatch===d.batchOpen?null:d.batchOpen;
 else if(d.batchUndo){confirmBatch=d.batchUndo;openBatch=d.batchUndo;}
 else if(d.batchCancel)confirmBatch=null;
 else if(d.batchConfirm){runBatchUndo(d.batchConfirm);return;}
 render();
});
app.addEventListener('click',event=>{
 const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-conflict-keep],[data-conflict-other],[data-conflict-all]');if(!button)return;
 const ops=button.dataset.conflictAll?conflictKeepAllOps(state):conflictOps(state,Number(button.dataset.conflictKeep??button.dataset.conflictOther),button.dataset.conflictOther!==undefined?'other':'keep');
 if(ops.length){enqueue(ops,t('conflict.settled'));notify(t('conflict.settled'),()=>undoRedo('undo'));}
});
app.addEventListener('click',event=>{
 const button=(event.target as HTMLElement).closest<HTMLButtonElement>('#scope-destination,[data-scope-destination]');if(!button)return;
 if(button.dataset.scopeDestination){scopeDestinationId=button.dataset.scopeDestination;scopeDestinationOpen=false;}else scopeDestinationOpen=!scopeDestinationOpen;
 render();document.getElementById(scopeDestinationOpen?`scope-option-${scopeDestinationId}`:'scope-destination')?.focus({preventScroll:true});
});
window.addEventListener('keydown',event=>{
 if(paletteOpen&&event.key==='Tab'){
  const controls=[...app.querySelectorAll<HTMLElement>('.palette button,.palette input')],index=controls.indexOf(document.activeElement as HTMLElement);
  if(index<0||event.shiftKey&&index===0||!event.shiftKey&&index===controls.length-1){event.preventDefault();controls[event.shiftKey?controls.length-1:0]?.focus();}return;
 }
 const target=event.target as HTMLElement;if(!target.closest('.scope-new-destination'))return;
 if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();scopeDestinationOpen=false;render();document.getElementById('scope-destination')?.focus();return;}
 if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
 event.preventDefault();event.stopImmediatePropagation();scopeDestinationOpen=true;render();
 const options=[...app.querySelectorAll<HTMLButtonElement>('[data-scope-destination]')],index=options.findIndex(option=>option.id===target.id),next=event.key==='Home'?0:event.key==='End'?options.length-1:index<0?options.findIndex(option=>option.dataset.scopeDestination===scopeDestinationId):(index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
 options[next]?.focus({preventScroll:true});
},true);
document.addEventListener('pointerdown',event=>{if(scopeDestinationOpen&&!(event.target as HTMLElement).closest('.scope-new-destination')){scopeDestinationOpen=false;document.getElementById('scope-destination-options')?.remove();document.getElementById('scope-destination')?.setAttribute('aria-expanded','false');}});
function perspectiveCreation(source:string):{fields:Record<string,unknown>;tags:string[];location:TaskLocation}{const fields:Record<string,unknown>={},tags:string[]=[];let location:TaskLocation={kind:'inbox'};if(!source.startsWith('perspective:'))return {fields,tags,location};const item=state.entities.perspective[source.slice(12)];if(!item)return {fields,tags,location};const visit=(rules:Rules)=>{if(rules.match!=='all')return;for(const c of rules.conditions){if('match' in c){visit(c);continue;}if(c.type==='project'&&state.entities.project[c.id]&&!state.entities.project[c.id].deleted)location={kind:'project',id:c.id};else if(c.type==='folder'&&location.kind==='inbox'){const project=firstProjectInFolder(c.id);if(project)location={kind:'project',id:project.id};}else if(c.type==='tag'&&state.entities.tag[c.id]&&!state.entities.tag[c.id].deleted)tags.push(c.id);else if(c.type==='flagged')fields.flagged=c.value;else if(c.type==='status')fields.status=c.value;else if(c.type==='due')fields.dueAt=localDay(new Date())+'T17:00';else if(c.type==='planned')fields.plannedAt=localDay(new Date())+'T09:00';}};visit(perspectiveRules(item));return {fields,tags,location};}
function creationDefaults(source:string){
 const projects=folderDestinationProjects(source),defaults=perspectiveCreation(source);
 // A project, folder or tag picked in the perspective's sidebar narrows where new actions go.
 if(scopeSelection&&(source.startsWith('perspective:')||source==='timeline')){
  const {kind,id}=scopeSelection;
  if(kind==='project'&&state.entities.project[id]&&!state.entities.project[id].deleted)defaults.location=scopeSelection.task&&state.entities.task[scopeSelection.task]&&!state.entities.task[scopeSelection.task].deleted?{kind:'task',id:scopeSelection.task}:{kind:'project',id};
  else if(kind==='folder'){const project=firstProjectInFolder(id);if(project)defaults.location={kind:'project',id:project.id};}
  else if(kind==='tag'&&state.entities.tag[id]&&!state.entities.tag[id].deleted&&!defaults.tags.includes(id))defaults.tags.push(id);
 }
 if(projects.length&&scopeDestinationId)defaults.location={kind:'project',id:scopeDestinationId};
 if(source.startsWith('project:'))defaults.location={kind:'project',id:source.slice(8)};
 if(source.startsWith('tag:'))defaults.tags.push(source.slice(4));
 if(source==='flagged')defaults.fields.flagged=true;
 const dueAt=calendarViewNewDueAt(source,new Date());if(dueAt)defaults.fields.dueAt=dueAt;
 return defaults;
}
function creationHint(source:string){
 if(source===view&&focusRootTask())return t('mobile.addTo',{name:label(state.entities.task[focusRootTask()!])});
 const defaults=creationDefaults(source),project=defaults.location.kind==='project'?state.entities.project[defaults.location.id!]:undefined,parent=defaults.location.kind==='task'?state.entities.task[defaults.location.id!]:undefined;
 const parts=[project?label(project):parent?label(parent):t('ui_main_158')];
 if(defaults.fields.flagged)parts.push(t('ui_main_160'));
 parts.push(...defaults.tags.map(id=>'#'+(state.entities.tag[id]?label(state.entities.tag[id]):id)));
 if(defaults.fields.dueAt)parts.push(String(defaults.fields.dueAt).slice(0,10));
 return t('mobile.addTo',{name:parts.join(' · ')});
}
function updateMobileKeyboard(){const viewport=window.visualViewport;document.documentElement.style.setProperty('--capture-keyboard',`${viewport?Math.max(0,innerHeight-viewport.height-viewport.offsetTop):0}px`);const target=document.activeElement as HTMLElement|null;document.body.classList.toggle('mobile-input-active',Boolean(target?.matches('input:not([type="checkbox"]):not([type="radio"]),textarea,select,[contenteditable="true"]')));}
window.visualViewport?.addEventListener('resize',updateMobileKeyboard);window.visualViewport?.addEventListener('scroll',updateMobileKeyboard);
app.addEventListener('focusin',()=>{if(!rerendering)updateMobileKeyboard();});
app.addEventListener('focusout',()=>{if(!rerendering)queueMicrotask(updateMobileKeyboard);});

const invalidDates=new Map<string,{text:string;base:string}>();
let siblingAfter:string|null=null;
let creating:Entity|null=null,entityInfoOpen=false,logoutDialog=false,returnFocus:HTMLElement|null=null;
let toast:{message:string;undo?:()=>void;error?:boolean}|null=null,toastTimer:number|null=null,justCompleted=new Set<string>();
// Retention belongs to this view session; cleanup never changes the transaction log.
const completionBefore=new Map<string,Item>();
const clearingCompleted=new Set<string>();
let cleanupGeneration=0;
const reducedCompletionMotion=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finishedTask=(item:Item)=>['completed','dropped'].includes(taskStatus(item));
function cleanupEnabled(){if(searchQuery||['timeline','settings','completed','deleted','conflicts'].includes(view))return false;if(view.startsWith('perspective:')){const item=state.entities.perspective[view.slice(12)];return !!item&&perspectiveAvailability(perspectiveRules(item))!=='everything';}return !viewKind()||selectedViewOption()!=='everything';}
function resetCleanup(){cleanupGeneration++;justCompleted.clear();completionBefore.clear();clearingCompleted.clear();}
function cleanupQueryState(){const tasks={...state.entities.task};for(const [id,before] of completionBefore){const current=tasks[id];if(!justCompleted.has(id)||!current||current.deleted||!finishedTask(current))continue;tasks[id]={...current,fields:{...current.fields,status:before.fields.status,completedAt:before.fields.completedAt,droppedAt:before.fields.droppedAt}};}return {...state,entities:{...state.entities,task:tasks}};}
function cleanupIds(){return cleanupEnabled()?[...new Set(visibleTasks().filter(item=>justCompleted.has(item.id)&&finishedTask(item)&&!clearingCompleted.has(item.id)).map(item=>item.id))]:[];}
function cleanupButton(){const count=cleanupIds().length;return count?`<button type="button" id="cleanup-completed" class="cleanup-button">✓ ${t('cleanup.button',{count:`<span class="cleanup-count">${count}</span>`})}</button>`:'';}
function cleanCompleted(){const ids=cleanupIds();if(!ids.length)return;const generation=cleanupGeneration;for(const id of ids)clearingCompleted.add(id);render();window.setTimeout(()=>{if(generation!==cleanupGeneration)return;for(const id of ids){clearingCompleted.delete(id);justCompleted.delete(id);}notify(t('cleanup.cleared',{count:ids.length}),()=>{if(generation!==cleanupGeneration)return;for(const id of ids){const item=state.entities.task[id];if(item&&!item.deleted&&finishedTask(item))justCompleted.add(id);}});},reducedCompletionMotion()?0:350);}
type ViewKind='inbox'|'project'|'tag'|'flagged'|'folder'|'timeline';
const viewKinds:ViewKind[]=['inbox','project','tag','flagged','folder','timeline'];
const viewOptionKey='gtd-view-options';
// The timeline starts on everything (done and dropped drawn too, as before); it has no first-available.
const viewOptions:Record<ViewKind,ViewOption>={inbox:'remaining',project:'remaining',tag:'remaining',flagged:'remaining',folder:'remaining',timeline:'everything'};
try{const saved=JSON.parse(read(viewOptionKey));for(const kind of viewKinds){const option=saved?.[kind];if(['firstAvailable','available','remaining','everything'].includes(option)&&!((kind==='inbox'||kind==='timeline')&&option==='firstAvailable'))viewOptions[kind]=option;}}catch{/* malformed or unavailable storage */}
let viewOptionsOpen=false,sidebarMoreOpen=false,availabilityResult:AvailabilityResult|null=null;
// Focus: one project (or one action inside it) with only its own levels showing; other projects and the
// sidebar's entries step aside until the user leaves. Kept on this device only.
type FocusTarget={kind:'folder'|'project';id:string;task:string|null};
let focusOn:FocusTarget|null=(()=>{try{const v=JSON.parse(read('gtd-focus')||'null') as (Partial<FocusTarget>&{project?:string})|null;if(!v)return null;const task=typeof v.task==='string'?v.task:null;if((v.kind==='folder'||v.kind==='project')&&typeof v.id==='string')return {kind:v.kind,id:v.id,task:v.kind==='project'?task:null};return typeof v.project==='string'?{kind:'project' as const,id:v.project,task}:null;}catch{return null;}})(),focusSub:string|null=null;
function setFocus(next:FocusTarget|null){focusOn=next;focusSub=null;save('gtd-focus',next?JSON.stringify(next):'');}
// A focused folder keeps its subfolders and projects in reach; anything else ends focus. Before the data
// arrives the folder is unknown, so the focus waits instead of ending.
// Focus keeps its scope across the view switch under the banner: the list, the timeline scoped to it, and the
// calendar and places views filtered to it (docs/design.md). Anything else ends focus.
// A focused parent action (or the level picked in the focus sidebar) narrows the scope to that action and what is under it.
const focusScope=():PerspectiveSelection|null=>{if(!focusOn)return null;const task=focusOn.kind==='project'?focusSub??focusOn.task:null;return {kind:focusOn.kind,id:focusOn.id,...(task&&state.entities.task[task]&&!state.entities.task[task].deleted?{task}:{})};};
function focusViewKind():'list'|'timeline'|'calendar'|'places'{return view==='timeline'?'timeline':isCalendarView(view)?'calendar':view==='places'?'places':'list';}
function inFocusScope(items:Item[]):Item[]{const scope=focusScope();return scope?filterPerspectiveScope(state,items,scope):items;}
function inFocus(next:string):boolean{
 if(!focusOn)return false;
 if(next==='timeline'){if(focusOn.kind==='folder'&&scopeSelection&&state.entities.folder[focusOn.id]&&(scopeSelection.kind==='folder'||scopeSelection.kind==='project'))return inFocus(`${scopeSelection.kind}:${scopeSelection.id}`);
  return scopeSelection?.kind===focusOn.kind&&scopeSelection.id===focusOn.id&&(scopeSelection.task??null)===(focusScope()!.task??null);}
 if(isCalendarView(next)||next==='places')return true;
 if(focusOn.kind==='project')return next===`project:${focusOn.id}`;
 if(!state.entities.folder[focusOn.id])return true;
 const inside=folderDescendants(state,focusOn.id),[kind,id]=next.split(':');
 if(kind==='folder')return inside.has(id);
 if(kind==='project')return projectInFolders(inside,id);
 return false;
}
// Leaving the focus (docs/design.md, 專注): another project in the same folder takes the focus over; the same project's
// timeline at another level moves the level; anything else keeps focus on and the sidebar says so (focusAway), with a way back.
function followFocus(){
 if(!focusOn||focusOn.kind!=='project')return;
 const sel=view==='timeline'?(scopeSelection?.kind==='project'?scopeSelection:null):view.startsWith('project:')?{kind:'project' as const,id:view.slice(8),task:undefined}:null;if(!sel)return;
 if(sel.id===focusOn.id){if(view==='timeline'){const task=sel.task??null;if(!focusOn.task||task===focusOn.task)focusSub=task===focusOn.task?null:task;}return;}
 const folderOf=(id:string)=>{const p=state.entities.project[id];return p&&!p.deleted?String(field(p,'folderId')??''):null;},here=folderOf(focusOn.id),there=folderOf(sel.id);
 // Projects outside any folder ('') count as one place too; null = the project is gone.
 if(here!==null&&there===here)setFocus({kind:'project',id:sel.id,task:null});
}
const focusAway=()=>!!focusOn&&!inFocus(view);
// Timeline draft lane while focused: only projects inside the focused folder; none for a focused project. Away from the
// focus the timeline shows something else, so the lane is not filtered.
const projectInFolders=(inside:ReadonlySet<string>,id:string)=>{const project=state.entities.project[id];return Boolean(project&&inside.has(String(field(project,'folderId')??'')));};
function focusOthersIn():((projectId:string)=>boolean)|undefined{/* A one-project scope hides the other-projects lane the same way a one-project focus does (busy numbers still count everything). */if(scopeSelection?.kind==='project')return ()=>false;if(!focusOn||focusAway())return undefined;if(focusOn.kind==='project')return ()=>false;const inside=folderDescendants(state,focusOn.id);return id=>projectInFolders(inside,id);}
// Clearing the timeline scope while focused goes back to the focus scope, not to everything.
const focusTimelineScope=():PerspectiveSelection|null=>view==='timeline'&&focusOn?focusScope():null;
// The timeline already on the focus scope has nothing to clear: its scope chip is a label without ✕.
const scopeIsFocus=()=>{const f=focusTimelineScope();return Boolean(f&&scopeSelection&&scopeSelection.kind===f.kind&&scopeSelection.id===f.id&&(scopeSelection.task??null)===(f.task??null));};
function focusRootTask():string|null{if(focusOn?.kind!=='project'||view!==`project:${focusOn.id}`)return null;const id=focusSub??focusOn.task;return id&&state.entities.task[id]&&!state.entities.task[id].deleted?id:null;}
function focusHere():FocusTarget|null{
 if(view.startsWith('project:'))return {kind:'project',id:view.slice(8),task:focusRootTask()};
 if(view.startsWith('folder:'))return {kind:'folder',id:view.slice(7),task:null};
 // A timeline scoped to a project or folder focuses on that scope and stays on the timeline (focus keeps it under the banner).
 if(timelineActive()&&(scopeSelection?.kind==='project'||scopeSelection?.kind==='folder'))return {kind:scopeSelection.kind,id:scopeSelection.id,task:null};
 return null;
}
function focusOpenTasks(){return live('task').filter(x=>['active','onHold'].includes(taskStatus(x)));}
function focusChildren(parent:{kind:string;id?:string},tasks:Item[]){return sortSiblings(tasks.filter(x=>sameLocation(taskLocation(x),parent)));}
function focusCount(parent:{kind:string;id?:string},tasks:Item[]):number{return focusChildren(parent,tasks).reduce((n,x)=>n+1+focusCount({kind:'task',id:x.id},tasks),0);}
function focusButton(){
 const here=focusHere();
 if(searchQuery||!here)return '';
 if(focusOn&&focusOn.kind===here.kind&&focusOn.id===here.id&&(focusOn.task??null)===(here.task??null))return '';
 return `<button id="focus-start" class="focus-button" type="button">${icon('target',14)}<span>${t('focus.start')}</span></button>`;
}
// Group headings in Views and folder pages offer the same Focus button as the page header, placed before ⓘ.
function focusGroupButton(kind:'project'|'folder',id:string){if(searchQuery||(focusOn?.kind===kind&&focusOn.id===id))return '';return `<button type="button" class="focus-button focus-group" data-focus-target="${kind}:${esc(id)}">${icon('target',14)}<span>${t('focus.start')}</span></button>`;}
type Crumb={name:string;target:string};
function folderTrail(folderId:string,seen:Set<string>):Crumb[]{const names:Crumb[]=[];let folder=folderId;while(folder&&!seen.has(folder)&&state.entities.folder[folder]){seen.add(folder);names.unshift({name:label(state.entities.folder[folder]),target:`folder:${folder}`});folder=String(field(state.entities.folder[folder],'parentId')??'');}return names;}
function focusSidebar(){
 const none={id:'',fields:{},deleted:false,tags:[]} as Item,crumb:Crumb[]=[],seen=new Set<string>();let tree='';
 if(focusOn!.kind==='folder'){
  const folder=state.entities.folder[focusOn!.id];
  if(folder){const parent=String(field(folder,'parentId')??'');crumb.push(...folderTrail(parent,seen));tree=`<section class="sidebar-section">${folderTree(parent||null,0,folder.id)}</section>`;}
 }else{
  const project=state.entities.project[focusOn!.id],tasks=focusOpenTasks();
  crumb.push(...folderTrail(project?String(field(project,'folderId')??''):'',seen));
  const top=focusOn!.task&&state.entities.task[focusOn!.task]?state.entities.task[focusOn!.task]:null;
  if(top&&project){crumb.push({name:label(project),target:`project:${project.id}`});const chain:Crumb[]=[];let loc=taskLocation(top);while(loc?.kind==='task'&&loc.id&&!seen.has(loc.id)){const id:string=loc.id;seen.add(id);chain.unshift({name:label(state.entities.task[id]??none),target:`task:${project.id}:${id}`});loc=taskLocation(state.entities.task[id]??none);}crumb.push(...chain);}
  const root=focusRootTask(),rootLoc:{kind:string;id?:string}=top?{kind:'task',id:top.id}:{kind:'project',id:focusOn!.id};
  const row=(id:string,name:string,count:number,indent:number)=>{const current=(root??'')===id;return `<button type="button" class="nav-item focus-row ${current?'active':''}" data-focus-sub="${esc(id)}" style="--indent:${indent}" ${current?'aria-current="page"':''}>${icon(id?'list':projectIcon(project&&field(project,'kind')),18)}<span>${esc(name)}</span><small>${count||''}</small></button>`;};
  const groups=(parent:{kind:string;id?:string},indent:number):string=>focusChildren(parent,tasks).filter(x=>focusChildren({kind:'task',id:x.id},tasks).length).map(x=>row(x.id,label(x),focusCount({kind:'task',id:x.id},tasks),indent)+groups({kind:'task',id:x.id},indent+1)).join('');
  tree=row(top?top.id:'',top?label(top):project?label(project):'',focusCount(rootLoc,tasks),0)+groups(rootLoc,1);
 }
 const sync=syncStatusMarkup();
 return `<aside class="sidebar focus-sidebar ${menuOpen?'open':''}"><div class="sidebar-library"><div class="focus-banner" role="status">${icon('target',16)}<span>${t('focus.active')}</span><button type="button" class="icon-button" id="focus-exit" aria-label="${t('focus.exit')}" title="${t('focus.exit')}">${icon('x',16)}</button></div>${focusAway()?`<div class="focus-away" role="status"><span>${t('focus.away')}</span><button type="button" id="focus-back">${t('focus.back')}</button></div>`:''}<div class="focus-views" role="group" aria-label="${t('focus.views')}">${(['list','timeline','calendar','places'] as const).map(kind=>`<button type="button" data-focus-view="${kind}" aria-pressed="${!focusAway()&&focusViewKind()===kind}">${t(`focus.view.${kind}`)}</button>`).join('')}</div>${crumb.length?`<div class="focus-crumb" role="navigation" aria-label="${t('breadcrumb.label')}">${crumb.map(c=>`<button type="button" data-focus-crumb="${esc(c.target)}">${esc(c.name)}</button>`).join('<span aria-hidden="true"> › </span>')}</div>`:''}<nav class="side-tree" aria-label="${t('focus.active')}">${tree}</nav><div class="sidebar-bottom">${sync?`<div class="sync-line">${sync}</div>`:''}<div class="foot-row"><button id="close-menu" class="icon-button mobile-only" type="button" aria-label="${t('sidebar.close')}">${icon('x',16)}</button></div></div></div></aside>`;
}
const viewKind=():ViewKind|null=>view==='timeline'?'timeline':view==='inbox'?'inbox':view==='flagged'?'flagged':view.startsWith('project:')?'project':view.startsWith('tag:')?'tag':view.startsWith('folder:')?'folder':null;
const selectedViewOption=()=>viewOptions[viewKind()??'inbox'];
const collapsed=new Set<string>(JSON.parse(read('gtd-collapsed-folders')||'[]') as string[]);
const collapsedGroups=new Set<string>(JSON.parse(read('gtd-collapsed-groups')||'[]') as string[]);
const collapsedTasks=new Set<string>(JSON.parse(read('gtd-collapsed-tasks')||'[]') as string[]);
const selectedTasks=new Set<string>();
const taskDepth=new Map<string,number>();
let dragCleanup:(()=>void)|null=null,moveMenu=false,moveProjectId:string|null=null;
let lastTaskClick:{id:string;at:number}|null=null;
let sidebarActions:string|null=null,deleteDialog:{entity:Entity;id:string;ops:Op[]}|null=null;
type LibraryMode='projects'|'tags';
let libraryMode:LibraryMode=read('gtd-sidebar-library')==='tags'?'tags':'projects',libraryBrowsing=false;
// A perspective scoped to one folder, project or tag points the sidebar at that item.
function perspectiveScope(next:string):string|null{if(!next.startsWith('perspective:'))return null;const item=state?.entities.perspective[next.slice(12)];const rules=item&&!item.deleted?field(item,'rules') as {conditions?:{type?:string;id?:string}[]}|undefined:undefined;const scope=rules?.conditions?.find(c=>['folder','project','tag'].includes(String(c?.type))&&typeof c.id==='string');return scope?`${scope.type}:${scope.id}`:null;}
function revealScope(next:string){const scope=perspectiveScope(next);if(!scope)return;const [kind,id]=scope.split(':');let folder=kind==='folder'?String(field(state.entities.folder[id]??{id,fields:{},deleted:false,tags:[]},'parentId')??''):kind==='project'?String(field(state.entities.project[id]??{id,fields:{},deleted:false,tags:[]},'folderId')??''):'';const seen=new Set<string>();let changed=false;while(folder&&!seen.has(folder)){seen.add(folder);if(collapsed.delete(folder))changed=true;folder=String(field(state.entities.folder[folder]??{id:folder,fields:{},deleted:false,tags:[]},'parentId')??'');}if(changed)save('gtd-collapsed-folders',JSON.stringify([...collapsed]));}
function libraryFor(next:string):LibraryMode|null{if(next==='timeline')return 'projects';const scoped=perspectiveScope(next)??next;return scoped.startsWith('tag:')?'tags':scoped.startsWith('project:')||scoped.startsWith('folder:')?'projects':null;}
libraryMode=libraryFor(view)??libraryMode;
let sidebarHidden=read('gtd-sidebar-hidden')==='true',inspectorHidden=read('gtd-inspector-hidden')==='true'&&!initial.selected;
let sidebarWidth=boundedWidth(read('gtd-sidebar-width'),252,200,360),inspectorWidth=boundedWidth(read('gtd-inspector-width'),360,280,480);
const compactLayout=()=>window.matchMedia('(max-width:1023px)').matches;
const setSidebarHidden=(hidden:boolean)=>{sidebarHidden=hidden;save('gtd-sidebar-hidden',String(hidden));render();};
const setInspectorHidden=(hidden:boolean)=>{inspectorHidden=hidden;save('gtd-inspector-hidden',String(hidden));render();};
const splitter=(side:'sidebar'|'inspector',width:number)=>`<div class="layout-splitter ${side}-splitter" data-splitter="${side}" role="separator" tabindex="0" aria-orientation="vertical" aria-label="${t(`layout.resize.${side}`)}" aria-valuemin="${side==='sidebar'?200:280}" aria-valuemax="${side==='sidebar'?360:480}" aria-valuenow="${width}"></div>`;
function updateClock(response:Response){const stamp=response.headers.get('Date');if(stamp){const parsed=Date.parse(stamp);if(Number.isFinite(parsed))offsetMs=parsed-Date.now();}}
function persistPending(){save(pendingKey,JSON.stringify(pending));}
function rebuild(){state=visibleState(confirmed,pending,deviceId);resolveTaskDeepLink();render();}
function movedDeviceName(id:string){const n=movedDeviceNumber(state,id);return n===null?null:t('inspector.movedDevice').replace('{n}',n?` ${n}`:'');}
function identity(version?:Version){if(!version)return t('ui_main_007');const tx=state.transactions[version.txId];return tx?devices.get(tx.deviceId)?.name??movedDeviceName(tx.deviceId)??(tx.deviceId===deviceId?t('ui_main_008'):t('ui_main_009')):t('ui_main_010');}
function latest(item:Item){const versions=[...Object.values(item.fields)];for(const [key,record] of Object.entries(state.tagVersions)){if(!key.startsWith(`${item.id}\u0000`))continue;if(record.add)versions.push(record.add);if(record.remove)versions.push(record.remove);}return versions.sort((a,b)=>b.seq-a.seq)[0];}
// Where a row's action lives: its project (a subtask's through its parents, not just "subtask": the row already shows the
// parent's name next to it) or the inbox. `view` is where a click on that name goes.
function taskHome(item:Item):{name:string;view:string}{const root=taskContainerChain(state,item.id,new Map()).root,project=root?.kind==='project'?state.entities.project[root.id??'']:undefined;
 return project&&!project.deleted?{name:label(project),view:`project:${project.id}`}:root?.kind==='inbox'?{name:t('ui_main_012'),view:'inbox'}:{name:project?label(project):'',view:''};}
function items(entity:Entity){return Object.values(state.entities[entity]);}
function live(entity:Entity){return items(entity).filter(x=>!x.deleted);}
function activeTasks(){return items('task').filter(x=>!x.deleted&&['active','onHold'].includes(taskStatus(x)));}
function taskLocation(item:Item){return field(item,'location') as {kind:string;id?:string}|undefined;}
function sameLocation(a:{kind:string;id?:string}|undefined,b:{kind:string;id?:string}){return a?.kind===b.kind&&a?.id===b.id;}
function taskTree(root:{kind:string;id?:string},option:ViewOption,result:AvailabilityResult){
 const rows=taskOutline(state,root as import('../core/types').Location,option,result,collapsedTasks,justCompleted);
 for(const row of rows)taskDepth.set(row.item.id,row.depth);
 return rows.map(row=>row.item);
}
type FolderTaskGroup={project:Item;path:string[];tasks:Item[]};
let folderTaskGroups:FolderTaskGroup[]=[];
function folderGroups(folderId:string,option:ViewOption,result:AvailabilityResult):FolderTaskGroup[]{
 const descendants=folderDescendants(state,folderId),seen=new Set<string>(),groups:FolderTaskGroup[]=[];
 const visit=(id:string,path:string[])=>{
  if(!descendants.has(id)||seen.has(id))return;seen.add(id);
  const projects=live('project').filter(p=>field(p,'folderId')===id&&['active','onHold'].includes(String(field(p,'status')??'active'))),folders=live('folder').filter(f=>field(f,'parentId')===id);
  for(const item of sortSiblings([...projects,...folders])){
   if(state.entities.project[item.id]===item)groups.push({project:item,path,tasks:taskTree({kind:'project',id:item.id},option,result)});
   else visit(item.id,[...path,label(item)]);
  }
 };
 visit(folderId,[]);return groups;
}
function folderBody(){
 return projectSections(folderTaskGroups,g=>g.project.id,({project,path,tasks},depth)=>`<section class="folder-task-group" data-folder-group="${esc(project.id)}" style="--project-depth:${depth};--outline-base:${depth+1}"><h2>${groupFold(`project:${project.id}`,label(project))}<span class="kind-mark">${icon(projectIcon(field(project,'kind')),14)}</span>${focusGroupButton('project',project.id)}<button type="button" class="icon-button info-button" data-sidebar-info="project:${esc(project.id)}" aria-label="${t('ui_main_061')}">ⓘ</button>${field(project,'status')==='onHold'?`<span class="entity-status">${t('task.onHold')}</span>`:''}</h2>${collapsedGroups.has(`project:${project.id}`)?'':(tasks.length?tasks.map(item=>row(item)).join(''):`<p class="folder-empty">${t('folder.noTasks')}</p>`)}</section>`)||empty();
}
// New top-level tasks go above every ranked sibling; unranked legacy siblings already sort after ranked ones.
function firstRank(destination:{kind:string;id?:string}){const ranks=live('task').filter(x=>sameLocation(taskLocation(x),destination)).map(x=>field(x,'rank')).filter((r):r is string=>typeof r==='string').sort();return rankBetween(null,ranks[0]??null);}
function lastRank(entity:Entity,destination:unknown){const key=entity==='task'?'location':entity==='project'?'folderId':'parentId';const group=sortSiblings(live(entity).filter(x=>(entity==='task'?sameLocation(taskLocation(x),destination as {kind:string;id?:string}):(field(x,key)??null)===destination)));if(group.some(x=>typeof field(x,'rank')!=='string'))return undefined;return rankBetween((field(group.at(-1)??{id:'',fields:{},deleted:false,tags:[]},'rank') as string|undefined)??null,null);}
function commitMove(source:{entity:Entity;ids:string[]},target:{entity:Entity|'inbox';id:string;edge:'top'|'bottom'|'center'}){if(source.entity==='task'&&target.entity==='folder'){if(source.ids.length===1)openConvert(source.ids[0],target.id);return;} // An action dropped on a folder becomes a project there (asks first).
 const ops=moveOps(state,source,target);if(!ops?.length)return;const undo=undoOps(state,ops);const names=source.ids.map(id=>label(state.entities[source.entity][id]));const destination=target.entity==='inbox'?t('ui_main_013'):label(state.entities[target.entity][target.id]);enqueue(ops,`${t('ui_main_014')}${names[0]}${t('ui_main_015')}`);selectedTasks.clear();if(target.entity==='tag'){notify(names.length===1?t('drag.tagged',{name:names[0],tag:destination}):t('drag.taggedMany',{n:names.length,tag:destination}),()=>enqueue(undo,t('ui_main_020')));return;}notify(`${t('ui_main_016')}${names.length===1?names[0]:`${names.length}${t('ui_main_017')}`}${t('ui_main_018')}${destination}${t('ui_main_019')}`,()=>enqueue(undo,t('ui_main_020')));}
function moveDestinations(){
 const groups=new Map<string,Item[]>();for(const project of sortSiblings(live('project'))){const folder=String(field(project,'folderId')??'');groups.set(folder,[...(groups.get(folder)??[]),project]);}
 return `${t('ui_main_192')}`+[...groups].map(([folder,projects])=>`${folder?`<h3 class="move-group">${esc(label(state.entities.folder[folder]??{id:folder,fields:{},deleted:false,tags:[]}))}</h3>`:''}${projects.map(project=>`<button data-move-project="${esc(project.id)}" aria-label="${esc(label(project))}">${icon(projectIcon(field(project,'kind')),16)}<span>${esc(label(project))}</span><small>${esc(kindMarkup(project,'project').replace(/<[^>]*>/g,''))}</small></button>`).join('')}`).join('');
}
function moveSelected(target:{kind:'inbox'|'project';id?:string}){const ids=selectedTasks.size?[...selectedTasks]:selected?[selected]:[];if(!ids.length)return;commitMove({entity:'task',ids},{entity:target.kind==='inbox'?'inbox':'project',id:target.id??'inbox',edge:'center'});moveMenu=false;}
function shiftTask(direction:-1|1,id:string|null=selectedTasks.values().next().value??selected){if(!id)return;const item=state.entities.task[id],loc=taskLocation(item);if(!loc)return;const siblings=sortSiblings(activeTasks().filter(x=>sameLocation(taskLocation(x),loc)));const index=siblings.findIndex(x=>x.id===id),neighbor=siblings[index+direction];if(!neighbor)return;commitMove({entity:'task',ids:[id]},{entity:'task',id:neighbor.id,edge:direction<0?'top':'bottom'});}
function indentTask(outdent:boolean,id:string|null=selectedTasks.values().next().value??selected){if(!id)return;const target=indentTarget(state,id,outdent);if(target)commitMove({entity:'task',ids:[id]},target);}
function taskIndentAvailability(id:string|null){return id&&state.entities.task[id]&&!state.entities.task[id].deleted?indentAvailability(state,id):null;}
function indentButtons(id:string|null,place:'toolbar'|'inspector'){
 const available=taskIndentAvailability(id);
 return `<div class="indent-buttons ${place}-indent">${(['outdent','indent'] as const).map(action=>`<button type="button" id="${place}-${action}" class="icon-button" data-indent="${action}" ${id?`data-indent-id="${esc(id)}"`:''} ${available?.[action]?'':'disabled'} aria-label="${t(`swipe.${action}Button`)}" title="${t(`swipe.${action}Button`)}">${icon(action,18)}</button>`).join('')}</div>`;
}
// Timeline rows after the show menu (可行／剩餘／全部, core timelineShowRows).
function shownTimelineRows(){const rows=timelineRows(state,floatingNow(),scopeSelection,true),option=viewOptions.timeline;if(option==='everything')return rows;return timelineShowRows(state,rows,(availabilityResult??taskAvailability(state,{now:floatingNow()})).availability,option==='available'?'available':'remaining');}
function visibleTasks(){taskDepth.clear();if(view==='review'||view==='places')return [];if(view==='timeline')return shownTimelineRows().map(({item,depth})=>{taskDepth.set(item.id,depth);return item;});if(view.startsWith('perspective:'))return perspectiveRows();const all=items('task');if(view==='deleted')return deletedItems(state,'task',trashClock());if(view==='completed')return completedLog().recent.filter(e=>e.entity==='task').map(e=>e.item);if(isCalendarView(view))return cleanupCalendarView().map(x=>x.item);if(view==='conflicts')return all.filter(x=>state.conflicts.some(c=>c.entity==='task'&&c.id===x.id));const result=availabilityResult??taskAvailability(state,{now:floatingNow()});const option=selectedViewOption();if(view.startsWith('folder:')){folderTaskGroups=folderGroups(view.slice(7),option,result);return folderTaskGroups.filter(group=>!groupHidden(group.project.id)).flatMap(group=>group.tasks);}if(view==='inbox')return taskTree({kind:'inbox'},option,result);if(view.startsWith('project:')){const root=focusRootTask();return taskTree(root?{kind:'task',id:root}:{kind:'project',id:view.slice(8)},option,result);};const candidates=destinationCandidates(state,view);return [...filterViewTasks(candidates,result,option,false,()=>undefined),...candidates.filter(x=>justCompleted.has(x.id)&&option!=='everything'&&['active','onHold'].includes(taskStatus(x))===false)].filter((x,i,a)=>a.findIndex(y=>y.id===x.id)===i).sort((a,b)=>String(field(a,'dueAt')??'9999').localeCompare(String(field(b,'dueAt')??'9999'))||label(a).localeCompare(label(b),'zh-TW'));}
// The hash navigate() just wrote: its hashchange event would only redraw the same state a second time,
// about 10 ms later, replacing elements the user (or a test) may already be using.
// So navigate() must do every cleanup that handler does, clearDeviceSecrets() included.
let ownHash:string|null=null;
function navigate(next:string,id:string|null=null){clearComposition();if(next==='review'&&!review&&view!=='review'&&reviewDue().length){startReview();return;}settingsPage=next.startsWith('settings/')?next.slice(9) as SettingsPage:undefined;if(settingsPage)next='settings';if(next!=='settings')clearDeviceSecrets();if(siblingAfter){siblingAfter=null;quickOpen=false;}if(next!==view)quickOpen=false;mobileCapture=null;mobileDraft='';focusEdit=false;expandedDates.clear();mobileMore=false;(document.activeElement as HTMLElement|null)?.blur?.();picker=null;taskMenu=null;sidebarActions=null;viewOptionsOpen=false;sidebarMoreOpen=false;if(next!==view||id===null){libraryBrowsing=false;libraryMode=libraryFor(next)??libraryMode;revealScope(next);}save('gtd-sidebar-library',libraryMode);if(next!==view){resetCleanup();scopeSelection=null;overdueOnly=false;}view=next;selected=id;if(id){inspectorHidden=false;save('gtd-inspector-hidden','false');}entityInfoOpen=false;menuOpen=false;const beforeHash=location.hash;location.hash=view==='settings'&&settingsPage?`#/settings/${settingsPage}`:hashFor(view,selected,scopeSelection);if(location.hash!==beforeHash)ownHash=location.hash;render();}
// Reopening a repeating project whose next occurrence already exists leaves both active: say so, and let the user pick which to keep.
function setProjectStatus(id:string,next:string){const item=state.entities.project[id],reopening=!!item&&['completed','dropped'].includes(taskStatus(item))&&!['completed','dropped'].includes(next),later=reopening?laterOccurrence(state,id,'project'):undefined;enqueue(projectUpdateOps(state,id,'status',next,floatingNow()),`${t('ui_main_221')}${fieldLabel('status')}`);if(later)notify(t('completed.repeatTwice'));}
function notify(message:string,undo?:()=>void,error=false){toast={message,undo,error};if(toastTimer)clearTimeout(toastTimer);if(!error)toastTimer=window.setTimeout(()=>{toast=null;render();},5000);render();}
function tagSymbol(id:string,size=16){
 const kind=tagKind(state,id),glyph=tagGlyph(state,id);
 return `<span class="tag-symbol" data-tag-id="${esc(id)}" data-tag-kind="${kind}" data-tag-icon="${glyph}">${icon(glyph,size)}</span>`;
}
function tagKindEditor(tag:Item){
 const kind=tagKind(state,tag.id),explicit=TAG_KINDS.includes(field(tag,'kind') as typeof TAG_KINDS[number]),parent=state.entities.tag[String(field(tag,'parentId')??'')];
 const note=explicit?t('tagKind.custom'):parent?`${t('tagKind.inheritedPrefix')}${label(parent)}${t('tagKind.inheritedSuffix')}（${t(`tagKind.${tagKind(state,parent.id)}`)}）`:t('tagKind.default');
 return `<div class="tag-kind-editor"><div class="tag-kind-choice" role="group" aria-label="${t('tagKind.title')}"><label for="tag-kind-select">${t('tagKind.title')}</label><div>${tagSymbol(tag.id,16)}<select id="tag-kind-select" data-tag-kind-select="${esc(tag.id)}" aria-label="${t('tagKind.title')}">${!explicit?`<option value="" selected>${parent?`${t(`tagKind.${kind}`)} · ${t('tagKind.inherit')}`:t('tagKind.default')}</option>`:''}${TAG_KINDS.map(value=>`<option value="${value}" ${explicit&&kind===value?'selected':''}>${t(`tagKind.${value}`)}</option>`).join('')}</select></div></div><p class="tag-kind-note">${esc(note)}</p>${explicit&&parent?`<button type="button" class="text-button" data-tag-inherit="${esc(tag.id)}">${t('tagKind.inherit')}</button>`:''}</div>`;
}
function nav(id:string,name:string,glyph:string,count?:number,indent=0){const [kind,itemId]=id.split(':') as [Entity,string];const item=['project','folder','tag'].includes(kind)?state.entities[kind]?.[itemId]:null;const button=`<button class="nav-item nav-kind-${kind} ${view===id?'active':''} ${scopedView()&&scopeSelection&&`${scopeSelection.kind}:${scopeSelection.id}`===id?'scope-mark':''}" data-view="${esc(id)}" style="--indent:${indent}" ${view===id||(id==='calendar'&&isCalendarView(view))?'aria-current="page"':''}> ${kind==='tag'?tagSymbol(itemId,18):icon(kind==='project'?projectIcon(item&&field(item,'kind')):glyph,18)}<span title="${esc(kind==='tag'&&item&&field(item,'note')?String(field(item,'note')).split(/\r?\n/)[0]:name)}">${esc(name)}</span>${count?`<small>${count}</small>`:''}</button>`;if(!item)return button;return `<div class="nav-line" data-nav-line="${esc(id)}">${button}<button class="nav-more" data-sidebar-more="${esc(id)}${t('ui_main_021')}${esc(name)}${t('ui_main_022')}${sidebarActions===id}">⋯</button>${sidebarActions===id?`<div class="sidebar-actions" role="menu"><button role="menuitem" data-sidebar-info="${esc(id)}">${t('sidebar.info')}</button><button role="menuitem" data-open-view="${esc(id)}">${t(`sidebar.open.${kind}`)}</button><button role="menuitem" data-copy-link="${esc(id)}">${copyLinkIcon(14)}${t('links.copy')}</button>${kind==='project'?`<button role="menuitem" data-sidebar-move="${esc(itemId)}${t('ui_main_023')}`:''}<button role="menuitem" data-delete-entity="${esc(id)}${t('ui_main_024')}${kind==='project'?t('ui_main_025'):kind==='folder'?t('ui_main_026'):t('ui_main_027')}…</button></div>`:''}</div>`;}

function folderTree(parent:string|null,depth=0,only?:string):string{
 if(depth>50)return '';
 const folders=live('folder').filter(f=>(field(f,'parentId')??null)===parent&&(!only||f.id===only));
 const projects=only?[]:live('project').filter(p=>(field(p,'folderId')??null)===parent&&!['completed','dropped'].includes(String(field(p,'status'))));
 return sortSiblings([...folders,...projects]).map(item=>{
  if(state.entities.project[item.id]===item)return nav(`project:${item.id}`,label(item),'list',undefined,depth);
  const f=item;
  return `<div class="folder-line" style="--indent:${depth}"><button class="folder-toggle" data-fold="${esc(f.id)}" aria-expanded="${!collapsed.has(f.id)}" aria-label="${collapsed.has(f.id)?t('ui_main_028'):t('ui_main_029')}${esc(label(f))}">${icon(collapsed.has(f.id)?'chevron-right':'chevron-down',16)}</button>${nav(`folder:${f.id}`,label(f),collapsed.has(f.id)?'folder':'folder-open',undefined,depth)}</div>${collapsed.has(f.id)?'':folderTree(f.id,depth+1)}`;
 }).join('');
}

function tagTree(parent:string|null,depth=0,only?:string):string{if(depth>10)return '';const visible=(id:string|null)=>sortSiblings(live('tag').filter(x=>(field(x,'parentId')??null)===id&&field(x,'status')!=='dropped'));return visible(parent).filter(g=>!only||g.id===only).map(g=>{const children=visible(g.id).length>0,folded=collapsed.has(g.id);return `<div class="folder-line tag-tree-row" style="--indent:${depth}">${children?`<button class="folder-toggle" data-fold="${esc(g.id)}" aria-expanded="${!folded}" aria-label="${folded?t('ui_main_028'):t('ui_main_029')}${esc(label(g))}">${icon(folded?'chevron-right':'chevron-down',16)}</button>`:'<span class="folder-toggle" aria-hidden="true"></span>'}${nav(`tag:${g.id}`,label(g),children?'tag-group':'tag',undefined,depth)}</div>${children&&!folded?tagTree(g.id,depth+1):''}`;}).join('');}
// Keep native drag sources and registered tree targets attached while switching libraries.
function switchDragLibrary(mode:LibraryMode){
 libraryMode=mode;libraryBrowsing=true;createMenu=false;creating=null;save('gtd-sidebar-library',mode);renderDeferred=true;
 app.querySelector('.tree-create-wrap .create-popover')?.remove();app.querySelector('#create-form')?.remove();
 const sections=app.querySelectorAll<HTMLElement>('.sidebar-section');sections.forEach((section,index)=>{section.hidden=(index===0?'projects':'tags')!==mode;});
 app.querySelectorAll<HTMLButtonElement>('[data-library]').forEach(button=>{const on=button.dataset.library===mode;button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on));});
 const plus=app.querySelector<HTMLButtonElement>('.library-create');if(plus){plus.removeAttribute('id');delete plus.dataset.create;if(mode==='projects')plus.id='create-menu';else plus.dataset.create='tag';const name=t(mode==='projects'?'header.createProject':'sidebar.createTag');plus.setAttribute('aria-label',name);plus.title=name;}
}
function shortcutHelp(){
 return `<div class="modal-scrim" data-close-modal="1"><section class="help" role="dialog" aria-modal="true" aria-label="${t('shortcuts.title')}" tabindex="-1"><div class="section-heading"><h2>${t('shortcuts.title')}</h2><button class="icon-button" data-close-modal="1" aria-label="${t('shortcuts.close')}">${icon('x',16)}</button></div><p>${t('shortcuts.hint')}</p>${(['navigation','editing','organizing','view'] as const).map(group=>`<h3>${t(`shortcuts.${group}`)}</h3><table><thead><tr><th>${t('shortcuts.function')}</th><th>${t('shortcuts.keys')}</th></tr></thead><tbody>${shortcutDefinitions.filter(row=>row.group===group).map(row=>`<tr data-shortcut="${row.action}"><td>${t(`shortcuts.action.${row.action}`)}</td><td>${row.bindings.map(binding=>`<kbd>${esc(binding.label)}</kbd>`).join(' / ')}</td></tr>`).join('')}</tbody></table>`).join('')}<h3>${t('swipe.title')}</h3><p>${t('swipe.help')}</p></section></div>`;
}
// Where the open task or view lives (Alex › LIFE › 採買清單); folders and projects are links.
// Projects in sidebar order with their folder path (Alex › LIFE › 採買清單); finished ones only when current.
function projectChoices(current?:string){return projectChoiceItems(state,current,label,t('task.onHold'));}
// Tags in sidebar order with their parent path (People › ACME › 王小明); dropped tags are left out.
function tagChoices(){return tagChoiceItems(state,label);}
function ancestorTrail():string{
 if((view==='settings'&&settingsPage)||view==='completed'||view==='deleted'||view==='conflicts')return `<button type="button" class="breadcrumb-link" data-view="settings">${t('settings.title')}</button>`;
 const none={id:'',fields:{},deleted:false,tags:[]} as Item,parts:{label:string;view?:string}[]=[];
 const folders=(id:unknown)=>{const chain:{label:string;view:string}[]=[],seen=new Set<string>();let cursor=typeof id==='string'?id:'';while(cursor&&!seen.has(cursor)&&state.entities.folder[cursor]){seen.add(cursor);chain.unshift({label:label(state.entities.folder[cursor]),view:`folder:${cursor}`});cursor=String(field(state.entities.folder[cursor],'parentId')??'');}return chain;};
 const task=!view.startsWith('folder:')&&selected?state.entities.task[selected]:undefined;
 if(task&&!task.deleted){
  const tasks:string[]=[],seen=new Set<string>();let loc=field(task,'location') as {kind?:string;id?:string}|undefined;
  while(loc?.kind==='task'&&loc.id&&!seen.has(loc.id)){seen.add(loc.id);tasks.unshift(label(state.entities.task[loc.id]??none));loc=field(state.entities.task[loc.id]??none,'location') as {kind?:string;id?:string}|undefined;}
  if(loc?.kind==='project'&&loc.id&&state.entities.project[loc.id]){const p=state.entities.project[loc.id];parts.push(...folders(field(p,'folderId')),{label:label(p),view:`project:${p.id}`});}
  else parts.push({label:t('ui_main_158'),view:'inbox'});
  parts.push(...tasks.map(l=>({label:l})));
 }else if(scopeSelection&&(view.startsWith('perspective:')||view==='timeline')){
  // Show where the sidebar pick sits under the perspective; links re-scope instead of leaving it.
  const {kind,id}=scopeSelection;
  if(kind==='project'&&state.entities.project[id]){const p=state.entities.project[id],task=scopeSelection.task?state.entities.task[scopeSelection.task]:undefined;parts.push(...folders(field(p,'folderId')),{label:label(p),view:`project:${id}`});if(task&&!task.deleted)parts.push({label:label(task)});}
  else if(kind==='folder')parts.push(...folders(id));
  else if(kind==='tag'){const chain:{label:string;view:string}[]=[],seen=new Set<string>();let cursor=id;while(cursor&&!seen.has(cursor)&&state.entities.tag[cursor]){seen.add(cursor);chain.unshift({label:label(state.entities.tag[cursor]),view:`tag:${cursor}`});cursor=String(field(state.entities.tag[cursor],'parentId')??'');}parts.push(...chain);}
  const root=perspectiveScope(view),cut=parts.findIndex(p=>p.view===root);
  if(cut>=0)parts.splice(0,cut+1);
  const last=parts[parts.length-1];if(last)delete last.view;
 }else if(view.startsWith('folder:'))parts.push(...folders(view.slice(7)));
 else if(view.startsWith('project:')&&state.entities.project[view.slice(8)]){const p=state.entities.project[view.slice(8)];parts.push(...folders(field(p,'folderId')),{label:label(p),view});}
 else if(view.startsWith('tag:')){const chain:{label:string;view:string}[]=[],seen=new Set<string>();let cursor=view.slice(4);while(cursor&&!seen.has(cursor)&&state.entities.tag[cursor]){seen.add(cursor);chain.unshift({label:label(state.entities.tag[cursor]),view:`tag:${cursor}`});cursor=String(field(state.entities.tag[cursor],'parentId')??'');}parts.push(...chain);}
 const trail=parts.filter(p=>p.view!==view);
 if(!trail.length)return '';
 return trail.map((p,i)=>`${i?'<span class="breadcrumb-sep" aria-hidden="true">›</span>':''}${p.view?`<button type="button" class="breadcrumb-link" data-view="${esc(p.view)}">${esc(p.label)}</button>`:`<span>${esc(p.label)}</span>`}`).join('');
}
function kindMarkup(target:Item|null|undefined,entity:string|null){
 if(searchQuery||entity!=='project'||!target)return '';
 const kind=String(field(target,'kind')??'parallel');
 const name=kind==='sequential'?t('ui_main_084'):kind==='singleActions'?t('ui_main_086'):t('ui_main_085');
 return `<span class="kind-mark">${icon(projectIcon(kind),14)}<span>${name}</span></span>`;
}
function headerStatus(target:Item|null|undefined,entity:string|null){
 if(searchQuery||!target||(entity!=='project'&&entity!=='tag'))return '';
 const value=String(field(target,'status')??'active');
 if(value==='active')return '';
 const names:Record<string,string>={onHold:t('ui_main_058'),completed:t('ui_main_059'),dropped:t('ui_main_060')};
 return `<span class="entity-status${value==='onHold'?' is-held':''}">${esc(names[value]??value)}</span>`;
}
function headerInfo(target:Item|null|undefined,entity:string|null){
 if(searchQuery||!target||!entity)return '';
 const name=entity==='perspective'?t('perspective.info'):entity==='project'?t('header.info.project'):entity==='folder'?t('header.info.folder'):entity==='tag'?t('header.info.tag'):'';
 if(!name)return '';
 return `<button id="entity-info" class="icon-button info-button" aria-pressed="${entityInfoOpen&&!inspectorHidden&&!selected}" type="button" aria-label="${name}" title="${name}">ⓘ</button>`;
}
function countMarkup(tasks:Item[],found:{active:Item[];deleted:Item[]},deletedCount:number){if(view==='review'||view==='places')return '';
 if(!searchQuery&&view.startsWith('perspective:')&&state.entities.perspective[view.slice(12)])return perspectiveCountMarkup();
 if(!searchQuery&&(view==='settings'||scopedView()))return '';
 if(isCalendarView(view)&&!searchQuery)return `<button id="calendar-view-show-all" type="button" class="text-button" data-view="calendar">${t('calendarView.showAll')}</button>`;
 if(!searchQuery&&focusRootTask())return `<span class="item-count">${itemCount(tasks.length)}</span>`;
 if(!searchQuery){const counts=scopeCounts(state,availabilityResult??taskAvailability(state,{now:floatingNow()}),view);if(counts)return `<span class="item-count" data-available="${counts.available}" data-remaining="${counts.remaining}">${t('count.availableRemaining',counts)}</span>${overdueChip(scopeOverdue(state,availabilityResult??taskAvailability(state,{now:floatingNow()}),view,floatingNow())??0,!view.startsWith('folder:'))}`;}
 const n=searchQuery?found.active.length+found.deleted.length:view==='deleted'?deletedCount:view==='completed'?completedLog().entries.length:tasks.length;
 return `<span class="item-count">${searchQuery?`“${esc(searchQuery)}” · `:''}${itemCount(n)}</span>`;
}
function viewChipMarkup(){
 if(searchQuery)return '';
 const kind=viewKind();if(!kind)return '';
 const name=t(`viewOptions.${selectedViewOption()}`);
 const options=(['firstAvailable','available','remaining','everything'] as ViewOption[]).filter(option=>option!=='firstAvailable'||(kind!=='inbox'&&kind!=='timeline')).map(option=>`<label><input type="radio" name="view-option" value="${option}" ${selectedViewOption()===option?'checked':''}><span>${t(`viewOptions.${option}`)}</span></label>`).join('');
 return `<div class="view-options-wrap"><button id="view-options-toggle" class="vopt" type="button" aria-label="${t('viewOptions.scope')}" aria-expanded="${viewOptionsOpen}">${icon('filter',14)}<span>${t('viewOptions.show',{name})}</span><i class="caret" aria-hidden="true">▾</i></button>${viewOptionsOpen?`<div class="view-options-panel" role="group" aria-label="${t('viewOptions.scope')}"><strong>${t('viewOptions.scope')}</strong>${options}${kind==='timeline'?'':`<button id="save-perspective" class="text-button" type="button">${t('perspective.save')}</button>`}</div>`:''}</div>`;
}
function pageHeader(title:string,tasks:Item[],found:{active:Item[];deleted:Item[]},deletedCount:number,target:Item|null|undefined,entity:string|null){
 const heading=searchQuery?t('ui_main_180'):esc(title);
 const subBits=[ancestorTrail(),kindMarkup(target,entity),countMarkup(tasks,found,deletedCount)].filter(Boolean);
 const sub=subBits.length?`<div class="sub-row" title="${esc(subBits.join(' ').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim())}">${subBits.join('')}</div>`:'';
 const actions=`<div class="header-actions"><button id="sidebar-toggle" class="icon-button layout-toggle" type="button" aria-label="${t(sidebarHidden?'layout.showSidebar':'layout.hideSidebar')}" aria-expanded="${!sidebarHidden}">${icon('menu',16)}</button><button id="open-menu" class="icon-button mobile-only" type="button" aria-label="${t('layout.openMenu')}">${icon('menu',16)}</button><button type="button" class="icon-button mobile-only" data-mobile-action="search" aria-label="${t('mobile.search')}">${icon('search',16)}</button>${t('ui_main_179')}${icon('command',16)}</button>${view==='settings'?'':`<button id="inspector-toggle" class="icon-button layout-toggle" type="button" aria-label="${t(inspectorHidden?'layout.showInspector':'layout.hideInspector')}" aria-expanded="${!inspectorHidden&&Boolean(selected||entityInfoOpen)}">${icon('list',16)}</button>`}</div>`;
 return `<header class="topbar ${reviewCurrent()?'reviewing':''}">${reviewBar()}<div class="heading-block"><nav class="breadcrumb list-heading" aria-label="${t('breadcrumb.label')}"><div class="title-row"><h1 aria-current="location">${entity==='tag'&&target?tagSymbol(target.id,20):''}${heading}</h1>${focusButton()}${headerInfo(target,entity)}${headerStatus(target,entity)}${cleanupButton()}${actions}</div>${sub}${viewChipMarkup()}</nav></div></header>`;
}
// Places (docs/places.md): the browser's location, read once per visit, never sent anywhere. Same core
// grouping as the iPhone; the web has no map and does not look up chain branches.
let placesHere:{lat:number;lng:number;accuracy:number;at:number}|null=null,placesState:'idle'|'locating'|'ok'|'denied'|'failed'='idle';
const hasPlaceTags=()=>Object.values(state.entities.tag).some(tag=>!tag.deleted&&tagKind(state,tag.id)==='place');
function placesRadius(){const value=Number(read('gtd-places-radius')||read('gtd-nearby-radius'));return (PLACES_RADII as readonly number[]).includes(value)?value:1000;}
function locatePlaces(){
 if(!navigator.geolocation){placesState='failed';render();return;}
 placesState='locating';render();
 navigator.geolocation.getCurrentPosition(p=>{placesHere={lat:p.coords.latitude,lng:p.coords.longitude,accuracy:Math.round(p.coords.accuracy),at:Date.now()};placesState='ok';render();},e=>{placesState=e.code===e.PERMISSION_DENIED?'denied':'failed';render();},{enableHighAccuracy:false,timeout:15000,maximumAge:60000});
}
// The Places badge counts without opening Places: once location is allowed, take a fix after loading and on return
// to the tab (at most once a minute). Never asks for permission; that stays on the Places screen.
function locatePlacesIfAllowed(){
 if(!token||!hasPlaceTags()||placesState==='locating'||(placesHere&&Date.now()-placesHere.at<60000)||!navigator.geolocation||!navigator.permissions)return;
 void navigator.permissions.query({name:'geolocation'}).then(p=>{if(p.state==='granted')locatePlaces();}).catch(()=>{});
}
const distanceLabel=(m:number)=>formatDistance(m,getLanguage()==='en'?'en':'zh-TW');
function placeEntryMarkup(p:PlaceEntry&{distance?:number|null}){
 const tag=state.entities.tag[p.id],address=String((field(tag,'place') as {address?:string}|null)?.address??'');
 const here=placesHere,links:string[]=[];
 if(p.kind==='chain'){links.push(`<span>${t('places.chainNoDistance')}</span>`);links.push(`<a class="places-map-link" href="https://www.google.com/maps/search/${encodeURIComponent(p.query)}${here?`/@${here.lat},${here.lng},15z`:''}" target="_blank" rel="noopener noreferrer">${esc(t('places.searchChain',{name:p.query}))}</a>`);}
 else if(p.point){if(address)links.push(`<span>${esc(address)}</span>`);links.push(`<a class="places-map-link" href="https://www.google.com/maps/search/?api=1&query=${p.point.lat},${p.point.lng}" target="_blank" rel="noopener noreferrer">${t('places.openMap')}</a>`);}
 else links.push(`<button type="button" class="text-button" data-places-set="${esc(p.id)}" id="places-set-${esc(p.id)}">${t('places.setLocation')}</button>`);
 const distance=typeof p.distance==='number'?`<span class="places-distance ${p.distance<=500?'near':''}">${esc(distanceLabel(p.distance))}</span>`:'';
 return `<section class="places-entry" data-places-entry="${esc(p.id)}"><div class="places-head"><h3>${tagSymbol(p.id,14)}${esc(p.name)}${p.kind==='chain'?`<span class="places-kind">${t('places.chain')}</span>`:''}</h3>${distance}</div><div class="places-meta">${links.join('')}</div>${p.tasks.map(task=>state.entities.task[task.id]?row(state.entities.task[task.id]):'').join('')}</section>`;
}
// In focus, a place lists only the focused scope's actions (and drops out when it has none left).
function focusPlaces<T extends {tasks:{id:string}[]}>(places:T[]):T[]{if(!focusOn)return places;const keep=new Set(inFocusScope(live('task')).map(x=>x.id));return places.map(p=>({...p,tasks:p.tasks.filter(x=>keep.has(x.id))})).filter(p=>p.tasks.length);}
function placesBody(){
 if(placesState==='idle')queueMicrotask(locatePlaces);
 const radius=placesRadius(),places=focusPlaces(placeEntries(state,floatingNow()));
 const chips=`<div class="places-controls"><div class="places-radius" role="radiogroup" aria-label="${t('places.radius')}">${PLACES_RADII.map(r=>`<button type="button" role="radio" aria-checked="${r===radius}" data-places-radius="${r}">${esc(distanceLabel(r))}</button>`).join('')}</div><button type="button" class="text-button" id="places-locate">${t('places.relocate')}</button><span class="places-status" id="places-status">${placesState==='locating'?t('places.locating'):placesState==='denied'?t('places.denied'):placesState==='failed'?t('places.failed'):placesHere?t('places.located',{m:placesHere.accuracy}):''}</span></div>`;
 if(!places.length)return chips+`<p class="muted places-empty">${t('places.empty')}</p>`;
 const singles=places.filter(p=>p.kind!=='chain'),chains=places.filter(p=>p.kind==='chain');
 if(!placesHere)return chips+[...singles,...chains].map(p=>placeEntryMarkup(p)).join('');
 // Places beyond the radius are left out (2026-11-05 使用者定案); widen the radius to see them.
 const layout=placeLayout(singles,placesHere,radius);
 if(!layout.inside.length&&!chains.length&&!layout.missing.length)return chips+`<p class="muted places-empty">${t('places.empty')}</p>`;
 const group=(title:string,rows:string)=>rows?`<h2 class="places-group">${esc(title)}</h2>${rows}`:'';
 return chips+layout.inside.map(placeEntryMarkup).join('')+chains.map(p=>placeEntryMarkup(p)).join('')
  +group(t('places.missing'),layout.missing.map(placeEntryMarkup).join(''));
}
function placesBadge(){if(!placesHere)return 0;const places=placeEntries(state,floatingNow());return placeLayout(places.filter(p=>p.kind!=='chain'),placesHere,placesRadius()).inside.length+places.filter(p=>p.kind==='chain').length;}
function sideItem(id:string,name:string,glyph:string,count=0){
 const current=id==='calendar'?isCalendarView(view):id==='review'?view==='review'||Boolean(reviewCurrent()):view===id;
 return `<button type="button" class="rail-item ${current?'active':''}" data-view="${id}" ${id==='inbox'?'data-tree-inbox="1"':''} ${current?'aria-current="page"':''} title="${esc(name)}" aria-label="${esc(name)}">${icon(glyph,16)}<span>${esc(name)}</span>${count?`<small>${count}</small>`:''}</button>`;
}
function conflictItem(){
 if(!state.conflicts.length)return '';
 const name=t('ui_main_174');
 return `<button type="button" class="rail-item conflict-link" data-view="conflicts" title="${esc(name)}" aria-label="${esc(name)}">${icon('alert-triangle',16)}<span>${name}</span><small>${state.conflicts.length}</small></button>`;
}
function foldButtons(scope:'sidebar'|'outline'){
 const expand=t('fold.expand'),collapse=t('fold.collapse');
 return `<div class="foldall ${scope==='outline'?'inlist':''}"><button type="button" class="foldbtn" data-fold-all="expand" data-fold-scope="${scope}" title="${expand}" data-tip="${expand}" aria-label="${expand}">${icon('chevrons-down',16)}</button><button type="button" class="foldbtn" data-fold-all="collapse" data-fold-scope="${scope}" title="${collapse}" data-tip="${collapse}" aria-label="${collapse}">${icon('chevrons-up',16)}</button></div>`;
}
function tasksAt(parent:{kind:string;id?:string}){return sortSiblings(items('task').filter(item=>!item.deleted&&sameLocation(taskLocation(item),parent)));}
function outlineParentIds():string[]{
 const parents:string[]=[],seen=new Set<string>();
 const walk=(parent:{kind:string;id?:string})=>{for(const item of tasksAt(parent)){if(seen.has(item.id))continue;seen.add(item.id);if(tasksAt({kind:'task',id:item.id}).length)parents.push(item.id);walk({kind:'task',id:item.id});}};
 if(view==='inbox')walk({kind:'inbox'});
 else if(view.startsWith('project:'))walk({kind:'project',id:view.slice(8)});
 else if(view.startsWith('folder:')){const result=availabilityResult??taskAvailability(state,{now:floatingNow()});for(const group of folderGroups(view.slice(7),selectedViewOption(),result))walk({kind:'project',id:group.project.id});}
 else if(view.startsWith('perspective:')){
  const item=state.entities.perspective[view.slice(12)];if(!item||item.deleted)return [];
  const display=(field(item,'display')??{}) as Display;
  const matched=new Set(perspectiveGroups(state,perspectiveMatchedTasks(),display,new Date(),new Set()).flatMap(group=>group.rows.map(row=>row.item.id)));
  for(const id of matched)if([...matched].some(other=>other!==id&&taskLocation(state.entities.task[other])?.kind==='task'&&taskLocation(state.entities.task[other])?.id===id))parents.push(id);
 }
 return parents;
}
function outlineGroupKeys():string[]{
 if(view.startsWith('folder:')){
  const result=availabilityResult??taskAvailability(state,{now:floatingNow()}),keys=new Set<string>();
  for(const group of folderGroups(view.slice(7),selectedViewOption(),result)){keys.add(`project:${group.project.id}`);for(const folder of projectFolderPath(state,group.project.id))keys.add(`folder:${folder.id}`);}
  return [...keys];
 }
 if(view.startsWith('perspective:')){
  const item=state.entities.perspective[view.slice(12)];if(!item||item.deleted)return [];
  const display=(field(item,'display')??{}) as Display;
  if((display.group??'project')!=='project')return [];
  return perspectiveGroups(state,perspectiveMatchedTasks(),display,new Date(),new Set()).filter(group=>group.key&&group.key!=='inbox'&&group.rows.length).map(group=>`project:${group.key}`);
 }
 return [];
}
function foldSidebar(collapse:boolean){
 if(collapse){for(const item of [...live('folder'),...live('tag')])collapsed.add(item.id);}else collapsed.clear();
 save('gtd-collapsed-folders',JSON.stringify([...collapsed]));
}
function foldOutline(collapse:boolean){
 for(const id of outlineParentIds())collapse?collapsedTasks.add(id):collapsedTasks.delete(id);
 for(const key of outlineGroupKeys())collapse?collapsedGroups.add(key):collapsedGroups.delete(key);
 save('gtd-collapsed-tasks',JSON.stringify([...collapsedTasks]));
 save('gtd-collapsed-groups',JSON.stringify([...collapsedGroups]));
}
function outlineFoldBar(){
 if(searchQuery||!(view==='inbox'||view.startsWith('project:')||view.startsWith('folder:')||view.startsWith('perspective:')))return '';
 if(!outlineParentIds().length&&!outlineGroupKeys().length)return '';
 return foldButtons('outline');
}

function sidebarMarkup(){
 if(focusOn)return focusSidebar();
 const scoped=libraryBrowsing?null:perspectiveScope(view),focusScope=scoped?{kind:scoped.split(':')[0],id:scoped.split(':')[1]}:null;
 const createForm=(entity:Entity)=>`<form id="create-form" class="inline-create"><input id="create-name" aria-label="${t(`sidebar.${entity}Name`)}" autocomplete="off" required><button type="submit" aria-label="${t('sidebar.create')}">${icon('check',16)}</button></form>`;
 const createControl=libraryMode==='projects'?`<button type="button" class="library-create icon-button" id="create-menu" title="${t('header.createProject')}" aria-label="${t('header.createProject')}">${icon('plus',14)}</button>`:`<button type="button" class="library-create icon-button" data-create="tag" title="${t('sidebar.createTag')}" aria-label="${t('sidebar.createTag')}">${icon('plus',14)}</button>`;
 const createSlot=libraryMode==='projects'?`${createMenu?t('ui_main_162'):''}${creating==='project'||creating==='folder'?createForm(creating):''}`:`${creating==='tag'?createForm('tag'):''}`;

 const moreCurrent=view==='timeline'||view==='completed'||view==='deleted';
 const moreMenu=sidebarMoreOpen?`<div class="more-menu" role="menu"><button type="button" role="menuitem" data-view="timeline" aria-label="${t('timeline.title')}">${t('timeline.title')}</button><button type="button" role="menuitem" id="new-perspective">${icon('plus',16)}<span>${t('perspective.new')}</span></button><button type="button" role="menuitem" id="sidebar-help">${t('sidebar.shortcuts')}</button><button type="button" role="menuitem" data-view="completed" aria-label="${esc(t('ui_main_172'))}">${t('ui_main_172')}</button><button type="button" role="menuitem" data-view="deleted" aria-label="${esc(t('ui_main_173'))}">${t('ui_main_173')}</button></div>`:'';
 const sync=syncStatusMarkup();
 return `<aside class="sidebar ${menuOpen?'open':''}"><div class="sidebar-library"><div class="side-top"><div class="perspective-rail side-nav" role="navigation" aria-label="${t('sidebar.perspectives')}">${sideItem('inbox',t('ui_main_158'),'inbox',inboxBadge())}${sideItem('calendar',t('ui_main_159'),'calendar',calendarViewBadge())}${sideItem('flagged',t('ui_main_160'),'flag',flaggedBadge())}${sideItem('review',t('review.title'),'calendar-check',reviewDue().length)}${hasPlaceTags()?sideItem('places',t('places.title'),'pin',placesBadge()):''}${conflictItem()}${perspectiveRail()}</div><div class="sidebar-search">${icon('search',14)}<input id="search" type="search" aria-label="${t('sidebar.search')}" placeholder="${t('sidebar.search')}" value="${esc(searchQuery)}" autocomplete="off"><kbd>/</kbd></div><div class="tree-header"><div class="library-seg" role="group" aria-label="${t('sidebar.tree')}"><button type="button" data-library="projects" class="${libraryMode==='projects'?'on':''}" aria-pressed="${libraryMode==='projects'}">${t('sidebar.projects')}</button><button type="button" data-library="tags" class="${libraryMode==='tags'?'on':''}" aria-pressed="${libraryMode==='tags'}">${t('sidebar.tags')}</button></div><div class="tree-tools">${foldButtons('sidebar')}${createControl}</div></div><div class="tree-create-wrap">${createSlot}</div></div><nav class="side-tree" aria-label="${t('sidebar.tree')}"><section class="sidebar-section" ${libraryMode==='projects'?'':'hidden'}>${focusScope&&focusScope.kind!=='tag'?(focusScope.kind==='folder'?folderTree((field(state.entities.folder[focusScope.id]??{id:'',fields:{},deleted:false,tags:[]},'parentId') as string|undefined)??null,0,focusScope.id):state.entities.project[focusScope.id]?nav(`project:${focusScope.id}`,label(state.entities.project[focusScope.id]),'project-dots'):''):`${folderTree(null)}`}</section><section class="sidebar-section" ${libraryMode==='tags'?'':'hidden'}>${focusScope?.kind==='tag'?tagTree((field(state.entities.tag[focusScope.id]??{id:'',fields:{},deleted:false,tags:[]},'parentId') as string|undefined)??null,0,focusScope.id):tagTree(null)}</section></nav><div class="sidebar-bottom">${sync?`<div class="sync-line">${sync}</div>`:''}<div class="foot-row"><button type="button" id="sidebar-more" aria-expanded="${sidebarMoreOpen}" ${moreCurrent?'aria-current="page"':''} aria-label="${t('sidebar.more')}">${icon('more-horizontal',16)}<span>${t('sidebar.more')}</span></button><button id="open-settings" class="icon-button" type="button" data-view="settings" aria-label="${t('settings.open')}" title="${t('settings.title')}" ${view==='settings'?'aria-current="page"':''}>${settingsIcon()}</button><button id="close-menu" class="icon-button mobile-only" type="button" aria-label="${t('sidebar.close')}">${icon('x',16)}</button></div>${moreMenu}</div></div></aside>`;
}
function newTaskForm(){if(mobileCapture&&compactLayout())return '';return `<form id="new-task-form" class="new-task expanded">${scopeDestinationMarkup(view)}<span class="new-plus" aria-hidden="true"></span><input id="new-task" class="quick-trigger" data-quick="1" aria-label="${t('newTask.label')}" value="${esc(scopeDestinationKey?scopeNewTaskDraft:'')}" placeholder="${esc(folderDestinationProjects(view).length>1?t('newTask.placeholder'):creationHint(view))}" autocomplete="off" required><button type="submit" class="sr-only">${t('newTask.label')}</button></form>`;}
function openSiblingTask(id:string){const item=state.entities.task[id];if(!item||item.deleted||!taskLocation(item)||view==='deleted')return;siblingAfter=id;quickOpen=true;render();document.querySelector<HTMLInputElement>('#new-task')?.focus();}
let inlineTitle:string|null=null;
function beginInlineTitle(id:string){
 if(compactLayout()||state.entities.task[id]?.deleted||!document.querySelector(`[data-row="${CSS.escape(id)}"]`))return;
 if(selected===null){selected=id;inspectorHidden=true;save('gtd-inspector-hidden','true');}
 inlineTitle=id;render();const input=document.getElementById(`inline-title-${id}`) as HTMLInputElement|null;input?.focus({preventScroll:true});input?.select();
}
function finishInlineTitle(input:HTMLInputElement,cancel=false,focus=false){
 const id=input.dataset.inlineTitle;if(!id||inlineTitle!==id)return;
 inlineTitle=null;
 const item=state.entities.task[id],value=input.value.trim();
 if(!cancel&&value&&item&&!item.deleted&&value!==field(item,'name'))setField('task',id,'name',value);
 render();if(focus)document.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"] .task-open`)?.focus({preventScroll:true});
}
app.addEventListener('keydown',event=>{
 const input=event.target as HTMLInputElement;if(!input.dataset.inlineTitle)return;
 // Consume the event even during composition so Enter never reaches list shortcuts.
 if(event.key==='Enter'||event.key==='Escape'){
  event.stopImmediatePropagation();if(composing||event.isComposing)return;
  event.preventDefault();finishInlineTitle(input,event.key==='Escape',true);
 }
},true);
app.addEventListener('focusout',event=>{const input=event.target as HTMLInputElement;if(!rerendering&&input.dataset.inlineTitle)finishInlineTitle(input);});
app.addEventListener('dragstart',event=>{if((event.target as HTMLElement).closest('.task-row.is-title-editing'))event.preventDefault();},true);
function row(item:Item,planned=false,perspective?:{depth:number;flat:boolean;preview:boolean;parentName?:string},carried?:string){
 const last=latest(item),ai=last&&devices.get(state.transactions[last.txId]?.deviceId)?.kind==='ai';
 const status=taskStatus(item),rawDue=field(item,'dueAt'),overdue=typeof rawDue==='string'&&rawDue<floatingNow()&&!['completed','dropped'].includes(status);
 const deleted=item.deleted,held=status==='onHold',dropped=status==='dropped',flagged=Boolean(field(item,'flagged'));
 const unavailable=availabilityResult?.availability.get(item.id)!=='available'&&availabilityResult?.availability.has(item.id);
 const treeRow=Boolean(perspective)||!searchQuery&&(view==='inbox'||view.startsWith('project:')||view.startsWith('folder:')||view.startsWith('perspective:'))&&taskDepth.has(item.id),isSelected=selected===item.id||selectedTasks.has(item.id);
 const location=taskLocation(item),parent=location?.kind==='task'?state.entities.task[location.id??'']:undefined;
 const showProject=searchQuery||!(view==='inbox'||view===`project:${location?.id}`||view.startsWith('folder:')||view.startsWith('perspective:')||treeRow&&location?.kind==='task');
 const repeat=field(item,'repeat') as Repeat|null;
 const summary=repeat?repeatSummary(repeat,getLanguage()):'';
 // The link sits beside the row buttons, not inside the row's open button, so clicking it opens the page instead of the task.
 const url=typeof field(item,'url')==='string'?String(field(item,'url')):'',urlLink=!url?'':isTimerUrl(url)?`<a class="task-url timer-link" href="${esc(timerStartUrl(state,item.id,url))}" title="Stepwise">${icon('play',12)}<span>${t('timer.start')}</span></a>`:`<a class="task-url" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(url)}" aria-label="${t('inspector.openUrl')} ${esc(urlLabel(url,false))}">${copyLinkIcon(12)}<span>${esc(urlLabel(url,false))}</span></a>`;
 const meta=[
  repeat?`<span class="repeat-meta" title="${esc(summary)}">${icon('repeat',12)}${esc(repeatSummary({...repeat,method:'fixed',catchUp:false,until:undefined,count:undefined,basedOn:undefined},getLanguage()))}</span>`:'',
  attachmentsOf(item).length?`<span class="attachment-meta" title="${t('attachments.title')}">${icon('paperclip',12)}${attachmentsOf(item).length}</span>`:'',
  showProject?(()=>{const home=taskHome(item);return `<span class="task-location"${home.view&&!deleted?` data-goto="${esc(home.view)}" title="${esc(t('row.goto',{name:home.name}))}"`:''}>${icon(location?.kind==='inbox'?'inbox':'list',12)}${esc(home.name)}</span>`;})():'',
  parent&&!treeRow&&!perspective?.flat?(()=>{const home=taskHome(item);return `<span class="task-location"${home.view&&!deleted&&!parent.deleted?` data-goto="${esc(home.view)}" data-goto-task="${esc(parent.id)}" title="${esc(t('row.goto',{name:label(parent)}))}"`:''}>${esc(label(parent))}</span>`;})():'',
  view==='completed'&&finishedTask(item)?(()=>{const at=completedFinishedAt.get(item.id)??'',when=finishTime(at,floatingNow().slice(0,10));const text=[dropped?t('ui_main_056'):'',when].filter(Boolean).join(' · ');return text?`<span class="date-chip later finish-chip">${esc(text)}</span>`:'';})():typeof rawDue==='string'&&rawDue?(()=>{const due=dueLabel(rawDue,floatingNow(),getLanguage()),tone=['completed','dropped'].includes(status)?'later':due.tone;return `<span class="date-chip ${tone}" title="${t('ui_main_107')} ${esc(date(rawDue))}">${icon('calendar',12)}<span>${esc(due.text)}</span></span>`;})():'',
  !['completed','dropped'].includes(status)&&undatedSpan(item)?`<span class="date-chip subtask-span" title="${esc(t('subtaskSpan.title'))}">${icon('calendar',12)}<span>${esc(spanText(undatedSpan(item)!))}</span></span>`:'',
  planned?`<span class="date-chip">${t('task.planned')}${carried?` · ${t('task.carriedFrom')} ${Number(carried.slice(5,7))}/${Number(carried.slice(8,10))}`:''}</span>`:'',
  held?`<span class="task-state">${t('task.onHold')}</span>`:'',
  item.tags.filter(id=>state.entities.tag[id]&&!state.entities.tag[id].deleted).map(id=>`<span class="chip" ${tagChipAttrs(id)}>${tagSymbol(id,12)}${esc(label(state.entities.tag[id]))}</span>`).join(''),
 ].filter(Boolean).join('');
 return `<div class="task-row ${isSelected?'selected':''} ${inlineTitle===item.id&&!compactLayout()?'is-title-editing':''} ${finishedTask(item)?'is-finished':''} ${clearingCompleted.has(item.id)?'cleanup-leaving':''} ${deleted?'is-deleted':''} ${held?'is-held':''} ${unavailable?'is-unavailable':''} ${dropped?'is-dropped':''} ${meta?'':'no-meta'}" data-row="${esc(item.id)}" style="--task-depth:${treeRow?perspective?.depth??taskDepth.get(item.id)??0:0}">
 ${items('task').some(x=>!x.deleted&&taskLocation(x)?.kind==='task'&&taskLocation(x)?.id===item.id)&&treeRow&&!perspective?.flat?`<button class="task-toggle" data-task-fold="${esc(item.id)}" aria-expanded="${!collapsedTasks.has(item.id)}" aria-label="${collapsedTasks.has(item.id)?t('ui_main_030'):t('ui_main_031')}${t('ui_main_032')}${icon(collapsedTasks.has(item.id)?'chevron-right':'chevron-down',14)}</button>`:'<span class="task-toggle-placeholder"></span>'}
 <button class="task-check ${finishedTask(item)?'done':''} ${overdue?'is-overdue':typeof rawDue==='string'&&rawDue&&!['completed','dropped'].includes(status)&&dueLabel(rawDue,floatingNow(),getLanguage()).tone==='soon'?'is-soon':''}" data-complete="${esc(item.id)}" aria-label="${finishedTask(item)?t('ui_main_033'):t('ui_main_034')} ${esc(label(item))}">${finishedTask(item)?icon(dropped&&view==='completed'?'x':'check',14):repeat?`<span class="repeat-dots" aria-hidden="true">${icon('more-horizontal',12)}</span>`:''}</button>
 ${inlineTitle===item.id&&!compactLayout()&&!deleted?`<div class="task-open inline-title-editor"><div class="task-copy"><div class="inline-title-line"><input id="inline-title-${esc(item.id)}" data-inline-title="${esc(item.id)}" aria-label="${t('inlineTitle.label')}" aria-describedby="inline-title-hint-${esc(item.id)}" value="${esc(label(item))}"><small id="inline-title-hint-${esc(item.id)}">${t('inlineTitle.hint')}</small></div>${meta?`<span class="task-meta">${meta}</span>`:''}</div></div>`:`<button class="task-open" data-task="${esc(item.id)}" ${isSelected?'aria-current="true"':''}><span class="task-copy">${perspective?.parentName?`<span class="task-parent-context">${esc(perspective.parentName)} ›</span>`:''}<strong>${esc(label(item))}</strong>${meta?`<span class="task-meta">${meta}</span>`:''}</span></button>`}
 ${deleted?`<button class="text-button" data-delete="${esc(item.id)}${t('ui_main_040')}`:`<div class="task-actions">${urlLink}<button class="icon-button task-flag ${flagged?'flagged':''}" data-row-flag="${esc(item.id)}" aria-pressed="${flagged}" aria-label="${t(flagged?'task.unflag':'task.flag')}" title="${t(flagged?'task.unflag':'task.flag')}">${icon('flag',16)}</button><button class="icon-button task-edit" data-row-edit="${esc(item.id)}" aria-label="${t('task.edit')}" title="${t('task.edit')}">${icon('chevron-right',16)}</button></div>`}</div>${siblingAfter===item.id?newTaskForm():''}`;
}

// Settings › Completed & Dropped: one log, newest first, grouped by when each finished (core finishedEntries).
let completedFilter:'all'|'completed'|'dropped'=(()=>{const v=read('gtd-completed-filter');return v==='completed'||v==='dropped'?v:'all';})();
let completedShowOlder=false;
// Projects only: every finished project, not just this and last month, so one finished long ago is still easy to reopen.
let completedProjectsOnly=read('gtd-completed-projects')==='1';
const completedFinishedAt=new Map<string,string>();
const pad2=(n:number)=>String(n).padStart(2,'0');
const hlcLocalTime=(hlc:string)=>{const p=parseHlc(hlc);if(!p)return '';const d=new Date(p.ms);return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;};
function completedLog(){
 const today=floatingNow().slice(0,10),entries=finishedEntries(state,hlcLocalTime).filter(e=>(completedFilter==='all'||e.status===completedFilter)&&(!completedProjectsOnly||e.entity==='project'));
 const [y,m]=today.split('-').map(Number),cutoff=m===1?`${y-1}-12`:`${y}-${pad2(m-1)}`;
 const recent=completedShowOlder||completedProjectsOnly?entries:entries.filter(e=>e.at.slice(0,7)>=cutoff);
 completedFinishedAt.clear();for(const e of entries)completedFinishedAt.set(e.item.id,e.at);
 return {today,entries,recent,older:entries.length-recent.length};
}
function finishTime(at:string,today:string){if(!at)return '';const group=finishedGroup(at,today);if(group==='today'||group==='yesterday')return at.slice(11,16);const [y,m,d]=at.slice(0,10).split('-').map(Number);return y===Number(today.slice(0,4))?`${m}/${d}`:`${y}/${m}/${d}`;}
function finishedGroupLabel(group:string,today:string){if(group==='today'||group==='yesterday'||group==='week'||group==='unknown')return t(`completed.${group}`);const [y,m]=group.split('-').map(Number),sameYear=y===Number(today.slice(0,4));if(getLanguage()==='en')return new Date(y,m-1,1).toLocaleDateString('en',sameYear?{month:'long'}:{month:'long',year:'numeric'});return sameYear?t('completed.month',{m}):t('completed.yearMonth',{y,m});}
function finishedProjectRow(e:FinishedEntry,today:string){const dropped=e.status==='dropped',when=finishTime(e.at,today);return `<div class="task-row finished-project-row is-finished ${dropped?'is-dropped':''}"><span class="task-toggle-placeholder"></span><span class="task-check project-glyph" aria-hidden="true">${icon(projectIcon(field(e.item,'kind')),18)}</span><button type="button" class="task-open" data-view="project:${esc(e.item.id)}"><span class="task-copy"><strong>${esc(label(e.item))}</strong><span class="task-meta"><span>${t('completed.project')}</span><span class="date-chip later finish-chip">${dropped?t('ui_main_056'):t('ui_main_055')}${when?` · ${esc(when)}`:''}</span></span></span></button><button type="button" class="text-button reactivate-project" data-reactivate-project="${esc(e.item.id)}" aria-label="${esc(t('completed.reactivate'))} ${esc(label(e.item))}">${t('completed.reactivate')}</button></div>`;}
function completedLogBody(){
 const {today,recent,older}=completedLog(),groups:{key:string;rows:FinishedEntry[]}[]=[];
 for(const e of recent){const key=finishedGroup(e.at,today),last=groups[groups.length-1];if(last?.key===key)last.rows.push(e);else groups.push({key,rows:[e]});}
 const filter=`<div class="completed-filter" role="group" aria-label="${t('completed.filter')}">${(['all','completed','dropped'] as const).map(k=>`<button type="button" data-completed-filter="${k}" aria-pressed="${completedFilter===k}" class="${completedFilter===k?'on':''}">${k==='all'?t('completed.all'):k==='completed'?t('ui_main_055'):t('ui_main_056')}</button>`).join('')}</div><button type="button" class="completed-projects${completedProjectsOnly?' on':''}" data-completed-projects="1" aria-pressed="${completedProjectsOnly}">${icon('project-dots',16)}<span>${t('completed.projectsOnly')}</span></button>`;
 return `<div class="completed-filters">${filter}</div>${groups.length?groups.map(g=>`<section class="completion-group"><h2>${esc(finishedGroupLabel(g.key,today))}<span class="completion-count">${g.rows.length}</span></h2>${g.rows.map(e=>e.entity==='task'?row(e.item):finishedProjectRow(e,today)).join('')}</section>`).join(''):empty()}${older?`<button type="button" class="text-button completed-older" data-completed-older="1">${esc(t('completed.older',{n:older}))}</button>`:''}`;
}
function cleanupCalendarView(){
 const rows=calendarView(inFocusScope(items('task')),new Date(),calendarViewFilter(view));
 if(!cleanupEnabled()||!justCompleted.size)return rows;
 const held=calendarView(inFocusScope(Object.values(cleanupQueryState().entities.task)),new Date(),calendarViewFilter(view)).filter(row=>justCompleted.has(row.item.id));
 const byId=new Map(rows.map(row=>[row.item.id,row]));
 for(const row of held)byId.set(row.item.id,{...row,item:state.entities.task[row.item.id]});
 return [...byId.values()].sort((a,b)=>a.sort.localeCompare(b.sort)||label(a.item).localeCompare(label(b.item)));
}
let calendarViewMonth='',calendarViewMonthScope='',calendarViewMonthOpen=false;
function revealCalendarViewDate(strip=app.querySelector<HTMLElement>('.calendar-view-strip')) {
 const chosen=strip?.querySelector<HTMLElement>('[aria-pressed="true"]');if(!strip||!chosen)return;
 const box=chosen.getBoundingClientRect(),track=strip.getBoundingClientRect();
 if(box.left<track.left||box.right>track.right)strip.scrollTo({left:strip.scrollLeft+box.left-track.left-(track.width-box.width)/2,behavior:'instant'});
}
// Viewport media queries may change before render captures the old width. Reveal again after layout.
window.addEventListener('resize',()=>requestAnimationFrame(()=>{revealCalendarViewDate();if(timelineActive()&&timelineZoom()==='quarter')render();}));
function calendarViewControls(body:string):string {
 const now=new Date(),today=localDay(now),filter=calendarViewFilter(view),counts=calendarViewDays(inFocusScope(items('task')),now);
 // A new date filter reveals its month; task selection and sync renders preserve month navigation.
 const scope=isCalendarView(view)?view:'calendar';
 if(!calendarViewMonth||calendarViewMonthScope!==scope){calendarViewMonth=/^\d{4}-/.test(filter)?filter.slice(0,7):today.slice(0,7);calendarViewMonthScope=scope;}
 const weekdays=t('calendarView.weekdays').split(' ');
 const choice=(key:string,weekday:string,number:string,count:number,extra='')=>`<button type="button" id="calendar-view-choice-${key}" data-calendar-view-filter="${key}" aria-pressed="${filter===key}" aria-label="${esc(`${key==='past'?t('calendarView.past'):key==='future'?t('calendarView.future'):calendarViewDateLabel(key)} · ${itemCount(count)}`)}" class="${filter===key?'active ':''}${extra}"><span class="calendar-view-strip-weekday">${esc(weekday)}</span><span class="calendar-view-strip-date">${esc(number)}</span><small class="${count?'':'zero'}">${count||''}</small></button>`;
 const strip=choice('past',t('calendarView.past'),'‹',counts.past,'range past')+Array.from({length:7},(_,i)=>{const d=new Date(now);d.setDate(d.getDate()+i);const day=localDay(d);return choice(day,i?weekdays[d.getDay()]:t('calendarView.today'),String(d.getDate()),counts.days[day]?.total??0,i?'':'today');}).join('')+choice('future',t('calendarView.future'),'›',counts.future,'range');
 const cells=monthDays(calendarViewMonth).map(({day,outside})=>{
  const count=counts.days[day]??{total:0,due:0,planned:0};
  return `<button type="button" data-calendar-view-filter="${day}" data-calendar-view-day="${day}" id="calendar-view-day-${day}" data-load="${calendarViewLoad(count.total)}" class="calendar-view-day ${outside?'outside':''} ${day===today?'today':''} ${filter===day?'active':''}" aria-pressed="${filter===day}" ${day===today?'aria-current="date"':''} aria-label="${day} · ${itemCount(count.total)} · ${t('calendarView.due')} ${count.due} · ${t('calendarView.planned')} ${count.planned}"><span>${Number(day.slice(-2))}</span>${count.total?'<i class="calendar-view-dot" aria-hidden="true"></i>':''}</button>`;
 }).join('');
 const filtered=calendarView(inFocusScope(items('task')),now,filter),heading=filter?`<div class="calendar-view-selection"><h2>${esc(filter==='past'?t('calendarView.past'):filter==='future'?t('calendarView.future'):calendarViewDateLabel(filter))}</h2><span>· ${itemCount(filtered.length)}</span><button type="button" data-view="calendar" class="text-button">${t('calendarView.clear')}</button></div>`:'';
 const content=filter&&filter!=='future'?(icalEventsMarkup(filter)+filtered.map(x=>row(x.item,x.planned,undefined,x.carried)).join('')||empty()):body;
 return `<nav class="calendar-view-strip" data-calendar-view-scope="${esc(view)}" aria-label="${t('calendarView.dates')}">${strip}</nav><button type="button" id="calendar-view-month-toggle" aria-expanded="${calendarViewMonthOpen}" aria-controls="calendar-view-month">${icon('calendar',14)}<span>${esc(calendarViewLabel(calendarViewMonth))}</span><span>${t(calendarViewMonthOpen?'calendarView.hideCalendar':'calendarView.showCalendar')}</span>${icon('chevron-down',14)}</button><button type="button" class="text-button calendar-view-add" data-quick="1">${icon('plus',14)} ${t('newTask.label')}</button>${quickOpen?newTaskForm():''}<div class="calendar-view-layout"><aside id="calendar-view-month" class="calendar-view-month ${calendarViewMonthOpen?'expanded':''}" aria-label="${t('calendarView.calendar')}"><div class="calendar-view-month-heading"><button type="button" id="calendar-view-month-prev" class="icon-button" data-calendar-view-month="-1" aria-label="${t('calendar.previous')}"><span class="rotate-back">${icon('chevron-right',16)}</span></button><strong>${esc(calendarViewLabel(calendarViewMonth))}</strong><button type="button" id="calendar-view-month-next" class="icon-button" data-calendar-view-month="1" aria-label="${t('calendar.next')}">${icon('chevron-right',16)}</button></div><div class="calendar-view-month-grid">${weekdays.map(day=>`<span class="calendar-view-weekday">${day}</span>`).join('')}${cells}</div></aside><div class="calendar-view-results">${heading}${icalWarnings()}${content}</div></div>`;
}
function empty(){const names:Record<string,[string,string]>={inbox:['inbox',t('ui_main_041')],calendar:['calendar',t('ui_main_042')],flagged:['flag',t('ui_main_043')],completed:['check-circle',t('ui_main_044')],deleted:['trash',t('ui_main_045')],conflicts:['alert-triangle',t('ui_main_046')]};const [glyph,message]=names[isCalendarView(view)?'calendar':view]??['list',t('ui_main_047')];return `<div class="empty">${icon(glyph,32)}<h2>${message}</h2>${view==='inbox'?t('ui_main_048'):''}</div>`;}
// Day groups sort before the month group they belong to ("2026-10-22" before "2026-10"), months before their year.
const calendarViewGroupKey=(group:string)=>group.length===4?`${group}-99-99`:group.length===7?`${group}-99`:group;
// Settings › AI changes (docs/ai-undo.md): one card per AI batch, open to see the changes, undo the whole batch.
function aiItemName(entity:Entity,id:string){const item=state.entities[entity]?.[id];return item?label(item):id;}
function aiChangeText(c:BatchChange){
 const name=aiItemName(c.entity,c.id);
 if(c.kind==='create'){const item=state.entities[c.entity]?.[c.id],at=item?.fields.location?.value as {kind?:string;id?:string}|undefined,where=at?.kind==='project'?state.entities.project[at.id??'']:at?.kind==='task'?state.entities.task[at.id??'']:undefined;return [t('ai.create'),`${name}${c.entity==='project'?t('ai.projectSuffix'):''}${where?` · ${label(where)}`:''}`];}
 if(c.kind==='delete')return [t('ai.delete'),name];
 if(c.kind==='restore')return [t('ai.restore'),name];
 if(c.kind==='tagAdd'||c.kind==='tagRemove')return [t('ai.change'),`${name} · ${t(c.kind==='tagAdd'?'ai.tagAdd':'ai.tagRemove',{tag:aiItemName('tag',c.tagId??'')})}`];
 if(c.field==='status'&&c.value==='completed')return [t('ai.complete'),name];
 const value=c.field==='location'?(()=>{const at=c.value as {kind?:string;id?:string}|undefined;return at?.kind==='inbox'?t('ui_main_158'):at?.id?aiItemName(at.kind==='project'?'project':'task',at.id):'';})():typeof c.value==='boolean'?t(c.value?'conflict.yes':'conflict.no'):conflictValue(c.field??'',c.value,getLanguage()==='en'?'en':'zh-TW');
 return [t('ai.change'),`${name} · ${conflictField(c.field??'')}${value?` → ${value}`:''}`];
}
function aiCounts(c:{created:number;completed:number;deleted:number;changed:number}){return [c.created&&t('ai.countCreated',{n:c.created}),c.changed&&t('ai.countChanged',{n:c.changed}),c.completed&&t('ai.countCompleted',{n:c.completed}),c.deleted&&t('ai.countDeleted',{n:c.deleted})].filter(Boolean).join(' · ');}
// Opening the page fetches the notes; later renders of the same visit reuse them.
let aiNotesVisit=false;
function aiNotesPage(){if(!aiNotesVisit){aiNotesVisit=true;openAiNotes();}return aiNotesMarkup();}
function aiChangesMarkup(){
 const list=aiBatchList(batches,id=>devices.get(id)?.kind==='ai',localDay(new Date()));
 if(!list.length)return `<p class="muted ai-note">${esc(t('ai.note'))}</p><div class="empty">${icon('sparkles',32)}<h2>${esc(t('ai.empty'))}</h2></div>`;
 return `<p class="muted ai-note">${esc(t('ai.note'))}</p>`+list.map(({batch,undone,counts})=>{
  const rid=batch.requestId,who=devices.get(batch.deviceId)?.name??t('ui_main_009'),when=conflictWhen(Number(batch.hlc.slice(0,13))),open=openBatch===rid;
  const head=`<div class="ai-head"><div class="ai-who"><b>${esc(who)}</b><span>${esc(when)}</span></div><span class="ai-sum">${esc(aiCounts(counts))}${undone?` · ${esc(t('ai.undone'))}`:''}</span></div>`;
  const changes=open?`<ul class="ai-changes">${batch.changes.filter(c=>!(c.field==='completedAt'||c.kind==='set'&&c.field==='rank')).map(c=>{const [k,text]=aiChangeText(c);return `<li><span class="ai-kind">${esc(k)}</span><span>${esc(text)}</span></li>`;}).join('')}</ul>`:'';
  let tail='';
  if(confirmBatch===rid){const plan=undoPlan(state,batches,rid);const skipped=plan.skipped.map(x=>`${aiItemName(x.entity,x.id)} · ${conflictField(x.field)}`);
   tail=`<div class="ai-confirm" role="group" aria-label="${esc(t('ai.confirmAria'))}"><span>${esc(undone?t('ai.confirmRedo',{n:plan.ops.length}):t('ai.confirm',{deleted:plan.deleted,reverted:plan.reverted}))}${plan.kept?` ${esc(t('ai.kept',{n:plan.kept}))}`:''}</span>${skipped.length?`<span class="ai-skip">${esc(t('ai.skipped',{list:skipped.join('、')}))}</span>`:''}<div class="conflict-actions"><button type="button" class="conflict-button primary" data-batch-confirm="${esc(rid)}" ${plan.ops.length?'':'disabled'}>${esc(undone?t('ai.redo'):t('ai.undo'))}</button><button type="button" class="conflict-button" data-batch-cancel="1">${esc(t('ai.cancel'))}</button></div></div>`;}
  else tail=`<div class="conflict-actions"><button type="button" class="conflict-button" data-batch-open="${esc(rid)}" aria-expanded="${open}">${esc(open?t('ai.hide'):t('ai.show'))}</button><button type="button" class="conflict-button" data-batch-undo="${esc(rid)}">${esc(undone?t('ai.redo'):t('ai.undoAsk'))}</button></div>`;
  return `<article class="conflict ai-batch ${undone?'undone':''}" data-batch="${esc(rid)}">${head}${changes}${tail}</article>`;
 }).join('');
}
function runBatchUndo(rid:string){const plan=undoPlan(state,batches,rid);if(!plan.ops.length)return;const undone=aiBatchList(batches,()=>true,localDay(new Date()),100000).find(x=>x.batch.requestId===rid)?.undone;const who=devices.get(batches.get(rid)?.deviceId??'')?.name??'AI';confirmBatch=null;enqueue(plan.ops,t(undone?'ai.redoneToast':'ai.undoneToast',{who}),false,undoRequestId(batches,rid));notify(t(undone?'ai.redoneToast':'ai.undoneToast',{who}),()=>{const next=undoPlan(state,batches,rid);if(next.ops.length)enqueue(next.ops,t('ai.redo'),false,undoRequestId(batches,rid));});}
// The batch that last wrote a field of this task, for the inspector's link to its AI changes.
function aiBatchOf(item:Item){for(const v of Object.values(item.fields).sort((a,b)=>b.seq-a.seq)){const rid=batchOfTx.get(v.txId);if(rid&&devices.get(batches.get(rid)?.deviceId??'')?.kind==='ai')return rid;}return null;}
// Settings › Conflicts: both values side by side, keep or use the other (docs/sync-core-v0.md, 衝突處理).
function conflictShow(c:ReturnType<typeof conflictRecords>[number],side:'winner'|'loser'){
 const v=c[side];if(c.field.startsWith('tag:')){const on=side==='winner'?!!c.target?.tags.includes(c.field.slice(4)):!c.target?.tags.includes(c.field.slice(4));return t(on?'conflict.tagOn':'conflict.tagOff');}
 const value=v?.value;if(typeof value==='boolean')return t(value?'conflict.yes':'conflict.no');
 if(c.field==='location'&&value&&typeof value==='object'){const at=value as {kind?:string;id?:string};const target=at.kind==='project'?state.entities.project[at.id??'']:at.kind==='task'?state.entities.task[at.id??'']:undefined;return at.kind==='inbox'?t('ui_main_158'):target?label(target):t('conflict.empty');}
 return conflictValue(c.field,value,getLanguage()==='en'?'en':'zh-TW')||t('conflict.empty');
}
function conflictField(field:string){if(field.startsWith('tag:')){const tag=state.entities.tag[field.slice(4)];return t('conflict.field.tag',{name:tag?label(tag):field.slice(4)});}const key=conflictFieldKey(field)??field,name=t(`conflict.field.${key}`);return name===`conflict.field.${key}`?field:name;}
function conflictWhen(ms:number){return ms?new Date(ms).toLocaleString(getLanguage()==='en'?'en-US':'zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';}
function conflictsBody(){
 const any=state.conflicts.some(c=>conflictAction(state,c));
 return `<div class="conflict-bar"><p class="muted">${esc(t('conflict.summary',{count:state.conflicts.length}))}</p>${any?`<button type="button" class="conflict-button" data-conflict-all="1">${esc(t('conflict.keepAll'))}</button>`:''}</div>`+conflictRecords(state).map((c,index)=>{
  const action=conflictAction(state,c),side=(which:'winner'|'loser',title:string)=>`<div class="conflict-value ${which==='winner'?'now':''}"><small>${esc([title,identity(c[which]),conflictWhen(conflictMs(c[which]))].filter(Boolean).join(' · '))}</small><strong>${esc(conflictShow(c,which))}</strong></div>`;
  const other=conflictShow(c,'loser');
  const buttons=action==='choose'?`<button type="button" class="conflict-button primary" data-conflict-keep="${index}">${esc(t('conflict.keep'))}</button><button type="button" class="conflict-button" data-conflict-other="${index}">${esc(t('conflict.use',{value:other.length>24?other.slice(0,24)+'…':other}))}</button>`:action==='ack'?`<button type="button" class="conflict-button primary" data-conflict-keep="${index}">${esc(t('conflict.ack'))}</button>`:'';
  return `<article class="conflict" data-conflict="${index}"><h2>${esc(c.target?label(c.target):c.name)}<span>${esc(conflictField(c.field))}</span></h2>${c.target?.deleted&&c.field!=='deleted'?`<p class="muted">${esc(t('conflict.deleted'))}</p>`:''}<div class="conflict-values">${side('winner',t('conflict.current'))}${c.loser?side('loser',t('conflict.other')):''}</div>${buttons?`<div class="conflict-actions">${buttons}</div>`:''}</article>`;
 }).join('')+`<p class="muted conflict-note">${esc(t('conflict.note'))}</p>`;
}
function listBody(tasks:Item[]){if(timelineActive())return timelineBody(tasks);if(view==='review')return reviewPage();if(view==='places')return placesBody();if(view==='settings')return settingsBody();if(view.startsWith('perspective:'))return perspectiveBody(tasks);if(view.startsWith('folder:'))return folderBody();if(view==='deleted')return `<p class="trash-note">${t('trash.note')}</p>`+deletedEntities()+(tasks.length?`${t('ui_main_049')}${tasks.map(x=>row(x)).join('')}</section>`:deletedEntities()?'':empty());if(isCalendarView(view)){const rows=cleanupCalendarView(),today=localDay(new Date()),eventDays=calendarViewFilter(view)?[]:Array.from({length:5},(_,i)=>calendarDayShift(today,i+2)).filter(day=>eventsForDay(day).length);return calendarViewControls([calendarViewZh.overdue,calendarViewZh.today,calendarViewZh.tomorrow,...new Set([...eventDays,...rows.map(x=>x.group).filter(x=>!([calendarViewZh.overdue,calendarViewZh.today,calendarViewZh.tomorrow,calendarViewZh.later] as string[]).includes(x))].sort((a,b)=>calendarViewGroupKey(a).localeCompare(calendarViewGroupKey(b)))),calendarViewZh.later].map(group=>{const found=rows.filter(x=>x.group===group),day=group===calendarViewZh.today?today:group===calendarViewZh.tomorrow?calendarDayShift(today,1):/^\d{4}-\d{2}-\d{2}$/.test(group)?group:'',events=!calendarViewFilter(view)&&day?icalEventsMarkup(day):'';return found.length||events?`<section class="calendar-view-group"><h2>${esc(calendarViewLabel(group))}</h2>${events}${found.map(x=>row(x.item,x.planned,undefined,x.carried)).join('')}</section>`:'';}).join('')||empty());}if(view==='conflicts')return state.conflicts.length?conflictsBody():empty();if(view==='completed')return completedLogBody();return tasks.length?tasks.map(x=>row(x)).join(''):empty();}
function entityHeader(target:Item,entity:Entity){if(entity==='perspective')return `<div class="entity-summary"><button id="entity-info" class="text-button">${t('perspective.info')}</button></div>`;const status=String(field(target,'status')??'active');const names:Record<string,string>={active:t('ui_main_057'),onHold:t('ui_main_058'),completed:t('ui_main_059'),dropped:t('ui_main_060')};const folder=entity==='project'&&field(target,'folderId')?state.entities.folder[String(field(target,'folderId'))]:null;return `<div class="entity-summary"><div>${entity==='folder'?'':`<span class="entity-status">${esc(names[status]??status)}</span>`}${folder?`<span class="entity-location">${icon('folder',16)} ${esc(label(folder))}</span>`:''}</div><button id="entity-info" class="text-button">${entity==='project'?t('ui_main_061'):entity==='tag'?t('ui_main_062'):t('ui_main_063')}${t('ui_main_064')}`;}
const tagExtrasOpen=new Set<string>();
// Project review settings: switch, next review (editable), interval, last review (read-only). Off hides the rest.
// Review frequency editor: same rule shape as repeat (every N days/weeks/months/years, weekdays, month days or nth weekday).
function reviewRuleEditor(project:Item){const rule=projectReviewRule(project),form=reviewForm(rule,reviewToday()),id=esc(project.id),freq=rule.freq;
 const option=(value:string,text:string,current:string)=>`<option value="${esc(value)}" ${value===current?'selected':''}>${esc(text)}</option>`;
 const units=(['daily','weekly','monthly','yearly'] as const).map(f=>option(f,t(`review.unit.${f}`),freq)).join('');
 const weekNames=t('review.weekdays').split(',');
 const weekly=freq==='weekly'?`<div class="review-weekdays" role="group" aria-label="${t('review.onDays')}">${weekNames.map((name,day)=>`<button type="button" class="review-weekday" data-review-weekday="${day}" data-review-project="${id}" aria-pressed="${form.weekdays.includes(day)}">${esc(name)}</button>`).join('')}</div>`:'';
 const monthDay=form.monthDays[0]??1;
 const monthly=freq==='monthly'?`<div class="review-month"><select data-review-part="monthMode" data-review-project="${id}" aria-label="${t('review.monthMode')}">${option('days',t('review.monthMode.days'),form.monthMode)}${option('week',t('review.monthMode.week'),form.monthMode)}</select>${form.monthMode==='week'?`<select data-review-part="ordinal" data-review-project="${id}" aria-label="${t('review.ordinal')}">${['1','2','3','4','5','-1','-2'].map(o=>option(o,t(`review.ordinal.${o}`),form.ordinal)).join('')}</select><select data-review-part="weekDay" data-review-project="${id}" aria-label="${t('review.weekDay')}">${[...weekNames.map((name,day)=>[String(day),name]),['day',t('review.weekDay.day')],['weekday',t('review.weekDay.weekday')],['weekend',t('review.weekDay.weekend')]].map(([v,n])=>option(v,n,form.weekDay)).join('')}</select>`:`<select data-review-part="monthDay" data-review-project="${id}" aria-label="${t('review.monthDay')}">${[...Array.from({length:31},(_,i)=>[String(i+1),t('review.dayOfMonth',{day:i+1})]),['-1',t('review.lastDay')]].map(([v,n])=>option(v,n,String(monthDay))).join('')}</select>`}</div>`:'';
 return `<div class="review-rule" data-review-rule="${id}"><div class="review-every"><span>${t('review.everyPrefix')}</span><input id="review-rule-interval" type="number" min="1" max="999" inputmode="numeric" data-review-part="interval" data-review-project="${id}" value="${esc(form.interval)}" aria-label="${t('review.interval')}"><select data-review-part="freq" data-review-project="${id}" aria-label="${t('review.unit')}">${units}</select></div>${weekly}${monthly}<small class="muted" data-review-summary>${esc(reviewSummary(rule,getLanguage()))}</small></div>`;}
function changeReviewRule(id:string,part:string,raw:string){const ops=reviewRuleEditOps(state,id,part,raw,reviewToday(),getLanguage());if(ops.length)enqueue(ops,`${t('ui_main_221')}${t('review.frequency')}`);else render();}
function reviewSection(project:Item){const off=field(project,'reviewOff')===true,id=esc(project.id),last=field(project,'lastReviewedAt'),next=field(project,'nextReviewAt');
 const row=(name:string,labelText:string,control:string)=>`<div class="inspector-row"><label for="entity-${name}">${labelText}</label>${control}</div>`;
 const switchRow=row('reviewOff',t('review.on'),`<input id="entity-reviewOff" type="checkbox" role="switch" data-entity="project" data-id="${id}" data-property="reviewOff" ${off?'':'checked'}>`);
 if(off)return switchRow;
 return switchRow+row('nextReviewAt',t('review.next.date'),`<input id="entity-nextReviewAt" type="date" data-entity="project" data-id="${id}" data-property="nextReviewAt" value="${validDay(next)?esc(String(next)):''}">`)
  +`<div class="inspector-row review-rule-row"><label for="review-rule-interval">${t('review.frequency')}</label>${reviewRuleEditor(project)}</div>`
  +`<div class="inspector-row"><label>${t('review.lastLabel')}</label><span class="muted" data-review-last>${validDay(last)?esc(shortDay(last)):t('review.neverShort')}</span></div>`;}
function headerEditor(target:Item,entity:Entity){if(entity==='perspective')return perspectiveInfo(target);const fields:Record<string,string>={name:t('ui_main_065'),status:t('ui_main_066'),kind:t('ui_main_067'),folderId:t('ui_main_068'),parentId:t('ui_main_069'),dueAt:t('ui_main_070'),reviewIntervalDays:t('ui_main_071')};const row=(name:string,control:string)=>`<div class="inspector-row"><label for="entity-${name}">${fields[name]}</label>${control}</div>`;const select=(name:string,opts:[string,string][])=>{const control=`<select id="entity-${name}" data-entity="${entity}" data-id="${esc(target.id)}" data-property="${name}">${opts.map(([v,t])=>`<option value="${esc(v)}" ${String(field(target,name)??'')===v?'selected':''}>${esc(t)}</option>`).join('')}</select>`;return row(name,name==='kind'&&entity==='project'?`<div class="entity-kind-control">${icon(projectIcon(field(target,'kind')),16)}${control}</div>`:control);};const input=(name:string,type='text')=>row(name,`<input id="entity-${name}" data-entity="${entity}" data-id="${esc(target.id)}" data-property="${name}" type="${type}" value="${esc(field(target,name)??'')}">`);return `<section class="detail entity-inspector" role="region" aria-label="${entity==='project'?t('ui_main_072'):entity==='folder'?t('ui_main_073'):t('ui_main_074')}${t('ui_main_075')}${icon('chevron-right')}</button><span>${entity==='project'?t('ui_main_076'):entity==='folder'?t('ui_main_077'):t('ui_main_078')}${t('ui_main_079')}${icon('x')}</button></div><h2 class="entity-inspector-title sr-only">${entity==='tag'?tagSymbol(target.id,20):''}${esc(label(target))}</h2><div class="detail-section">${input('name')}${entity==='project'?`${select('status',[['active',t('ui_main_080')],['onHold',t('ui_main_081')],['completed',t('ui_main_082')],['dropped',t('ui_main_083')]])}${select('kind',[['sequential',t('ui_main_084')],['parallel',t('ui_main_085')],['singleActions',t('ui_main_086')]])}${select('folderId',[['',t('ui_main_087')],...live('folder').map(f=>[f.id,label(f)] as [string,string])])}${dateField(target,'plannedAt',t('timeline.draft.start'),'project')}${dateField(target,'dueAt',fields.dueAt,'project')}${reviewSection(target)}`:entity==='folder'?select('parentId',[['',t('ui_main_088')],...live('folder').filter(f=>f.id!==target.id).map(f=>[f.id,label(f)] as [string,string])]):`${tagKindEditor(target)}${tagTimerEditor(target)}${select('status',[['active',t('ui_main_089')],['onHold',t('ui_main_090')],['dropped',t('ui_main_091')]])}${select('parentId',[['',t('ui_main_092')],...live('tag').filter(t=>t.id!==target.id).map(t=>[t.id,label(t)] as [string,string])])}<details class="tag-extra" data-owner="${esc(target.id)}" ${tagExtrasOpen.has(target.id)||field(target,'note')||Object.keys(tagPlace(target)).length?'open':''}><summary>${t('tagInfo.more')}</summary>${tagInfoEditor(target)}</details>`}</div>${entity==='project'?`<div class="detail-section repeat-section" id="repeat-section" tabindex="-1">${field(target,'repeat')?`<h2>${t('repeat.title')}</h2>`:''}${repeatMarkup(target,'project')}</div>`:''}<div class="detail-actions">${entity==='project'?`${t('ui_main_093')}<button type="button" class="text-button" id="duplicate-project" data-id="${esc(target.id)}">${t('duplicate.projectButton')}</button>`:''}<button class="danger-link" data-delete-entity="${entity}:${esc(target.id)}">${entity==='project'?t('ui_main_094'):entity==='folder'?t('ui_main_095'):t('ui_main_096')}</button></div></section>`;}
function noteLinks(note:string,item:Item){
 const urls=noteUrls(note);
 return urls.map(url=>isTimerUrl(url)?`<a class="note-link timer-link" href="${esc(timerStartUrl(state,item.id,url))}" title="Stepwise">${icon('play',12)}${t('timer.start')}</a>`:`<a class="note-link" href="${esc(url)}" ${url.startsWith('http')?'target="_blank" rel="noopener noreferrer"':''}>${icon('chevron-right',13)}${t('inspector.openLink')}</a>`).join('');
}
function dateOwner(button:HTMLElement){
 const control=button.closest<HTMLElement>('[data-date-owner]');
 if(!control)return null;
 const entity=control.dataset.dateEntity as 'task'|'project',id=control.dataset.dateOwner!;
 return {entity,id,item:state.entities[entity]?.[id]};
}
function positionCalendar(){
 const popup=app.querySelector<HTMLElement>('.calendar-popover'),anchor=popup?.closest<HTMLElement>('.date-field');
 if(!popup||!anchor)return;
 const rect=anchor.getBoundingClientRect(),height=popup.getBoundingClientRect().height;
 const top=Math.max(60,Math.min(rect.bottom+4,window.innerHeight-height-12));
 popup.style.top=`${Math.round(top-rect.top)}px`;
}
function dateField(item:Item,f:string,title:string,entity:'task'|'project'='task'){
 const quick=!['completedAt','droppedAt'].includes(f),current=String(field(item,f)??''),stale=invalidDates.get(`${entity}:${item.id}:${f}`),error=stale?.base===current?stale.text:undefined,raw=error??current;
 const empty=entity==='task'&&quick&&!raw&&!focusEdit&&!expandedDates.has(`${item.id}:${f}`);
 const shortcuts=quick?`<div class="date-shortcuts" role="group" aria-label="${title} · ${t('dates.shortcuts')}">${(['today','day','week','month'] as DateShortcut[]).map(action=>`<button type="button" id="date-${f}-${action}" data-date-field="${f}" data-date-action="${action}" title="${t(`dates.${action}.label`)}" aria-label="${t(`dates.${action}.label`)}">${t(`dates.${action}`)}</button>`).join('')}<button type="button" id="date-${f}-clear" class="date-clear" data-clear="${f}" aria-label="${t('dates.clear')} ${title}" title="${t('dates.clear')}">${icon('x',13)}</button></div>`:'';
 return `<div class="date-field ${picker?.field===f&&picker.itemId===item.id?'calendar-open':''}" data-date-name="${f}" data-date-owner="${esc(item.id)}" data-date-entity="${entity}">${empty?`<button type="button" id="add-date-${f}" data-add-date="${f}" class="text-button add-date">${t('inspector.addDate',{date:title})}</button>`:''}<div class="date-expanded" ${empty?'hidden':''}><div class="inspector-row"><label for="${entity==='task'?'edit':'entity'}-${f}" title="${t(`dates.${f}.hint`)}">${title}</label><div class="date-control"><div class="date-value"><input id="${entity==='task'?'edit':'entity'}-${f}" name="${f}" class="${f==='dueAt'&&current&&current<floatingNow()?'is-overdue':''}" autocomplete="off" spellcheck="false" aria-label="${title}" aria-describedby="hint-${f}${error?' error-'+f:''}" aria-invalid="${Boolean(error)}" ${entity==='task'?`data-field="${f}"`:`data-entity="project" data-id="${esc(item.id)}" data-property="${f}"`} type="text" placeholder="${t('dates.example')}" value="${esc(raw.replace('T',' '))}">${quick?'':`<button type="button" id="date-${f}-clear" class="icon-button date-clear-inline" data-clear="${f}" aria-label="${t('dates.clear')} ${title}" title="${t('dates.clear')}">${icon('x',14)}</button>`}<button type="button" id="open-calendar-${f}" class="icon-button" data-open-calendar="${f}" aria-label="${t('calendar.open')} ${title}" title="${t('calendar.open')}" aria-expanded="${picker?.field===f&&picker.itemId===item.id}" aria-haspopup="dialog">${icon('calendar',16)}</button></div>${quick&&!(picker?.field===f&&picker.itemId===item.id)?shortcuts:''}</div></div><p class="sr-only" id="hint-${f}">${t(`dates.${f}.hint`)}</p>${error?`<p class="date-error" id="error-${f}" role="alert">${t('calendar.invalid')}</p>`:''}${picker?.field===f&&picker.itemId===item.id?calendarMarkup(picker,floatingNow().slice(0,10),shortcuts):''}</div></div>`;
}
const repeatDates=(item:Item,entity:'task'|'project'):RepeatDateChoices=>{const read=(name:string)=>{const value=field(item,name);return typeof value==='string'&&value?value:null;};return entity==='project'?{due:read('dueAt'),defer:read('deferAt'),planned:null}:{due:read('dueAt'),defer:read('deferAt'),planned:read('plannedAt')};};
// Project anchors are due, then defer. Tasks also fall through to the planned date.
const repeatAnchor=(item:Item,entity:'task'|'project'='task'):string|null=>{const dates=repeatDates(item,entity);return dates.due||dates.defer||(entity==='task'?dates.planned??null:null);};
// Preserve the whole invalid/uncommitted form as well as the active field's focusKey draft.
let repeatDraft:{id:string;html:string}|null=null;
function repeatTarget():{entity:'task'|'project';id:string}|null{if(document.querySelector('.task-inspector')&&selected&&state.entities.task[selected]&&!state.entities.task[selected].deleted)return {entity:'task',id:selected};if(entityInfoOpen&&view.startsWith('project:')){const id=view.slice(8),item=state.entities.project[id];if(item&&!item.deleted)return {entity:'project',id};}return null;}
function repeatMarkup(item:Item,entity:'task'|'project'){const key=`${entity}:${item.id}`;if(repeatDraft?.id!==key)repeatDraft=null;return repeatDraft?.html??repeatEditorMarkup(field(item,'repeat') as Repeat|null,repeatAnchor(item,entity),getLanguage(),repeatDates(item,entity));}
function rememberRepeat(form:HTMLElement){const owner=repeatTarget();if(!owner)return;const clone=form.cloneNode(true) as HTMLElement;form.querySelectorAll<HTMLInputElement>('input,select').forEach(input=>{const copy=clone.querySelector<HTMLInputElement>(`#${input.id}`);if(!copy)return;if(input.tagName==='SELECT'){copy.querySelectorAll<HTMLOptionElement>('option').forEach(option=>{option.selected=option.value===input.value;option.toggleAttribute('selected',option.selected);});}else{copy.setAttribute('value',input.value);copy.toggleAttribute('checked',input.checked);}});form.querySelectorAll<HTMLElement>('[data-repeat-weekday],[data-repeat-month-day],[data-repeat-month-mode]').forEach(button=>{const copy=clone.querySelector<HTMLElement>(`#${button.id}`);if(copy)copy.setAttribute('aria-pressed',button.getAttribute('aria-pressed')??'false');});repeatDraft={id:`${owner.entity}:${owner.id}`,html:clone.outerHTML};}
function saveRepeat(form:HTMLElement){const owner=repeatTarget();if(!owner)return;const item=state.entities[owner.entity][owner.id];if(!item||item.deleted)return;const previous=field(item,'repeat') as Repeat|null,next=repeatFromForm(form,previous,item.id.split('~')[0]);const error=form.querySelector<HTMLElement>('[data-repeat-error]');if(error){error.textContent=repeatFormError(form,getLanguage())??'';error.hidden=!error.textContent;}if(!next){rememberRepeat(form);return;}repeatDraft=null;setField(owner.entity,item.id,'repeat',next);render();}
// Only presentation preferences are persisted; task edits keep the existing transaction path.
const inspectorCollapsed=new Set<string>();
try{const stored=JSON.parse(localStorage.getItem('gtd-inspector-collapsed')??'[]');if(Array.isArray(stored))for(const key of stored)if(['dates','repeat','note'].includes(key))inspectorCollapsed.add(key);}catch{/* Ignore damaged presentation preferences. */}
const expandedDates=new Set<string>();
let focusEdit=location.hash.endsWith('/focus');
function inspectorSection(key:string,title:string,summary:string,body:string,classes=''){
 const closed=inspectorCollapsed.has(key);
 return `<div class="detail-section inspector-section ${classes}" id="${key}-section"><h2><button type="button" id="fold-${key}" class="inspector-fold" data-inspector-fold="${key}" aria-expanded="${!closed}" aria-controls="${key}-body"><span><i class="inspector-chevron" aria-hidden="true"></i>${title}</span>${closed?`<small>${esc(summary)}</small>`:''}</button></h2><div id="${key}-body" ${closed?'hidden':''}>${body}</div></div>`;
}
function setFocusEdit(open:boolean){
 if(!selected||!state.entities.task[selected]||state.entities.task[selected].deleted)return;
 (document.activeElement as HTMLElement|null)?.blur();picker=null;focusEdit=open;inspectorHidden=false;save('gtd-inspector-hidden','false');
 history.replaceState(history.state,'',hashFor(view,selected,scopeSelection)+(open?'/focus':''));render();
 document.getElementById(open?'detail-name':'expand-detail')?.focus({preventScroll:true});
 const panel=document.querySelector<HTMLElement>('.task-inspector');if(panel)panel.scrollTop=0;
}
const estimateExpanded=new Set<string>(),urlExpanded=new Set<string>();
// The link has its own row once set; empty it collapses into "+ URL" like dates and estimate.
function urlMarkup(item:Item){
 const url=typeof field(item,'url')==='string'?String(field(item,'url')):'',invalid=invalidUrls.get(item.id);
 if(!url&&invalid===undefined&&!urlExpanded.has(item.id))return `<button type="button" class="text-button add-url" id="add-url">${t('inspector.addUrl')}</button>`;
 return `<div class="property-row url-row"><label for="task-url">${t('inspector.url')}</label><div class="url-control"><input id="task-url" data-field="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="example.com" aria-invalid="${invalid!==undefined}" value="${esc(invalid??url)}">${isTimerUrl(url)?`<a class="icon-button url-open" id="open-url" href="${esc(timerStartUrl(state,item.id,url))}" aria-label="${t('timer.start')}" title="${t('timer.start')} · Stepwise">${icon('play',14)}</a>`:url?`<a class="icon-button url-open" id="open-url" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${t('inspector.openUrl')}" title="${t('inspector.openUrl')}">${copyLinkIcon(14)}</a>`:''}</div></div>${invalid!==undefined?`<p class="field-error" role="alert">${t('inspector.invalidUrl')}</p>`:''}`;
}
const invalidUrls=new Map<string,string>();
// Attachments (docs/attachments.md): files upload first, then one separate transaction lists them on the task,
// so an older iPhone core that does not know the field skips only that transaction.
const uploads=new Map<string,string[]>();
function attachmentSection(item:Item){
 const files=attachmentsOf(item),pendingNames=uploads.get(item.id)??[],images=files.filter(isPreviewable),others=files.filter(a=>!isPreviewable(a));
 for(const a of images)if(!readyUrl(a.sha256))void attachmentUrl(api,a.sha256).then(()=>render()).catch(()=>{});
 const remove=(a:Attachment)=>`<button type="button" class="icon-button attachment-remove" data-attachment-remove="${esc(a.sha256)}" aria-label="${t('attachments.remove')} ${esc(a.name)}" title="${t('attachments.remove')}">${icon('x',13)}</button>`;
 const thumbs=images.length?`<div class="attachment-thumbs">${images.map(a=>`<div class="attachment-thumb"><button type="button" data-attachment-open="${esc(a.sha256)}" aria-label="${esc(a.name)}" title="${esc(a.name)}">${readyUrl(a.sha256)?`<img src="${esc(readyUrl(a.sha256)!)}" alt="">`:icon('image',20)}</button>${remove(a)}</div>`).join('')}</div>`:'';
 const list=others.length||pendingNames.length?`<ul class="attachment-files">${others.map(a=>`<li><button type="button" class="attachment-file" data-attachment-open="${esc(a.sha256)}" title="${t('attachments.download')} ${esc(a.name)}">${icon('file',15)}<span class="attachment-name">${esc(a.name)}</span><small>${esc(formatBytes(a.size))}</small></button>${remove(a)}</li>`).join('')}${pendingNames.map(name=>`<li class="attachment-uploading" aria-busy="true"><span class="attachment-file">${icon('file',15)}<span class="attachment-name">${esc(name)}</span><small>${t('attachments.uploading')}</small></span><span class="attachment-bar" aria-hidden="true"><i></i></span></li>`).join('')}</ul>`:'';
 return `<div class="detail-section attachments-section" id="attachments-section" data-attachment-drop="${esc(item.id)}"><div class="section-heading"><h2>${t('attachments.title')}${files.length?` · ${files.length}`:''}</h2><label class="text-button attachment-add" for="attachment-input">${icon('plus',13)}${t('attachments.add')}</label><input id="attachment-input" class="sr-only" type="file" multiple data-attachment-input="${esc(item.id)}"></div>${thumbs}${list}<p class="attachment-drop-hint">${t('attachments.drop')}</p></div>`;
}
async function addAttachments(taskId:string,list:FileList|File[]){
 const files=[...list];if(!files.length)return;
 if(!navigator.onLine){notify(t('attachments.offline'),undefined,true);return;}
 let count=attachmentsOf(state.entities.task[taskId]).length;const accepted:File[]=[];
 // Compress photos first, so a large photo that shrinks under the cap is still accepted.
 for(const file of await Promise.all(files.map(compressImage))){const why=attachmentRejection(file.size,count);if(why){notify(t(`attachments.${why}`,{name:file.name,max:Math.round(ATTACHMENT_MAX_BYTES/1024/1024)}),undefined,true);continue;}accepted.push(file);count++;}
 if(!accepted.length)return;
 uploads.set(taskId,[...(uploads.get(taskId)??[]),...accepted.map(f=>f.name)]);render();
 const done:Attachment[]=[];
 for(const file of accepted){try{done.push(await uploadAttachment(api,file));}catch{notify(t('attachments.failed',{name:file.name}),undefined,true);}finally{const left=[...(uploads.get(taskId)??[])];left.splice(left.indexOf(file.name),1);if(left.length)uploads.set(taskId,left);else uploads.delete(taskId);}}
 const ops=addAttachmentOps(state,taskId,done);
 if(ops.length){enqueue(ops,t('attachments.title'));notify(t('attachments.added',{n:done.length}));}else render();
}
async function openAttachment(taskId:string,sha256:string){
 const a=attachmentsOf(state.entities.task[taskId]).find(x=>x.sha256===sha256);if(!a)return;
 try{const href=await attachmentUrl(api,sha256);if(isPreviewable(a)&&PREVIEW_TYPES.includes((await fetch(href)).headers.get('Content-Type')??'')){window.open(href,'_blank','noopener');return;}const link=document.createElement('a');link.href=href;link.download=a.name;link.click();}
 catch{notify(t('attachments.downloadFailed',{name:a.name}),undefined,true);}
}
function inspector(item:Item){
 const last=latest(item),created=Object.values(item.fields).sort((a,b)=>a.seq-b.seq)[0],loc=taskLocation(item),note=String(field(item,'note')??'');
 const statuses=[['active',t('ui_main_102')],['onHold',t('ui_main_103')],['completed',t('ui_main_104')],['dropped',t('ui_main_105')]] as const;
 const parent=loc?.kind==='task'?state.entities.task[loc.id??'']:null,expanded=focusEdit;
 const fieldNames:Record<string,string>={name:t('inspector.name'),status:t('inspector.status'),note:t('inspector.note'),dueAt:t('ui_main_107'),deferAt:t('ui_main_108'),plannedAt:t('ui_main_109'),plannedEndAt:t('fieldName.plannedEndAt'),milestone:t('fieldName.milestone'),completedAt:t('dates.completedAt'),droppedAt:t('dates.droppedAt'),flagged:t('inspector.flagged'),estimateMinutes:t('inspector.duration'),location:t('inspector.project'),url:t('inspector.url'),attachments:t('attachments.title')};
 const dates=['deferAt','plannedAt','plannedEndAt','dueAt'],allEmpty=!dates.some(f=>field(item,f)||expandedDates.has(`${item.id}:${f}`)||invalidDates.get(`task:${item.id}:${f}`)?.base===String(field(item,f)??''))&&!expanded;
 const showEstimate=expanded||field(item,'estimateMinutes')!=null||estimateExpanded.has(item.id);
 const flag=`<label class="flag-toggle" title="${t('inspector.flagged')}"><input id="flagged" data-field="flagged" type="checkbox" role="switch" aria-label="${t('inspector.flagged')}" ${field(item,'flagged')?'checked':''}><span>${icon('flag',16)}</span></label>`;
 const status=expanded?`<div class="status-segments" role="group" aria-label="${t('inspector.status')}">${statuses.map(([status,name])=>`<button data-task-status="${status}" aria-pressed="${taskStatus(item)===status}" class="${taskStatus(item)===status?'active':''}">${name}</button>`).join('')}${flag}</div>`:`<div class="property-row status-row"><label for="task-status">${t('inspector.status')}</label><select id="task-status" aria-label="${t('inspector.status')}">${statuses.map(([value,name])=>`<option value="${value}" ${taskStatus(item)===value?'selected':''}>${name}</option>`).join('')}</select>${flag}</div>`;
 const noteMarkup=`<div class="detail-section note-section" id="note-section"><label class="sr-only" for="detail-note">${t('inspector.note')}</label><textarea id="detail-note" data-field="note" aria-label="${t('inspector.note')}" placeholder="${t('inspector.notePlaceholder')}" rows="3">${esc(note)}</textarea><div class="note-links">${noteLinks(note,item)}</div></div>`;
 return `<section class="detail task-inspector ${expanded?'focus-inspector':''}" role="region" aria-label="${t('inspector.title')}"><div class="detail-top"><button id="close-detail" class="icon-button" aria-label="${t('inspector.back')}">${icon('chevron-right')}</button><span>${expanded?t('inspector.editPage'):t('inspector.title')}</span><button type="button" class="${expanded?'text-button finish-edit':'icon-button'}" id="${expanded?'collapse-detail':'expand-detail'}" aria-label="${t(expanded?'inspector.collapseEdit':'inspector.expandEdit')}" title="${t(expanded?'inspector.collapseEdit':'inspector.expandEdit')}">${expanded?t('inspector.finishEdit'):icon('maximize')}</button><button class="icon-button" id="close-detail-alt" aria-label="${t('inspector.close')}">${icon('x')}</button></div>
 <div class="inspector-grid"><div class="inspector-primary"><label class="sr-only" for="detail-name">${t('inspector.name')}</label><textarea id="detail-name" class="detail-name" data-field="name" aria-label="${t('inspector.name')}" rows="${expanded?2:1}">${esc(label(item))}</textarea>${status}${taskStatus(item)==='completed'?dateField(item,'completedAt',t('dates.completedAt')):taskStatus(item)==='dropped'?dateField(item,'droppedAt',t('dates.droppedAt')):''}</div>
 <div class="inspector-secondary"><div class="detail-section task-placement"><div class="property-row location-property"><label for="location">${t('inspector.project')}</label><div class="location-control"><button type="button" id="location" role="combobox" aria-haspopup="listbox" aria-expanded="${locationPicker}" aria-controls="location-options" aria-label="${t('inspector.locationAria')}">${esc(parent?label(parent):projectChoices(loc?.kind==='project'?loc.id:undefined).find(c=>c.project.id===loc?.id)?.path??t('ui_main_012'))}</button></div></div>${locationPicker?choicePanel('location',loc?.kind==='project'?loc.id:parent?`task:${parent.id}`:'inbox'):''}</div>
 <div class="detail-section inspector-tag-section"><div class="section-heading"><h2>${t('inspector.tags')}</h2><button class="text-button" id="add-tag">${icon('plus',13)}${t('inspector.addTag')}</button></div><div class="tag-chips inspector-tags">${item.tags.filter(id=>state.entities.tag[id]&&!state.entities.tag[id].deleted).map(id=>`<span class="chip" ${tagChipAttrs(id)}>${tagSymbol(id,12)}${esc(label(state.entities.tag[id]))}<button class="icon-button" data-remove-tag="${esc(id)}" aria-label="${t('inspector.removeTag')} ${esc(label(state.entities.tag[id]))}">${icon('x',13)}</button></span>`).join('')}</div>${tagPicker?choicePanel('tag'):''}</div>
 <div class="detail-section dates-section" id="dates-section">${undatedSpan(item)?`<div class="subtask-span-row"><span>${icon('calendar',13)}${esc(spanText(undatedSpan(item)!))}</span><button type="button" id="fill-planned" class="text-button">${t('subtaskSpan.fill')}</button></div>`:''}${allEmpty?`<button type="button" id="add-date-dueAt" data-add-date="dueAt" class="text-button add-date">${t('inspector.addDates')}</button>`:''}<div class="task-dates" ${allEmpty?'hidden':''}>${dates.map(f=>dateField(item,f,fieldNames[f])).join('').replace(allEmpty?'id="add-date-dueAt"':'__unused__','id="add-empty-date-dueAt"')}<label class="milestone-toggle" for="milestone" title="${t('dates.milestone.hint')}"><span>${t('fieldName.milestone')}</span><input id="milestone" data-field="milestone" type="checkbox" role="switch" ${field(item,'milestone')===true?'checked':''}></label></div></div>
 ${dependencySection(state,item,predecessorPicker)}
 <div class="detail-section url-section" id="url-section">${urlMarkup(item)}</div>
 ${noteMarkup}
 ${attachmentSection(item)}
 <div class="detail-section task-properties">${showEstimate?'':`<button class="text-button add-estimate" id="add-estimate" type="button">${t('inspector.addEstimate')}</button>`}<div class="estimate-editor" ${showEstimate?'':'hidden'}><div class="property-row duration-row"><label for="estimate">${t('inspector.duration')}</label><div class="duration-control"><input id="estimate" name="estimateMinutes" data-field="estimateMinutes" aria-label="${t('inspector.durationAria')}" type="number" min="0" step="1" inputmode="numeric" placeholder="0" value="${esc(field(item,'estimateMinutes')??'')}"><span>${t('inspector.minutes')}</span></div></div><div class="duration-presets" role="group" aria-label="${t('inspector.durationAria')}">${[5,15,30,60,120].map(n=>`<button type="button" id="duration-${n}" data-duration="${n}">${n===120?t('inspector.twoHours'):`${n} ${t('inspector.minutes')}`}</button>`).join('')}</div></div>${placeReminderRow(item)}</div>
 <div class="detail-section repeat-section" id="repeat-section">${field(item,'repeat')?`<h2>${t('repeat.title')}</h2>`:''}${repeatMarkup(item,'task')}</div></div></div>
 <div class="origin-summary"><p>${t('inspector.createdBy')} ${esc(identity(created))}&emsp;<span aria-label="${t('inspector.createdAt')}">${esc(createdAt(item,createdTimes)?.replace('T',' ')??'')}</span></p><p>${t('inspector.modifiedBy')} ${esc(identity(last))} ${esc(relative(last?txTimes.get(last.txId):undefined))}</p>${(()=>{const rid=aiBatchOf(item);return rid?`<button type="button" class="text-button ai-link" data-batch-link="${esc(rid)}">${esc(t('ai.link'))}</button>`:'';})()}</div><details class="detail-section history-section" data-owner="${esc(item.id)}"><summary>${t('inspector.history')}</summary>${Object.entries(item.fields).filter(([f])=>fieldNames[f]).map(([f,v])=>`<p>${esc(fieldNames[f])}: ${esc(identity(v))}</p>`).join('')}</details><div class="detail-actions"><button type="button" class="text-button" id="copy-task-link" data-copy-link="task:${esc(item.id)}">${copyLinkIcon(15)}${t('links.copy')}</button>${item.deleted?'':`<button type="button" class="text-button" id="duplicate-task">${t('duplicate.button')}</button><button type="button" class="text-button" id="to-project">${t('convert.button')}</button>`}<button type="button" class="text-button" id="move-task">${t('inspector.move')}</button><button class="danger-link" data-delete="${esc(item.id)}">${icon(item.deleted?'undo':'trash',14)}${item.deleted?t('ui_main_122'):t('ui_main_123')}</button></div>${expanded?`<div class="expanded-indent">${indentButtons(item.id,'inspector')}</div>`:`<div class="inspector-indent">${indentButtons(item.id,'inspector')}</div>`}</section>`;
}

let paletteReturnKey:string|null=null;
function openPalette(){
 paletteReturnKey=document.activeElement instanceof HTMLElement?focusKey(document.activeElement):null;
 paletteOpen=true;render();document.getElementById('palette-search')?.focus();
}
function closePalette(){
 paletteOpen=false;render();
 const previous=paletteReturnKey?[...app.querySelectorAll<HTMLElement>('button,input,textarea,select,[data-tag-chip]')].find(el=>focusKey(el)===paletteReturnKey):null;
 (previous??document.getElementById('open-palette'))?.focus({preventScroll:true});paletteReturnKey=null;
}
type Command={name:string;action:string;group:string;glyph:string};
function commandMatch(name:string,query:string){const q=query.trim().toLocaleLowerCase();if(!q)return true;let i=0;for(const c of name.toLocaleLowerCase())if(c===q[i])i++;return i===q.length;}
function emphasize(name:string,query:string){const q=query.trim().toLocaleLowerCase();let i=0;return [...name].map(c=>{const matched=i<q.length&&c.toLocaleLowerCase()===q[i];if(matched)i++;return matched?`<strong>${esc(c)}</strong>`:esc(c);}).join('');}
function commands():Command[]{const all:Command[]=[{name:t('cleanup.command'),action:'cleanup',group:t('ui_main_129'),glyph:'check-circle'},...(selected&&!compactLayout()&&state.entities.task[selected]&&!state.entities.task[selected].deleted?[{name:t('inspector.expandEdit'),action:'focusEdit',group:t('ui_main_129'),glyph:'edit'}]:[]),...(selected&&state.entities.task[selected]&&!state.entities.task[selected].deleted?[{name:t('repeat.command'),action:'repeat',group:t('ui_main_129'),glyph:'repeat'}]:[]),...(view.startsWith('project:')&&state.entities.project[view.slice(8)]&&!state.entities.project[view.slice(8)].deleted?[{name:t('duplicate.projectTitle'),action:'duplicateProject',group:t('ui_main_129'),glyph:'copy'}]:[]),{name:t('links.copyCurrent'),action:'copyLink',group:t('ui_main_129'),glyph:'link'},{name:t('onboarding.command'),action:'guide',group:t('ui_main_129'),glyph:'book-open'},...(undoHistory.canUndo?[{name:t('history.undo'),action:'undo',group:t('ui_main_129'),glyph:'undo'}]:[]),...(undoHistory.canRedo?[{name:t('history.redo'),action:'redo',group:t('ui_main_129'),glyph:'redo'}]:[]),{name:t('ui_main_124'),action:'new',group:t('ui_main_125'),glyph:'plus'},{name:t('ui_main_126'),action:'search',group:t('ui_main_127'),glyph:'search'},{name:t('ui_main_128'),action:'move',group:t('ui_main_129'),glyph:'list'},{name:t('swipe.indent'),action:'indent',group:t('ui_main_129'),glyph:'indent'},{name:t('swipe.outdent'),action:'outdent',group:t('ui_main_129'),glyph:'outdent'},...[['inbox',t('ui_main_130'),'inbox'],['calendar',t('ui_main_131'),'calendar'],['flagged',t('ui_main_132'),'flag'],['completed',t('ui_main_133'),'check-circle'],['deleted',t('ui_main_134'),'trash'],['conflicts',t('ui_main_135'),'alert-triangle'],['settings',t('settings.title'),'settings']].map(([id,name,glyph])=>({name,action:`view:${id}`,group:t('ui_main_136'),glyph})),...live('project').map(x=>({name:label(x),action:`view:project:${x.id}`,group:t('ui_main_137'),glyph:'list'})),...live('folder').map(x=>({name:label(x),action:`view:folder:${x.id}`,group:t('sidebar.folders'),glyph:'folder'})),...live('tag').map(x=>({name:label(x),action:`view:tag:${x.id}`,group:t('ui_main_138'),glyph:'tag'})),...items('task').filter(x=>!x.deleted).map(x=>({name:label(x),action:`task:${x.id}`,group:t('ui_main_139'),glyph:'check-circle'}))];return all.filter(x=>commandMatch(x.name,paletteQuery)).slice(0,30);}
function commandRows(){if(!commands().length)return `<p class="palette-empty" role="status">${t('palette.empty')}</p>`;let previous='';return commands().map((x,i)=>{const heading=x.group!==previous?`<h2 class="command-group">${x.group}</h2>`:'';previous=x.group;return `${heading}<button data-command="${esc(x.action)}" class="${i===paletteIndex?'active':''}">${x.glyph==='link'?copyLinkIcon(18):x.glyph==='settings'?settingsIcon(18):icon(x.glyph,18)}<span>${emphasize(x.name,paletteQuery)}</span></button>`;}).join('');}
// Keep drafts, carets and button focus across renders, including remote updates.
let rerendering=false;
function focusKey(el:HTMLElement):string|null{const action=['timelineFold','timelineEvent','timelineCollapse','timelineVisible','timelineCollapseAll','groupFold','taskFold','rowFlag','rowEdit','task','complete','view','taskStatus','removeTag','delete'].find(name=>el.dataset[name]);const base=el.id||(el.dataset.tagChip?`chip:${el.dataset.tagChip}`:'')||(action?`${action}:${el.dataset[action]}`:'')||(el.dataset.entity&&el.dataset.property?`${el.dataset.entity}:${el.dataset.id}:${el.dataset.property}`:'');if(!base)return null;return el.closest('.detail')?`detail:${selected}:${base}`:base;}
// Hold the rail stable while waiting for a touch context menu.
let perspectiveTouch:{id:string;x:number;y:number;timer:number}|null=null,suppressPerspectiveClickUntil=0;
function cancelPerspectiveTouch(){if(perspectiveTouch)clearTimeout(perspectiveTouch.timer);perspectiveTouch=null;}
app.addEventListener('touchstart',event=>{const line=(event.target as HTMLElement).closest<HTMLElement>('.perspective-nav');if(!line||event.touches.length!==1)return;const touch=event.touches[0];cancelPerspectiveTouch();perspectiveTouch={id:line.dataset.navLine!,x:touch.clientX,y:touch.clientY,timer:window.setTimeout(()=>{if(!perspectiveTouch)return;sidebarActions=perspectiveTouch.id;cancelPerspectiveTouch();suppressPerspectiveClickUntil=Date.now()+800;renderDeferred=false;render();document.querySelector<HTMLElement>('.perspective-nav [role="menuitem"]')?.focus();},500)};},{passive:true});
app.addEventListener('touchmove',event=>{const touch=event.touches[0];if(perspectiveTouch&&(!touch||Math.hypot(touch.clientX-perspectiveTouch.x,touch.clientY-perspectiveTouch.y)>10))cancelPerspectiveTouch();},{passive:true});
for(const type of ['touchend','touchcancel'])app.addEventListener(type,()=>{cancelPerspectiveTouch();if(renderDeferred){renderDeferred=false;render();}});
app.addEventListener('click',event=>{if(Date.now()<suppressPerspectiveClickUntil&&(event.target as HTMLElement).closest('.perspective-nav>.rail-item')){event.preventDefault();event.stopImmediatePropagation();}},true);
window.addEventListener('blur',cancelPerspectiveTouch);
// A pending hold freezes redraw; movement cancels the timer and continues into the existing swipe handler.
app.addEventListener('touchstart',event=>{const target=event.target as HTMLElement,row=target.closest<HTMLElement>('[data-row]');if(!row||target.closest('[data-tag-chip],button:not(.task-open),input,textarea')||event.touches.length!==1)return;const touch=event.touches[0];cancelTaskHold();taskHold={row,id:row.dataset.row!,x:touch.clientX,y:touch.clientY,timer:window.setTimeout(()=>{if(!taskHold)return;const held=taskHold;cancelTaskHold();suppressTaskClickUntil=Date.now()+900;held.row.draggable=false;held.row.dispatchEvent(new Event('touchcancel',{bubbles:true}));renderDeferred=false;openTaskMenu(held.row,held.x,held.y);},500)};},{capture:true,passive:true});
app.addEventListener('touchmove',event=>{const touch=event.touches[0];if(taskHold&&(!touch||event.touches.length!==1||Math.hypot(touch.clientX-taskHold.x,touch.clientY-taskHold.y)>10))cancelTaskHold();},{capture:true,passive:true});
for(const type of ['touchend','touchcancel'])app.addEventListener(type,()=>{cancelTaskHold();if(renderDeferred&&!isSwiping()){renderDeferred=false;render();}},true);
app.addEventListener('click',event=>{if(Date.now()<suppressTaskClickUntil&&(event.target as HTMLElement).closest('[data-row]')){event.preventDefault();event.stopImmediatePropagation();}},true);
app.addEventListener('dragstart',event=>{if(taskHold||(event.target as HTMLElement).closest('[data-row]')&&taskMenu)event.preventDefault();},true);
window.addEventListener('blur',cancelTaskHold);
document.addEventListener('pointerdown',event=>{if(taskMenu&&!(event.target as HTMLElement).closest('.task-context-menu'))closeTaskMenu(false);},true);
// Capture chip touches before the row swipe recognizer; suppress native selection and dragging.
let chipTouch:{chip:HTMLElement;x:number;y:number;timer:number}|null=null,suppressChipClickUntil=0;
const cancelChipTouch=()=>{if(chipTouch)clearTimeout(chipTouch.timer);chipTouch=null;};
app.addEventListener('touchstart',event=>{const chip=(event.target as HTMLElement).closest<HTMLElement>('[data-tag-chip]');if(!chip||event.touches.length!==1)return;event.stopPropagation();const touch=event.touches[0];cancelChipTouch();chipTouch={chip,x:touch.clientX,y:touch.clientY,timer:window.setTimeout(()=>{if(!chipTouch)return;const {chip,x,y}=chipTouch;suppressChipClickUntil=Date.now()+800;cancelChipTouch();renderDeferred=false;openTagMenu(chip,x,y);},500)};},{capture:true,passive:true});
app.addEventListener('touchmove',event=>{if(!(event.target as HTMLElement).closest('[data-tag-chip]'))return;event.stopPropagation();const touch=event.touches[0];if(chipTouch&&(!touch||Math.hypot(touch.clientX-chipTouch.x,touch.clientY-chipTouch.y)>10))cancelChipTouch();},{capture:true,passive:true});
for(const type of ['touchend','touchcancel'])app.addEventListener(type,event=>{if((event.target as HTMLElement).closest('[data-tag-chip]'))event.stopPropagation();cancelChipTouch();if(renderDeferred){renderDeferred=false;render();}},true);
app.addEventListener('dragstart',event=>{if((event.target as HTMLElement).closest('[data-tag-chip]'))event.preventDefault();},true);
app.addEventListener('click',event=>{if(Date.now()<suppressChipClickUntil&&(event.target as HTMLElement).closest('[data-tag-chip]')){event.preventDefault();event.stopImmediatePropagation();}},true);
document.addEventListener('pointerdown',event=>{if(tagMenu&&!((event.target as HTMLElement).closest('.tag-context-menu')))closeTagMenu(false);},true);
window.addEventListener('blur',cancelChipTouch);
let renderDeferred=false;
// IME (注音、拼音、日文): redrawing mid-composition destroys the candidate window, so hold redraws and
// input handling until the composition ends, then replay one input event with the committed text.
let composing=false,compositionOwner:EventTarget|null=null;
function clearComposition(){composing=false;compositionOwner=null;}
function editableTarget(target:EventTarget|null){return target instanceof HTMLElement&&Boolean(target.closest('input,textarea,select,[contenteditable="true"]'));}
function recoverComposition(){if(composing&&(!(compositionOwner instanceof Node)||!compositionOwner.isConnected||document.activeElement!==compositionOwner))clearComposition();}
// By key position, so 注音 (where [ ] type 「 」) and other layouts keep the single-key shortcuts.
function shortcutKey(event:KeyboardEvent){
 if(editableTarget(event.target)||event.metaKey||event.ctrlKey||event.altKey)return event.key;
 return ({KeyN:'n',KeyF:'f',Slash:event.shiftKey||event.key==='?'?'?':'/',Space:' ',Backspace:'Backspace',...(event.shiftKey?{}:{BracketLeft:'[',BracketRight:']'})} as Record<string,string>)[event.code]??event.key;
}
// Run before app/window handlers, including when an IME lost its ending events.
window.addEventListener('keydown',event=>{recoverComposition();if(!editableTarget(event.target))clearComposition();},true);

document.addEventListener('compositionstart',event=>{composing=true;compositionOwner=event.target;},true);
// A canceled IME session may blur without compositionend. Release its render lock
// before navigation removes the input; do not redraw inside the pointer's focusout.
document.addEventListener('focusout',event=>{if(event.target===compositionOwner){composing=false;compositionOwner=null;if(renderDeferred)queueMicrotask(()=>{if(renderDeferred&&!composing&&!isDragging()&&!isSwiping()){renderDeferred=false;render();}});}},true);
document.addEventListener('compositionend',event=>{if(event.target!==compositionOwner)return;compositionOwner=null;composing=false;event.target?.dispatchEvent(new Event('input',{bubbles:true}));if(renderDeferred&&!isDragging()&&!isSwiping()){renderDeferred=false;render();}},true);
watchDrags(()=>{if(renderDeferred){renderDeferred=false;render();}});
// Timeline pointer drags hold renders too (timelinePointerDrag); catch up when one ends.
document.addEventListener('timeline-pointer-end',()=>{if(renderDeferred&&!isDragging()&&!timelinePointerDrag()&&!isSwiping()&&!composing){renderDeferred=false;render();}});
setupSwipe(app,{blocked:isDragging,available:id=>{const available=taskIndentAvailability(id);return available&&view!=='deleted'?{...available,complete:true}:null;},completed:id=>finishedTask(state.entities.task[id]),execute:(id,action)=>{
 const item=state.entities.task[id];if(!item||item.deleted)return;
 if(action==='complete')complete(item);
 else if(action==='delete')removeItem('task',item);
 else indentTask(action==='outdent',id);
},end:()=>{renderDeferred=false;render();}});

let cacheRenderPhase:string|null=null;
// The timeline sizes its days from the width measured before the redraw; opening or closing the task detail changes
// that width, so draw once more when it moved (otherwise the chart stays as narrow, or as wide, as before).
let timelineDrawnWidth=0;
function render(){const started=perfStart();try{renderInternal();if(timelineActive()&&!isDragging()&&!document.body.classList.contains('timeline-dragging')&&Math.abs(timelineAvailable()-timelineDrawnWidth)>8)renderInternal();}finally{perfEnd('render',started);if(cacheRenderPhase)perfEnd(cacheRenderPhase,started);}}
function renderInternal(){if(settingsPage!=='ai-notes')aiNotesVisit=false;recoverComposition();if(pickerOwner!==selected){pickerOwner=selected;locationPicker=false;tagPicker=false;predecessorPicker={open:false,query:'',active:''};for(const draft of Object.values(choiceDraft)){draft.query='';draft.active='';}}if(placeMapBusy()||isDragging()||timelinePointerDrag()||isSwiping()||chipTouch||perspectiveTouch||taskHold||composing){renderDeferred=true;return;}if(focusOn&&!inFocus(view))followFocus();const viewChanged=lastRenderedView!==view;lastRenderedView=view;if(scopeDestinationKey&&!mobileCapture){const input=app.querySelector<HTMLInputElement>('#new-task');if(input)scopeNewTaskDraft=input.value;}const active=document.activeElement as HTMLElement|null;const editable=active&&['INPUT','TEXTAREA','SELECT'].includes(active.tagName)&&(active as HTMLInputElement).type!=='checkbox'?active as HTMLInputElement:null;const key=active&&(editable||active.tagName==='BUTTON'||active.dataset.tagChip)?focusKey(active):null;const draft=editable?.value,start=editable&&'selectionStart' in editable?editable.selectionStart:null,end=editable&&'selectionEnd' in editable?editable.selectionEnd:null;
 // A full redraw recreates the panes: keep scroll positions and replay the inspector's slide-in only when it first opens.
 const panes='.content,.detail,.sidebar nav,.perspective-rail,.perspective-rule-dialog,.perspective-editor-controls,.perspective-preview',paneKey=(el:HTMLElement)=>el.classList.contains('detail')?`detail:${selected}:${entityInfoOpen}`:el.classList.contains('content')?`content:${view}`:el.classList.contains('perspective-rule-dialog')?'editor-dialog':el.classList.contains('perspective-editor-controls')?'editor-controls':el.classList.contains('perspective-preview')?'editor-preview':el.classList.contains('perspective-rail')?'rail':'nav';
 rememberTimeline();
 const extra=app.querySelector<HTMLDetailsElement>('.tag-extra');if(extra?.dataset.owner){extra.open?tagExtrasOpen.add(extra.dataset.owner):tagExtrasOpen.delete(extra.dataset.owner);}
 const previousHistory=app.querySelector<HTMLDetailsElement>('.history-section'),historyOwner=previousHistory?.dataset.owner,historyOpen=previousHistory?.open;
 const previousStrip=app.querySelector<HTMLElement>('.calendar-view-strip'),stripLeft=previousStrip?.scrollLeft??0,stripWidth=previousStrip?.clientWidth??0,stripScope=previousStrip?.dataset.calendarViewScope;
 const undatedScrolls=new Map([...app.querySelectorAll<HTMLElement>('.timeline-undated-scroll')].map(el=>[el.id,el.scrollTop]));
 const hadDetail=Boolean(app.querySelector('.detail')),scrolls=new Map([...app.querySelectorAll<HTMLElement>(panes)].map(el=>[el.dataset.paneKey,el.scrollTop]));
 rerendering=true;try{renderNow();}finally{rerendering=false;}
 const strip=app.querySelector<HTMLElement>('.calendar-view-strip');if(strip){strip.scrollLeft=stripLeft;if(strip.dataset.calendarViewScope!==stripScope||strip.clientWidth!==stripWidth){revealCalendarViewDate(strip);requestAnimationFrame(()=>{if(strip.isConnected)revealCalendarViewDate(strip);});}}

 for(const input of app.querySelectorAll<HTMLInputElement>('input:not([type=password]):not(#password):not(#username):not([autocomplete="username"]):not([autocomplete="one-time-code"])')){input.autocomplete='off';input.setAttribute('data-1p-ignore','');input.setAttribute('data-lpignore','true');}
 // A native file picker may outlive this DOM tree. Bind to the input itself so
 // its eventual change still uploads to its original task after a redraw/navigation.
 for(const input of app.querySelectorAll<HTMLInputElement>('[data-attachment-input]'))input.addEventListener('change',()=>{
  const taskId=input.dataset.attachmentInput;if(!taskId||!input.files)return;
  const files=[...input.files];input.value='';void addAttachments(taskId,files);
 });
 bindTimelineDetails(app);
 mountPlaceMap(app,(id,point)=>void pinTag(id,point));
 const timeline=app.querySelector<HTMLElement>('.timeline-scroll');if(timeline){timeline.dataset.timelineKey=timelineKey();const previous=timelineScrolls.get(timelineKey());if(previous){timeline.scrollLeft=previous.left;timeline.scrollTop=previous.top;}updateTimelineEdges(timeline);timeline.addEventListener('scroll',()=>{rememberTimeline();updateTimelineEdges(timeline);},{passive:true});timeline.addEventListener('timeline-rows',()=>updateTimelineEdges(timeline));}
 for(const el of app.querySelectorAll<HTMLElement>('.timeline-undated-scroll'))el.scrollTop=undatedScrolls.get(el.id)??0;
 refreshTimelineVirtual(app,timelineRevealPending);

 for(const area of app.querySelectorAll<HTMLTextAreaElement>('textarea.detail-name')){area.style.height='auto';area.style.height=`${Math.min(180,area.scrollHeight)}px`;}
 if(hadDetail)app.querySelector('.detail')?.classList.add('no-enter');
 const nextHistory=app.querySelector<HTMLDetailsElement>('.history-section');if(nextHistory&&nextHistory.dataset.owner===historyOwner)nextHistory.open=Boolean(historyOpen);
 for(const el of app.querySelectorAll<HTMLElement>(panes)){el.dataset.paneKey=paneKey(el);const top=scrolls.get(el.dataset.paneKey);if(top)el.scrollTop=top;}
 if(timelineRevealPending){const row=app.querySelector<HTMLElement>(`[data-timeline-task="${CSS.escape(timelineRevealPending)}"],[data-unscheduled-task="${CSS.escape(timelineRevealPending)}"]`);if(row){const content=app.querySelector<HTMLElement>('.content');if(content){const a=row.getBoundingClientRect(),b=content.getBoundingClientRect();if(a.top<b.top||a.bottom>b.bottom)content.scrollTop+=a.top-b.top-content.clientHeight/2;}rememberTimeline();/* Calendar rows grow when their events arrive and push tasks down: keep revealing until they have loaded. */if(!app.querySelector('.timeline-toolbar [role="status"].muted'))timelineRevealPending=null;}}
 const perspectiveMenu=app.querySelector<HTMLElement>('.perspective-nav .sidebar-actions');if(perspectiveMenu){const anchor=perspectiveMenu.parentElement!.getBoundingClientRect();perspectiveMenu.style.top=`${Math.max(8,Math.min(anchor.top,innerHeight-perspectiveMenu.offsetHeight-8))}px`;}
 if(taskMenu)app.insertAdjacentHTML('beforeend',taskMenuMarkup());
 if(tagMenu)app.insertAdjacentHTML('beforeend',tagMenuMarkup());
 if(picker)requestAnimationFrame(positionCalendar);
 queueMicrotask(updateMobileKeyboard);
 const focusModal=app.querySelector<HTMLElement>('.focus-scrim');if(focusModal)for(const child of app.querySelectorAll<HTMLElement>('.workspace > *'))if(!child.contains(focusModal)&&!child.matches('.modal-scrim,.link-scrim,.toast'))child.inert=true;
 const palette=app.querySelector('.palette');if(palette)for(const child of app.querySelectorAll<HTMLElement>('.workspace > *'))if(!child.contains(palette))child.inert=true;
 const modal=app.querySelector('.perspective-rule-dialog');if(modal)for(const child of app.querySelectorAll<HTMLElement>('.workspace > *'))if(!child.contains(modal))child.inert=true;
 if(!key){if(focusModal&&!focusModal.contains(document.activeElement))document.getElementById('detail-name')?.focus({preventScroll:true});return;}const next=[...app.querySelectorAll<HTMLInputElement>('input,textarea,select,button,[data-tag-chip]')].find(el=>focusKey(el)===key);if(!next)return;// The new-task box belongs to its view: a half-typed action must not follow into the next one.
 if(draft!==undefined&&!next.closest('.perspective-rule-dialog')&&!(viewChanged&&next.id==='new-task')&&next.value!==draft)next.value=draft;next.focus({preventScroll:true});try{if(start!==null&&end!==null)next.setSelectionRange(start,end);}catch{/* type without selection API */}}
function renderNow(){
 perfRecord('render-commit',0);
 document.body.dataset.sync=status;
 fitTimelineToScope();prepareTimelineSelection();
 ensureCalendars();
 if(token&&view==='settings'&&!notificationLoading&&Date.now()-notificationAt>60000)void loadNotifications();
  availabilityResult=token?taskAvailability(state,{now:floatingNow()}):null;
  parentSpans=token?subtaskSpans(state,floatingNow()):new Map();
 if(review&&!reviewCurrent())review=null;
 if(!token){app.innerHTML=loginMarkup();return;}
 const allTasks=visibleTasks(),tasks=overdueOnly&&!view.startsWith('perspective:')?allTasks.filter(task=>isOverdue(task,floatingNow())):allTasks,deletedCount=tasks.length+(['project','folder','tag'] as Entity[]).reduce((n,kind)=>n+items(kind).filter(item=>inTrash(item,trashClock())).length,0),titles:Record<string,string>={review:t('review.title'),places:t('places.title'),timeline:t('timeline.title'),settings:settingsTitle(),inbox:t('ui_main_147'),calendar:t('ui_main_148'),flagged:t('ui_main_149'),completed:t('ui_main_150'),deleted:t('ui_main_151'),conflicts:t('ui_main_152')};const entity=view.startsWith('perspective:')?'perspective':view.startsWith('project:')?'project':view.startsWith('tag:')?'tag':view.startsWith('folder:')?'folder':null;const target=entity?state.entities[entity][view.split(':')[1]]:null;const focusTask=focusRootTask();const title=focusTask?label(state.entities.task[focusTask]):titles[isCalendarView(view)?'calendar':view]??(target?label(target):t('ui_main_153'));const found=(r=>({active:r.active,deleted:r.deleted.filter(item=>inTrash(item,trashClock()))}))(searchItems(items('task'),searchQuery));const compact=compactLayout(),editing=focusEdit&&Boolean(selected&&state.entities.task[selected])&&view!=='settings',inlineInfo=compact&&entityInfoOpen&&!selected&&Boolean(target&&entity),showInspector=!editing&&view!=='settings'&&Boolean(selected||entityInfoOpen)&&!inlineInfo&&(compact||!inspectorHidden);
 app.innerHTML=`${t('ui_main_154')}${compact&&showInspector?'inspector-open':''}${sidebarHidden?' sidebar-hidden':''}${timelineActive()?' timeline-view':''}" style="--sidebar-width:${sidebarWidth}px;--inspector-width:${inspectorWidth}px"><div class="scrim ${menuOpen?'visible':''}" data-close-menu="1"></div>${sidebarMarkup()}${splitter('sidebar',sidebarWidth)}<main id="main" class="content">${compact&&syncAbnormal()?`<div class="mobile-sync" role="status">${syncAbnormal()?syncStatusMarkup(true):`<span>${t('settings.noPending')}</span>`}</div>`:''}${editing?`<header class="topbar focus-page-head"><h1>${t('inspector.editPage')}</h1><p class="muted">${esc(title)}</p></header>`:pageHeader(title,tasks,found,deletedCount,target,entity)}${inlineInfo?`<div class="mobile-entity-card">${headerEditor(target!,entity as Entity)}</div>`:''}${editing?inspector(state.entities.task[selected!]):`<section class="list-pane ${view==='settings'?'settings-pane':''} ${isCalendarView(view)&&!searchQuery?'calendar-view-pane':''} ${timelineActive()?'timeline-pane':''}">${scopedView()&&!searchQuery?perspectiveSelectionSummary():''}${scopedView()?'':outlineFoldBar()}${!siblingAfter&&view!=='settings'&&view!=='review'&&view!=='places'&&(view!=='timeline'||scopeSelection)&&!isCalendarView(view)&&!searchQuery&&view!=='deleted'&&view!=='conflicts'&&view!=='completed'?newTaskForm():''}<div class="task-list">${view==='settings'?settingsBody():searchQuery?`${found.active.length?found.active.map(x=>row(x)).join(''):found.deleted.length?'':empty()}${found.deleted.map(x=>`${row(x)}${t('ui_main_187')}${esc(identity(latest(x)))}${t('ui_main_188')}${esc(date(txTimes.get(latest(x)?.txId??'')))}${t('ui_main_189')}`).join('')}`:listBody(tasks)}</div></section>`}</main>${showInspector?`${splitter('inspector',inspectorWidth)}${selected&&state.entities.task[selected]?inspector(state.entities.task[selected]):entityInfoOpen&&target&&entity?headerEditor(target,entity):''}`:''}${moveMenu?`${t('ui_main_191')}${moveProjectId?live('folder').map(f=>`<button data-move-folder="${esc(f.id)}">${esc(label(f))}</button>`).join(''):moveDestinations()}</section></div>`:''}${paletteOpen?`${t('ui_main_193')}<div class="section-heading"><h2 class="palette-title">${t('palette.title')}</h2><button type="button" class="icon-button" id="close-palette" aria-label="${t('shortcuts.close')}">${icon('x',16)}</button></div><div class="palette-input">${icon('search')}${t('ui_main_194')}${esc(paletteQuery)}"></div><div class="palette-results">${commandRows()}</div></section></div>`:''}${icalDeleteMarkup()}${duplicateMarkup()}${convertMarkup()}${mobileBarMarkup()}${mobileCaptureMarkup()}${mobileMoreMarkup()}${manualLinkMarkup()}${perspectiveDialog()}${helpOpen?shortcutHelp():''}${deleteDialog?`${t('ui_main_196')}${esc(label(state.entities[deleteDialog.entity][deleteDialog.id]))}${t('ui_main_197')}${Object.entries(opCounts(deleteDialog.ops)).filter(([,n])=>n).map(([kind,n])=>cascadeCount(kind as Entity,n)).join(t('ui_main_202'))}${t('ui_main_203')}`:''}${logoutDialog?`${t('ui_main_204')}${pending.length?`${t('ui_main_205')}${pending.length}${t('ui_main_206')}`:t('ui_main_207')}${t('ui_main_208')}`:''}${toast?`<div class="toast ${toast.error?'error-toast':''}" role="status" aria-live="polite"><span>${esc(toast.message)}</span>${toast.undo?t('ui_main_209'):''}${t('ui_main_210')}${icon('x',16)}</button></div>`:''}</div>`;
 dragCleanup?.();dragCleanup=setupDrag(app,{state:()=>state,view:()=>view,selected:()=>[...app.querySelectorAll<HTMLElement>('[data-row]')].map(el=>el.dataset.row!).filter(id=>selectedTasks.has(id)),commit:commitMove,switchLibrary:switchDragLibrary});
 app.querySelectorAll<HTMLElement>('.task-row.is-title-editing').forEach(row=>{row.draggable=false;});
 // The browser tab names what is on screen, so several open tabs can be told apart.
 const scoped=scopedView()&&scopeSelection?state.entities[scopeSelection.kind]?.[scopeSelection.id]:undefined;
 const page=searchQuery?t('ui_main_180'):scoped&&!scoped.deleted?t('tabTitle.scoped',{view:title,scope:label(scoped)}):title;
 const next=`${page} · ${APP_NAME}`;if(document.title!==next)document.title=next;
}
async function api(path:string,init:RequestInit={}){const response=await fetch(path,{...init,headers:{Authorization:`Bearer ${token}`,...(init.headers??{})}});updateClock(response);if(response.status===401){reset(t('ui_main_211'));throw new Error(t('ui_main_212'));}if(response.status===403&&(await response.clone().json().catch(()=>({})) as {error?:string}).error==='password_reset_required'){if(view!=='settings')navigate('settings');throw new Error('password_reset_required');}return response;}
function reset(message=''){clearComposition();clearAiNotes();aiNotesVisit=false;void txCache?.dispose();txCache=null;cacheLoaded=false;cacheTail=null;clearAuth();clearAttachmentUrls();uploads.clear();resetCleanup();notificationSettings=null;notificationDraft=null;notificationLoading=false;notificationBusy=false;notificationAt=0;notificationError=false;icalDraft={name:'',url:'',color:perspectiveColors[0]};icalGeneration++;icals=null;icalsLoading=false;icalLoadedAt=0;icalLoadError=false;eventCache.clear();eventLoading.clear();icalReplace=null;icalDelete=null;icalReplacementUrl='';undoHistory.clear();socket?.close();socket=null;if(reconnect)clearTimeout(reconnect);token='';deviceId='';save(tokenKey,'');save(deviceKey,'');pending=[];save(pendingKey,'');confirmed=replay([]);state=replay([]);createdTimes.clear();cursor=0;devicesCheckedAt=0;devices=new Map();loginMessage=message;render();}
// A notice that arrives while a pull is in flight may name a transaction that pull already missed,
// so flag it and pull once more instead of reusing the in-flight result.
let pullAgain=false,devicesCheckedAt=0;
const DEVICE_CHECK_MS=5*60*1000;
function clearConfirmed(){confirmed=replay([]);batches.clear();batchOfTx.clear();cursor=0;cacheTail=null;lastHlc=null;txTimes.clear();createdTimes.clear();}
function applyConfirmed(tx:StoredTransaction){trackBatch(batches,confirmed,tx);if(tx.requestId&&!tx.requestId.startsWith('undo:'))batchOfTx.set(tx.id,tx.requestId);applyInPlace(confirmed,tx);txTimes.set(tx.id,writtenAt(tx));recordCreated(createdTimes,tx);lastHlc=selectHlc([lastHlc,tx.hlc],Date.now()+(Math.abs(offsetMs)>300000?offsetMs:0));cursor=tx.seq;}
async function pull(){
 if(pulling){pullAgain=true;return pulling;}
 document.body.dataset.syncing='true';
 const loadStart=perfStart(),sessionToken=token,cache=txCache;
 pulling=(async()=>{try{
  if(!cacheLoaded){
   cacheLoaded=true;
   const cacheReadStart=perfStart();
   const cached=await cache?.load()??[];
   perfEnd('cache-read',cacheReadStart);
   const replayStart=perfStart();
   if(token!==sessionToken)return;
   try{for(const tx of cached){applyConfirmed(tx);cacheTail=tx;}}catch{clearConfirmed();await cache?.clear();}
   perfEnd('cache-replay',replayStart);
   if(cursor){cacheRenderPhase='cache-first-render';rebuild();cacheRenderPhase='cache-second-render';}
  }
  if(cacheTail){
   const validationStart=perfStart();
   const response=await api(`/v1/tx?after=${cursor-1}&limit=1`);
   if(!response.ok)throw new Error('cache validation');
   const probe=await response.json() as PullResult;
   perfEnd('cache-validate',validationStart);
   if(token!==sessionToken)return;
   if(probe.head<cursor||probe.transactions[0]?.id!==cacheTail.id){clearConfirmed();await cache?.clear();rebuild();}
   cacheTail=null;
  }
  do{
   const incrementalStart=perfStart();
   pullAgain=false;
   let applied=0;
   do{
    const fetchStart=perfStart();
    const response=await api(`/v1/tx?after=${cursor}&limit=500`);
    if(!response.ok)throw new Error(`${t('ui_main_213')}${response.status}`);
    const text=perfEnabled?await response.text():null;
    perfEnd('fetch',fetchStart);
    const parseStart=perfStart();
    const page=(text===null?await response.json():JSON.parse(text)) as PullResult;
    perfEnd('json',parseStart);
    if(token!==sessionToken)return;
    if(page.head<cursor){clearConfirmed();await cache?.clear();applied++;continue;}
    perfRecord('page',0,{bytes:text===null?0:new TextEncoder().encode(text).byteLength,transactions:page.transactions.length});
    applied+=page.transactions.length;
    const applyStart=perfStart();
    for(const tx of page.transactions as StoredTransaction[]){
     applyConfirmed(tx);
    }
    perfEnd('apply',applyStart);
    await cache?.append(page.transactions);
    if(token!==sessionToken)return;
    if(!page.hasMore)break;
    if(!page.transactions.length)throw new Error(t('ui_main_214'));
   }while(true);
   const beforePending=pending.length;
   pending=pending.filter(p=>!confirmed.transactions[p.tx.id]);
   const pendingChanged=beforePending!==pending.length;
   if(pendingChanged)persistPending();
   let devicesChanged=false;
   if(applied||Date.now()-devicesCheckedAt>=DEVICE_CHECK_MS){
    const response=await api('/v1/devices');
    if(response.ok){
     const next=await response.json() as Device[];
     devicesChanged=JSON.stringify([...devices.values()])!==JSON.stringify(next);
     devices=new Map(next.map(d=>[d.id,d]));devicesCheckedAt=Date.now();
    }
   }
   perfEnd('incremental-pull',incrementalStart);
   lastSync=new Date().toISOString();
   // Device names are only displayed in the open inspector/history. An empty
   // warm pull must not repaint the entire list just to populate that map.
   if(applied||pendingChanged)rebuild();else if(devicesChanged&&(selected||entityInfoOpen||view==='conflicts'))render();
   // Include notices received during the asynchronous device check as well.
  }while(pullAgain);
  cacheRenderPhase=null;
  perfFirstLoad(loadStart);
 }catch(error){if(token){status='reconnecting';render();}throw error;}})();
 try{await pulling;}finally{cacheRenderPhase=null;pulling=null;delete document.body.dataset.syncing;}
}
async function sendPending(){if(sending||!token||!deviceId)return sending;sending=(async()=>{while(pending.length&&token){const entry=pending[0];try{const response=await api('/v1/tx',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({transactions:[entry.tx]})});if(response.ok){await pull();continue;}if(response.status>=400&&response.status<500){const result=dependentDrop(pending,entry.tx.id);pending=result.kept;persistPending();errorMessage=`${t('ui_main_215')}${entry.action}${t('ui_main_216')}${result.dropped.length}${t('ui_main_217')}${response.status}${t('ui_main_218')}`;notify(errorMessage,undefined,true);rebuild();continue;}throw new Error(`${t('ui_main_219')}${response.status}`);}catch{status='reconnecting';render();break;}}})();try{await sending;}finally{sending=null;}}
// Every edit records how to put it back; undo and redo are ordinary transactions so they sync too.
const undoHistory=new History();
function undoRedo(kind:'undo'|'redo'){const entry=kind==='undo'?undoHistory.undo(state):undoHistory.redo(state);if(!entry){notify(t(kind==='undo'?'history.nothingToUndo':'history.nothingToRedo'));return;}enqueue(entry.undo,entry.label,false);notify(`${t(kind==='undo'?'history.undone':'history.redone')}${entry.label}`);}
function enqueue(ops:Op[],action:string,record=true,requestId?:string){if(!deviceId){notify(t('ui_main_220'),undefined,true);return;}if(record)undoHistory.record(state,ops,action);const now=Date.now()+(Math.abs(offsetMs)>300000?offsetMs:0);const tx=makeTransaction(state,ops,lastHlc,now,deviceId,requestId);lastHlc=tx.hlc;pending.push({tx,action});persistPending();rebuild();void sendPending();}
async function connect(){if(!token)return;try{const response=await api('/v1/ws-ticket',{method:'POST'});if(!response.ok)throw new Error('ticket');const {ticket}=await response.json() as {ticket:string};const url=new URL(`/v1/ws?ticket=${encodeURIComponent(ticket)}`,location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';socket=new WebSocket(url);socket.onopen=()=>{status='live';refreshSyncStatus();void pull().then(sendPending).then(locatePlacesIfAllowed).catch(()=>{});};socket.onmessage=event=>{try{if(JSON.parse(String(event.data)).type==='head')void pull().then(sendPending).catch(()=>{});}catch{/* invalid notice */}};socket.onclose=event=>{if(!token)return;if(event.code===4401){void pull().catch(()=>{});return;}status='reconnecting';render();reconnect=window.setTimeout(()=>{void pull().then(sendPending).catch(()=>{});void connect();},5000);};}catch{if(token){status='reconnecting';render();reconnect=window.setTimeout(()=>void connect(),5000);}}}
// Field names in undo and status messages.
const fieldLabel=(name:string)=>{const key=`fieldName.${name}`,text=t(key);return text===key?name:text;};
function setField(entity:Entity,id:string,name:string,next:unknown){const item=state.entities[entity][id];if(!item||JSON.stringify(field(item,name)??null)===JSON.stringify(next))return;
 // A task's new planned start carries the planned end along (core plannedStartFields), one undoable step. Here so the
 // typed field and the calendar picker both do it (2026-11-14: the picker path missed it, end ended before start).
 if(entity==='task'&&(name==='plannedAt'||name==='plannedEndAt')){const f:{plannedAt?:string|null;plannedEndAt?:string|null}=name==='plannedAt'?plannedStartFields(item,next as string|null):plannedEndFields(item,next as string|null);
  if(f.plannedAt!==undefined&&f.plannedEndAt!==undefined){enqueue([{op:'set',entity,id,field:'plannedAt',value:f.plannedAt},{op:'set',entity,id,field:'plannedEndAt',value:f.plannedEndAt}],`${t('ui_main_221')}${fieldLabel(name)}`);return;}}
enqueue([{op:'set',entity,id,field:name,value:next}],`${t('ui_main_221')}${fieldLabel(name)}`);}
// A task with a place tag picks when the iPhone's place reminder fires and how close counts (docs/places.md).
function placeReminderRow(item:Item):string{
 if(!item.tags.some(id=>!state.entities.tag[id]?.deleted&&tagKind(state,id)==='place'))return '';
 const rule=(field(item,'placeReminder')??DEFAULT_PLACE_REMINDER) as PlaceReminder;
 const opt=(value:string|number,label:string,on:boolean)=>`<option value="${value}" ${on?'selected':''}>${esc(label)}</option>`;
 return `<div class="property-row place-reminder-row"><label for="place-when">${t('inspector.placeReminder')}</label><div class="place-reminder-control"><select id="place-when" data-place-reminder="when">${opt('arrive',t('inspector.placeArrive'),rule.when==='arrive')}${opt('leave',t('inspector.placeLeave'),rule.when==='leave')}</select><select id="place-meters" data-place-reminder="meters" aria-label="${t('inspector.placeReminder')}">${PLACE_REMINDER_METERS.map(m=>opt(m,t('inspector.placeMeters',{meters:m}),rule.meters===m)).join('')}</select></div></div>`;
}
app.addEventListener('change',event=>{const input=event.target as HTMLSelectElement;if(!input.dataset?.placeReminder||!selected)return;const item=state.entities.task[selected];if(!item)return;const rule={...((field(item,'placeReminder')??DEFAULT_PLACE_REMINDER) as PlaceReminder)};if(input.dataset.placeReminder==='when')rule.when=input.value==='leave'?'leave':'arrive';else rule.meters=Number(input.value);setField('task',item.id,'placeReminder',rule);});
function saveField(input:HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement){if(!selected)return;const item=state.entities.task[selected],name=input.dataset.field;if(!item||!name)return;let next:unknown;if(name==='flagged'||name==='milestone')next=(input as HTMLInputElement).checked;else if(name==='location')next=input.value==='inbox'?{kind:'inbox'}:{kind:'project',id:input.value};else if(name==='url'){next=normalizeUrl(input.value);if(next===undefined){invalidUrls.set(item.id,input.value);render();return;}invalidUrls.delete(item.id);if(next===null)urlExpanded.delete(item.id);}else if(name==='estimateMinutes'){if(!input.checkValidity())return;next=input.value===''?null:Number(input.value);}else if(['dueAt','deferAt','plannedAt','plannedEndAt','completedAt','droppedAt'].includes(name)){next=parseDateInput(input.value,DEFAULT_TIMES[name]);if(next===undefined){invalidDates.set(`task:${item.id}:${name}`,{text:input.value,base:String(field(item,name)??'')});return;}invalidDates.delete(`task:${item.id}:${name}`);}else next=input.value;
 setField('task',item.id,name,next);}
function changeEntity(input:HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement){const {entity,id,property}=input.dataset;if(!entity||!id||!property)return;let next:unknown=input.value;if(property==='dueAt'){next=parseDateInput(input.value,DEFAULT_TIMES.dueAt);if(next===undefined){invalidDates.set(`${entity}:${id}:${property}`,{text:input.value,base:String(state.entities[entity as Entity]?.[id]?.fields[property]?.value??'')});render();return;}invalidDates.delete(`${entity}:${id}:${property}`);}else if(['folderId','parentId'].includes(property))next=input.value||null;if(property==='reviewIntervalDays')next=input.value===''?null:Number(input.value);if(property==='reviewOff'){const off=!(input as HTMLInputElement).checked;if((field(state.entities.project[id],'reviewOff')===true)!==off)enqueue(reviewOffOps(id,off,reviewToday()),`${t('ui_main_221')}${t('review.title')}`);return;}if(property==='nextReviewAt'){next=validDay(input.value)?input.value:null;}if(property==='parentId'&&next){let cursor=String(next);while(cursor){if(cursor===id){notify(t('ui_main_222'),undefined,true);render();return;}cursor=String(field(state.entities[entity as Entity][cursor],'parentId')??'');}}// Completing or dropping a repeating project creates its next occurrence in the same transaction.
if(entity==='project'&&property==='status'&&field(state.entities.project[id],'status')!==next){setProjectStatus(id,String(next));return;}
setField(entity as Entity,id,property,next);}
function setTaskStatus(item:Item,next:TaskStatus){const prev=taskStatus(item);if(prev===next)return;if(['completed','dropped'].includes(next)){if(!finishedTask(item)&&cleanupEnabled()&&visibleTasks().some(row=>row.id===item.id)){justCompleted.add(item.id);completionBefore.set(item.id,item);}}else{justCompleted.delete(item.id);completionBefore.delete(item.id);clearingCompleted.delete(item.id);}const ops=taskUpdateOps(state,item.id,'status',next,floatingNow());enqueue(ops,`${t('ui_main_223')}${label(item)}${t('ui_main_224')}`);}
function complete(item:Item){const prev=taskStatus(item),next=finishedTask(item)?'active':'completed';const oldCompleted=field(item,'completedAt')??null,oldDropped=field(item,'droppedAt')??null;const created=next==='completed'?nextOccurrenceOps(state,item.id,floatingNow(),floatingNow()).filter(op=>op.op==='create'||op.op==='restore').map(op=>(op as {id:string}).id):[];setTaskStatus(item,next);notify(`${next==='completed'?t('ui_main_225'):t('ui_main_226')}${t('ui_main_227')}${label(item)}${t('ui_main_228')}`,()=>{enqueue([{op:'set',entity:'task',id:item.id,field:'status',value:prev},{op:'set',entity:'task',id:item.id,field:'completedAt',value:oldCompleted},{op:'set',entity:'task',id:item.id,field:'droppedAt',value:oldDropped},...created.map(id=>({op:'delete' as const,entity:'task' as const,id}))],`${t('ui_main_229')}${label(item)}${t('ui_main_230')}`);justCompleted.delete(item.id);});}
function removeItem(entity:Entity,item:Item){if(item.deleted){const ops=restoreOps(state,entity,item.id);if(!ops.length)return;enqueue(ops,`${t('ui_main_231')}${label(item)}${t('ui_main_232')}`);notify(`${t('ui_main_233')}${label(item)}${t('ui_main_234')}`);return;}if(entity==='task'){const ops=deleteOps(state,entity,item.id);if(!ops.length)return;enqueue(ops,`${t('ui_main_235')}${label(item)}${t('ui_main_236')}`);if(selected===item.id)selected=null;notify(`${t('ui_main_237')}${label(item)}${t('ui_main_238')}`,()=>enqueue(restoreOps(state,entity,item.id),`${t('ui_main_239')}${label(item)}${t('ui_main_240')}`));return;}const ops=deleteOps(state,entity,item.id);if(!ops.length)return;deleteDialog={entity,id:item.id,ops};sidebarActions=null;returnFocus=document.activeElement as HTMLElement;render();document.querySelector<HTMLButtonElement>('#cancel-delete')?.focus();}
function confirmDelete(){const request=deleteDialog;if(!request)return;const item=state.entities[request.entity][request.id],name=label(item);deleteDialog=null;enqueue(request.ops,`${t('ui_main_235')}${name}${t('ui_main_236')}`);if(selected===request.id)selected=null;if(view===`${request.entity}:${request.id}`)navigate('inbox');const restore=request.ops.filter((op):op is Extract<Op,{op:'delete'|'restore'}>=>op.op==='delete').map(op=>({op:'restore' as const,entity:op.entity,id:op.id}));notify(`${t('ui_main_237')}${name}${t('ui_main_238')}`,()=>enqueue(restore,`${t('ui_main_239')}${name}${t('ui_main_240')}`));}
// Deletes older than TRASH_DAYS drop out of the trash; times are the server receivedAt of the delete transaction.
function trashClock():TrashClock{return {today:floatingNow().slice(0,10),date:id=>txTimes.get(id)};}
function deletedEntities(){return deletedEntityGroups(state,trashClock()).map(({entity,items:rows})=>{return rows.length?`<section class="deleted-entities"><h2>${entity==='project'?t('ui_main_241'):entity==='folder'?t('ui_main_242'):t('ui_main_243')}</h2>${rows.map(item=>`<div class="deleted-entity"><span>${esc(label(item))}</span><button class="text-button" data-restore-entity="${entity}:${esc(item.id)}${t('ui_main_244')}`).join('')}</section>`:'';}).join('');}

// closePalette() closes, clears the query and puts focus back once; each branch only redraws for its own change.
function runCommand(action:string){paletteQuery='';paletteIndex=0;closePalette();if(action==='cleanup'){cleanCompleted();render();return;}if(action==='focusEdit'){setFocusEdit(true);return;}if(action==='undo'||action==='redo'){undoRedo(action);return;}if(action==='duplicateProject'){openDuplicate('project',view.slice(8));return;}if(action==='copyLink'){void copyLink(currentItemUrl());return;}if(action==='guide'){onboarding.open();return;}if(action==='move'){moveMenu=true;render();return;}if(action==='repeat'&&selected){inspectorCollapsed.delete('repeat');save('gtd-inspector-collapsed',JSON.stringify([...inspectorCollapsed]));inspectorHidden=false;save('gtd-inspector-hidden','false');navigate(view,selected);document.querySelector<HTMLElement>('#repeat-section')?.scrollIntoView({block:'center'});document.querySelector<HTMLElement>('#repeat-freq,#repeat-add')?.focus({preventScroll:true});}else if(action==='indent'||action==='outdent'){indentTask(action==='outdent');render();}else if(action==='new'){openNewTask();}else if(action==='search'){document.querySelector<HTMLInputElement>('#search')?.focus();}else if(action.startsWith('view:'))navigate(action.slice(5));else if(action.startsWith('task:'))navigate(view,action.slice(5));}
app.addEventListener('change',event=>{const input=event.target as HTMLInputElement,owner=input.dataset?.tagPlaceKind;if(!owner)return;const tag=state.entities.tag[owner];if(!tag||tag.deleted)return;const place={...tagPlace(tag)};if(input.value==='chain')place.chain=true;else{delete place.chain;delete place.query;}writePlace(owner,place);});
app.addEventListener('click',event=>{const target=event.target as HTMLElement,remove=target.closest<HTMLElement>('[data-attachment-remove]'),open=target.closest<HTMLElement>('[data-attachment-open]');if(!selected||(!remove&&!open))return;event.preventDefault();event.stopPropagation();
 if(open){void openAttachment(selected,open.dataset.attachmentOpen!);return;}
 const a=attachmentsOf(state.entities.task[selected]).find(x=>x.sha256===remove!.dataset.attachmentRemove),ops=a?removeAttachmentOps(state,selected,a.sha256):[];if(!a||!ops.length)return;enqueue(ops,t('attachments.title'));notify(t('attachments.removed',{name:a.name}));});
// Files dragged in from the desktop; in-app drags (tasks, projects) carry no Files and are left to drag.ts.
const fileDrag=(event:DragEvent)=>Boolean(event.dataTransfer?.types.includes('Files'));
app.addEventListener('dragover',event=>{const zone=(event.target as HTMLElement).closest<HTMLElement>('[data-attachment-drop]');if(!zone||!fileDrag(event))return;event.preventDefault();event.dataTransfer!.dropEffect='copy';zone.classList.add('is-drop-target');});
app.addEventListener('dragleave',event=>{const zone=(event.target as HTMLElement).closest<HTMLElement>('[data-attachment-drop]');if(zone&&!zone.contains(event.relatedTarget as Node|null))zone.classList.remove('is-drop-target');});
app.addEventListener('drop',event=>{const zone=(event.target as HTMLElement).closest<HTMLElement>('[data-attachment-drop]');if(!zone||!fileDrag(event))return;event.preventDefault();zone.classList.remove('is-drop-target');void addAttachments(zone.dataset.attachmentDrop!,event.dataTransfer!.files);});
app.addEventListener('click',event=>{const target=event.target as HTMLElement,chip=target.closest<HTMLElement>('[data-places-radius]');if(chip){save('gtd-places-radius',chip.dataset.placesRadius!);render();return;}if(target.closest('#places-locate'))locatePlaces();const set=target.closest<HTMLElement>('[data-places-set]');if(set){const id=set.dataset.placesSet!;tagExtrasOpen.add(id);openEntityInfo(`tag:${id}`);document.querySelector<HTMLElement>('#tag-address')?.focus({preventScroll:true});}});
app.addEventListener('submit',async event=>{const form=event.target as HTMLFormElement;if(form.id==='create-form'){event.preventDefault();const entity=creating,name=form.querySelector<HTMLInputElement>('#create-name')?.value.trim();if(!entity||!name)return;creating=null;const id=crypto.randomUUID();const base=entity==='project'?{name,status:'active',kind:'parallel'}:entity==='tag'?{name,status:'active'}:{name};const rank=lastRank(entity,null);const fields={...base,...(rank?{rank}:{})};enqueue([{op:'create',entity,id,fields}],`${t('ui_main_245')}${entity}${t('ui_main_246')}${name}${t('ui_main_247')}`);// Separate transaction: older iPhone cores drop transactions with review fields.
if(entity==='project')enqueue(newProjectReviewOps(id,reviewToday()),t('review.title'),false);navigate(`${entity}:${id}`);return;}if(form.id==='new-task-form'||form.matches('.project-new-task')){event.preventDefault();const input=form.querySelector<HTMLInputElement>('input')!,name=input.value.trim();if(!name)return;input.value='';scopeNewTaskDraft='';const createView=mobileCapture?(mobileCapture.inbox?'inbox':mobileCapture.source):view,defaults=creationDefaults(createView);if(calendarViewFilter(createView)==='past')navigate(`calendar:${localDay(new Date())}`);const anchor=siblingAfter?state.entities.task[siblingAfter]:null;const id=crypto.randomUUID(),loc=anchor?taskLocation(anchor)!:form.dataset.createProject?{kind:'project' as const,id:form.dataset.createProject}:createView===view&&focusRootTask()?{kind:'task' as const,id:focusRootTask()!}:defaults.location;const ops:Op[]=[{op:'create',entity:'task',id,fields:{name,...defaults.fields,location:loc,...(loc.kind==='task'?(lastRank('task',loc)?{rank:lastRank('task',loc)}:{}):{rank:firstRank(loc)})}}];if(anchor){const siblings=sortSiblings(live('task').filter(x=>sameLocation(taskLocation(x),loc))),index=siblings.findIndex(x=>x.id===anchor.id);let ranks=siblings.map(x=>field(x,'rank'));if(ranks.some((r,i)=>typeof r!=='string'||i>0&&String(r)<=String(ranks[i-1]))){ranks=rankSequence(siblings.length);siblings.forEach((x,i)=>ops.push({op:'set',entity:'task',id:x.id,field:'rank',value:ranks[i]}));}const create=ops[0] as Extract<Op,{op:'create'}>;create.fields.rank=rankBetween(ranks[index] as string,(ranks[index+1] as string|undefined)??null);}siblingAfter=null;for(const tagId of defaults.tags)ops.push({op:'tagAdd',taskId:id,tagId});if(createView==='timeline'){timelineUnscheduledOpen=true;timelineUnscheduledGroupsOpen.add(loc.kind==='project'?loc.id!:'inbox');}/* A new action has no date: open 未設日期 so it can be seen. */if(mobileCapture){input.blur();mobileCapture=null;mobileDraft='';}/* Keyboard actions ([ ] ⌥←→) follow the action just added after a selected one, not the one it was added after. */if(anchor){selectedTasks.clear();selectedTasks.add(id);selected=id;history.replaceState(history.state,'',hashFor(view,selected,scopeSelection));}enqueue(ops,`${t('ui_main_248')}${name}${t('ui_main_249')}`);quickOpen=true;const submittedView=view;requestAnimationFrame(()=>{if(view===submittedView&&!menuOpen&&!mobileMore&&!selected&&document.activeElement?.id==='new-task')document.querySelector<HTMLInputElement>('#new-task')?.focus();});return;}});
app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-repeat-action],[data-repeat-weekday],[data-repeat-month-day],[data-repeat-month-mode]');if(!button)return;const owner=repeatTarget();if(!owner)return;const item=state.entities[owner.entity][owner.id];if(!item||item.deleted)return;const form=button.closest<HTMLElement>('[data-repeat-editor]');if(!form)return;if(button.dataset.repeatAction){repeatDraft=null;if(button.dataset.repeatAction==='remove')setField(owner.entity,item.id,'repeat',null);else{const anchor=repeatAnchor(item,owner.entity),repeat=addDefaultRepeat(anchor?.slice(0,10)??null,item.id.split('~')[0]);repeat.occurrence=Number(item.id.split('~')[1])||0;if(!anchor)repeat.rule={freq:'daily',interval:1};setField(owner.entity,item.id,'repeat',repeat);}render();return;}if(button.dataset.repeatMonthMode){for(const other of form.querySelectorAll<HTMLElement>('[data-repeat-month-mode]'))other.setAttribute('aria-pressed',String(other===button));const week=button.dataset.repeatMonthMode==='week';form.querySelector<HTMLElement>('[data-repeat-month-days]')?.toggleAttribute('hidden',week);form.querySelector<HTMLElement>('[data-repeat-month-week]')?.toggleAttribute('hidden',!week);saveRepeat(form);return;}button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));saveRepeat(form);});
app.addEventListener('input',event=>{const form=(event.target as HTMLElement).closest<HTMLElement>('[data-repeat-editor]');if(form)rememberRepeat(form);});
app.addEventListener('change',event=>{const input=event.target as HTMLInputElement|HTMLSelectElement,form=input.closest<HTMLElement>('[data-repeat-editor]');if(!form||!repeatTarget())return;if(input.id==='repeat-end'){form.querySelector<HTMLElement>('[data-repeat-until-row]')?.toggleAttribute('hidden',input.value!=='until');form.querySelector<HTMLElement>('[data-repeat-count-row]')?.toggleAttribute('hidden',input.value!=='count');}if(input.id==='repeat-freq'){
 const owner=repeatTarget()!,item=state.entities[owner.entity][owner.id],previous=field(item,'repeat') as Repeat,freq=input.value as RepeatRule['freq'],anchor=repeatAnchor(item,owner.entity);
 const method:Repeat['method']=form.querySelector<HTMLInputElement>('#repeat-method')!.value==='fromCompletion'?'fromCompletion':'fixed';
 const end=form.querySelector<HTMLInputElement>('#repeat-end')!.value,untilValue=form.querySelector<HTMLInputElement>('#repeat-until')!.value,countValue=Number(form.querySelector<HTMLInputElement>('#repeat-count')!.value),based=form.querySelector<HTMLInputElement>('#repeat-based-on')!.value;
 const candidate:Repeat={series:previous.series,occurrence:previous.occurrence,rule:ruleForFreq(freq,Number(form.querySelector<HTMLInputElement>('#repeat-interval')!.value),anchor),method};
 if(method==='fixed'&&form.querySelector<HTMLInputElement>('#repeat-catch-up')?.checked)candidate.catchUp=true;
 if(end==='until')candidate.until=untilValue;
 if(end==='count'&&Number.isInteger(countValue)&&countValue>=1){candidate.count=countValue;if(previous.made!==undefined)candidate.made=previous.made;}
 if(based==='defer'||based==='planned')candidate.basedOn=based;
 const shell=document.createElement('div');shell.innerHTML=repeatEditorMarkup(candidate,anchor,getLanguage(),repeatDates(item,owner.entity));form.replaceChildren(...shell.firstElementChild!.childNodes);
 }saveRepeat(form);});
app.addEventListener('contextmenu',event=>{const chip=(event.target as HTMLElement).closest<HTMLElement>('[data-tag-chip]');if(chip){event.preventDefault();openTagMenu(chip,event.clientX||undefined,event.clientY||undefined);return;}const taskRow=(event.target as HTMLElement).closest<HTMLElement>('[data-row]');if(taskRow){event.preventDefault();openTaskMenu(taskRow,event.clientX||undefined,event.clientY||undefined);return;}const line=(event.target as HTMLElement).closest<HTMLElement>('[data-nav-line]');if(!line)return;event.preventDefault();sidebarActions=line.dataset.navLine??null;render();document.querySelector<HTMLElement>('.perspective-nav [role="menuitem"]')?.focus();document.querySelector<HTMLButtonElement>(`[data-sidebar-more="${CSS.escape(sidebarActions??'')}"]`)?.focus();});
app.addEventListener('click',event=>{
 const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-unscheduled-toggle]');if(!button)return;
 if(button.dataset.unscheduledToggle==='all'){timelineUnscheduledOpen=!timelineUnscheduledOpen;save('gtd-timeline-unscheduled-open',String(timelineUnscheduledOpen));}
 else {const id=button.dataset.unscheduledProjectId!;timelineUnscheduledGroupsOpen.has(id)?timelineUnscheduledGroupsOpen.delete(id):timelineUnscheduledGroupsOpen.add(id);save('gtd-timeline-unscheduled-groups-open',JSON.stringify([...timelineUnscheduledGroupsOpen]));}
 const id=button.id;render();document.getElementById(id)?.focus({preventScroll:true});
});
app.addEventListener('click',event=>{
 const button=(event.target as HTMLElement).closest<HTMLButtonElement>('#timeline-icals,[data-timeline-collapse],[data-timeline-collapse-all]');if(!button)return;
 if(button.id==='timeline-icals')timelineIcalMenuOpen=!timelineIcalMenuOpen;
 else {if(button.dataset.timelineCollapse){const id=button.dataset.timelineCollapse;timelineCollapsedCalendars.has(id)?timelineCollapsedCalendars.delete(id):timelineCollapsedCalendars.add(id);}else for(const c of icals??[]){button.dataset.timelineCollapseAll==='true'?timelineCollapsedCalendars.add(c.id):timelineCollapsedCalendars.delete(c.id);}save('gtd-timeline-collapsed-calendars',JSON.stringify([...timelineCollapsedCalendars]));}
 render();
});
app.addEventListener('change',event=>{const input=(event.target as HTMLElement).closest<HTMLInputElement>('[data-timeline-visible]');if(!input)return;input.checked?timelineHiddenCalendars.delete(input.dataset.timelineVisible!):timelineHiddenCalendars.add(input.dataset.timelineVisible!);save('gtd-timeline-hidden-calendars',JSON.stringify([...timelineHiddenCalendars]));render();});
document.addEventListener('click',event=>{if(timelineIcalMenuOpen&&!(event.target as HTMLElement).closest('.timeline-ical-controls')){timelineIcalMenuOpen=false;render();}});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&timelineIcalMenuOpen){timelineIcalMenuOpen=false;render();app.querySelector<HTMLButtonElement>('#timeline-icals')?.focus();}});
// Export what the timeline shows as CSV (UTF-8 with BOM so Excel opens Chinese correctly).
app.addEventListener('click',event=>{if((event.target as HTMLElement).closest('#timeline-print'))print();});
addEventListener('beforeprint',()=>{if(timelineActive())expandTimelineForPrint(app);});addEventListener('afterprint',()=>restoreTimelineAfterPrint(app));
app.addEventListener('click',event=>{if(!(event.target as HTMLElement).closest('#timeline-export'))return;const {csv,from,to}=timelineCsv(state,floatingNow(),timelineZoom(),timelineOffset,scopeSelection,location.origin,timelineCustom());const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download=`TaskIndex-timeline-${from}-${to}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
app.addEventListener('click',event=>{if(!(event.target as HTMLElement).closest('#timeline-others'))return;try{localStorage.setItem(OTHERS_KEY,read(OTHERS_KEY)==='0'?'1':'0');}catch{/* private storage */}render();document.getElementById('timeline-others')?.focus({preventScroll:true});});
app.addEventListener('click',event=>{if(!(event.target as HTMLElement).closest('#timeline-critical'))return;try{localStorage.setItem(CRITICAL_KEY,read(CRITICAL_KEY)==='1'?'0':'1');}catch{/* private storage */}render();document.querySelector<HTMLElement>('#timeline-critical')?.focus();});
app.addEventListener('click',event=>{if(!(event.target as HTMLElement).closest('#timeline-legend-toggle'))return;try{localStorage.setItem('gtd-timeline-legend',read('gtd-timeline-legend')==='1'?'0':'1');}catch{/* private storage */}render();document.querySelector<HTMLElement>('#timeline-legend-toggle')?.focus();});
function timelineRangeCardMarkup(){
 if(!timelineRangeCard)return '';const c=timelineRangeCard;
 return `<form id="timeline-range-form" class="timeline-range-card" role="dialog" aria-label="${t('timeline.rangeTitle')}" novalidate><label><span>${t('timeline.rangeFrom')}</span><input id="timeline-range-from" value="${esc(c.from)}" placeholder="20260901" autocomplete="off" inputmode="numeric"></label><label><span>${t('timeline.rangeTo')}</span><input id="timeline-range-to" value="${esc(c.to)}" placeholder="20270228" autocomplete="off" inputmode="numeric"></label>${c.error?`<p class="timeline-range-error" role="alert">${esc(c.error)}</p>`:''}<div class="timeline-range-actions"><button type="button" id="timeline-range-fit" class="text-button">${t('timeline.rangeFit')}</button><span></span><button type="button" id="timeline-range-cancel" class="text-button">${t('timeline.rangeCancel')}</button><button type="submit" class="primary-button">${t('timeline.rangeApply')}</button></div></form>`;
}
function closeTimelineRange(focus=true){timelineRangeCard=null;render();if(focus)app.querySelector<HTMLButtonElement>('#timeline-range')?.focus();}
function applyTimelineRange(from:string,to:string){rememberTimeline();setTimelineCustom({from,to});timelineRangeCard=null;render();app.querySelector<HTMLButtonElement>('#timeline-range')?.focus();}
app.addEventListener('click',event=>{
 const target=event.target as HTMLElement;
 if(target.closest('#timeline-range')){if(timelineRangeCard){closeTimelineRange();return;}const span=timelineSpanNow();timelineRangeCard={from:span.from,to:span.to,error:''};render();const input=app.querySelector<HTMLInputElement>('#timeline-range-from');input?.focus();input?.select();return;}
 if(target.closest('#timeline-range-cancel')){closeTimelineRange();return;}
 if(target.closest('#timeline-range-fit')){const span=timelineSpan(state,floatingNow(),scopeSelection);if(!span){timelineRangeCard={...timelineRangeCard!,error:t('timeline.rangeNone')};render();return;}applyTimelineRange(span.from,span.to);return;}
});
app.addEventListener('input',event=>{const input=event.target as HTMLInputElement;if(!timelineRangeCard||!['timeline-range-from','timeline-range-to'].includes(input.id))return;timelineRangeCard[input.id==='timeline-range-from'?'from':'to']=input.value;});
app.addEventListener('submit',event=>{
 if((event.target as HTMLElement).id!=='timeline-range-form'||!timelineRangeCard)return;event.preventDefault();
 const day=(raw:string)=>{const v=parseDateInput(raw.trim(),'00:00');return v?v.slice(0,10):null;};
 const from=day(timelineRangeCard.from),to=day(timelineRangeCard.to);
 const error=!from||!to?t('timeline.rangeInvalid'):to<from?t('timeline.rangeOrder'):dayDistance(from,to)+1>TIMELINE_RANGE_MAX_DAYS?t('timeline.rangeTooLong'):'';
 if(error){timelineRangeCard.error=error;render();app.querySelector<HTMLInputElement>(!from||to&&to<from?'#timeline-range-from':'#timeline-range-to')?.focus();return;}
 applyTimelineRange(from!,to!);
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&timelineRangeCard){event.preventDefault();event.stopPropagation();closeTimelineRange();}},true);
app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button[data-timeline-zoom],button[data-timeline-pan],#timeline-today');if(!button)return;
 if(button.dataset.timelineZoom){rememberTimeline();setTimelineCustom(null);timelineRangeCard=null;currentTimelineZoom=button.dataset.timelineZoom as Zoom;timelineOffset=0;render();return;}
 rememberTimeline();timelineRangeCard=null;
 // A custom range pages by its own length; 今天 keeps the length and puts today a third of the way in.
 const custom=timelineCustom();if(custom){const length=dayDistance(custom.from,custom.to)+1,from=button.id==='timeline-today'?shiftDay(localDay(new Date()),-Math.floor(length/3)):shiftDay(custom.from,length*Number(button.dataset.timelinePan));setTimelineCustom({from,to:shiftDay(from,length-1)});render();return;}
 timelineOffset=button.id==='timeline-today'?0:timelineOffset+Number(button.dataset.timelinePan);render();

});
// Draft mode: a double-click on a dashed bar pins that one action at its drafted dates (same as applying the draft, one action,
// undoable). Read from the click's count: the first click opens the action and redraws, so no dblclick reaches the old bar.
// The first click also opens the detail panel, which narrows the timeline: the bar moves, so the second click is matched
// to the bar the first one hit, not to what is under the pointer now. The browser's click count says it is a double-click
// (every first click resets the memory), and the second click is consumed here so nothing under the pointer acts on it.
let draftClick:string|null=null;
function pinDraftBar(target:HTMLElement,count:number):boolean{
 if(count===1){draftClick=target.closest<HTMLElement>('[data-draft="1"][data-drag-task]')?.dataset.dragTask??null;return false;}
 const id=count===2?draftClick:null;draftClick=null;if(!id)return false;const draft=timelineDrafts().get(id);if(!draft)return false;
 const message=t('timeline.draft.pinned',{start:md(draft.start),end:md(draft.end)});
 enqueue(draftApplyOps(new Map([[draft.id,draft]])),message);if(deviceId)notify(message,()=>undoRedo('undo'));return true;}
app.addEventListener('click',event=>{if(pinDraftBar(event.target as HTMLElement,event.detail)){event.stopImmediatePropagation();event.preventDefault();}},true);
app.addEventListener('click',event=>{const target=event.target as HTMLElement,button=target.closest<HTMLButtonElement>('button');
 // A row's project or parent name goes there (the parent opens selected in its project); with a modifier key the row selects as usual.
 {const go=target.closest<HTMLElement>('[data-goto]');if(go&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey){selectedTasks.clear();navigate(go.dataset.goto!,go.dataset.gotoTask??null);return;}}
 if(target.dataset.closeMenu){menuOpen=false;render();return;}if(target.closest('[data-close-modal]')&&(target.dataset.closeModal||target.closest('button[data-close-modal]'))){helpOpen=false;if(paletteOpen)closePalette();else render();return;}if(target.dataset.closeMove){moveMenu=false;render();return;}if(target.dataset.closeMobileMore){mobileMore=false;render();return;}const closeMore=sidebarMoreOpen&&!target.closest('.more-menu,#sidebar-more');if(closeMore)sidebarMoreOpen=false;if(!button){if(closeMore)render();return;}if(button.id==='sidebar-more'){sidebarMoreOpen=!sidebarMoreOpen;render();return;}if(button.id==='sidebar-help'){sidebarMoreOpen=false;helpOpen=true;render();document.querySelector<HTMLElement>('.help')?.focus();return;}if(button.dataset.completedFilter){completedFilter=button.dataset.completedFilter as typeof completedFilter;completedShowOlder=false;save('gtd-completed-filter',completedFilter==='all'?'':completedFilter);render();return;}if(button.dataset.completedOlder){completedShowOlder=true;render();return;}if(button.dataset.completedProjects){completedProjectsOnly=!completedProjectsOnly;completedShowOlder=false;save('gtd-completed-projects',completedProjectsOnly?'1':'');render();return;}if(button.dataset.reactivateProject){setProjectStatus(button.dataset.reactivateProject,'active');return;}if(button.dataset.foldAll){const collapse=button.dataset.foldAll==='collapse';if(button.dataset.foldScope==='sidebar')foldSidebar(collapse);else foldOutline(collapse);render();return;}if(button.id==='cleanup-completed'){cleanCompleted();return;}if(button.id==='close-mobile-more'){mobileMore=false;render();document.querySelector<HTMLElement>('[data-mobile-tab="more"]')?.focus();return;}if(button.dataset.mobileDestination){const next=button.dataset.mobileDestination;if(next==='tags'){mobileMore=false;libraryMode='tags';libraryBrowsing=true;menuOpen=true;save('gtd-sidebar-library','tags');render();}else navigate(next);return;}if(button.dataset.undoRedo){mobileMore=false;render();undoRedo(button.dataset.undoRedo as 'undo'|'redo');return;}if(button.dataset.mobilePin){mobilePinned=mobilePin()===button.dataset.mobilePin?'calendar':button.dataset.mobilePin;save('gtd-mobile-pinned',mobilePinned);render();return;}if(button.id==='capture-target'&&mobileCapture){mobileCapture.menu=!mobileCapture.menu;render();return;}if(button.dataset.captureTarget&&mobileCapture){mobileCapture.inbox=button.dataset.captureTarget==='inbox';mobileCapture.menu=false;render();document.getElementById('new-task')?.focus();return;}if(button.id==='close-capture'){mobileCapture=null;mobileDraft='';render();return;}if(button.dataset.mobileTab){const tab=button.dataset.mobileTab;if(tab==='projects'||tab==='tags'){mobileMore=false;libraryMode=tab;libraryBrowsing=true;menuOpen=true;save('gtd-sidebar-library',tab);render();}else if(tab==='more'){mobileMore=!mobileMore;render();document.querySelector<HTMLElement>('#close-mobile-more')?.focus();}else navigate(tab);return;}if(button.dataset.mobileAction){const action=button.dataset.mobileAction;if(action==='search'){menuOpen=true;render();document.querySelector<HTMLInputElement>('#search')?.focus();}else mobileCreate(action==='inboxNew');return;}if(button.dataset.copyLink){const [entity,...parts]=button.dataset.copyLink.split(':');void copyLink(itemUrl(location.origin,entity as Entity,parts.join(':'),state));return;}if(button.id==='close-manual-link'){manualLink=null;render();return;}if(button.id==='save-perspective'||button.id==='new-perspective'){sidebarMoreOpen=false;openPerspectiveDialog(button.id==='save-perspective');return;}if(button.id==='cancel-perspective'){closePerspectiveEditor();render();returnFocus?.focus();return;}if(button.dataset.deletePerspective){deletePerspective(button.dataset.deletePerspective);return;}if(button.dataset.perspectiveIcon||button.dataset.perspectiveColor){const name=button.dataset.perspectiveIcon?'icon':'color',value=button.dataset.perspectiveIcon??button.dataset.perspectiveColor!;if(button.dataset.perspectiveId)setField('perspective',button.dataset.perspectiveId,name,value);else if(perspectiveDraft){perspectiveDraft[name]=value;render();}return;}if(button.id==='close-palette'){closePalette();return;}if(button.dataset.openView){navigate(button.dataset.openView);return;}if(button.dataset.sidebarInfo){openEntityInfo(button.dataset.sidebarInfo);return;}if(button.dataset.tagClearPlace){invalidCoordinates.delete(button.dataset.tagClearPlace);writePlace(button.dataset.tagClearPlace,{});render();return;}if(button.dataset.tagLocate){const id=button.dataset.tagLocate;if(!navigator.geolocation){notify(t('tagInfo.locationFailed'),undefined,true);return;}navigator.geolocation.getCurrentPosition(position=>{const tag=state.entities.tag[id];if(!tag||tag.deleted)return;invalidCoordinates.delete(id);writePlace(id,{...tagPlace(tag),lat:Number(position.coords.latitude.toFixed(6)),lng:Number(position.coords.longitude.toFixed(6))});render();},()=>notify(t('tagInfo.locationFailed'),undefined,true),{timeout:10000,maximumAge:0});return;}if(button.dataset.tagKindValue&&button.dataset.tagId){const id=button.dataset.tagId,value=button.dataset.tagKindValue;closeTagMenu();if(state.entities.tag[id]&&!state.entities.tag[id].deleted&&TAG_KINDS.includes(value as typeof TAG_KINDS[number]))setField('tag',id,'kind',value);return;}if(button.dataset.tagInherit){closeTagMenu();const id=button.dataset.tagInherit,item=state.entities.tag[id];if(item&&!item.deleted&&field(item,'parentId'))setField('tag',id,'kind',null);return;}if(button.dataset.indent){const id=button.dataset.indentId??null,action=button.dataset.indent==='outdent'?'outdent':'indent';if(taskIndentAvailability(id)?.[action])indentTask(action==='outdent',id);return;}if(button.dataset.library){libraryMode=button.dataset.library as LibraryMode;libraryBrowsing=true;createMenu=false;creating=null;save('gtd-sidebar-library',libraryMode);render();return;}if(button.dataset.treeInbox){navigate('inbox');return;}if(button.dataset.openCalendar){const owner=dateOwner(button),name=button.dataset.openCalendar;if(!owner?.item||!['dueAt','deferAt','plannedAt','plannedEndAt','completedAt','droppedAt'].includes(name))return;if(picker?.field===name&&picker.itemId===owner.id){picker=null;render();return;}const raw=String(field(owner.item,name)??''),base=raw||shortcutDate('','today',floatingNow(),name==='dueAt'?DEFAULT_TIMES.dueAt:name==='plannedAt'||name==='plannedEndAt'?DEFAULT_TIMES[name]:['completedAt','droppedAt'].includes(name)?floatingNow().slice(11,16):DEFAULT_TIMES.deferAt);picker={entity:owner.entity,itemId:owner.id,field:name,month:base.slice(0,7),day:base.slice(0,10),time:base.slice(11,16)};render();document.querySelector<HTMLButtonElement>(`#calendar-day-${picker.day}`)?.focus({preventScroll:true});return;}if(button.dataset.calendarMonth&&picker){picker.month=shiftMonth(picker.month,Number(button.dataset.calendarMonth));render();document.querySelector<HTMLButtonElement>(`#${button.id}`)?.focus({preventScroll:true});return;}if(button.dataset.calendarDay&&picker){picker.day=button.dataset.calendarDay;picker.month=picker.day.slice(0,7);render();document.querySelector<HTMLButtonElement>(`#calendar-day-${picker.day}`)?.focus({preventScroll:true});return;}if(button.id==='calendar-today'&&picker){picker.day=floatingNow().slice(0,10);picker.month=picker.day.slice(0,7);render();return;}if(button.id==='calendar-cancel'&&picker){const name=picker.field;picker=null;render();document.querySelector<HTMLButtonElement>(`#open-calendar-${name}`)?.focus({preventScroll:true});return;}if(button.id==='calendar-done'&&picker){const hour=document.querySelector<HTMLInputElement>('#calendar-hour')!,minute=document.querySelector<HTMLInputElement>('#calendar-minute')!;if(!hour.value||!minute.value||!hour.reportValidity()||!minute.reportValidity())return;const {entity,itemId,field:name}=picker,value=`${picker.day}T${String(Number(hour.value)).padStart(2,'0')}:${String(Number(minute.value)).padStart(2,'0')}`;picker=null;invalidDates.delete(`${entity}:${itemId}:${name}`);setField(entity,itemId,name,value);render();document.querySelector<HTMLButtonElement>(`#open-calendar-${name}`)?.focus({preventScroll:true});return;}if(button.dataset.duration&&selected){const input=document.querySelector<HTMLInputElement>('#estimate');if(input)input.value=button.dataset.duration;setField('task',selected,'estimateMinutes',Number(button.dataset.duration));return;}if(button.dataset.dateAction){const owner=dateOwner(button),name=button.dataset.dateField,action=button.dataset.dateAction;if(!owner?.item||!name||!['dueAt','deferAt','plannedAt','plannedEndAt'].includes(name)||!['today','day','week','month'].includes(action))return;const raw=String(field(owner.item,name)??'');picker=null;invalidDates.delete(`${owner.entity}:${owner.id}:${name}`);const next=shortcutDate(raw,action as DateShortcut,floatingNow(),name==='dueAt'?DEFAULT_TIMES.dueAt:name==='plannedAt'||name==='plannedEndAt'?DEFAULT_TIMES[name]:DEFAULT_TIMES.deferAt);replaceDateDraft(button,next);setField(owner.entity,owner.id,name,next);return;}if(button.dataset.rowFlag){const id=button.dataset.rowFlag,item=state.entities.task[id];if(item&&!item.deleted){setField('task',id,'flagged',!field(item,'flagged'));document.querySelector<HTMLButtonElement>(`[data-row-flag="${CSS.escape(id)}"]`)?.focus({preventScroll:true});}return;}if(button.dataset.rowEdit){const id=button.dataset.rowEdit;inspectorHidden=false;save('gtd-inspector-hidden','false');selectedTasks.clear();selectedTasks.add(id);navigate(view,id);document.querySelector<HTMLTextAreaElement>('#detail-name')?.focus();return;}if(button.id==='view-options-toggle'){viewOptionsOpen=!viewOptionsOpen;render();return;}if(button.id==='sidebar-toggle'){setSidebarHidden(!sidebarHidden);return;}if(button.id==='inspector-toggle'){setInspectorHidden(!inspectorHidden);return;}if(button.dataset.sidebarMore){const id=button.dataset.sidebarMore;sidebarActions=sidebarActions===id?null:id;render();document.querySelector<HTMLButtonElement>(`[data-sidebar-more="${CSS.escape(id)}"]`)?.focus();return;}if(button.dataset.sidebarMove){moveProjectId=button.dataset.sidebarMove;moveMenu=true;sidebarActions=null;render();return;}if(button.dataset.restoreEntity){const [kind,id]=button.dataset.restoreEntity.split(':') as [Entity,string];const item=state.entities[kind][id];if(item)removeItem(kind,item);return;}if(button.id==='cancel-delete'){deleteDialog=null;render();returnFocus?.focus();return;}if(button.id==='confirm-delete'){confirmDelete();return;}if(button.id==='clear-perspective-scope'){scopeSelection=focusTimelineScope();navigate(view);return;}if(button.dataset.groupFold){const key=button.dataset.groupFold;collapsedGroups.has(key)?collapsedGroups.delete(key):collapsedGroups.add(key);save('gtd-collapsed-groups',JSON.stringify([...collapsedGroups]));render();return;}if(button.dataset.folderProject){navigate(`project:${button.dataset.folderProject}`);return;}if(button.dataset.taskFold){const id=button.dataset.taskFold;collapsedTasks.has(id)?collapsedTasks.delete(id):collapsedTasks.add(id);save('gtd-collapsed-tasks',JSON.stringify([...collapsedTasks]));render();return;}if(button.dataset.task&&selectedTasks.size<=1&&(selected===button.dataset.task||selected===null&&selectedTasks.size===1&&selectedTasks.has(button.dataset.task))&&target.closest('strong')&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!compactLayout()&&!state.entities.task[button.dataset.task]?.deleted){beginInlineTitle(button.dataset.task);return;}if(button.dataset.task&&(event.metaKey||event.ctrlKey||event.shiftKey)){const id=button.dataset.task;if(event.shiftKey){const rows=visibleTasks().map(x=>x.id),anchor=selectedTasks.values().next().value??selected??id,a=rows.indexOf(anchor),b=rows.indexOf(id);if(a>=0&&b>=0)for(const taskId of rows.slice(Math.min(a,b),Math.max(a,b)+1))selectedTasks.add(taskId);}else selectedTasks.has(id)?selectedTasks.delete(id):selectedTasks.add(id);selected=id;inspectorHidden=false;save('gtd-inspector-hidden','false');render();return;}if(button.dataset.calendarViewFilter!==undefined){const key=button.dataset.calendarViewFilter;navigate(key&&key!==calendarViewFilter(view)?`calendar:${key}`:'calendar');return;}if(button.dataset.calendarViewMonth){calendarViewMonth=shiftMonth(calendarViewMonth,Number(button.dataset.calendarViewMonth));render();return;}if(button.id==='calendar-view-month-toggle'){calendarViewMonthOpen=!calendarViewMonthOpen;render();return;}if(button.dataset.overdueOnly){overdueOnly=!overdueOnly;render();return;}if(button.dataset.reviewWeekday&&button.dataset.reviewProject){changeReviewRule(button.dataset.reviewProject,'weekday',button.dataset.reviewWeekday);return;}if(button.dataset.review){const action=button.dataset.review;if(action==='start')startReview();else if(action==='mark')markReviewed();else reviewGo(action==='prev'?-1:1);return;}if(button.dataset.view){const next=button.dataset.view;if(scopedView()&&/^(folder|project|tag):/.test(next)){const [kind,id]=next.split(':') as [PerspectiveSelection['kind'],string];scopeSelection=scopeSelection?.kind===kind&&scopeSelection.id===id?focusTimelineScope():{kind,id};navigate(view);}else navigate(next);}else if(button.dataset.fold){const id=button.dataset.fold;collapsed.has(id)?collapsed.delete(id):collapsed.add(id);save('gtd-collapsed-folders',JSON.stringify([...collapsed]));render();}else if(button.dataset.create){creating=button.dataset.create as Entity;createMenu=false;render();document.querySelector<HTMLInputElement>('#create-name')?.focus();}else if(button.dataset.taskStatus&&selected){const item=state.entities.task[selected];if(item)setTaskStatus(item,button.dataset.taskStatus as TaskStatus);}else if(button.dataset.complete){const item=state.entities.task[button.dataset.complete];if(item)complete(item);}else if(button.dataset.delete){const item=state.entities.task[button.dataset.delete];if(item)removeItem('task',item);}else if(button.dataset.deleteEntity){const [entity,id]=button.dataset.deleteEntity.split(':') as [Entity,string],item=state.entities[entity][id];if(item)removeItem(entity,item);}else if(button.dataset.task){const id=button.dataset.task,doubleClick=lastTaskClick?.id===id&&Date.now()-lastTaskClick.at<450;lastTaskClick={id,at:Date.now()};selectedTasks.clear();selectedTasks.add(id);if(doubleClick&&!compactLayout()){inspectorHidden=false;save('gtd-inspector-hidden','false');}navigate(view,id);}else if(button.dataset.clear){const owner=dateOwner(button);if(!owner?.item)return;picker=null;invalidDates.delete(`${owner.entity}:${owner.id}:${button.dataset.clear}`);replaceDateDraft(button,'');setField(owner.entity,owner.id,button.dataset.clear,null);render();}else if(button.dataset.removeTag&&selected)enqueue([{op:'tagRemove',taskId:selected,tagId:button.dataset.removeTag}],t('ui_main_254'));else if(button.dataset.createTag&&selected){tagPicker=false;const id=crypto.randomUUID(),name=button.dataset.createTag,rank=lastRank('tag',null);choiceDraft.tag.query='';enqueue([{op:'create',entity:'tag',id,fields:{name,status:'active',...(rank?{rank}:{})}},{op:'tagAdd',taskId:selected,tagId:id}],t('ui_main_255'));document.getElementById('add-tag')?.focus({preventScroll:true});}else if(button.dataset.addTag&&selected){tagPicker=false;enqueue([{op:'tagAdd',taskId:selected,tagId:button.dataset.addTag}],t('ui_main_255'));document.getElementById('add-tag')?.focus({preventScroll:true});}else if(button.dataset.quick){openNewTask();}else if(button.dataset.command)runCommand(button.dataset.command);else if(button.id==='move-task'||button.id==='move-project-folder'){moveProjectId=button.id==='move-project-folder'?view.slice(8):null;moveMenu=!moveMenu;render();}else if(button.dataset.moveInbox){moveSelected({kind:'inbox'});}else if(button.dataset.moveProject){moveSelected({kind:'project',id:button.dataset.moveProject});}else if(button.dataset.moveFolder&&moveProjectId){const id=moveProjectId;commitMove({entity:'project',ids:[id]},{entity:'folder',id:button.dataset.moveFolder,edge:'center'});moveMenu=false;moveProjectId=null;}else if(button.id==='entity-info'){entityInfoOpen=!(entityInfoOpen&&!inspectorHidden&&!selected);selected=null;inspectorHidden=false;save('gtd-inspector-hidden','false');render();}else if(button.id==='close-entity'||button.id==='close-entity-alt'){if(compactLayout()){entityInfoOpen=false;render();}else{inspectorHidden=true;save('gtd-inspector-hidden','true');entityInfoOpen=false;render();}}else if(button.id==='add-tag'){tagPicker=!tagPicker;locationPicker=false;choiceDraft.tag={query:'',active:''};render();document.querySelector<HTMLInputElement>('#tag-filter')?.focus();}else if(button.id==='create-menu'){createMenu=!createMenu;render();}else if(button.id==='close-detail'||button.id==='close-detail-alt'){if(compactLayout())navigate(view);else{inspectorHidden=true;save('gtd-inspector-hidden','true');navigate(view);}}else if(button.id==='open-menu'){menuOpen=true;render();}else if(button.id==='close-menu'){menuOpen=false;render();}else if(button.id==='refresh')void pull().then(sendPending).catch(()=>{});else if(button.id==='open-palette'){openPalette();}else if(button.id==='toggle-password'){showPassword=!showPassword;const input=document.querySelector<HTMLInputElement>('#password');if(input)input.type=showPassword?'text':'password';button.innerHTML=icon(showPassword?'eye-off':'eye');button.setAttribute('aria-label',showPassword?t('ui_main_256'):t('ui_main_257'));}else if(button.id==='toast-undo'){toast?.undo?.();toast=null;render();}else if(button.id==='toast-close'){toast=null;render();}else if(button.id==='settings-help'){helpOpen=true;render();document.querySelector<HTMLElement>('.help')?.focus();}else if(button.id==='language-switch'){setLanguage(getLanguage()==='en'?'zh-TW':'en');render();}else if(button.id==='logout'){returnFocus=button;logoutDialog=true;render();document.querySelector<HTMLButtonElement>('#cancel-logout')?.focus();}else if(button.id==='cancel-logout'){logoutDialog=false;render();returnFocus?.focus();}else if(button.id==='confirm-logout'){logoutDialog=false;void api('/v1/logout',{method:'POST'}).then(r=>{if(!r.ok)throw new Error();reset();}).catch(()=>{if(token)notify(t('ui_main_258'),undefined,true);});}});
for(const type of ['click','input','change'])app.addEventListener(type,event=>{if(!perspectiveEditor)return;if(perspectiveEditor.handle(event,render)){event.stopImmediatePropagation();}},true);
app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest<HTMLElement>('[data-edit-perspective]');if(button)editPerspective(button.dataset.editPerspective!);});
app.addEventListener('input',event=>{if(composing||(event as InputEvent).isComposing)return;const input=event.target as HTMLInputElement;if(input.id==='perspective-name'&&perspectiveDraft){perspectiveDraft.name=input.value;const button=document.querySelector<HTMLButtonElement>('#perspective-save');if(button)button.disabled=!input.value.trim()||!perspectiveEditor?.valid();}});
app.addEventListener('submit',event=>{if((event.target as HTMLElement).id!=='perspective-form')return;event.preventDefault();if(!perspectiveDraft?.name.trim()||!perspectiveEditor?.valid())return;const draft=perspectiveDraft,editor=perspectiveEditor,id=draft.id??crypto.randomUUID(),fields={name:draft.name.trim(),icon:draft.icon,color:draft.color,rules:editor.rules,display:editor.display};const ops:Op[]=draft.id?Object.entries(fields).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(draft.original?.[key])).map(([key,value])=>({op:'set',entity:'perspective',id,field:key,value})): [{op:'create',entity:'perspective',id,fields:{...fields,rank:rankBetween(String(field(sortSiblings(live('perspective')).at(-1)??{fields:{}} as Item,'rank')??'')||null,null)}}];closePerspectiveEditor();if(ops.length)enqueue(ops,t('perspective.saveButton'));navigate(`perspective:${id}`);});
app.addEventListener('change',event=>{const input=event.target as HTMLInputElement|HTMLSelectElement;if(input.dataset.reviewPart&&input.dataset.reviewProject){changeReviewRule(input.dataset.reviewProject,input.dataset.reviewPart,input.value);return;}if(input.dataset.tagKindSelect){const id=input.dataset.tagKindSelect;if(TAG_KINDS.includes(input.value as typeof TAG_KINDS[number]))setField('tag',id,'kind',input.value);return;}if(input.id==='perspective-availability'&&input.dataset.perspectiveId){const item=state.entities.perspective[input.dataset.perspectiveId],rules=perspectiveRules(item);setField('perspective',item.id,'rules',{...rules,conditions:[...rules.conditions.filter(c=>!('type' in c&&c.type==='availability')),{type:'availability',value:input.value}]});return;}if(input.name==='view-option'){const kind=viewKind(),option=input.value as ViewOption;if(kind){viewOptions[kind]=option;save(viewOptionKey,JSON.stringify(viewOptions));viewOptionsOpen=false;render();}return;}if(input.id==='task-status'&&selected){const item=state.entities.task[selected];if(item)setTaskStatus(item,input.value as TaskStatus);return;}if(input.dataset.field&&['flagged','milestone','location'].includes(input.dataset.field))saveField(input);if(input.dataset.property&&input.dataset.property!=='dueAt')changeEntity(input);});
app.addEventListener('click',event=>{const target=event.target as HTMLElement;
 if(target.closest('#location')){locationPicker=!locationPicker;tagPicker=false;choiceDraft.location={query:'',active:''};render();document.getElementById(locationPicker?'location-filter':'location')?.focus({preventScroll:true});}
 const option=target.closest<HTMLElement>('[data-choice-kind="location"]');if(option)chooseLocation(option.dataset.choiceId!);
});
app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest<HTMLElement>('[data-timeline-fold]');if(!button)return;const key=button.dataset.timelineFold!;timelineCollapsed.has(key)?timelineCollapsed.delete(key):timelineCollapsed.add(key);save('gtd-timeline-collapsed',JSON.stringify([...timelineCollapsed]));render();app.querySelector<HTMLElement>(`[data-timeline-fold="${CSS.escape(key)}"]`)?.focus({preventScroll:true});});
// Predecessors in the task detail (src/web/dependency-editor.ts).
function focusPredecessorFilter(){document.getElementById('predecessor-filter')?.focus({preventScroll:true});}
function choosePredecessor(id:string){const item=selected?state.entities.task[selected]:null;if(!item)return;const result=addPredecessor(state,item,id);if('error' in result){notify(result.error,undefined,true);return;}predecessorPicker={open:false,query:'',active:''};setField('task',item.id,'dependsOn',result.value);render();document.getElementById('add-predecessor')?.focus({preventScroll:true});}
const owner=(el:HTMLElement)=>{const id=el.dataset.depOwner??selected,task=id?state.entities.task[id]:null;return task&&!task.deleted?task:null;};
app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest<HTMLElement>('#add-predecessor,[data-add-predecessor],[data-remove-predecessor]');if(!button)return;const item=selected?state.entities.task[selected]:null;if(!item)return;
 if(button.id==='add-predecessor'){predecessorPicker={open:!predecessorPicker.open,query:'',active:''};render();if(predecessorPicker.open)focusPredecessorFilter();else document.getElementById('add-predecessor')?.focus({preventScroll:true});return;}
 if(button.dataset.addPredecessor){choosePredecessor(button.dataset.addPredecessor);return;}
 if(button.dataset.removePredecessor){const target=owner(button);if(!target)return;setField('task',target.id,'dependsOn',removePredecessor(state,target,button.dataset.removePredecessor,button.dataset.predecessorType??'FS'));document.getElementById('add-predecessor')?.focus({preventScroll:true});}
});
app.addEventListener('input',event=>{const input=event.target as HTMLInputElement;if(input.id!=='predecessor-filter'||composing||(event as InputEvent).isComposing)return;predecessorPicker.query=input.value;predecessorPicker.active='';render();});
// Timeline: dragging one action onto another, and the small card on a dependency arrow (src/web/timeline.ts).
app.addEventListener('click',event=>{if(!(event.target as HTMLElement).closest('#fill-planned')||!selected)return;const item=state.entities.task[selected],span=item&&undatedSpan(item);if(!item||!span)return;
 // Planned start and end from the subtasks' span, at the usual times; one undo step.
 const ops:Op[]=[{op:'set',entity:'task',id:item.id,field:'plannedAt',value:`${span.from}T${DEFAULT_TIMES.plannedAt}`},{op:'set',entity:'task',id:item.id,field:'plannedEndAt',value:`${span.to}T${DEFAULT_TIMES.plannedEndAt}`}];
 const undo=undoOps(state,ops);enqueue(ops,t('subtaskSpan.fill'));notify(t('subtaskSpan.filled',{span:spanDays(span)}),()=>enqueue(undo,t('ui_main_020')));});
app.addEventListener('timeline-move',event=>{const {id,entity,target,edge}=(event as CustomEvent<{id:string;entity:'task'|'project'|'inbox'|'folder'|'tag';target:string;edge?:'top'|'bottom'|'center'}>).detail;commitMove({entity:'task',ids:[id]},{entity,id:target,edge:edge??'center'});});
app.addEventListener('timeline-link',event=>{const {from,to,type}=(event as CustomEvent<{from:string;to:string;type?:'FS'|'SS'}>).detail,item=state.entities.task[to];if(!item||item.deleted||!state.entities.task[from])return;const result=addPredecessor(state,item,from,type??'FS');if('error' in result){notify(result.error,undefined,true);return;}setField('task',to,'dependsOn',result.value);});
app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest<HTMLElement>('#to-project,#convert-cancel,#convert-confirm');if(!button)return;
 if(button.id==='to-project'&&selected)openConvert(selected);else if(button.id==='convert-cancel')closeConvert();else if(button.id==='convert-confirm')confirmConvert();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&convertDialog){event.preventDefault();event.stopImmediatePropagation();closeConvert();}},true);
app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest<HTMLElement>('#duplicate-task,#duplicate-project,#duplicate-cancel,#duplicate-confirm');if(!button)return;
 if(button.id==='duplicate-task'&&selected)openDuplicate('task',selected);else if(button.id==='duplicate-project')openDuplicate('project',button.dataset.id??'');else if(button.id==='duplicate-cancel')closeDuplicate();else if(button.id==='duplicate-confirm')confirmDuplicate();});
app.addEventListener('input',event=>{const input=event.target as HTMLInputElement,d=duplicateDialog;if(!d)return;
 if(input.id==='duplicate-count'){const n=Math.trunc(Number(input.value));if(!Number.isFinite(n)||n<0||n>DUPLICATE_MAX[d.unit])return;d.count=n;refreshDuplicate();}
 else if(input.id==='duplicate-name'){d.name=input.value;d.edited=true;}});
app.addEventListener('change',event=>{const select=event.target as HTMLSelectElement,d=duplicateDialog;if(!d||select.id!=='duplicate-unit')return;
 const unit:DuplicateUnit=select.value==='weeks'?'weeks':'months';if(unit===d.unit)return;d.count=Math.min(DUPLICATE_MAX[unit],convertShift(d.count,unit));d.unit=unit;
 const input=document.querySelector<HTMLInputElement>('#duplicate-count'),hint=document.getElementById('duplicate-hint');if(input){input.max=String(DUPLICATE_MAX[unit]);input.value=String(d.count);}if(hint)hint.hidden=unit!=='weeks';refreshDuplicate();});
app.addEventListener('keydown',event=>{if(!duplicateDialog)return;const target=event.target as HTMLElement;
 if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeDuplicate();}
 else if(event.key==='Enter'&&(target.id==='duplicate-count'||target.id==='duplicate-name')&&!event.isComposing){event.preventDefault();event.stopImmediatePropagation();confirmDuplicate();}},{capture:true});
// Timeline: dragging a bar, its edges or the red flag (src/web/timeline.ts); one undoable batch, toast with undo.
app.addEventListener('click',event=>{if(!(event.target as HTMLElement).closest('#timeline-tray-toggle'))return;timelineTrayOpen=!timelineTrayOpen;save('gtd-timeline-tray',timelineTrayOpen?'open':'closed');render();document.getElementById('timeline-tray-toggle')?.focus({preventScroll:true});});
app.addEventListener('click',event=>{const target=event.target as HTMLElement;
 if(target.closest('#timeline-draft')){timelineDraft=!timelineDraft;save('gtd-timeline-draft',timelineDraft?'on':'off');
  // Turning drafts on shows them: when none falls in the window, page to the first one (a custom range stays).
  if(timelineDraft&&!timelineCustom()){const days=[...timelineDrafts().values()].map(d=>d.start).sort(),range=timelineSpanNow();if(days.length&&!days.some(d=>d>=range.from&&d<=range.to))timelineOffset=timelineOffsetForDay(localDay(new Date()),timelineZoom(),days[0]);}
  render();document.getElementById('timeline-draft')?.focus({preventScroll:true});return;}
 // Drafts outside the window: go to the first one (a custom range would keep them out of sight, so it is cleared).
 {const jump=target.closest<HTMLElement>('#timeline-draft-jump');if(jump?.dataset.day){if(timelineCustom())setTimelineCustom(null);timelineOffset=timelineOffsetForDay(localDay(new Date()),timelineZoom(),jump.dataset.day);render();document.getElementById('timeline-draft')?.focus({preventScroll:true});return;}}
 if(target.closest('#timeline-draft-apply')){const drafts=timelineDrafts();if(!drafts.size)return;const message=t('timeline.draft.applied',{n:drafts.size});enqueue(draftApplyOps(drafts),message);notify(message,()=>undoRedo('undo'));}});
app.addEventListener('change',event=>{const input=event.target as HTMLInputElement;if(input.id!=='timeline-draft-start')return;const project=draftProject();if(!project)return;
 const value=/^\d{4}-\d{2}-\d{2}$/.test(input.value)?`${input.value}T08:00`:null;if((field(project,'plannedAt')??null)===value)return;
 enqueue([{op:'set',entity:'project',id:project.id,field:'plannedAt',value}],t('timeline.draft.startSet'));});
app.addEventListener('timeline-schedule',event=>{const {id,day}=(event as CustomEvent<{id:string;day:string}>).detail,item=state.entities.task[id];if(!item)return;
 const fields=timelineScheduleFields(item,day);if(!fields)return;
 const message=t('timeline.tray.done',{name:label(item),date:`${Number(day.slice(5,7))}/${Number(day.slice(8,10))}`});
 enqueue(Object.entries(fields).map(([name,value])=>({op:'set' as const,entity:'task' as const,id,field:name,value})),message);
 notify(message,()=>undoRedo('undo'));});
app.addEventListener('timeline-drag',event=>{const {id,mode,days,draft}=(event as CustomEvent<{id:string;mode:TimelineDrag;days:number;draft?:boolean}>).detail;
 // A dashed draft moves from its drafted dates; the result is planned dates of its own (it stops being a draft).
 const item=draft?draftState(state,timelineDrafts()).entities.task[id]:state.entities.task[id];if(!item||item.deleted)return;
 const fields=timelineDragFields(item,floatingNow(),mode,days);if(!fields)return;
 const message=mode==='due'?t('timeline.dragDueDone',{date:md(fields.dueAt)}):mode==='start'?t('timeline.dragStartDone',{date:md(fields.plannedAt)}):mode==='end'?t('timeline.dragEndDone',{date:md(fields.plannedEndAt)}):t('timeline.dragMoved',{start:md(fields.plannedAt),end:md(fields.plannedEndAt)});
 enqueue(Object.entries(fields).map(([name,value])=>({op:'set' as const,entity:'task' as const,id,field:name,value})),message);
 notify(message,()=>undoRedo('undo'));});
// Draft mode: dragging the end of a dashed bar sets the action's length (estimate, 8 hours a day); the drafts after it move.
app.addEventListener('timeline-draft-days',event=>{const {id,days}=(event as CustomEvent<{id:string;days:number}>).detail,item=state.entities.task[id];if(!item||item.deleted)return;
 const message=t('timeline.draft.daysSet',{name:item.fields.name?.value as string??'',n:days});
 enqueue([{op:'set' as const,entity:'task' as const,id,field:'estimateMinutes',value:draftEstimate(days)}],message);
 notify(message,()=>undoRedo('undo'));});
app.addEventListener('timeline-dep',event=>{const d=(event as CustomEvent<{action:'lag'|'remove';succ:string;pred:string;type:string;value:string}>).detail,item=state.entities.task[d.succ];if(!item||item.deleted)return;setField('task',d.succ,'dependsOn',d.action==='remove'?removePredecessor(state,item,d.pred,d.type):setPredecessorLag(state,item,d.pred,d.type,d.value));});
app.addEventListener('change',event=>{const input=event.target as HTMLInputElement;if(input.dataset.predecessorRetype){const item=owner(input);if(!item)return;const result=setPredecessorType(state,item,input.dataset.predecessorRetype,input.dataset.predecessorType??'FS',input.value);if('error' in result){notify(result.error,undefined,true);render();return;}setField('task',item.id,'dependsOn',result.value);return;}if(!input.dataset.predecessorLag)return;const item=owner(input);if(item)setField('task',item.id,'dependsOn',setPredecessorLag(state,item,input.dataset.predecessorLag,input.dataset.predecessorType??'FS',input.value));});
app.addEventListener('keydown',event=>{const target=event.target as HTMLElement;if(target.id!=='predecessor-filter')return;
 if(composing||event.isComposing||event.keyCode===229){event.stopPropagation();return;}
 const item=selected?state.entities.task[selected]:null;if(!item)return;
 if(event.key==='Escape'){event.preventDefault();event.stopPropagation();predecessorPicker={open:false,query:'',active:''};render();document.getElementById('add-predecessor')?.focus({preventScroll:true});return;}
 if(event.key==='Enter'){event.preventDefault();event.stopPropagation();const active=document.querySelector<HTMLElement>('#predecessor-options .active');if(active?.dataset.addPredecessor)choosePredecessor(active.dataset.addPredecessor);return;}
 if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();event.stopPropagation();const current=document.querySelector<HTMLElement>('#predecessor-options .active')?.dataset.addPredecessor??'';predecessorPicker.active=predecessorActive(state,item,predecessorPicker.query,current,event.key==='ArrowDown'?1:-1);render();focusPredecessorFilter();document.getElementById(`predecessor-option-${predecessorPicker.active}`)?.scrollIntoView({block:'nearest'});}
});
app.addEventListener('keydown',event=>{const target=event.target as HTMLElement,kind=target.closest<HTMLElement>('[data-choice-picker]')?.dataset.choicePicker as ChoiceKind|undefined;
 if(target.id==='location'&&['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();event.stopPropagation();if(!locationPicker)target.click();document.getElementById('location-filter')?.focus();return;}
 if(!kind)return;
 if(composing||event.isComposing||event.keyCode===229){event.stopPropagation();return;}
 if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeChoice(kind);return;}
 if(event.key==='Tab'){window.setTimeout(()=>closeChoice(kind,false),0);return;}
 if(!['ArrowDown','ArrowUp','Enter'].includes(event.key))return;
 event.preventDefault();event.stopPropagation();const rows=choiceRows(kind).filter(c=>!c.disabled),draft=choiceDraft[kind];
 if(event.key==='Enter'){const choice=rows.find(c=>c.id===draft.active);if(choice)document.getElementById(`${kind}-option-${choice.id}`)?.click();return;}
 const i=rows.findIndex(c=>c.id===draft.active);draft.active=rows.length?rows[(i+(event.key==='ArrowDown'?1:-1)+rows.length)%rows.length].id:'';render();document.getElementById(kind==='location'?'location-filter':'tag-filter')?.focus({preventScroll:true});document.getElementById(`${kind}-option-${draft.active}`)?.scrollIntoView({block:'nearest'});
});
app.addEventListener('keydown',event=>{const target=event.target as HTMLElement;const foldButton=target.closest<HTMLButtonElement>('[data-group-fold],[data-task-fold]');
 if(foldButton&&!event.altKey&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&['ArrowLeft','ArrowRight'].includes(event.key)){
  event.preventDefault();event.stopPropagation();
  const group=foldButton.dataset.groupFold,key=group??foldButton.dataset.taskFold!,set=group?collapsedGroups:collapsedTasks;
  event.key==='ArrowLeft'?set.add(key):set.delete(key);
  save(group?'gtd-collapsed-groups':'gtd-collapsed-tasks',JSON.stringify([...set]));render();
  document.querySelector<HTMLButtonElement>(`[data-${group?'group':'task'}-fold="${CSS.escape(key)}"]`)?.focus({preventScroll:true});return;
 }
 const dayButton=target.closest<HTMLButtonElement>('[data-calendar-day]');if(picker&&dayButton&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)){event.preventDefault();event.stopPropagation();const base=dayButton.dataset.calendarDay!,date=new Date(`${base}T12:00`),offset=event.key==='Home'?-date.getDay():event.key==='End'?6-date.getDay():event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:7;date.setDate(date.getDate()+offset);const next=calendarDay(date);picker.month=next.slice(0,7);render();document.querySelector<HTMLButtonElement>(`#calendar-day-${next}`)?.focus({preventScroll:true});return;}if(event.key==='Enter'&&target.closest<HTMLButtonElement>('.task-open')){const id=target.closest<HTMLButtonElement>('.task-open')?.dataset.task;if(id){event.preventDefault();event.stopPropagation();inspectorHidden=false;save('gtd-inspector-hidden','false');navigate(view,id);}return;}const handle=target.closest<HTMLElement>('[data-splitter]');if(!handle||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const sidebar=handle.dataset.splitter==='sidebar',min=sidebar?200:280,max=sidebar?360:480,next=Math.max(min,Math.min(max,(sidebar?sidebarWidth:inspectorWidth)+(event.key==='ArrowRight'?16:-16)));if(sidebar)sidebarWidth=next;else inspectorWidth=next;save(`gtd-${sidebar?'sidebar':'inspector'}-width`,String(next));app.querySelector<HTMLElement>('.workspace')?.style.setProperty(`--${sidebar?'sidebar':'inspector'}-width`,`${next}px`);handle.setAttribute('aria-valuenow',String(next));});
app.addEventListener('click',event=>{if(event.detail!==2)return;const groupKey=(event.target as HTMLElement).closest<HTMLElement>('[data-group-fold]')?.dataset.groupFold;if(groupKey&&/^(project|folder):/.test(groupKey)&&state.entities[groupKey.split(':')[0] as 'project'|'folder'][groupKey.slice(groupKey.indexOf(':')+1)]){event.preventDefault();event.stopImmediatePropagation();collapsedGroups.delete(groupKey);save('gtd-collapsed-groups',JSON.stringify([...collapsedGroups]));navigate(groupKey);}},true);
app.addEventListener('dblclick',event=>{const handle=(event.target as HTMLElement).closest<HTMLElement>('[data-splitter]');if(!handle)return;const sidebar=handle.dataset.splitter==='sidebar',next=sidebar?252:360;if(sidebar)sidebarWidth=next;else inspectorWidth=next;save(`gtd-${sidebar?'sidebar':'inspector'}-width`,String(next));app.querySelector<HTMLElement>('.workspace')?.style.setProperty(`--${sidebar?'sidebar':'inspector'}-width`,`${next}px`);handle.setAttribute('aria-valuenow',String(next));});
app.addEventListener('pointerdown',event=>{const handle=(event.target as HTMLElement).closest<HTMLElement>('[data-splitter]');if(!handle||compactLayout()||isDragging())return;event.preventDefault();const sidebar=handle.dataset.splitter==='sidebar',start=event.clientX,initial=sidebar?sidebarWidth:inspectorWidth,min=sidebar?200:280,max=sidebar?360:480;app.querySelector<HTMLElement>('.workspace')?.classList.add('is-resizing');handle.setPointerCapture(event.pointerId);const move=(next:PointerEvent)=>{const width=Math.max(min,Math.min(max,initial+(sidebar?next.clientX-start:start-next.clientX)));if(sidebar)sidebarWidth=width;else inspectorWidth=width;app.querySelector<HTMLElement>('.workspace')?.style.setProperty(`--${sidebar?'sidebar':'inspector'}-width`,`${width}px`);handle.setAttribute('aria-valuenow',String(width));};const end=()=>{app.querySelector<HTMLElement>('.workspace')?.classList.remove('is-resizing');handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('pointercancel',end);save(`gtd-${sidebar?'sidebar':'inspector'}-width`,String(sidebar?sidebarWidth:inspectorWidth));};handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',end);handle.addEventListener('pointercancel',end);});
// body[data-layout] changes only after the layout switch has re-rendered, so e2e tests can wait for it after resizing.
const markLayout=()=>{document.body.dataset.layout=compactLayout()?'compact':'wide';};markLayout();
window.matchMedia('(max-width:1023px)').addEventListener('change',()=>{const input=app.querySelector<HTMLInputElement>('[data-inline-title]');if(input)finishInlineTitle(input);mobileMore=false;mobileCapture=null;mobileDraft='';render();markLayout();});
app.addEventListener('focusout',event=>{if(rerendering||deleteDialog)return;const input=event.target as HTMLInputElement|HTMLTextAreaElement;if(input.dataset.tagTimer){saveTagTimer(input as HTMLInputElement);return;}if(input.dataset.tagPlace){const id=input.dataset.id!,tag=state.entities.tag[id];if(!tag||tag.deleted)return;const place={...tagPlace(tag)};if(input.dataset.tagPlace==='address'){if(input.value.length>500)return;const before=place.address,next=input.value.trim();if(next)place.address=next;else delete place.address;if(next&&next!==before){writePlace(id,place);void geocodeTag(id,next);return;}if(!next)geocodeStatus.delete(id);}else if(input.dataset.tagPlace==='query'){if(input.value.length>100)return;if(input.value.trim())place.query=input.value.trim();else delete place.query;}else{const parsed=coordinates(input.value);if(parsed===undefined){invalidCoordinates.set(id,input.value);render();return;}invalidCoordinates.delete(id);delete place.lat;delete place.lng;if(parsed)Object.assign(place,parsed);}writePlace(id,place);window.setTimeout(()=>render(),0);return;}if(!input.dataset.field&&!input.dataset.property)return;if(input.dataset.field)saveField(input);if(input.dataset.property)changeEntity(input);window.setTimeout(()=>render(),0);});
app.addEventListener('input',event=>{if(composing||(event as InputEvent).isComposing)return;const input=event.target as HTMLInputElement|HTMLTextAreaElement;if(picker&&(input.id==='calendar-hour'||input.id==='calendar-minute')){const hour=document.querySelector<HTMLInputElement>('#calendar-hour')?.value??'0',minute=document.querySelector<HTMLInputElement>('#calendar-minute')?.value??'0';picker.time=pickerTime(hour,minute);return;}if(input.id==='new-task'&&mobileCapture){mobileDraft=input.value;}else if(input.id==='search'){searchQuery=input.value;const start=input.selectionStart;render();const replacement=document.querySelector<HTMLInputElement>('#search');replacement?.focus();replacement?.setSelectionRange(start,start);}else if(input.id==='palette-search'){paletteQuery=input.value;paletteIndex=0;render();document.querySelector<HTMLInputElement>('#palette-search')?.focus();}else if(input.id==='tag-filter'&&/[,，]/.test(input.value)){addTagsAndContinue(input.value);}else if(input.id==='tag-filter'||input.id==='location-filter'){const kind=input.id==='tag-filter'?'tag':'location';choiceDraft[kind].query=input.value;choiceDraft[kind].active='';render();}else if(input.id==='detail-note'||input.id==='detail-name'){input.style.height='auto';input.style.height=`${input.scrollHeight}px`;}});
// Capture modal navigation before list shortcuts. Nested dialogs retain their own Escape handling.
window.addEventListener('keydown',event=>{
 if(editableTarget(event.target)&&(composing||event.isComposing))return;
 if((event.target as HTMLElement).closest('[data-timeline-event],.timeline-event-detail'))return;
 if(!paletteOpen&&!helpOpen&&!deleteDialog&&manualLink===null&&!perspectiveDraft&&shortcut(shortcutKey(event),event.metaKey,event.ctrlKey,false,event.shiftKey,event.altKey)==='focusEdit'){
  event.preventDefault();event.stopImmediatePropagation();setFocusEdit(!focusEdit);return;
 }
 const modal=document.querySelector<HTMLElement>('.focus-inspector');
 if(!modal||paletteOpen||helpOpen||deleteDialog||manualLink!==null||picker||locationPicker||tagPicker)return;
 if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();setFocusEdit(false);}
 const action=shortcut(shortcutKey(event),event.metaKey,event.ctrlKey,Boolean((event.target as HTMLElement).closest('input,textarea,select')),event.shiftKey,event.altKey);
 if(action&&['up','down','newSibling','search','sidebar','inspector','new','moveUp','moveDown'].includes(action)){event.preventDefault();event.stopImmediatePropagation();return;}
 if(event.key==='Tab'){
  const controls=[...modal.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,select,a[href],[tabindex="0"]')].filter(el=>el.getClientRects().length&&!el.closest('[hidden]'));
  const i=controls.indexOf(document.activeElement as HTMLElement);
  if(i<0||event.shiftKey&&i===0||!event.shiftKey&&i===controls.length-1){event.preventDefault();event.stopImmediatePropagation();controls[event.shiftKey?controls.length-1:0]?.focus();}
 }
},true);
app.addEventListener('click',event=>{
 const button=(event.target as HTMLElement).closest<HTMLElement>('button');if(!button)return;
 if(button.id==='expand-detail'||button.id==='collapse-detail'||focusEdit&&button.id==='close-detail-alt'){event.stopImmediatePropagation();setFocusEdit(button.id==='expand-detail');return;}
 if(button.id==='add-estimate'&&selected){estimateExpanded.add(selected);render();document.getElementById('estimate')?.focus();return;}
 if(button.id==='add-url'&&selected){urlExpanded.add(selected);render();document.getElementById('task-url')?.focus();return;}
 const section=button.dataset.inspectorFold;
 if(section){inspectorCollapsed.has(section)?inspectorCollapsed.delete(section):inspectorCollapsed.add(section);save('gtd-inspector-collapsed',JSON.stringify([...inspectorCollapsed]));render();document.getElementById(`fold-${section}`)?.focus();return;}
 const name=button.dataset.addDate;if(name)expandTaskDate(name);
},true);
// Commit the old field before rendering, then look up the new input after any synchronous save render.
function expandTaskDate(name:string){
 if(!selected)return;
 const id=selected;(document.activeElement as HTMLElement|null)?.blur();
 expandedDates.add(`${id}:${name}`);render();document.getElementById(`edit-${name}`)?.focus();
}
// Opening an empty date cannot rely on click: the old field's blur can redraw between down and up.
// The click handler above remains for keyboard and assistive-technology activation.
app.addEventListener('pointerdown',event=>{
 const button=(event.target as HTMLElement).closest<HTMLElement>('.task-inspector button');
 if(event.button===0&&button?.dataset.addDate){event.preventDefault();expandTaskDate(button.dataset.addDate);return;}
 if((event.target as HTMLElement).closest('.task-inspector .date-value>button,.task-inspector .date-shortcuts button,.task-inspector .duration-presets button'))event.preventDefault();
});
function replaceDateDraft(button:HTMLElement,value:string){
 const input=button.closest('.date-field')?.querySelector<HTMLInputElement>('input[data-field]');
 if(input&&input===document.activeElement)input.value=value.replace('T',' ');
}
app.addEventListener('focusout',event=>{
 if(rerendering)return;const field=(event.target as HTMLElement).closest<HTMLElement>('.task-inspector .date-field'),id=field?.dataset.dateOwner,name=field?.dataset.dateName;
 if(!field||!id||!name)return;
 window.setTimeout(()=>{const current=document.querySelector<HTMLElement>(`.task-inspector [data-date-name="${name}"]`);if(!current?.contains(document.activeElement)){expandedDates.delete(`${id}:${name}`);if(selected===id)render();}},0);
});
window.addEventListener('keydown',event=>{if(editableTarget(event.target)&&(composing||event.isComposing))return;const target=event.target as HTMLElement,typing=Boolean(target.closest('input,textarea,select,[contenteditable="true"]'));if(entityInfoOpen&&event.key==='Escape'&&!picker&&!perspectiveDraft&&manualLink===null&&!paletteOpen&&!helpOpen&&!taskMenu&&!tagMenu&&!deleteDialog&&!logoutDialog&&!mobileMore&&!moveMenu&&!icalDelete){entityInfoOpen=false;render();document.getElementById('entity-info')?.focus();event.preventDefault();return;}if(mobileCapture&&event.key==='Escape'){mobileCapture=null;mobileDraft='';render();event.preventDefault();return;}if(mobileMore){if(event.key==='Escape'){event.preventDefault();mobileMore=false;render();document.querySelector<HTMLElement>('[data-mobile-tab="more"]')?.focus();}else if(event.key==='Tab'){const buttons=[...document.querySelectorAll<HTMLElement>('.mobile-sheet button')],i=buttons.indexOf(document.activeElement as HTMLElement);if(event.shiftKey&&i===0||!event.shiftKey&&i===buttons.length-1){event.preventDefault();buttons[event.shiftKey?buttons.length-1:0]?.focus();}}return;}if(manualLink!==null){if(event.key==='Escape'){event.preventDefault();manualLink=null;render();}else if(event.key==='Tab'){event.preventDefault();(document.activeElement?.id==='manual-link'?document.querySelector<HTMLElement>('#close-manual-link'):document.querySelector<HTMLElement>('#manual-link'))?.focus();}return;}if(taskMenu){if(event.key==='Escape'||event.key==='Tab'){closeTaskMenu();if(event.key==='Escape')event.preventDefault();}else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();document.querySelector<HTMLElement>('.task-context-menu button')?.focus();}return;}if(perspectiveDraft){if(event.key==='Enter'&&target.matches('[data-pe-search]')){event.preventDefault();const searchId=target.id;render();document.getElementById(searchId)?.closest('.rule-entity-menu')?.querySelector<HTMLElement>('[role=option]')?.click();return;}if(event.key==='Escape'){event.preventDefault();if(perspectiveEditor?.closeMenu(render))return;closePerspectiveEditor();render();returnFocus?.focus();}else if(event.key==='Tab'){const controls=[...document.querySelectorAll<HTMLElement>('.perspective-dialog input,.perspective-dialog select,.perspective-dialog button:not(:disabled)')],i=controls.indexOf(document.activeElement as HTMLElement);if(event.shiftKey&&i===0||!event.shiftKey&&i===controls.length-1){event.preventDefault();controls[event.shiftKey?controls.length-1:0]?.focus();}}return;}if(tagMenu){const buttons=[...document.querySelectorAll<HTMLButtonElement>('.tag-context-menu button')];const i=buttons.indexOf(document.activeElement as HTMLButtonElement);if(['Escape','Tab'].includes(event.key)){closeTagMenu();if(event.key==='Escape')event.preventDefault();return;}if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(i+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();return;}if(event.key==='Enter'||event.key===' '){event.preventDefault();buttons[i]?.click();return;}return;}const rail=target.closest<HTMLElement>('.perspective-nav');if(rail&&(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey)){event.preventDefault();sidebarActions=rail.dataset.navLine!;render();document.querySelector<HTMLElement>('.perspective-nav [role="menuitem"]')?.focus();return;}const chip=target.closest<HTMLElement>('[data-tag-chip]');if(chip&&(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey)){event.preventDefault();openTagMenu(chip);return;}if(picker&&event.key==='Escape'&&document.querySelector('.calendar-popover')){const name=picker.field;picker=null;render();document.querySelector<HTMLButtonElement>(`#open-calendar-${name}`)?.focus({preventScroll:true});event.preventDefault();return;}const taskRow=target.closest<HTMLElement>('[data-row]');if(taskRow&&!target.closest('[data-tag-chip]')&&(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey)){event.preventDefault();openTaskMenu(taskRow);return;}if(target.closest('.calendar-popover'))return;if(!typing&&event.key==='Enter'&&!event.altKey&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!paletteOpen&&!helpOpen&&!deleteDialog&&!logoutDialog&&(target.closest('.task-open')||target===document.body&&selected)){event.preventDefault();openSiblingTask(target.closest<HTMLElement>('[data-row]')?.dataset.row??selected!);return;}if(!typing&&target.closest('button')&&['Enter',' '].includes(event.key))return;if(event.key==='Enter'&&target instanceof HTMLInputElement&&target.closest('[data-repeat-editor]')){event.preventDefault();target.blur();return;}if(event.key==='Enter'&&target instanceof HTMLInputElement&&(target.dataset.field||target.dataset.property||target.dataset.tagPlace)){event.preventDefault();target.blur();return;}if(deleteDialog){if(event.key==='Escape'){deleteDialog=null;render();returnFocus?.focus();event.preventDefault();}else if(event.key==='Tab'){const choices=[...document.querySelectorAll<HTMLButtonElement>('.delete-scrim button')];const i=choices.indexOf(document.activeElement as HTMLButtonElement);choices[(i+(event.shiftKey?-1:1)+choices.length)%choices.length]?.focus();event.preventDefault();}return;}if(sidebarActions&&event.key==='Escape'){const id=sidebarActions;sidebarActions=null;render();document.querySelector<HTMLButtonElement>(`[data-sidebar-more="${CSS.escape(id)}"]`)?.focus();event.preventDefault();return;}if(logoutDialog){if(event.key==='Escape'){logoutDialog=false;render();returnFocus?.focus();event.preventDefault();}else if(event.key==='Tab'){const choices=[...document.querySelectorAll<HTMLButtonElement>('.logout-dialog button')];const i=choices.indexOf(document.activeElement as HTMLButtonElement);choices[(i+(event.shiftKey?-1:1)+choices.length)%choices.length]?.focus();event.preventDefault();}return;}if(event.key==='Escape'&&creating){creating=null;render();event.preventDefault();return;}const action=shortcut(shortcutKey(event),event.metaKey,event.ctrlKey,typing,event.shiftKey,event.altKey);if(paletteOpen){if(event.key==='Escape'){closePalette();event.preventDefault();}else if(event.key==='ArrowDown'||event.key==='ArrowUp'){paletteIndex=Math.max(0,Math.min(commands().length-1,paletteIndex+(event.key==='ArrowDown'?1:-1)));render();document.querySelector<HTMLInputElement>('#palette-search')?.focus();event.preventDefault();}else if(event.key==='Enter'){const found=commands()[paletteIndex];if(found)runCommand(found.action);event.preventDefault();}return;}if(helpOpen){if(event.key==='Escape'||event.key==='?'){helpOpen=false;render();event.preventDefault();}else if(event.key==='Tab'){const panel=document.querySelector<HTMLElement>('.help');const close=panel?.querySelector<HTMLElement>('button');(document.activeElement===close?panel:close)?.focus();event.preventDefault();}return;}if(action==='palette'){openPalette();event.preventDefault();return;}if(action==='escape'){if(event.defaultPrevented||locationPicker||tagPicker){if(locationPicker||tagPicker)closeChoice(locationPicker?'location':'tag');return;}if(viewOptionsOpen)viewOptionsOpen=false;else if(sidebarMoreOpen)sidebarMoreOpen=false;else if(typing){(target as HTMLElement).blur();quickOpen=false;siblingAfter=null;}else if(helpOpen)helpOpen=false;else if(selected||selectedTasks.size){selectedTasks.clear();navigate(view);}else if(menuOpen)menuOpen=false;else if(tagPicker)tagPicker=false;else quickOpen=false;render();return;}if(!token)return;if(!event.altKey&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&['ArrowLeft','ArrowRight'].includes(event.key)&&!event.defaultPrevented&&(target===document.body||Boolean(target.closest('[data-row]')))){
 const id=target.closest<HTMLElement>('[data-row]')?.dataset.row??selected;
 if(id&&document.querySelector(`[data-task-fold="${CSS.escape(id)}"]`)){
  event.preventDefault();event.key==='ArrowLeft'?collapsedTasks.add(id):collapsedTasks.delete(id);save('gtd-collapsed-tasks',JSON.stringify([...collapsedTasks]));render();
  document.querySelector<HTMLButtonElement>(`[data-row="${CSS.escape(id)}"] .task-open`)?.focus({preventScroll:true});return;
 }
}if(!action)return;if(action==='markReviewed'){if(reviewCurrent()){event.preventDefault();markReviewed();}return;}const rows=visibleTasks();if(action==='undo'||action==='redo'){undoRedo(action);event.preventDefault();return;}if(action==='cleanup')cleanCompleted();else if(action==='sidebar')setSidebarHidden(!sidebarHidden);else if(action==='inspector')setInspectorHidden(!inspectorHidden);else if(action==='moveUp'||action==='moveDown')shiftTask(action==='moveUp'?-1:1);else if(action==='indent'||action==='outdent')indentTask(action==='outdent');else if(action==='editTitle'&&selected&&!compactLayout()&&!focusEdit&&document.querySelector(`[data-row="${CSS.escape(selected)}"]`)){beginInlineTitle(selected);}else if(['editTitle','editNote','tag'].includes(action)&&selected&&state.entities.task[selected]&&!state.entities.task[selected].deleted){inspectorHidden=false;save('gtd-inspector-hidden','false');tagPicker=action==='tag';navigate(view,selected);document.querySelector<HTMLElement>(action==='editTitle'?'#detail-name':action==='editNote'?'#detail-note':'#tag-filter')?.focus();}else if(action==='viewOptions'){if(viewKind()){viewOptionsOpen=!viewOptionsOpen;render();}}else if(action==='expandAll'||action==='collapseAll'){foldSidebar(action==='collapseAll');foldOutline(action==='collapseAll');render();}else if(action==='new'){openNewTask();}else if(action==='search')document.querySelector<HTMLInputElement>('#search')?.focus();else if(action==='help'){helpOpen=true;render();document.querySelector<HTMLElement>('.help')?.focus();}else if(action==='up'||action==='down'){const i=rows.findIndex(x=>x.id===selected),next=rows[Math.max(0,Math.min(rows.length-1,i+(action==='down'?1:-1)))];if(next){if(next.id!==selected)picker=null;selected=next.id;render();app.querySelector<HTMLButtonElement>(`[data-row="${CSS.escape(next.id)}"] .task-open`)?.focus({preventScroll:true});app.querySelector(`[data-row="${CSS.escape(next.id)}"]`)?.scrollIntoView({block:'nearest'});}}else if(action==='newSibling'&&selected){openSiblingTask(selected);}else if(selected&&state.entities.task[selected]){const item=state.entities.task[selected];if(action==='complete')complete(item);else if(action==='delete')removeItem('task',item);else if(action==='flag')setField('task',item.id,'flagged',!field(item,'flagged'));}event.preventDefault();});
window.addEventListener('hashchange',()=>{const own=ownHash!==null&&location.hash===ownHash;ownHash=null;if(own)return;clearComposition();migrateLegacyHash();focusEdit=location.hash.endsWith('/focus');const parsed=parseHash(location.hash);settingsPage=parsed.page;if(parsed.view!=='settings')clearDeviceSecrets();if(parsed.view==='settings')menuOpen=false;mobileMore=false;viewOptionsOpen=false;sidebarMoreOpen=false;const changedView=view!==parsed.view;if(changedView){siblingAfter=null;overdueOnly=false;sidebarMoreOpen=false;entityInfoOpen=false;mobileCapture=null;mobileDraft='';}if(parsed.selected&&(changedView||selected!==parsed.selected))inspectorHidden=false;if(changedView||selected!==parsed.selected)picker=null;view=parsed.view;scopeSelection=parsed.scope??null;selected=parsed.selected;taskMenu=null;resolveTaskDeepLink();if(changedView){quickOpen=false;resetCleanup();libraryBrowsing=false;libraryMode=libraryFor(view)??libraryMode;revealScope(view);}render();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token)void pull().then(sendPending).then(locatePlacesIfAllowed).catch(()=>{});});window.addEventListener('online',()=>{if(token)void pull().then(sendPending).catch(()=>{});});// A live socket carries changes; a five-minute pull also authenticates the device
// and detects silent half-open sockets. Disconnected clients keep the 30s fallback.
let lastPollAt=Date.now();
window.setInterval(()=>{if(!token)return;const interval=socket?.readyState===WebSocket.OPEN?DEVICE_CHECK_MS:30000;if(Date.now()-lastPollAt<interval)return;lastPollAt=Date.now();void pull().then(sendPending).catch(()=>{});},30000);
const onboarding=installOnboarding((path,init={})=>api(path,init));
app.addEventListener('click',event=>{if((event.target as HTMLElement).closest('#settings-guide'))onboarding.open();});
installAiNotes({api:(path,init={})=>api(path,init),render,visible:()=>settingsPage==='ai-notes',notify:text=>notify(text)});
installAuth({logout:()=>reset(),api:(path,init={})=>fetch(path,{...init,headers:{Authorization:`Bearer ${token}`,...(init.headers??{})}}),render,loggedIn:()=>Boolean(token),unlocked:async()=>{await pull();void connect();},login:async body=>{
 clearAuth();token=body.token;deviceId=body.id;txCache=TransactionCache.forToken(token);cacheLoaded=false;cacheTail=null;save(tokenKey,token);save(deviceKey,deviceId);pending=[];persistPending();
 if(body.resetRequired){navigate('settings/account');return;}
 // Conditional passkey login has no form work() finally to reveal the workspace.
 render();
 await pull();void connect();void onboarding.firstRun();if(body.recoveryRemaining!==undefined&&body.recoveryRemaining<10)notify(t('auth.remaining',{count:body.recoveryRemaining}));
}});
if(token&&!deviceId){loginMessage=t('ui_main_259');token='';save(tokenKey,'');}if(token){rebuild();void pull().then(()=>{void connect();void sendPending();void onboarding.firstRun();}).catch(()=>{void connect();});}else render();

// Dismiss only the popover on outside pointerdown so the original click still reaches its target.
document.addEventListener('pointerdown',event=>{if(!picker||document.querySelector('.calendar-popover')?.closest('.date-field')?.contains(event.target as Node))return;const name=picker.field;picker=null;document.querySelector('.calendar-popover')?.remove();document.querySelector(`#open-calendar-${name}`)?.setAttribute('aria-expanded','false');},true);

app.addEventListener('scroll',()=>{if(picker)requestAnimationFrame(positionCalendar);},true);

app.addEventListener('submit',event=>{
 const form=event.target as HTMLFormElement;if(form.id!=='ical-add-form'&&!form.dataset.icalReplaceForm)return;
 event.preventDefault();if(icalBusy)return;const data=new FormData(form),url=String(data.get('url')??''),id=form.dataset.icalReplaceForm;
 const body=id?{url}:{name:String(data.get('name')??'').trim(),url,color:String(data.get('color'))};
 icalDraft={name:'',url:'',color:perspectiveColors[0]};icalReplacementUrl='';form.reset();(document.activeElement as HTMLElement)?.blur();void icalMutation(()=>changeIcal(id?`/${id}`:'',id?'PATCH':'POST',body));
});
app.addEventListener('change',event=>{const input=event.target as HTMLInputElement;if(input.dataset.icalToggle)void icalMutation(()=>changeIcal(`/${input.dataset.icalToggle}`,'PATCH',{enabled:input.checked}));else if(input.dataset.icalColor){const id=input.dataset.icalColor,color=input.value;void icalMutation(()=>changeIcal(`/${id}`,'PATCH',{color}));}});
app.addEventListener('click',event=>{
 const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button');if(!button)return;
 if(button.dataset.icalCancel){icalReplace=null;icalDelete=null;icalReplacementUrl='';render();return;}
 if(icalBusy)return;
 if(button.dataset.icalReplace){icalReplacementUrl='';icalReplace=button.dataset.icalReplace;render();document.querySelector<HTMLInputElement>('.ical-replace-form input')?.focus();}
 if(button.dataset.icalDelete){icalDelete=button.dataset.icalDelete;render();document.querySelector<HTMLElement>('[data-ical-cancel]')?.focus();}
 if(button.dataset.icalConfirm)void icalMutation(()=>changeIcal(`/${button.dataset.icalConfirm}`,'DELETE'));
 const id=button.dataset.icalUp??button.dataset.icalDown;
 if(id){const index=icals!.findIndex(c=>c.id===id),other=icals![index+(button.dataset.icalUp?-1:1)],current=icals![index];if(other)void icalMutation(async()=>{await changeIcal(`/${current.id}`,'PATCH',{rank:other.rank});await changeIcal(`/${other.id}`,'PATCH',{rank:current.rank});});}
});
window.addEventListener('keydown',event=>{if(!icalDelete)return;if(event.key==='Escape'){icalDelete=null;render();event.preventDefault();}else if(event.key==='Tab'){const buttons=[...document.querySelectorAll<HTMLElement>('.delete-scrim button')],index=buttons.indexOf(document.activeElement as HTMLElement);buttons[(index+(event.shiftKey?-1:1)+buttons.length)%buttons.length]?.focus();event.preventDefault();}},true);

app.addEventListener('input',event=>{const input=event.target as HTMLInputElement;if(input.closest('#ical-add-form')){if(input.name==='name'||input.name==='url'||input.name==='color')icalDraft[input.name]=input.value;}else if(input.closest('.ical-replace-form'))icalReplacementUrl=input.value;});
app.addEventListener('change',event=>{const select=event.target as HTMLSelectElement;if(select.id==='ical-color')icalDraft.color=select.value;});

function rememberNotificationForm(form:HTMLFormElement){const data=new FormData(form);notificationDraft=Object.fromEntries(['url','key','header','prefix','start','end'].map(key=>[key,String(data.get(key)??'')]));notificationDraft.enabled=(form.elements.namedItem('enabled') as HTMLInputElement).checked;notificationDraft.quiet=(form.elements.namedItem('quiet') as HTMLInputElement).checked;}
app.addEventListener('input',event=>{const form=(event.target as HTMLElement).closest<HTMLFormElement>('#notification-form');if(form)rememberNotificationForm(form);});
app.addEventListener('change',event=>{const form=(event.target as HTMLElement).closest<HTMLFormElement>('#notification-form');if(form)rememberNotificationForm(form);});
app.addEventListener('submit',event=>{const form=event.target as HTMLFormElement;if(form.id!=='notification-form')return;event.preventDefault();rememberNotificationForm(form);const d=notificationDraft!;const body={...(d.url?{url:d.url}:{}),...(d.key?{key:d.key}:{}),header:d.header,prefix:d.prefix,enabled:d.enabled,quiet:{enabled:d.quiet,start:d.start,end:d.end}};void notificationMutation('PUT',body);});
app.addEventListener('click',event=>{const button=(event.target as HTMLElement).closest('button');if(button?.id==='notification-test')void notificationMutation('POST',undefined,true);if(button?.id==='notification-delete')void notificationMutation('DELETE');});
app.addEventListener('click',event=>{const target=event.target as HTMLElement;
 const group=target.closest<HTMLElement>('[data-focus-target]');if(group){const [kind,...rest]=(group.dataset.focusTarget??'').split(':');const id=rest.join(':');if((kind==='project'||kind==='folder')&&id){setFocus({kind,id,task:null});selected=null;navigate(`${kind}:${id}`);}return;}
 if(target.closest('#focus-start')){const here=focusHere();if(here){setFocus(here);selected=null;render();}return;}
 if(target.closest('#focus-exit')){setFocus(null);render();return;}
 if(target.closest('#focus-back')&&focusOn){const scope=focusScope()!;menuOpen=false;navigate(`${scope.kind}:${scope.id}`);return;}
 const focusView=target.closest<HTMLElement>('[data-focus-view]')?.dataset.focusView;
 if(focusView&&focusOn){const scope=focusScope()!;menuOpen=false;if(focusView==='timeline'){location.hash=hashFor('timeline',null,scope);return;}navigate(focusView==='list'?`${scope.kind}:${scope.id}`:focusView==='calendar'?'calendar':'places');return;}
 // Breadcrumb in the focus sidebar: the focus moves to that level and the current view (list, timeline, calendar, places) stays.
 const crumb=target.closest<HTMLElement>('[data-focus-crumb]')?.dataset.focusCrumb;if(crumb&&focusOn){const [kind,id,task]=crumb.split(':');const kept=focusViewKind();
  setFocus(kind==='task'?{kind:'project',id,task}:{kind:kind as 'folder'|'project',id,task:null});selected=null;menuOpen=false;
  // Same address as before (the timeline was already on that scope): no hashchange comes, so redraw here. Calendar and places drop the open action from the address too.
  if(kept==='timeline'){const next=hashFor('timeline',null,focusScope());if(location.hash===next)render();else location.hash=next;return;}navigate(kept==='list'?`${focusOn.kind}:${focusOn.id}`:view);return;}
 const sub=target.closest<HTMLElement>('[data-focus-sub]');if(sub&&focusOn){const id=sub.dataset.focusSub||null;focusSub=id===(focusOn.task??null)?null:id;menuOpen=false;if(view==='timeline'){location.hash=hashFor('timeline',null,focusScope());return;}render();}
});
