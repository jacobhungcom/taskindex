import { describe, expect, it, vi } from 'vitest';
import { fetchCalendar, parseCalendar, validCalendarRange, validCalendarUrl } from '../src/ical';
const feed=(...events:string[])=>`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events.map(e=>`BEGIN:VEVENT\r\n${e}\r\nEND:VEVENT`).join('\r\n')}\r\nEND:VCALENDAR`;
const event=(id:string,lines:string)=>`UID:${id}\r\nSUMMARY:${id}\r\n${lines.replace(/\n/g,'\r\n')}`;
const parse=(ics:string,from='2026-10-01',to='2026-10-31')=>parseCalendar(ics,'cal',from,to);
describe('iCalendar',()=>{
 it('converts UTC, floating, Taipei, New York DST and DURATION; preserves all-day exclusive end',()=>{
  const rows=parse(feed(event('utc','DTSTART:20261020T020000Z\nDURATION:PT1H'),event('taipei','DTSTART;TZID=Asia/Taipei:20261020T110000\nDTEND;TZID=Asia/Taipei:20261020T120000'),event('ny','DTSTART;TZID=America/New_York:20261020T090000\nDURATION:PT1H'),event('floating','DTSTART:20261020T130000'),event('all','DTSTART;VALUE=DATE:20261020\nDTEND;VALUE=DATE:20261022')));
  expect(rows.find(e=>e.title==='utc')).toMatchObject({start:'2026-10-20T10:00',end:'2026-10-20T11:00'});
  expect(rows.find(e=>e.title==='taipei')?.start).toBe('2026-10-20T11:00');
  expect(rows.find(e=>e.title==='ny')?.start).toBe('2026-10-20T21:00');
  expect(rows.find(e=>e.title==='floating')?.start).toBe('2026-10-20T13:00');
  expect(rows[0]).toMatchObject({title:'all',start:'2026-10-20',end:'2026-10-22',allDay:true});
  const dst=parse(feed(event('dst','DTSTART;TZID=America/New_York:20261030T090000\nDURATION:PT1H\nRRULE:FREQ=DAILY;COUNT=5')),'2026-10-30','2026-11-04');
  expect(dst.map(e=>e.start.slice(11))).toEqual(['21:00','21:00','22:00','22:00','22:00']);
 });
 it('expands weekly with EXDATE and moved/cancelled RECURRENCE-ID, including moves into range',()=>{
  const ics=feed(event('weekly','DTSTART;TZID=Asia/Taipei:20261005T090000\nDURATION:PT1H\nRRULE:FREQ=WEEKLY;COUNT=5;BYDAY=MO\nEXDATE;TZID=Asia/Taipei:20261012T090000'),event('weekly','RECURRENCE-ID;TZID=Asia/Taipei:20261019T090000\nDTSTART;TZID=Asia/Taipei:20261020T100000\nDURATION:PT1H'),event('weekly','RECURRENCE-ID;TZID=Asia/Taipei:20261026T090000\nDTSTART;TZID=Asia/Taipei:20261026T090000\nSTATUS:CANCELLED'),event('weekly','RECURRENCE-ID;TZID=Asia/Taipei:20261102T090000\nDTSTART;TZID=Asia/Taipei:20261021T100000\nDURATION:PT1H'));
  expect(parse(ics).map(e=>e.start)).toEqual(['2026-10-05T09:00','2026-10-20T10:00','2026-10-21T10:00']);
 });
 it('supports monthly ordinals, negative BYDAY, BYMONTHDAY, yearly BYMONTH, INTERVAL and UNTIL',()=>{
  expect(parse(feed(event('m','DTSTART:20261005T090000\nRRULE:FREQ=MONTHLY;BYDAY=1MO;COUNT=3')),'2026-10-01','2026-11-30').map(e=>e.start)).toEqual(['2026-10-05T09:00','2026-11-02T09:00']);
  expect(parse(feed(event('m','DTSTART:20261030T090000\nRRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=2')),'2026-10-01','2026-11-30').map(e=>e.start)).toEqual(['2026-10-30T09:00','2026-11-27T09:00']);
  expect(parse(feed(event('d','DTSTART:20261001T090000\nRRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261005T010000Z'))).map(e=>e.start)).toEqual(['2026-10-01T09:00','2026-10-03T09:00','2026-10-05T09:00']);
  expect(parse(feed(event('floating-until','DTSTART:20261001T090000\nRRULE:FREQ=DAILY;UNTIL=20261003T080000'))).map(e=>e.start)).toEqual(['2026-10-01T09:00','2026-10-02T09:00']);
  expect(parse(feed(event('m','DTSTART:20261015T090000\nRRULE:FREQ=MONTHLY;BYMONTHDAY=15;COUNT=3')),'2026-10-01','2026-11-30')).toHaveLength(2);
  expect(parse(feed(event('y','DTSTART:20251020T090000\nRRULE:FREQ=YEARLY;BYMONTH=10;BYMONTHDAY=20;COUNT=3')))).toHaveLength(1);
 });
 it('includes spanning events, excludes cancelled and end-at-midnight on following day, unfolds text',()=>{
  const rows=parse(feed(event('span','DTSTART:20261019T230000\nDTEND:20261021T010000\nLOCATION:Room\\, A'),event('past','DTSTART:20261019T230000\nDTEND:20261020T000000'),event('cancel','DTSTART:20261020T090000\nSTATUS:CANCELLED')),'2026-10-20','2026-10-20');
  expect(rows).toHaveLength(1);expect(rows[0].location).toBe('Room, A');
 });
 it('bounds ranges, URLs, redirects, response sizes and timeouts',async()=>{
  expect(validCalendarRange('2026-02-30','2026-03-01')).toBe(false);expect(validCalendarRange('2026-01-01','2026-03-04')).toBe(false);
  expect(validCalendarUrl('http://example.com/a')).toBe(false);expect(validCalendarUrl('http://127.0.0.1:123/a',true)).toBe(true);expect(validCalendarUrl('http://localhost/a',true)).toBe(false);
  expect(validCalendarUrl('https://x/'+ 'a'.repeat(2048))).toBe(false);
  let calls=0;await expect(fetchCalendar('https://x/a',false,(async()=>{calls++;return new Response(null,{status:302,headers:{Location:'http://x/a'}});}) as typeof fetch)).rejects.toThrow();expect(calls).toBe(1);
  await expect(fetchCalendar('https://x/a',false,(async()=>new Response('x',{headers:{'Content-Length':'6000000'}})) as typeof fetch)).rejects.toThrow();
  await expect(fetchCalendar('https://x/a',false,(async()=>new Response(new Uint8Array(5*1024*1024+1))) as typeof fetch)).rejects.toThrow();
 });
 it('handles sparse cancellations and aborts a stalled fetch after ten seconds',async()=>{
  const rows=parse(feed(event('sparse','DTSTART:20261005T090000\nRRULE:FREQ=WEEKLY;COUNT=2'),event('sparse','RECURRENCE-ID:20261012T090000\nSTATUS:CANCELLED')));
  expect(rows.map(e=>e.start)).toEqual(['2026-10-05T09:00']);
  vi.useFakeTimers();
  try{
   const promise=fetchCalendar('https://x/a',false,((_url,init)=>new Promise((_resolve,reject)=>init!.signal!.addEventListener('abort',()=>reject(new Error('aborted'))))) as typeof fetch);
   const rejected=expect(promise).rejects.toThrow('aborted');await vi.advanceTimersByTimeAsync(10000);await rejected;
  }finally{vi.useRealTimers();}
 });
 it('measures a synthetic 1600-event feed',()=>{
  const text=feed(...Array.from({length:1600},(_,i)=>event(`event-${i}`,'DTSTART;TZID=America/New_York:20261020T090000\nDURATION:PT1H\nDESCRIPTION:'+ 'fake '.repeat(40))));
  const start=performance.now(),events=parse(text),elapsed=performance.now()-start;
  console.log(`CALENDAR PERF: ${new TextEncoder().encode(text).length} bytes, 1600 VEVENT, ${events.length} occurrences, ${elapsed.toFixed(1)} ms`);expect(events).toHaveLength(1600);expect(elapsed).toBeLessThan(5000);
 });
});
