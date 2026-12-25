import { safeId } from './id';
import { TAG_KINDS, type TagKind } from './tags';

// A perspective is a saved rule tree plus display settings (design: docs/perspectives.md).
export type Availability='firstAvailable'|'available'|'remaining'|'everything';
export type Condition=
 |{type:'availability';value:Availability}
 |{type:'inbox'}
 |{type:'project';id:string}
 |{type:'folder';id:string}
 |{type:'tag';id:string}
 |{type:'tagKind';value:TagKind}
 |{type:'untagged'}
 |{type:'flagged';value:boolean}
 |{type:'due';withinDays:number}
 |{type:'text';value:string}
 |{type:'planned';withinDays:number}
 |{type:'noDue'}
 |{type:'deferred';value:boolean}
 |{type:'status';value:'active'|'onHold'|'completed'|'dropped'}
 |{type:'completed';withinDays:number}
 |{type:'estimate';maxMinutes:number};
// none = no condition matches (a negated group).
export type Rules={match:'all'|'any'|'none';conditions:(Condition|Rules)[]};
export type Display={group?:'project'|'tag'|'due'|'none';sort?:'outline'|'due'|'name';layout?:'outline'|'flat'};

const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const keys=(x:Record<string,unknown>,allowed:string[])=>Object.keys(x).every(k=>allowed.includes(k));
const id=safeId;
const AVAILABILITY=['firstAvailable','available','remaining','everything'];
function validCondition(x:unknown):boolean {
 if(!object(x)||typeof x.type!=='string')return false;
 switch(x.type){
  case 'availability':return keys(x,['type','value'])&&AVAILABILITY.includes(String(x.value));
  case 'inbox':case 'untagged':return keys(x,['type']);
  case 'project':case 'folder':case 'tag':return keys(x,['type','id'])&&id(x.id);
  case 'tagKind':return keys(x,['type','value'])&&(TAG_KINDS as readonly string[]).includes(String(x.value));
  case 'flagged':return keys(x,['type','value'])&&typeof x.value==='boolean';
  case 'due':case 'planned':case 'completed':return keys(x,['type','withinDays'])&&Number.isInteger(x.withinDays)&&Number(x.withinDays)>=0&&Number(x.withinDays)<=366;
  case 'noDue':return keys(x,['type']);
  case 'deferred':return keys(x,['type','value'])&&typeof x.value==='boolean';
  case 'status':return keys(x,['type','value'])&&['active','onHold','completed','dropped'].includes(String(x.value));
  case 'estimate':return keys(x,['type','maxMinutes'])&&Number.isInteger(x.maxMinutes)&&Number(x.maxMinutes)>0&&Number(x.maxMinutes)<=10080;
  case 'text':return keys(x,['type','value'])&&typeof x.value==='string'&&x.value.length>0&&x.value.length<=200;
  default:return false;
 }
}
export function validRules(x:unknown,depth=0):boolean {
 if(!object(x)||!keys(x,['match','conditions'])||!['all','any','none'].includes(String(x.match))||!Array.isArray(x.conditions)||x.conditions.length>50||depth>3)return false;
 return x.conditions.every(c=>object(c)&&'match' in c?validRules(c,depth+1):validCondition(c));
}
export function validDisplay(x:unknown):boolean {
 if(!object(x)||!keys(x,['group','sort','layout']))return false;
 return (x.group===undefined||['project','tag','due','none'].includes(String(x.group)))
  &&(x.sort===undefined||['outline','due','name'].includes(String(x.sort)))
  &&(x.layout===undefined||['outline','flat'].includes(String(x.layout)));
}

