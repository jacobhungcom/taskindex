// Task link: one URL per task, kept apart from the note.
// Web links (http/https) and app links (things://, obsidian://, mailto: …) pass;
// schemes that run script or reach local data when opened are always rejected.
export const MAX_URL_LENGTH=2048;
export const BLOCKED_SCHEMES=['javascript','vbscript','data','file','blob','about'];
const SCHEME=/^([a-z][a-z0-9+.-]*):/i;
const CLEAN=/^[^\s\x00-\x1f\x7f]+$/;
function scheme(value:string):string|undefined {return SCHEME.exec(value)?.[1].toLowerCase();}
export function validTaskUrl(value:unknown):boolean {
 if(value===null)return true;
 if(typeof value!=='string'||value.length>MAX_URL_LENGTH||!CLEAN.test(value))return false;
 const s=scheme(value);if(!s||BLOCKED_SCHEMES.includes(s))return false;
 if(s==='http'||s==='https')return /^https?:\/\/[^/?#]+/i.test(value);
 return value.length>s.length+1;
}
// Typed input → stored value: blank clears (null), a bare domain gets https://, anything else invalid (undefined).
export function normalizeUrl(raw:string):string|null|undefined {
 const text=raw.trim();if(!text)return null;
 // A scheme keeps the text as is (app link, or rejected); host:port still counts as a bare domain.
 const value=/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text)?text:`https://${text}`;
 return validTaskUrl(value)?value:undefined;
}
// Short label for lists: host without www, plus the path when there is room; app links show as typed.
export function urlLabel(url:string,withPath=true):string {
 const match=/^https?:\/\/([^/?#]+)([^?#]*)/i.exec(url);
 let text=url;
 if(match){const host=match[1].replace(/^www\./i,''),path=withPath&&match[2]!=='/'?match[2]:'';text=host+path;}
 return text.length>40?`${text.slice(0,39)}…`:text;
}
// zh-TW notes rarely put a space after a URL, so stop at CJK punctuation and drop trailing ASCII punctuation.
export function noteUrls(note:string):string[] {
 // Web and app links (scheme://…); schemes that run script or read local data are never linked.
 const found=(note.match(/(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s<>"'，。、；：！？（）「」『』【】《》]+/gi)??[]).filter(url=>!BLOCKED_SCHEMES.includes(url.slice(0,url.indexOf(':')).toLowerCase()));
 const trim=(url:string):string=>{
  const last=url.slice(-1);
  if(/[.,;:!?'"]/.test(last))return trim(url.slice(0,-1));
  if(last===')'&&url.split('(').length<url.split(')').length)return trim(url.slice(0,-1));
  return url;
 };
 return [...new Set(found.map(trim))];
}
// Stepwise start links: stepwise://start?id=<sequence>. Kept here because payload.ts validates them.
const START=/^stepwise:\/\/start\/?\?/i;
export const urlParam=(url:string,name:string):string|undefined=>{
 for(const part of url.split('#')[0].split('?').slice(1).join('?').split('&')){const at=part.indexOf('=');if((at<0?part:part.slice(0,at)).toLowerCase()===name)return at<0?'':part.slice(at+1);}
 return undefined;
};
export const isTimerUrl=(value:unknown):value is `stepwise:${string}`=>typeof value==='string'&&validTaskUrl(value)&&START.test(value)&&!!urlParam(value,'id');
export const validTimerUrl=(value:unknown):boolean=>value===null||isTimerUrl(value);
// Typed or pasted text → stored value: blank clears (null), anything that is not a Stepwise start link is undefined.
export function normalizeTimerUrl(raw:string):string|null|undefined {const text=raw.trim();return text?isTimerUrl(text)?text:undefined:null;}
