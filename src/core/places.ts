import { taskAvailability } from './availability';
import { sortSiblings } from './rank';
import { tagDescendants } from './state';
import { tagKind } from './tags';
import type { State } from './types';

// Places (docs/places.md). A place tag is either a single place with coordinates (home, office) or a
// chain (a supermarket brand) that the phone resolves to its nearest branch with a map search.
export type PlaceKind = 'single' | 'chain';
export type Point = {lat: number; lng: number};
// reminder: when the place reminder fires for this task; absent means on arrival within 250 m.
export type PlaceReminder = {when: 'arrive' | 'leave'; meters: number};
export const DEFAULT_PLACE_REMINDER: PlaceReminder = {when: 'arrive', meters: 250};
export type PlaceTask = {id: string; name: string; dueAt?: string; flagged: boolean; reminder?: PlaceReminder};
export type PlaceEntry = {id: string; name: string; kind: PlaceKind; query: string; address?: string; point?: Point; tasks: PlaceTask[]};
export const PLACES_RADII = [500, 1000, 3000, 10000] as const;

type PlaceField = {address?: string; lat?: number; lng?: number; chain?: boolean; query?: string};
export function placeOf(state: State, tagId: string): {kind: PlaceKind; query: string; address?: string; point?: Point} {
  const tag = state.entities.tag[tagId], place = (tag?.fields.place?.value ?? {}) as PlaceField;
  const name = String(tag?.fields.name?.value ?? '');
  const point = typeof place.lat === 'number' && typeof place.lng === 'number' ? {lat: place.lat, lng: place.lng} : undefined;
  return {kind: place.chain ? 'chain' : 'single', query: (place.query ?? '').trim() || name, ...(place.address ? {address: place.address} : {}), ...(point ? {point} : {})};
}
// Live, non-dropped place tags that have at least one available task (on the tag or its descendants).
// A tag with live child tags but no point and no chain is only a grouping (e.g. "Locations"), not a place: it shows
// only the tasks tagged on it directly (its children list their own), and never as an empty place on the map.
// all:true also keeps places with no available task, so the map can show every place inside the radius.
export function placeEntries(state: State, now: string, {all = false}: {all?: boolean} = {}): PlaceEntry[] {
  const availability = taskAvailability(state, {now}).availability;
  const tags = sortSiblings(Object.values(state.entities.tag).filter(t => !t.deleted && t.fields.status?.value !== 'dropped' && tagKind(state, t.id) === 'place'));
  const out: PlaceEntry[] = [];
  const parents = new Set(Object.values(state.entities.tag).filter(t => !t.deleted && t.fields.status?.value !== 'dropped').map(t => t.fields.parentId?.value));
  for (const tag of tags) {
    const own = placeOf(state, tag.id);
    const grouping = parents.has(tag.id) && own.kind !== 'chain' && !own.point;
    const ids = grouping ? new Set([tag.id]) : tagDescendants(state, tag.id);
    const tasks = sortSiblings(Object.values(state.entities.task).filter(t => !t.deleted && availability.get(t.id) === 'available' && t.tags.some(id => ids.has(id))))
      .map(t => ({id: t.id, name: String(t.fields.name?.value ?? ''), ...(typeof t.fields.dueAt?.value === 'string' ? {dueAt: t.fields.dueAt.value} : {}), flagged: t.fields.flagged?.value === true, ...(t.fields.placeReminder?.value ? {reminder: t.fields.placeReminder.value as PlaceReminder} : {})}));
    if (tasks.length || all && !grouping) out.push({id: tag.id, name: String(tag.fields.name?.value ?? ''), ...own, tasks});
  }
  return out;
}
// Great-circle distance in meters (haversine, mean Earth radius).
export function distanceMeters(a: Point, b: Point): number {
  const rad = (d: number) => d * Math.PI / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}
// The phone passes each place's resolved point (a chain's nearest branch) and gets the screen's three groups.
export type LocatedPlace = PlaceEntry & {where?: string};
export type PlaceRow = LocatedPlace & {distance: number | null};
export function placeLayout(places: LocatedPlace[], here: Point | null, radius: number) {
  const rows: PlaceRow[] = places.map(p => ({...p, distance: here && p.point ? Math.round(distanceMeters(here, p.point)) : null}));
  const located = rows.filter(r => r.distance !== null).sort((a, b) => a.distance! - b.distance! || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {inside: located.filter(r => r.distance! <= radius), outside: located.filter(r => r.distance! > radius), missing: rows.filter(r => r.distance === null)};
}
export function formatDistance(meters: number, lang: 'zh-TW' | 'en'): string {
  if (meters < 1000) { const m = Math.max(10, Math.round(meters / 10) * 10); return lang === 'en' ? `${m} m` : `${m} 公尺`; }
  const km = meters < 10000 ? (Math.round(meters / 100) / 10).toFixed(1).replace(/\.0$/, '') : String(Math.round(meters / 1000));
  return lang === 'en' ? `${km} km` : `${km} 公里`;
}
