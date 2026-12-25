import { validRules, validDisplay, type Rules, type Condition, type Display, type Availability } from '../core/perspective-rules';
import type { State, Item } from '../core/types';
import { tagKind, TAG_KINDS } from '../core/tags';
import { field } from './view-logic';
import { t } from './i18n';
import { esc } from './html';
const categories:Record<string,Condition['type'][]>={location:['inbox','project','folder'],time:['due','noDue','planned','deferred','completed','estimate'],status:['status','flagged'],tags:['tag','tagKind','untagged'],other:['text']};
const types=Object.values(categories).flat();
const select=(id:string,value:string,options:[string,string][],attrs='')=>`<select id="${id}" aria-label="${t(id.endsWith('-match')?'editor.matchLabel':id.startsWith('pe-type-')?'editor.conditionType':id.startsWith('pe-value-')?'editor.value':id==='pe-availability'?'editor.show':`editor.${id.split('-').at(-1)}`)}" ${attrs}>${options.map(([v,label])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(label)}</option>`).join('')}</select>`;
export class PerspectiveEditor {
 rules:Rules;display:Display;menu:{path:string;kind:'add'|'entity';query:string}|null=null;previewOpen=false;
 private timer:ReturnType<typeof setTimeout>|undefined;
 constructor(rules:Rules,display:Display){this.rules=structuredClone(rules);this.display=structuredClone(display);}
 dispose(){clearTimeout(this.timer);}
 valid(){return validRules(this.rules)&&validDisplay(this.display);}
 private node(path:string):Rules|Condition {let node:Rules|Condition=this.rules;for(const part of path.split('.').filter(Boolean))node=(node as Rules).conditions[Number(part)];return node;}
 private initial(type:Condition['type']):Condition {
  if(['project','folder','tag'].includes(type))return {type,id:''} as Condition;
  if(['due','planned','completed'].includes(type))return {type,withinDays:7} as Condition;
  if(type==='estimate')return {type,maxMinutes:15};
  if(['flagged','deferred'].includes(type))return {type,value:true} as Condition;
  if(type==='tagKind')return {type,value:'general'};
  if(type==='status')return {type,value:'active'};
  if(type==='text')return {type,value:''};
  return {type} as Condition;
 }
 private pathName(state:State,kind:'project'|'folder'|'tag',item:Item):string {
  const names=[String(field(item,'name')??item.id)],seen=new Set([item.id]);let parent=field(item,kind==='project'?'folderId':'parentId'),collection=kind==='project'?'folder':kind;
  while(typeof parent==='string'&&parent&&!seen.has(parent)){seen.add(parent);const ancestor=state.entities[collection][parent];if(!ancestor)break;names.unshift(String(field(ancestor,'name')??parent));parent=field(ancestor,'parentId');}
  const symbol=kind==='tag'?({general:'◇',person:'♙',place:'⌖',timer:'◷'}[tagKind(state,item.id)]+' '):'';return symbol+names.join(' / ');
 }
 markup(state:State,preview:string,count:number,header=''):string {
  const finished=(r:Rules):boolean=>r.conditions.some(c=>'match' in c?finished(c):c.type==='completed'||c.type==='status'&&['completed','dropped'].includes(c.value));
  const availability=(this.rules.conditions.find(c=>'type'in c&&c.type==='availability') as {value:Availability}|undefined)?.value??(finished(this.rules)?'everything':'remaining');
  return `<div class="perspective-editor-grid"><div class="perspective-editor-controls">${header}<div class="editor-availability"><label for="pe-availability">${t('editor.show')}</label>${select('pe-availability',availability,['firstAvailable','available','remaining','everything'].map(v=>[v,t(`viewOptions.${v}`)]),'data-pe="availability"')}</div>${this.group(state,this.rules,'',0)}<fieldset class="editor-display"><legend>${t('editor.display')}</legend>${(['group','sort','layout'] as const).map(key=>`<label for="pe-${key}">${t(`editor.${key}`)}</label>${select(`pe-${key}`,this.display[key]??(key==='group'?'project':'outline'),(key==='group'?['project','tag','due','none']:key==='sort'?['outline','due','name']:['outline','flat']).map(v=>[v,t(`editor.${key}.${v}`)]),`data-pe-display="${key}"`)}`).join('')}</fieldset></div><section class="perspective-preview ${this.previewOpen?'expanded':''}" aria-label="${t('editor.preview')}"><button type="button" id="pe-preview-toggle" aria-expanded="${this.previewOpen}">${t('editor.previewCount',{count})}</button><div class="perspective-preview-body" aria-live="polite">${this.valid()?preview:`<p class="editor-hint">${t('editor.invalid')}</p>`}</div></section></div>`;
 }
 private group(state:State,group:Rules,path:string,depth:number):string {
  const room=group.conditions.length<50;
  return `<fieldset class="rule-group" aria-label="${t('editor.matchLabel')}" data-rule-group="${path}"><div class="rule-group-header">${t('editor.matchPrefix')} ${select(`pe-${path}-match`,group.match,['all','any','none'].map(v=>[v,t(`editor.match.${v}`)]),`data-pe-match="${path}"`)} ${t('editor.matchSuffix')}${path?`<button type="button" data-pe-remove="${path}" aria-label="${t('editor.removeGroup')}">×</button>`:''}</div>${group.conditions.map((c,i)=>{const child=path?`${path}.${i}`:String(i);return 'match'in c?this.group(state,c,child,depth+1):c.type==='availability'?'':this.condition(state,c,child);}).join('')}<div class="rule-actions"><button type="button" id="pe-add-${path}" data-pe-add="${path}" ${room?'':'disabled'} aria-expanded="${this.menu?.kind==='add'&&this.menu.path===path}">${t('editor.addCondition')}</button><button type="button" data-pe-group="${path}" ${room&&depth<3?'':'disabled'} title="${t('editor.depthLimit')}">${t('editor.addGroup')}</button></div>${this.menu?.kind==='add'&&this.menu.path===path?`<div class="rule-add-menu" role="menu" aria-label="${t('editor.addCondition')}">${Object.entries(categories).map(([category,conditions])=>`<div role="group" aria-label="${t(`editor.category.${category}`)}"><strong>${t(`editor.category.${category}`)}</strong>${conditions.map(type=>`<button type="button" role="menuitem" data-pe-type="${type}" data-pe-path="${path}">${t(`editor.type.${type}`)}</button>`).join('')}</div>`).join('')}</div>`:''}</fieldset>`;
 }
 private condition(state:State,c:Condition,path:string):string {
  const invalid=!validRules({match:'all',conditions:[c]}),id=`pe-value-${path}`;
  let control='';
  if('id'in c){const item=state.entities[c.type][c.id],kind=c.type;
   control=`<button type="button" id="${id}" data-pe-entity="${path}" aria-label="${t(`editor.type.${kind}`)}" aria-haspopup="listbox" aria-expanded="${this.menu?.kind==='entity'&&this.menu.path===path}">${esc(item?this.pathName(state,kind,item):c.id||t('editor.choose'))} ▾</button>${kind==='folder'||kind==='tag'?`<small>${t('editor.includingChildren')}</small>`:''}`;
   if(this.menu?.kind==='entity'&&this.menu.path===path){const query=this.menu.query.toLocaleLowerCase();control+=`<div class="rule-entity-menu"><input type="search" id="pe-search-${path}" data-pe-search="${path}" aria-label="${t('editor.search')}" placeholder="${t('editor.search')}" value="${esc(this.menu.query)}"><div role="listbox" aria-label="${t(`editor.type.${kind}`)}">${Object.values(state.entities[kind]).filter(item=>!item.deleted&&this.pathName(state,kind,item).toLocaleLowerCase().includes(query)).map(item=>`<button type="button" role="option" aria-selected="${c.id===item.id}" data-pe-pick="${esc(item.id)}" data-pe-path="${path}">${esc(this.pathName(state,kind,item))}</button>`).join('')||`<p>${t('editor.noResults')}</p>`}</div></div>`;}
  } else if(['due','planned','completed','estimate'].includes(c.type)){
   const estimate=c.type==='estimate',value=estimate?(c as Extract<Condition,{type:'estimate'}>).maxMinutes:(c as Extract<Condition,{type:'due'}>).withinDays;
   control=`<label class="sr-only" for="${id}">${t(estimate?'editor.minutes':'editor.days')}</label><input id="${id}" type="number" min="${estimate?1:0}" max="${estimate?10080:366}" step="1" required data-pe-value="${path}" value="${esc(Number.isNaN(value)?'':value)}" aria-invalid="${invalid}"><span>${t(estimate?'editor.minutes':'editor.days')}</span><select id="pe-preset-${path}" data-pe-preset="${path}" aria-label="${t('editor.presets')}"><option value="">${t('editor.presets')}</option>${(estimate?[5,15,30,60]:[0,3,7,30]).map(n=>`<option value="${n}">${!estimate&&n===0?t('editor.today'):n}</option>`).join('')}</select>`;
  }else if(c.type==='text')control=`<input id="${id}" data-pe-value="${path}" aria-label="${t('editor.type.text')}" maxlength="200" required value="${esc(c.value)}" aria-invalid="${invalid}">`;
  else if(c.type==='flagged'||c.type==='deferred')control=select(id,String(c.value),[['true',t('editor.yes')],['false',t('editor.no')]],`data-pe-value="${path}"`);
  else if(c.type==='tagKind')control=select(id,c.value,TAG_KINDS.map(v=>[v,t(`tagKind.${v}`)]),`data-pe-value="${path}"`);
  else if(c.type==='status')control=select(id,c.value,['active','onHold','completed','dropped'].map(v=>[v,t(`perspective.status.${v}`)]),`data-pe-value="${path}"`);
  return `<div class="rule-condition ${invalid?'invalid':''}" data-rule-path="${path}">${select(`pe-type-${path}`,c.type,types.map(v=>[v,t(`editor.type.${v}`)]),`data-pe-condition="${path}"`)}<div class="rule-value">${control}</div><button type="button" data-pe-remove="${path}" aria-label="${t('editor.removeCondition')}">×</button>${invalid?`<small class="rule-error">${t('editor.required')}</small>`:''}</div>`;
 }
 handle(event:Event,render:()=>void):boolean {
  const target=event.target as HTMLElement,el=target.closest<HTMLElement>('[data-pe],[data-pe-match],[data-pe-display],[data-pe-add],[data-pe-group],[data-pe-type],[data-pe-remove],[data-pe-condition],[data-pe-entity],[data-pe-pick],[data-pe-search],[data-pe-value],[data-pe-preset],#pe-preview-toggle');
  if(!el)return false;
  const d=el.dataset,value=(el as HTMLInputElement).value;
  if(event.type==='click'){
   if(el.id==='pe-preview-toggle')this.previewOpen=!this.previewOpen;
   else if(d.peAdd!==undefined)this.menu={path:d.peAdd,kind:'add',query:''};
   else if(d.peEntity!==undefined)this.menu={path:d.peEntity,kind:'entity',query:''};
   else if(d.peGroup!==undefined)(this.node(d.peGroup) as Rules).conditions.push({match:'any',conditions:[]});
   else if(d.peType){(this.node(d.pePath!) as Rules).conditions.push(this.initial(d.peType as Condition['type']));this.menu=null;}
   else if(d.pePick){(this.node(d.pePath!) as {id:string}).id=d.pePick;this.menu=null;}
   else if(d.peRemove!==undefined){const parts=d.peRemove.split('.'),index=Number(parts.pop());(this.node(parts.join('.')) as Rules).conditions.splice(index,1);this.menu=null;}
   else return true;
   clearTimeout(this.timer);render();if(d.peEntity!==undefined)document.getElementById(`pe-search-${d.peEntity}`)?.focus();else if(d.peAdd!==undefined)document.querySelector<HTMLElement>('.rule-add-menu button')?.focus();return true;
  }
  if(event.type!=='input'&&event.type!=='change')return true;
  // Text inputs already update on input; blur's change must not redraw under a click.
  if(event.type==='change'&&(d.peSearch!==undefined||d.peValue!==undefined&&el instanceof HTMLInputElement))return true;
  if(d.peSearch!==undefined&&this.menu)this.menu.query=value;
  else if(d.peMatch!==undefined)(this.node(d.peMatch) as Rules).match=value as Rules['match'];
  else if(d.peDisplay)(this.display as Record<string,string>)[d.peDisplay]=value;
  else if(d.pe==='availability'){this.rules.conditions=this.rules.conditions.filter(c=>!('type'in c&&c.type==='availability'));this.rules.conditions.push({type:'availability',value:value as Availability});}
  else if(d.peCondition!==undefined){const parts=d.peCondition.split('.'),index=Number(parts.pop());(this.node(parts.join('.')) as Rules).conditions[index]=this.initial(value as Condition['type']);this.menu=null;}
  else if(d.peValue!==undefined||d.pePreset!==undefined){if(d.pePreset!==undefined&&value==='')return true;const c=this.node((d.peValue??d.pePreset)!) as Condition;
   if('withinDays'in c)c.withinDays=value===''?NaN:Number(value);else if('maxMinutes'in c)c.maxMinutes=value===''?NaN:Number(value);else if('value'in c)(c as {value:unknown}).value=['flagged','deferred'].includes(c.type)?value==='true':value;
  }else return true;
  clearTimeout(this.timer);
  if(event.type==='input'&&(d.peValue!==undefined||d.peSearch!==undefined)){
   const row=el.closest('.rule-condition');if(row&&d.peValue!==undefined){const valid=validRules({match:'all',conditions:[this.node(d.peValue)]});row.classList.toggle('invalid',!valid);el.setAttribute('aria-invalid',String(!valid));}
   const save=document.querySelector<HTMLButtonElement>('#perspective-save');if(save)save.disabled=!this.valid()||!document.querySelector<HTMLInputElement>('#perspective-name')?.value.trim();
   this.timer=setTimeout(render,150);
  }else render();
  return true;
 }
 closeMenu(render:()=>void){if(!this.menu)return false;const {path,kind}=this.menu;this.menu=null;render();document.getElementById(kind==='add'?`pe-add-${path}`:`pe-value-${path}`)?.focus();return true;}
}
