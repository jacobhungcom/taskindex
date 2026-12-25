import { afterEach, describe, expect, it } from 'vitest';
import { validRepeat, type Repeat, type RepeatRule } from '../src/core/repeat';
import { getLanguage, setLanguage, type Language } from '../src/web/i18n';
import { addDefaultRepeat, repeatEditorMarkup, repeatFormError, repeatFromForm, repeatSummary, ruleForFreq } from '../src/web/repeat-editor';

const initialLanguage=getLanguage();
afterEach(()=>setLanguage(initialLanguage));
const use=(lang:Language)=>setLanguage(lang);
const repeat=(rule:RepeatRule,extra:Partial<Repeat>={}):Repeat=>({series:'rent',occurrence:0,rule,method:'fixed',...extra});

// The suite runs in the workers vitest pool, which has no DOM. This covers the
// element surface repeatFromForm reads: value, checked, getAttribute, and querySelector.
class El {
 tag:string;attrs:Record<string,string>={};children:El[]=[];value='';checked=false;
 constructor(tag:string){this.tag=tag;}
 getAttribute(name:string){return Object.prototype.hasOwnProperty.call(this.attrs,name)?this.attrs[name]:null;}
 hasAttribute(name:string){return this.getAttribute(name)!==null;}
 setAttribute(name:string,value:string){this.attrs[name]=value;if(name==='value')this.value=value;if(name==='checked')this.checked=value!=='false';}
 querySelectorAll(selector:string):El[]{const found:El[]=[];const visit=(node:El)=>{for(const child of node.children){if(matches(child,selector))found.push(child);visit(child);}};visit(this);return found;}
 querySelector(selector:string){return this.querySelectorAll(selector)[0]??null;}
}
function matches(el:El,selector:string):boolean {
 if(selector.startsWith('#'))return el.attrs.id===selector.slice(1);
 const attr=/^\[([^\]=]+)(?:="([^"]*)")?\]$/.exec(selector);
 if(!attr)return el.tag===selector;
 if(attr[2]===undefined)return el.hasAttribute(attr[1]);
 return el.attrs[attr[1]]===attr[2];
}
function mount(html:string):HTMLElement {
 const root=new El('root'),stack=[root];
 const re=/<\/([a-zA-Z0-9]+)>|<([a-zA-Z0-9]+)([^>]*)>/g;
 let m:RegExpExecArray|null;
 while((m=re.exec(html))){
  if(m[1]){
   const tag=m[1].toLowerCase();
   while(stack.length>1&&stack[stack.length-1].tag!==tag)stack.pop();
   const closed=stack.pop();
   if(closed?.tag==='select'){
    const selected=closed.children.find(child=>child.tag==='option'&&child.hasAttribute('selected'));
    closed.value=selected?.getAttribute('value')??closed.children.find(child=>child.tag==='option')?.getAttribute('value')??'';
   }
   continue;
  }
  const el=new El(m[2].toLowerCase()),attrRe=/([^\s=]+)(?:="([^"]*)")?/g;
  let a:RegExpExecArray|null;
  while((a=attrRe.exec(m[3]??'')))el.attrs[a[1]]=a[2]??'';
  if('value'in el.attrs)el.value=el.attrs.value;
  if('checked'in el.attrs)el.checked=el.attrs.checked!=='false';
  stack[stack.length-1].children.push(el);
  if(!['input','br','hr','img'].includes(el.tag))stack.push(el);
 }
 return root.children[0] as unknown as HTMLElement;
}
const read=(source:Repeat,anchor:string|null,lang:Language,previous:Repeat|null=source,series='fallback')=>repeatFromForm(mount(repeatEditorMarkup(source,anchor,lang)),previous,series);

