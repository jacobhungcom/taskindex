import ICAL from 'ical.js';

export const CALENDAR_TIMEZONE = 'Asia/Taipei';
export interface CalendarEvent { calendarId: string; title: string; start: string; end: string; allDay: boolean; location?: string }
export interface Calendar { id: string; name: string; color: string; rank: number; enabled: boolean }
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string) {
  let f = formatters.get(zone);
  if (!f) { f = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }); formatters.set(zone, f); }
  return f;
}
// Supply IANA zones even when the feed omits VTIMEZONE. Recurrence expansion keeps
// its wall-clock time; utcOffset is evaluated separately for each occurrence (DST).
function ianaZone(id: string) {
  const f = formatter(id), zone = new ICAL.Timezone({ tzid: id });
  zone.utcOffset = time => {
    const wall = Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
    let instant = wall;
    for (let i = 0; i < 3; i++) {
      const shown = Date.parse(f.format(new Date(instant)).replace(' ', 'T') + 'Z');
      const next = wall - (shown - instant);
      if (next === instant) break;
      instant = next;
    }
    return (wall - instant) / 1000;
  };
  return zone;
}
function prepareZones(root: InstanceType<typeof ICAL.Component>) {
  const zones = new Map<string, InstanceType<typeof ICAL.Timezone>>();
  for (const comp of root.getAllSubcomponents('vevent')) for (const prop of comp.getAllProperties()) {
    if (!['date-time', 'date'].includes(prop.type)) continue;
    const id = String(prop.getParameter('tzid') ?? CALENDAR_TIMEZONE);
    for (const value of prop.getValues()) {
      if (!(value instanceof ICAL.Time) || value.isDate || value.zone === ICAL.Timezone.utcTimezone) continue;
      let zone = zones.get(id);
      if (!zone) {
        try { zone = ianaZone(id); } catch {
          zone = root.getTimeZoneByID(id) ?? undefined;
          if (!zone) throw new Error('Unknown calendar timezone');
        }
        zones.set(id, zone);
      }
      value.zone = zone;
    }
  }
}
const floating = (time: InstanceType<typeof ICAL.Time>) => time.isDate ? time.toString() : formatter(CALENDAR_TIMEZONE).format(time.toJSDate()).replace(' ', 'T').slice(0, 16);
export function validCalendarRange(from: string, to: string): boolean {
  const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  return valid(from) && valid(to) && to >= from && (Date.parse(to) - Date.parse(from)) / 86400000 < 62;
}
export function parseCalendar(text: string, calendarId: string, from: string, to: string): CalendarEvent[] {
  if (!validCalendarRange(from, to)) throw new Error('Invalid calendar range');
  const root = new ICAL.Component(ICAL.parse(text));
  if (root.name !== 'vcalendar') throw new Error('Invalid calendar');
  prepareZones(root);
  const components = root.getAllSubcomponents('vevent'), cancelled = new Set(components.filter(c => !c.hasProperty('recurrence-id') && c.getFirstPropertyValue('status') === 'CANCELLED').map(c => String(c.getFirstPropertyValue('uid')))), exceptions = new Map<string, InstanceType<typeof ICAL.Event>[]>();
  for (const comp of components) if (comp.hasProperty('recurrence-id')) {
    if (comp.getFirstPropertyValue('status') === 'CANCELLED' && !comp.hasProperty('dtstart')) comp.addPropertyWithValue('dtstart', (comp.getFirstPropertyValue('recurrence-id') as InstanceType<typeof ICAL.Time>).clone());
    const event = new ICAL.Event(comp), list = exceptions.get(event.uid) ?? [];
    list.push(event); exceptions.set(event.uid, list);
  }
  // Floating UNTIL belongs to the same local clock as DTSTART, not UTC.
  for (const comp of components) {
    const start = comp.getFirstPropertyValue('dtstart') as InstanceType<typeof ICAL.Time> | null;
    if (!start) continue;
    for (const prop of comp.getAllProperties('rrule')) {
      const rule = prop.getFirstValue() as InstanceType<typeof ICAL.Recur>;
      if (rule.until && !rule.until.isDate && rule.until.zone === ICAL.Timezone.localTimezone) rule.until.zone = start.zone;
    }
  }
  const result: CalendarEvent[] = [], seen = new Set<string>();
  const until = `${to}T23:59:59`;
  let steps = 0;
  const add = (event: InstanceType<typeof ICAL.Event>, start: InstanceType<typeof ICAL.Time>, end: InstanceType<typeof ICAL.Time>) => {
    if (event.component.getFirstPropertyValue('status') === 'CANCELLED') return;
    const s = floating(start), e = floating(end);
    if (s > until || (e <= (start.isDate ? from : `${from}T00:00`) && s < (start.isDate ? from : `${from}T00:00`))) return;
    const key = `${event.uid}|${s}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ calendarId, title: event.summary || '', start: s, end: e, allDay: start.isDate, ...(event.location ? { location: event.location } : {}) });
    if (result.length > 20000) throw new Error('Calendar occurrence limit');
  };
  for (const comp of components) {
    if (comp.hasProperty('recurrence-id') || comp.getFirstPropertyValue('status') === 'CANCELLED' || !comp.hasProperty('dtstart')) continue;
    const event = new ICAL.Event(comp);
    if (!event.isRecurring()) { add(event, event.startDate, event.endDate); continue; }
    for (const ex of exceptions.get(event.uid) ?? []) event.relateException(ex);
    const iterator = event.iterator();
    for (let time = iterator.next(); time; time = iterator.next()) {
      if (++steps > 200000) throw new Error('Calendar recurrence limit');
      if (floating(time) > until) break;
      const occurrence = event.getOccurrenceDetails(time);
      add(occurrence.item, occurrence.startDate, occurrence.endDate);
    }
  }
  // A moved exception may enter the window from a recurrence outside the window.
  for (const list of exceptions.values()) for (const ex of list) if (!cancelled.has(ex.uid) && ex.component.hasProperty('dtstart')) add(ex, ex.startDate, ex.endDate);
  return result.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
}

export function validCalendarUrl(raw: unknown, allowLocal = false): raw is string {
  if (typeof raw !== 'string' || raw.length > 2048) return false;
  try { const u = new URL(raw); return !u.username && !u.password && (u.protocol === 'https:' || (allowLocal && u.protocol === 'http:' && u.hostname === '127.0.0.1')); } catch { return false; }
}
export async function fetchCalendar(raw: string, allowLocal = false, fetcher: typeof fetch = fetch): Promise<string> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000);
  try {
    let url = raw;
    for (let redirects = 0; redirects <= 4; redirects++) {
      if (!validCalendarUrl(url, allowLocal)) throw new Error('Invalid calendar URL');
      const response = await fetcher(url, { redirect: 'manual', signal: controller.signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const target = response.headers.get('Location');
        if (!target) throw new Error('Invalid redirect');
        url = new URL(target, url).href; continue;
      }
      if (!response.ok || Number(response.headers.get('Content-Length')) > 5 * 1024 * 1024) { await response.body?.cancel(); throw new Error('Calendar fetch failed'); }
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Empty calendar');
      const decoder = new TextDecoder(); let text = '', size = 0;
      try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 5 * 1024 * 1024) throw new Error('Calendar too large'); text += decoder.decode(value, { stream: true }); } }
      catch (error) { await reader.cancel(); throw error; }
      return text + decoder.decode();
    }
    throw new Error('Too many calendar redirects');
  } finally { clearTimeout(timer); }
}
