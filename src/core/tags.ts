import type { State } from './types';

// A tag's kind marks it as a person, a place or a Stepwise timer; null/absent inherits the parent's kind, and a root without one is general.
export const TAG_KINDS=['general','person','place','timer'] as const;
export type TagKind=typeof TAG_KINDS[number];
export function tagKind(state:State,tagId:string):TagKind {
 const seen=new Set<string>();
 for(let id:unknown=tagId;typeof id==='string'&&!seen.has(id);){
  seen.add(id);
  const tag=state.entities.tag[id];if(!tag)break;
  const kind=tag.fields.kind?.value;
  if(TAG_KINDS.includes(kind as TagKind))return kind as TagKind;
  id=tag.fields.parentId?.value;
 }
 return 'general';
}

// Shared by the web tagSymbol renderer and native clients. Deleted children do not form a group.
export function tagGlyph(state:State,tagId:string):'people'|'person'|'pin'|'timer'|'tag-group'|'tag' {
 const kind=tagKind(state,tagId),children=Object.values(state.entities.tag).some(tag=>!tag.deleted&&tag.fields.parentId?.value===tagId);
 return kind==='person'?(children?'people':'person'):kind==='place'?'pin':kind==='timer'?'timer':children?'tag-group':'tag';
}

// GTD "waiting for": an action tagged Waiting (or 等待／等待中, or any tag under one of them) is waiting on someone
// else. The timeline draws it hatched. Matched by name so an existing Waiting tag works without a new field.
const WAITING_NAMES=new Set(['waiting','waiting for','waiting on','等待','等待中','等候']);
export function isWaitingTask(state:State,item:{tags?:string[]}):boolean {
 for(const tagId of item.tags??[]){
  const seen=new Set<string>();
  for(let id:unknown=tagId;typeof id==='string'&&!seen.has(id);){
   seen.add(id);const tag=state.entities.tag[id];if(!tag||tag.deleted)break;
   const name=tag.fields.name?.value;if(typeof name==='string'&&WAITING_NAMES.has(name.trim().toLowerCase()))return true;
   id=tag.fields.parentId?.value;
  }
 }
 return false;
}