describe('repeat summary',()=>{
 const cases:[Repeat|null,string,string][]=[
  [null,'不重複','Does not repeat'],
  [repeat({freq:'daily',interval:1}),'每天','Daily'],
  [repeat({freq:'daily',interval:3}),'每 3 天','Every 3 days'],
  [repeat({freq:'weekly',interval:1}),'每週','Weekly'],
  [repeat({freq:'weekly',interval:2,weekdays:[1,4]}),'每 2 週的週一、週四','Every 2 weeks on Mon, Thu'],
  [repeat({freq:'weekly',interval:1,weekdays:[4,1]}),'每週的週一、週四','Weekly on Mon, Thu'],
  [repeat({freq:'weekly',interval:1,weekdays:[0,1,2,3,4,5,6]}),'每週','Weekly'],
  [repeat({freq:'weekly',interval:2,weekdays:[0,4]}),'每 2 週的週日、週四','Every 2 weeks on Sun, Thu'],
  [repeat({freq:'monthly',interval:1,monthDay:15}),'每月 15 日','Monthly on the 15th'],
  [repeat({freq:'monthly',interval:1,monthDay:1}),'每月 1 日','Monthly on the 1st'],
  [repeat({freq:'monthly',interval:1,monthDay:2}),'每月 2 日','Monthly on the 2nd'],
  [repeat({freq:'monthly',interval:1,monthDay:3}),'每月 3 日','Monthly on the 3rd'],
  [repeat({freq:'monthly',interval:1,monthDay:11}),'每月 11 日','Monthly on the 11th'],
  [repeat({freq:'monthly',interval:1,monthDay:22}),'每月 22 日','Monthly on the 22nd'],
  [repeat({freq:'monthly',interval:1,monthDay:-1}),'每月最後一天','Monthly on the last day'],
  [repeat({freq:'monthly',interval:2,monthDay:15}),'每 2 個月的 15 日','Every 2 months on the 15th'],
  [repeat({freq:'monthly',interval:3,monthDay:-1}),'每 3 個月的最後一天','Every 3 months on the last day'],
  [repeat({freq:'yearly',interval:1}),'每年','Yearly'],
  [repeat({freq:'yearly',interval:2}),'每 2 年','Every 2 years'],
  [repeat({freq:'minutely',interval:1}),'每分鐘','Every minute'],
  [repeat({freq:'minutely',interval:5}),'每 5 分鐘','Every 5 minutes'],
  [repeat({freq:'hourly',interval:1}),'每小時','Every hour'],
  [repeat({freq:'hourly',interval:8}),'每 8 小時','Every 8 hours'],
  [repeat({freq:'monthly',interval:1,monthDays:[15]}),'每月 15 日','Monthly on the 15th'],
  [repeat({freq:'monthly',interval:1,monthDays:[1,15]}),'每月 1、15 日','Monthly on the 1st and 15th'],
  [repeat({freq:'monthly',interval:1,monthDays:[1,15,-1]}),'每月 1、15 日、最後一天','Monthly on the 1st, 15th, and last day'],
  [repeat({freq:'monthly',interval:1,monthDays:[-1]}),'每月最後一天','Monthly on the last day'],
  [repeat({freq:'monthly',interval:1,monthWeek:{ordinal:-1,day:'weekday'}}),'每月最後一個工作日','Monthly on the last weekday'],
  [repeat({freq:'monthly',interval:1,monthWeek:{ordinal:2,day:2}}),'每月第 2 個週二','Monthly on the 2nd Tuesday'],
  [repeat({freq:'monthly',interval:2,monthWeek:{ordinal:1,day:'weekend'}}),'每 2 個月的第一個週末','Every 2 months on the first weekend'],
  [repeat({freq:'daily',interval:1},{method:'fromCompletion'}),'每天（從完成日起算）','Daily (from completion)'],
  [repeat({freq:'daily',interval:1},{catchUp:true}),'每天\u30FB錯過時跳到下一期','Daily \u00B7 skip missed'],
  [repeat({freq:'daily',interval:1},{until:'2026-12-31'}),'每天\u30FB到 2026/12/31','Daily \u00B7 until Dec 31, 2026'],
  [repeat({freq:'daily',interval:1},{count:5}),'每天\u30FB做滿 5 次','Daily \u00B7 after 5 times'],
  [repeat({freq:'daily',interval:1},{basedOn:'defer'}),'每天\u30FB依延後日','Daily \u00B7 based on defer date'],
  [repeat({freq:'daily',interval:1},{basedOn:'planned'}),'每天\u30FB依計畫日','Daily \u00B7 based on planned date'],
  [repeat({freq:'daily',interval:1},{basedOn:'due'}),'每天','Daily'],
  [repeat({freq:'daily',interval:1},{method:'fromCompletion',catchUp:true,until:'2026-12-31'}),'每天（從完成日起算）\u30FB錯過時跳到下一期\u30FB到 2026/12/31','Daily (from completion) \u00B7 skip missed \u00B7 until Dec 31, 2026'],
 ];
 it.each(cases)('summarizes %#',(value,zh,en)=>{
  use('zh-TW');expect(repeatSummary(value,'zh-TW')).toBe(zh);
  use('en');expect(repeatSummary(value,'en')).toBe(en);
 });
});

