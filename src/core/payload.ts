import type { Entity,Op,Payload } from './types';
import { TAG_KINDS,type TagKind } from './tags';
import { safeId } from './id';
import { validTaskUrl, validTimerUrl } from './url';
import { validAttachments } from './attachments';
import { validDependsOn } from './dependency-shape';
const entities:Entity[]=['task','project','folder','tag','perspective'];
const fields:Record<Entity,string[]>={
 task:['name','note','url','location','rank','deferAt','plannedAt','plannedEndAt','dueAt','completedAt','droppedAt','status','flagged','milestone','estimateMinutes','repeat','originCreatedAt','attachments','placeReminder','dependsOn'],
 project:['name','note','folderId','rank','status','kind','deferAt','plannedAt','dueAt','completedAt','flagged','reviewIntervalDays','lastReviewedAt','nextReviewAt','reviewOff','reviewRule','repeat'],
 folder:['name','parentId','rank'],tag:['name','parentId','rank','status','kind','note','place','timerUrl'],
 perspective:['name','icon','color','rank','rules','display']};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const keys=(x:Record<string,unknown>,allowed:string[])=>Object.keys(x).every(k=>allowed.includes(k));
const id=safeId;
// A tag's place: an address and/or coordinates (lat and lng together).
const coordinate=(x:unknown,limit:number)=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=limit;
// chain: a brand with many branches (docs/places.md); query is the map search text, defaulting to the tag name.
const validPlace=(x:unknown)=>object(x)&&keys(x,['address','lat','lng','chain','query'])&&Object.keys(x).length>0
 &&(x.address===undefined||(typeof x.address==='string'&&x.address.length<=500))
 &&(x.chain===undefined||typeof x.chain==='boolean')&&(x.query===undefined||(typeof x.query==='string'&&x.query.length<=100))
 &&((x.lat===undefined&&x.lng===undefined)||(coordinate(x.lat,90)&&coordinate(x.lng,180)));
import { validRules, validDisplay } from './perspective-rules';
import { validRepeat } from './repeat';
// Same check as review.ts validReviewRule (kept here to avoid an import cycle through created.ts).
const validReviewRuleShape=(rule:unknown)=>!!rule&&typeof rule==='object'&&['daily','weekly','monthly','yearly'].includes(String((rule as {freq?:unknown}).freq))&&validRepeat({series:'review',occurrence:0,rule,method:'fixed'});
const day=(x:unknown)=>x===null||(typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x));
const date=(x:unknown)=>x===null||(typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(x));
export const PLACE_REMINDER_METERS=[100,250,500];
export function validField(entity:Entity,field:string,value:unknown):boolean {
 if(!fields[entity].includes(field))return false;
 if(field==='location')return object(value)&&((value.kind==='inbox'&&keys(value,['kind']))||(value.kind==='project'||value.kind==='task')&&id(value.id)&&keys(value,['kind','id']));
 if(field==='place')return value===null||validPlace(value);
 if(field==='repeat')return validRepeat(value);
 if(field==='url')return validTaskUrl(value);
 if(field==='timerUrl')return validTimerUrl(value);
 if(field==='attachments')return validAttachments(value);
 if(field==='dependsOn')return validDependsOn(value);
 // A task with a place tag picks when its place reminder fires and how close counts (docs/places.md).
 if(field==='placeReminder')return value===null||object(value)&&keys(value,['when','meters'])&&['arrive','leave'].includes(String(value.when))&&PLACE_REMINDER_METERS.includes(value.meters as number);
 if(entity==='perspective'&&field==='rules')return validRules(value);
 if(entity==='perspective'&&field==='display')return validDisplay(value);
 if(entity==='perspective'&&field==='color')return typeof value==='string'&&/^#[0-9A-Fa-f]{6}$/.test(value);
 if(entity==='perspective'&&field==='icon')return typeof value==='string'&&value.length>0&&value.length<=32;
 if(field==='rank')return value===null||(typeof value==='string'&&value.length>0&&value.length<=200&&/^[0-9A-Za-z]+$/.test(value));
 if(['deferAt','plannedAt','plannedEndAt','dueAt','completedAt','droppedAt','originCreatedAt'].includes(field))return date(value);
 if(['lastReviewedAt','nextReviewAt'].includes(field))return day(value);
 if(field==='reviewOff')return value===null||typeof value==='boolean';
 if(field==='reviewRule')return value===null||validReviewRuleShape(value);
 if(field==='flagged')return typeof value==='boolean';
 if(field==='milestone')return value===null||typeof value==='boolean';
 if(['estimateMinutes','reviewIntervalDays'].includes(field))return value===null||(typeof value==='number'&&Number.isFinite(value)&&value>=0);
 if(['folderId','parentId'].includes(field))return value===null||id(value);
 if(field==='status')return typeof value==='string'&&(entity==='tag'?['active','onHold','dropped']:['active','onHold','completed','dropped']).includes(value);
 if(field==='kind')return entity==='tag'?value===null||TAG_KINDS.includes(value as TagKind):['sequential','parallel','singleActions'].includes(String(value));
 return typeof value==='string';
}
export function validatePayload(value:unknown):value is Payload {
 if(!object(value)||!keys(value,['v','ops'])||value.v!==1||!Array.isArray(value.ops)||value.ops.length<1||value.ops.length>500)return false;
 return value.ops.every((raw:unknown)=>{
  if(!object(raw)||typeof raw.op!=='string')return false;
  if(raw.op==='tagAdd'||raw.op==='tagRemove')return keys(raw,['op','taskId','tagId'])&&id(raw.taskId)&&id(raw.tagId);
  if(!entities.includes(raw.entity as Entity)||!id(raw.id))return false;
  const entity=raw.entity as Entity;
  if(raw.op==='delete'||raw.op==='restore')return keys(raw,['op','entity','id']);
  if(raw.op==='set')return keys(raw,['op','entity','id','field','value'])&&typeof raw.field==='string'&&validField(entity,raw.field,raw.value);
  if(raw.op==='create')return keys(raw,['op','entity','id','fields'])&&object(raw.fields)&&Object.entries(raw.fields).every(([f,v])=>validField(entity,f,v));
  return false;
 });
}
export const asPayload=(value:unknown):Payload|null=>validatePayload(value)?value:null;
export type {Op};
