import { addDefaultRepeat, ruleForFreq, repeatBuild, repeatError, preview as previewText, previewSource, dayPart, weekdayOf, monthDaysOf, type RepeatForm } from '../core/repeat-editor';
export { addDefaultRepeat, ruleForFreq } from '../core/repeat-editor';
import { type Repeat, type RepeatRule, type WeekdaySpec } from '../core/repeat';
import { t, getLanguage, type Language } from './i18n';

// Inspector repeat block for tasks and projects. Weekday names follow `lang`;
// every sentence follows t() and the active language.
import { esc } from './html';
const WEEKDAY_NARROW:Record<Language,string[]>={
 'zh-TW':['日','一','二','三','四','五','六'],
 en:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],
};
const WEEKDAY_LONG:Record<Language,string[]>={
 'zh-TW':['週日','週一','週二','週三','週四','週五','週六'],
 en:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],
};
const FREQS:readonly RepeatRule['freq'][]=['minutely','hourly','daily','weekly','monthly','yearly'];
const ORDINALS=[1,2,3,4,5,-2,-1] as const;
type Ordinal=(typeof ORDINALS)[number];
type BasedOn='due'|'defer'|'planned';
export type { RepeatDateChoices } from '../core/repeat-editor';
import type { RepeatDateChoices } from '../core/repeat-editor';
export { repeatSummary } from '../core/repeat-summary';

const row=(id:string,label:string,control:string,extra='')=>`<div class="inspector-row"${extra}><label for="${id}">${esc(label)}</label>${control}</div>`;
const select=(id:string,marker:string,value:string,choices:[string,string][])=>`<select id="${id}" ${marker}>${choices.map(([v,label])=>`<option value="${esc(v)}"${v===value?' selected="selected"':''}>${esc(label)}</option>`).join('')}</select>`;
function weekdayButtons(selected:number[]|undefined,lang:Language):string {
 const buttons=Array.from({length:7},(_,day)=>{
  const name=WEEKDAY_LONG[lang][day];
  return `<label for="repeat-weekday-${day}" class="sr-only">${esc(name)}</label><button type="button" id="repeat-weekday-${day}" data-repeat-weekday="${day}" aria-pressed="${selected?.includes(day)?'true':'false'}" aria-label="${esc(name)}">${esc(WEEKDAY_NARROW[lang][day])}</button>`;
 }).join('');
 return `<fieldset class="repeat-weekdays"><legend id="repeat-weekdays-label">${esc(t('repeat.weekdays'))}</legend><div role="group" aria-labelledby="repeat-weekdays-label">${buttons}</div></fieldset>`;
}
function monthEditor(rule:RepeatRule,anchorDay:string|null,lang:Language):string {
 const legacy=monthDaysOf(rule)??[],weekMode=Boolean(rule.monthWeek);
 const grid=Array.from({length:31},(_,index)=>index+1).map(day=>`<button type="button" id="repeat-month-day-${day}" data-repeat-month-day="${day}" aria-pressed="${legacy.includes(day)?'true':'false'}" aria-label="${day}">${day}</button>`).join('')
  +`<button type="button" id="repeat-month-day-last" data-repeat-month-day="-1" aria-pressed="${legacy.includes(-1)?'true':'false'}" aria-label="${esc(t('repeat.lastDay'))}">${esc(t('repeat.lastDay'))}</button>`;
 const spec=rule.monthWeek??{ordinal:1 as Ordinal,day:(dayPart(anchorDay)?weekdayOf(dayPart(anchorDay)!):1) as WeekdaySpec};
 const ordinals=ORDINALS.map(value=>`<option value="${value}"${spec.ordinal===value?' selected="selected"':''}>${esc(t(`repeat.nth.${value}`))}</option>`).join('');
 const weekDays=[0,1,2,3,4,5,6].map(day=>`<option value="${day}"${spec.day===day?' selected="selected"':''}>${esc(WEEKDAY_LONG[lang][day])}</option>`).join('')
  +(['day','weekday','weekend'] as const).map(day=>`<option value="${day}"${spec.day===day?' selected="selected"':''}>${esc(t(`repeat.weekSpec.${day}`))}</option>`).join('');
 const mode=(value:'days'|'week',label:string)=>`<button type="button" id="repeat-month-mode-${value}" data-repeat-month-mode="${value}" aria-pressed="${(value==='week')===weekMode?'true':'false'}">${esc(label)}</button>`;
 return `<fieldset class="repeat-month"><legend id="repeat-only-on-label">${esc(t('repeat.onlyOn'))}</legend><div class="repeat-mode" role="group" aria-labelledby="repeat-only-on-label">${mode('days',t('repeat.onlyOn.days'))}${mode('week',t('repeat.onlyOn.week'))}</div><div class="repeat-month-days" data-repeat-month-days role="group" aria-label="${esc(t('repeat.onlyOn.days'))}"${weekMode?' hidden="hidden"':''}>${grid}</div><div class="repeat-month-week" data-repeat-month-week${weekMode?'':' hidden="hidden"'}><label class="sr-only" for="repeat-month-ordinal">${esc(t('repeat.ordinal'))}</label><select id="repeat-month-ordinal" data-repeat-month-ordinal aria-label="${esc(t('repeat.ordinal'))}">${ordinals}</select><label class="sr-only" for="repeat-month-week-day">${esc(t('repeat.weekSpec'))}</label><select id="repeat-month-week-day" data-repeat-month-week-day aria-label="${esc(t('repeat.weekSpec'))}">${weekDays}</select></div></fieldset>`;
}
function basedOnSelect(selected:BasedOn,dates?:RepeatDateChoices):string {
 const choice=(value:BasedOn)=>{
  const available=!dates||Boolean(dates[value]);
  return `<option value="${value}"${value===selected?' selected="selected"':''}${available?'':' disabled="disabled"'}>${esc(t(`repeat.basedOn.${value}`))}</option>`;
 };
 return `<select id="repeat-based-on" data-repeat-based-on>${choice('due')}${choice('defer')}${choice('planned')}</select>`;
}
function preview(anchor:string|null,rule:RepeatRule,lang:Language):string { const text=previewText(anchor,rule,lang);return text?`<p id="repeat-next" class="repeat-next" data-repeat-next aria-live="polite">${esc(text)}</p>`:''; }
export function repeatEditorMarkup(repeat:Repeat|null,anchor:string|null,lang:Language,dates?:RepeatDateChoices):string {
 if(!repeat){
  const label=t('repeat.add');
  return `<div class="repeat-editor" data-repeat-editor><label for="repeat-add" class="sr-only">${esc(label)}</label><button type="button" id="repeat-add" data-repeat-action="add">${esc(label)}</button></div>`;
 }
 const freq=repeat.rule.freq,remove=t('repeat.remove'),end=repeat.count!==undefined?'count':repeat.until!==undefined?'until':'never';
 const parts=[
  row('repeat-freq',t('repeat.freq'),select('repeat-freq','data-repeat-freq',freq,FREQS.map(value=>[value,t(`repeat.freq.${value}`)]))),
  row('repeat-interval',t('repeat.interval'),`<input id="repeat-interval" data-repeat-interval type="number" min="1" max="999" step="1" inputmode="numeric" value="${Number(repeat.rule.interval)}"><span data-repeat-unit>${esc(t(`repeat.unit.${freq}`))}</span>`),
 ];
 if(freq==='weekly')parts.push(weekdayButtons(repeat.rule.weekdays,lang));
 if(freq==='monthly')parts.push(monthEditor(repeat.rule,anchor,lang));
 parts.push(row('repeat-method',t('repeat.method'),select('repeat-method','data-repeat-method',repeat.method,[['fixed',t('repeat.method.fixed')],['fromCompletion',t('repeat.method.fromCompletion')]])));
 parts.push(row('repeat-based-on',t('repeat.basedOn'),basedOnSelect(repeat.basedOn??'due',dates)));
 if(repeat.method==='fixed')parts.push(row('repeat-catch-up',t('repeat.catchUpLabel'),`<input id="repeat-catch-up" data-repeat-catch-up type="checkbox" role="switch"${repeat.catchUp?' checked="checked"':''}>`));
 parts.push(row('repeat-end',t('repeat.end'),select('repeat-end','data-repeat-end',end,[['never',t('repeat.end.never')],['until',t('repeat.end.until')],['count',t('repeat.end.count')]])));
 parts.push(row('repeat-until',t('repeat.untilLabel'),`<input id="repeat-until" data-repeat-until type="text" inputmode="numeric" spellcheck="false" autocomplete="off" placeholder="YYYY-MM-DD" value="${esc(repeat.until??'')}">`,' data-repeat-until-row'+(end==='until'?'':' hidden="hidden"')));
 parts.push(row('repeat-count',t('repeat.countLabel'),`<input id="repeat-count" data-repeat-count type="number" min="1" max="100000" step="1" inputmode="numeric" value="${Number(repeat.count??1)}">`,' data-repeat-count-row'+(end==='count'?'':' hidden="hidden"')));
 parts.push(`<label for="repeat-remove" class="sr-only">${esc(remove)}</label><button type="button" id="repeat-remove" class="text-button" data-repeat-action="remove">${esc(remove)}</button>`);
 parts.push(preview(previewSource(repeat,anchor,dates),repeat.rule,lang));
 parts.push(`<p id="repeat-error" class="repeat-error" data-repeat-error role="alert" hidden="hidden"></p>`);
 return `<div class="repeat-editor" data-repeat-editor>${parts.join('')}</div>`;
}