describe('default repeat',()=>{
 it('starts weekly from the anchor weekday',()=>{
  expect(addDefaultRepeat('2026-10-20','rent')).toEqual({series:'rent',occurrence:0,rule:{freq:'weekly',interval:1,weekdays:[2]},method:'fixed'});
  expect(addDefaultRepeat('2026-10-18','rent').rule.weekdays).toEqual([0]);
  expect(addDefaultRepeat('2026-10-24','rent').rule.weekdays).toEqual([6]);
  expect(validRepeat(addDefaultRepeat('2026-10-20','rent'))).toBe(true);
 });
 it('omits weekdays when there is no anchor day',()=>{
  expect(addDefaultRepeat(null,'rent').rule.weekdays).toBeUndefined();
  expect(addDefaultRepeat('2026-02-31','rent').rule.weekdays).toBeUndefined();
  expect(validRepeat(addDefaultRepeat(null,'rent'))).toBe(true);
 });
 it('fills the day a frequency change needs before the form is saved',()=>{
  expect(ruleForFreq('monthly',1,'2026-10-20T18:00')).toEqual({freq:'monthly',interval:1,monthDays:[20]});
  expect(ruleForFreq('weekly',2,'2026-10-20')).toEqual({freq:'weekly',interval:2,weekdays:[2]});
  expect(ruleForFreq('hourly',8,'2026-10-20T22:00')).toEqual({freq:'hourly',interval:8});
  expect(ruleForFreq('monthly',1,null)).toEqual({freq:'monthly',interval:1,monthDays:[1]});
 });
});

