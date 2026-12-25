import { overview } from './overview';
import type { State } from './types';

// days: today and the next four calendar dates (YYYY-MM-DD, Asia/Taipei) from the caller; due rows cover today through days[3].
export function dailyReport(state:State,{now,days}:{now:string;days:string[]}):string {
 const [today,tomorrow]=days;
 const label=(date:string)=>`${Number(date.slice(5,7))}/${Number(date.slice(8,10))}`;
 const {due=[],flagged=[]}=overview(state,{now,soonBefore:`${days[4]}T00:00`,details:true});
 const line=(row:typeof due[number],time=false)=>`- ${time?`${row.dueAt!.slice(11,16)} `:''}${row.name}（${[row.projectName??'收件匣',row.parentName].filter(Boolean).join(' › ')}）`;
 const groups:[string,string[]][]=[
  ['逾期',due.filter(row=>row.dueAt!<now).map(row=>line(row))],
  ['今天到期',due.filter(row=>row.dueAt!>=now&&row.dueAt!.startsWith(today)).map(row=>line(row,true))],
  ['明天到期',due.filter(row=>row.dueAt!.startsWith(tomorrow)).map(row=>line(row))],
  ...days.slice(2,4).map(date=>[`${label(date)} 到期`,due.filter(row=>row.dueAt!.startsWith(date)).map(row=>line(row))] as [string,string[]]),
 ];
 const dueIds=new Set(due.map(row=>row.id));
 groups.push(['其他標旗',flagged.filter(row=>!dueIds.has(row.id)).map(row=>line(row))]);
 const blocks=groups.filter(([,lines])=>lines.length).map(([title,lines])=>`**${title}**\n${lines.join('\n')}`);
 return blocks.length?[`**${label(today)}**`,...blocks].join('\n\n'):`**${label(today)}**\n沒有到期或標旗的事。`;
}
