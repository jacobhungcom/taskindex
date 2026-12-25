// Short, scannable due text for task rows: relative near now, compact far away, full date kept for the tooltip.
export type DueTone='overdue'|'soon'|'later';
export type DueLabel={tone:DueTone;text:string};
const dayNumber=(day:string)=>{const [y,m,d]=day.split('-').map(Number);return Date.UTC(y,m-1,d)/86400000;};
export function dueLabel(due:string,now:string,lang:'zh-TW'|'en'):DueLabel {
 const en=lang==='en',days=dayNumber(due.slice(0,10))-dayNumber(now.slice(0,10)),[y,m,d]=due.slice(0,10).split('-').map(Number);
 const hh=Number(due.slice(11,13)),mm=due.slice(14,16),allDay=due.endsWith('T23:59')||due.endsWith('T00:00');
 const time=allDay?'':en?` ${hh%12||12}${mm==='00'?'':`:${mm}`} ${hh<12?'AM':'PM'}`:` ${String(hh).padStart(2,'0')}:${mm}`;
 const at=new Date(y,m-1,d,12),sameYear=due.slice(0,4)===now.slice(0,4);
 const short=en?at.toLocaleDateString('en-US',{month:'short',day:'numeric',...(sameYear?{}:{year:'numeric'})}):sameYear?`${m}/${d}`:`${y}/${m}/${d}`;
 if(due<now){
  if(days===0)return {tone:'overdue',text:en?`Overdue · today${time}`:`逾期 · 今天${time}`};
  const late=-days;
  return {tone:'overdue',text:en?`Overdue ${late} day${late===1?'':'s'} · ${short}`:`逾期 ${late} 天 · ${short}`};
 }
 if(days===0)return {tone:'soon',text:en?`Today${time}`:`今天${time}`};
 if(days===1)return {tone:'soon',text:en?`Tomorrow${time}`:`明天${time}`};
 if(days<7){const weekday=at.toLocaleDateString(en?'en-US':'zh-TW',{weekday:'short'});return {tone:'later',text:`${weekday}${time}`};}
 return {tone:'later',text:short};
}