describe('repeat editor markup',()=>{
 it('offers only add when the task does not repeat',()=>{
  use('zh-TW');
  const html=repeatEditorMarkup(null,null,'zh-TW');
  expect(html).toContain('id="repeat-add"');
  expect(html).toContain('data-repeat-action="add"');
  expect(html).toContain('<label for="repeat-add"');
  expect(html).toContain('新增重複');
  expect(html).not.toContain('data-repeat-freq');
  expect(html).not.toContain('data-repeat-action="remove"');
  use('en');
  expect(repeatEditorMarkup(null,null,'en')).toContain('Add Repeat');
 });
 it('renders weekly controls, the anchor preview, and hides monthly fields',()=>{
  use('zh-TW');
  const html=repeatEditorMarkup(addDefaultRepeat('2026-10-20','rent'),'2026-10-20','zh-TW');
  expect(html).toContain('<label for="repeat-freq">頻率</label>');
  expect(html).toContain('<label for="repeat-interval">每</label>');
  expect(html).toContain('data-repeat-interval');
  expect(html).toContain('<label for="repeat-method">起算方式</label>');
  expect(html).toContain('<label for="repeat-catch-up">錯過時跳到下一期</label>');
  expect(html).toContain('<label for="repeat-until">結束日</label>');
  expect(html).toContain('placeholder="YYYY-MM-DD"');
  expect(html).toContain('id="repeat-remove"');
  expect(html).toContain('data-repeat-action="remove"');
  expect(html).not.toContain('data-repeat-action="add"');
  expect(html).not.toContain('data-repeat-month-day');
  for(let day=0;day<7;day++){
   expect(html).toContain(`<label for="repeat-weekday-${day}"`);
   expect(html).toContain(`id="repeat-weekday-${day}" data-repeat-weekday="${day}" aria-pressed="${day===2?'true':'false'}"`);
  }
  expect(html).toContain('下一期：10/27（週二）');
  expect(html).toContain('id="repeat-error"');
 });
 it('uses English weekday names and hides the preview without an anchor',()=>{
  use('en');
  const html=repeatEditorMarkup(repeat({freq:'weekly',interval:2,weekdays:[1,4]}),null,'en');
  expect(html).toContain('aria-label="Monday"');
  expect(html).toContain('aria-pressed="true" aria-label="Monday"');
  expect(html).toContain('aria-pressed="true" aria-label="Thursday"');
  expect(html).toContain('aria-pressed="false" aria-label="Sunday"');
  expect(html).not.toContain('data-repeat-next');
  expect(repeatEditorMarkup(repeat({freq:'weekly',interval:1,weekdays:[2]}),'2026-10-20','en')).toContain('Next: 10/27 (Tue)');
 });
 it('shows the month-day control and hides weekdays and catch-up',()=>{
  use('zh-TW');
  const monthly=repeatEditorMarkup(repeat({freq:'monthly',interval:1,monthDay:-1},{method:'fromCompletion',until:'2026-12-31'}),'2026-01-15','zh-TW');
  expect(monthly).toContain('id="repeat-month-day-last" data-repeat-month-day="-1" aria-pressed="true"');
  expect(monthly).toContain('id="repeat-month-day-15" data-repeat-month-day="15" aria-pressed="false"');
  expect(monthly).toContain('data-repeat-month-mode="days" aria-pressed="true"');
  expect(monthly).toContain('最後一天');
  expect(monthly).not.toContain('data-repeat-weekday');
  expect(monthly).not.toContain('data-repeat-catch-up');
  expect(monthly).toContain('value="2026-12-31"');
  expect(monthly).toContain('<label for="repeat-end">結束</label>');
  // "Only on" days: from the 15th, the month's own last day comes first.
  expect(monthly).toContain('1/31（週六）');
  const unpinned=repeatEditorMarkup(repeat({freq:'monthly',interval:1}),null,'zh-TW');
  expect(unpinned).not.toMatch(/data-repeat-month-day="(?:-1|\d+)" aria-pressed="true"/);
  expect(unpinned).toContain('data-repeat-month-mode="days" aria-pressed="true"');
 });
 it('previews the next hour and disables dates the task does not have',()=>{
  use('zh-TW');
  const hourly=repeatEditorMarkup(repeat({freq:'hourly',interval:8}),'2026-10-20T22:00','zh-TW');
  expect(hourly).toContain('10/21 06:00（週三）');
  expect(hourly).toContain('value="minutely"');
  expect(hourly).toContain('value="hourly" selected="selected"');
  use('en');
  expect(repeatEditorMarkup(repeat({freq:'hourly',interval:8}),'2026-10-20T22:00','en')).toContain('10/21 06:00 (Wed)');
  use('zh-TW');
  const limited=repeatEditorMarkup(repeat({freq:'daily',interval:1}),'2026-10-20T17:00','zh-TW',{due:'2026-10-20T17:00',defer:null,planned:null});
  expect(limited).toContain('<option value="due" selected="selected">到期日</option>');
  expect(limited).toContain('<option value="defer" disabled="disabled">延後日</option>');
  expect(limited).toContain('<option value="planned" disabled="disabled">計畫日</option>');
 });
});