const valueOf=(el:HTMLElement|null)=>el?((el as HTMLInputElement).value??el.getAttribute('value')??'').trim():'';
const checkedOf=(el:HTMLElement|null)=>el?typeof (el as HTMLInputElement).checked==='boolean'?(el as HTMLInputElement).checked:el.hasAttribute('checked'):false;
const pressed=(form:HTMLElement,selector:string)=>[...form.querySelectorAll<HTMLElement>(selector)].filter(button=>button.getAttribute('aria-pressed')==='true');
function readFields(form:HTMLElement):RepeatForm {
 const value=(key:string)=>valueOf(form.querySelector<HTMLElement>(`[data-repeat-${key}]`));
 return {freq:value('freq'),interval:value('interval'),weekdays:pressed(form,'[data-repeat-weekday]').map(b=>Number(b.getAttribute('data-repeat-weekday'))),monthMode:pressed(form,'[data-repeat-month-mode]')[0]?.getAttribute('data-repeat-month-mode')??'days',monthDays:pressed(form,'[data-repeat-month-day]').map(b=>Number(b.getAttribute('data-repeat-month-day'))),ordinal:value('month-ordinal'),weekDay:value('month-week-day'),method:value('method'),basedOn:value('based-on'),catchUp:checkedOf(form.querySelector<HTMLElement>('[data-repeat-catch-up]')),end:value('end'),until:value('until'),count:value('count')};
}
export function repeatFromForm(form:HTMLElement,previous:Repeat|null,seriesFallback:string):Repeat|null { return form.querySelector('[data-repeat-freq]')?repeatBuild(readFields(form),previous,seriesFallback,getLanguage()):null; }
export function repeatFormError(form:HTMLElement,lang:Language):string|null { void lang; return form.querySelector('[data-repeat-freq]')?repeatError(readFields(form),getLanguage()):null; }