describe('repeat form round trip',()=>{
 const samples:Repeat[]=[
  addDefaultRepeat('2026-10-20','rent'),
  repeat({freq:'daily',interval:3}),
  repeat({freq:'weekly',interval:2,weekdays:[1,4]},{catchUp:true,until:'2026-12-31',occurrence:4,series:'series-1'}),
  repeat({freq:'yearly',interval:1},{catchUp:true}),
  repeat({freq:'minutely',interval:15}),
  repeat({freq:'hourly',interval:8}),
  repeat({freq:'monthly',interval:1,monthDays:[1,15]}),
  repeat({freq:'monthly',interval:1,monthDays:[-1]}),
  repeat({freq:'monthly',interval:1,monthWeek:{ordinal:-1,day:'weekday'}}),
  repeat({freq:'monthly',interval:1,monthWeek:{ordinal:2,day:2}}),
  repeat({freq:'monthly',interval:1,monthWeek:{ordinal:2,day:0}}),
  repeat({freq:'monthly',interval:2,monthWeek:{ordinal:1,day:'weekend'}}),
  repeat({freq:'daily',interval:1},{basedOn:'defer'}),
  repeat({freq:'daily',interval:1},{count:5,made:2}),
 ];
 it.each(samples)('reads markup back into a valid repeat %#',source=>{
  use('zh-TW');
  const loaded=read(source,'2026-10-20','zh-TW');
  expect(loaded).toEqual(source);
  expect(validRepeat(loaded)).toBe(true);
 });
 it('keeps the previous series and occurrence instead of the fallback',()=>{
  use('en');
  const source=repeat({freq:'daily',interval:1},{series:'keep-me',occurrence:7});
  expect(read(source,null,'en',source,'other')).toMatchObject({series:'keep-me',occurrence:7});
  expect(read(source,null,'en',null,'task-9')).toMatchObject({series:'task-9',occurrence:0,rule:{freq:'daily',interval:1}});
 });
 it('follows edited controls',()=>{
  use('zh-TW');
  const source=addDefaultRepeat('2026-10-20','rent');
  const form=mount(repeatEditorMarkup(source,'2026-10-20','zh-TW'));
  (form.querySelector('[data-repeat-interval]') as HTMLInputElement).value='3';
  (form.querySelector('[data-repeat-catch-up]') as HTMLInputElement).checked=true;
  (form.querySelector('[data-repeat-end]') as HTMLInputElement).value='until';
  (form.querySelector('[data-repeat-until]') as HTMLInputElement).value='2026-12-31';
  form.querySelector('[data-repeat-weekday="1"]')?.setAttribute('aria-pressed','true');
  expect(repeatFromForm(form,source,'other')).toEqual({series:'rent',occurrence:0,rule:{freq:'weekly',interval:3,weekdays:[1,2]},method:'fixed',catchUp:true,until:'2026-12-31'});
  expect(repeatFormError(form,'zh-TW')).toBeNull();
 });
 it('returns null and an error for an illegal form',()=>{
  const source=addDefaultRepeat('2026-10-20','rent');
  const form=mount(repeatEditorMarkup(source,'2026-10-20','zh-TW'));
  const interval=form.querySelector('[data-repeat-interval]') as HTMLInputElement;
  const until=form.querySelector('[data-repeat-until]') as HTMLInputElement;
  interval.value='0';
  use('zh-TW');
  expect(repeatFromForm(form,source,'rent')).toBeNull();
  expect(repeatFormError(form,'zh-TW')).toBe('間隔須為 1 到 999 的整數');
  use('en');
  expect(repeatFormError(form,'en')).toBe('Interval must be a whole number from 1 to 999');
  for(const bad of ['1000','1.5','','-1']){interval.value=bad;expect(repeatFromForm(form,source,'rent')).toBeNull();}
  interval.value='1';
  for(const button of form.querySelectorAll('[data-repeat-weekday]'))button.setAttribute('aria-pressed','false');
  use('zh-TW');
  expect(repeatFromForm(form,source,'rent')).toBeNull();
  expect(repeatFormError(form,'zh-TW')).toBe('請至少選一個星期');
  form.querySelector('[data-repeat-weekday="2"]')?.setAttribute('aria-pressed','true');
  (form.querySelector('[data-repeat-end]') as HTMLInputElement).value='until';
  for(const bad of ['2026/12/31','2026-02-31','2026-13-01','31-12-2026','']){
   until.value=bad;
   expect(repeatFromForm(form,source,'rent')).toBeNull();
   expect(repeatFormError(form,'zh-TW')).toBe('結束日須為 YYYY-MM-DD');
  }
  (form.querySelector('[data-repeat-end]') as HTMLInputElement).value='never';
  until.value='';
  expect(repeatFromForm(form,source,'rent')?.until).toBeUndefined();
  expect(repeatFormError(form,'zh-TW')).toBeNull();
 });
 it('rejects a monthly form with no day and a series id that repeat cannot store',()=>{
  use('zh-TW');
  const open=repeat({freq:'monthly',interval:1});
  const form=mount(repeatEditorMarkup(open,null,'zh-TW'));
  expect(repeatFromForm(form,open,'rent')).toBeNull();
  expect(repeatFormError(form,'zh-TW')).toBe('請選擇每月的日期');
  const daily=mount(repeatEditorMarkup(repeat({freq:'daily',interval:1}),null,'zh-TW'));
  expect(repeatFromForm(daily,null,'a~b')).toBeNull();
  expect(repeatFormError(daily,'zh-TW')).toBeNull();
  expect(repeatFromForm(mount(repeatEditorMarkup(null,null,'zh-TW')),null,'rent')).toBeNull();
  expect(repeatFormError(mount(repeatEditorMarkup(null,null,'zh-TW')),'zh-TW')).toBeNull();
 });
 it('drops catch-up when the schedule counts from completion',()=>{
  use('en');
  const source=repeat({freq:'weekly',interval:1,weekdays:[2]},{method:'fromCompletion',catchUp:true});
  const loaded=read(source,'2026-10-20','en');
  expect(loaded).toEqual({series:'rent',occurrence:0,rule:{freq:'weekly',interval:1,weekdays:[2]},method:'fromCompletion'});
  expect(validRepeat(loaded)).toBe(true);
 });
 it('shows a legacy month day as one selected date and saves monthDays',()=>{
  use('zh-TW');
  const source=repeat({freq:'monthly',interval:1,monthDay:15},{method:'fromCompletion',until:'2028-02-29',occurrence:2});
  const html=repeatEditorMarkup(source,'2026-10-20','zh-TW');
  expect(html).toContain('id="repeat-month-day-15" data-repeat-month-day="15" aria-pressed="true"');
  expect(html).toContain('id="repeat-month-day-1" data-repeat-month-day="1" aria-pressed="false"');
  const loaded=read(source,'2026-10-20','zh-TW');
  expect(loaded).toEqual({series:'rent',occurrence:2,rule:{freq:'monthly',interval:1,monthDays:[15]},method:'fromCompletion',until:'2028-02-29'});
  expect(loaded?.rule.monthDay).toBeUndefined();
  expect(validRepeat(loaded)).toBe(true);
  const last=read(repeat({freq:'monthly',interval:1,monthDay:-1}),'2026-10-20','zh-TW');
  expect(last?.rule).toEqual({freq:'monthly',interval:1,monthDays:[-1]});
  expect(validRepeat(last)).toBe(true);
 });
 it('reads the monthly weekday selects',()=>{
  use('zh-TW');
  const source=repeat({freq:'monthly',interval:1,monthDays:[13]});
  const form=mount(repeatEditorMarkup(source,'2026-10-13','zh-TW'));
  form.querySelector('[data-repeat-month-mode="days"]')?.setAttribute('aria-pressed','false');
  form.querySelector('[data-repeat-month-mode="week"]')?.setAttribute('aria-pressed','true');
  (form.querySelector('[data-repeat-month-ordinal]') as HTMLInputElement).value='2';
  (form.querySelector('[data-repeat-month-week-day]') as HTMLInputElement).value='2';
  const loaded=repeatFromForm(form,source,'rent');
  expect(loaded).toEqual({series:'rent',occurrence:0,rule:{freq:'monthly',interval:1,monthWeek:{ordinal:2,day:2}},method:'fixed'});
  expect(validRepeat(loaded)).toBe(true);
 });
 it('omits due as the default anchor and keeps made when the count stays',()=>{
  use('zh-TW');
  const due=repeat({freq:'daily',interval:1},{basedOn:'due'});
  expect(read(due,null,'zh-TW')?.basedOn).toBeUndefined();
  const counted=repeat({freq:'daily',interval:1},{count:4,made:0});
  const form=mount(repeatEditorMarkup(counted,null,'zh-TW'));
  const count=form.querySelector('[data-repeat-count]') as HTMLInputElement;
  count.value='0';
  expect(repeatFromForm(form,counted,'rent')).toBeNull();
  expect(repeatFormError(form,'zh-TW')).toBe('次數須為 1 到 100000 的整數');
  count.value='';
  expect(repeatFromForm(form,counted,'rent')).toBeNull();
  count.value='4';
  expect(repeatFromForm(form,counted,'rent')).toEqual(counted);
  expect(validRepeat(repeatFromForm(form,counted,'rent'))).toBe(true);
 });
});
