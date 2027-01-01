// Address → coordinates for the web tag editor (docs/places.md). The iPhone uses Apple's geocoder; the web
// has none, so the Worker asks OpenStreetMap Nominatim. Nominatim's free-text search does not parse Taiwanese
// addresses (a full Taiwanese street address finds nothing), so we split the address and use structured search.
import { publicAppOrigin } from './config';
export type GeocodeResult = {lat: number; lng: number; precision: 'address' | 'street'};
export type TwAddress = {city?: string; district?: string; street?: string; number?: string};

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const userAgent = (publicUrl?: string) => { const origin = publicAppOrigin(publicUrl); return 'taskindex-selfhost/1.0' + (origin ? ` (${origin})` : ''); };

// Nominatim's usage policy: at most one request per second, and cache results. One geocode may try three
// searches, so calls queue 1.1 s apart (per Worker isolate) and successful answers are kept in the Cache API.
type PoliteDeps = {fetcher?: typeof fetch; sleep?: (ms: number) => Promise<unknown>; now?: () => number; cache?: Cache | null; gapMs?: number};
export function politeFetch({fetcher = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), cache, gapMs = 1100}: PoliteDeps = {}): typeof fetch {
  let nextSlot = 0;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input), key = new Request(url);
    const store = cache === undefined ? (typeof caches === 'undefined' ? null : (caches as unknown as {default: Cache}).default) : cache;
    const hit = await store?.match(key);
    if (hit) return hit;
    const t = now(), wait = Math.max(0, nextSlot - t);
    nextSlot = Math.max(t, nextSlot) + gapMs;
    if (wait) await sleep(wait);
    const response = await fetcher(url, init);
    if (!response.ok || !store) return response;
    const copy = new Response(await response.text(), {headers: {'Content-Type': 'application/json', 'Cache-Control': 'max-age=2592000'}});
    await store.put(key, copy.clone());
    return copy;
  }) as typeof fetch;
}
let shared: typeof fetch | undefined;
const nominatim: typeof fetch = (input, init) => (shared ??= politeFetch())(input, init);

export function parseTwAddress(raw: string): TwAddress {
  // Drop an Apple place name ("SOGO · 106台北市…"), the country and the postal code.
  let s = raw.split('·').pop()!.replace(/\s+/g, '').replace(/^(台灣|臺灣)/, '').replace(/^\d{3,6}/, '').replace(/^(台灣|臺灣)/, '').replace(/台/g, '臺');
  const out: TwAddress = {};
  const take = (re: RegExp) => { const m = re.exec(s); if (!m) return undefined; s = s.slice(m[0].length); return m[1]; };
  out.city = take(/^(.{2}?[市縣])/);
  // 區 first: 平鎮區、新市區、左鎮區 have 鎮/市 inside the name, so a lazy [區鄉鎮市] would cut them short.
  out.district = take(/^(.{1,3}?區)/) ?? take(/^(.{1,3}?[鄉鎮市])/);
  // Village/neighbourhood (里、鄰) sit between the district and the road; OSM does not need them.
  take(/^(.{1,4}?里)(?=.+(?:路|街|大道))/); take(/^(\d+鄰)/);
  const street = /^(.+?(?:路|街|大道)(?:[一二三四五六七八九十\d]+段)?(?:\d+巷)?(?:\d+弄)?)(\d+(?:之\d+)?)號/.exec(s)
    ?? /^(.+?(?:路|街|大道)(?:[一二三四五六七八九十\d]+段)?)/.exec(s);
  if (street) { out.street = street[1]; if (street[2]) out.number = street[2]; }
  return out;
}

async function search(params: Record<string, string>, fetcher: typeof fetch, agent: string): Promise<{lat: number; lng: number; road: boolean} | null> {
  const url = new URL(NOMINATIM);
  for (const [k, v] of Object.entries({...params, format: 'jsonv2', limit: '1', countrycodes: 'tw'})) url.searchParams.set(k, v);
  const response = await fetcher(url.toString(), {headers: {'User-Agent': agent, 'Accept-Language': 'zh-TW'}});
  if (!response.ok) throw new Error(`Nominatim ${response.status}`);
  const rows = await response.json() as {lat: string; lon: string; category?: string; addresstype?: string}[];
  const lat = Number(rows[0]?.lat), lng = Number(rows[0]?.lon);
  // Nominatim answers a missing house number with the road itself.
  const road = rows[0]?.category === 'highway' || rows[0]?.addresstype === 'road';
  return Number.isFinite(lat) && Number.isFinite(lng) && rows.length ? {lat, lng, road} : null;
}

// Tries the house number first, then the road alone (precision 'street'), then free text as a last resort.
export async function geocodeAddress(address: string, fetcher: typeof fetch = nominatim, publicUrl?: string): Promise<GeocodeResult | null> {
  const agent = userAgent(publicUrl);
  const a = parseTwAddress(address), city = [a.district, a.city].filter(Boolean).join(', ');
  // A county (縣) holds towns with the same road names, so its town goes in as the city.
  const area: Record<string, string> = a.city?.endsWith('縣') ? {county: a.city, ...(a.district ? {city: a.district} : {})} : a.city ? {city: a.city} : {};
  const done = (hit: {lat: number; lng: number; road: boolean}, exact: boolean): GeocodeResult => ({lat: hit.lat, lng: hit.lng, precision: exact && !hit.road ? 'address' : 'street'});
  if (a.street && a.city) {
    if (a.number) { const hit = await search({street: `${a.number} ${a.street}`, ...area}, fetcher, agent); if (hit) return done(hit, true); }
    const road = a.street.replace(/\d+[巷弄].*$/, '');
    const hit = await search({street: road, ...area}, fetcher, agent); if (hit) return done(hit, false);
  }
  const text = [a.street, city].filter(Boolean).join(', ') || address.trim();
  const hit = await search({q: text}, fetcher, agent);
  return hit ? done(hit, false) : null;
}

// Coordinates → street address, for a pin moved on the web map ("10654臺北市大安區忠孝東路三段300號").
type NominatimAddress = {postcode?: string; city?: string; county?: string; suburb?: string; town?: string; city_district?: string; road?: string; house_number?: string};
export function formatTwAddress(a: NominatimAddress): string | null {
  if (!a.road) return null;
  const area = a.county ? [a.county, a.town ?? a.city] : [a.city, a.suburb ?? a.town];
  const number = a.house_number ? (a.house_number.endsWith('號') ? a.house_number : `${a.house_number}號`) : '';
  return (a.postcode ?? '') + area.filter(Boolean).join('') + a.road + number;
}
export async function reverseGeocode(lat: number, lng: number, fetcher: typeof fetch = nominatim, publicUrl?: string): Promise<string | null> {
  const agent = userAgent(publicUrl);
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  for (const [k, v] of Object.entries({lat: String(lat), lon: String(lng), format: 'jsonv2', zoom: '18'})) url.searchParams.set(k, v);
  const response = await fetcher(url.toString(), {headers: {'User-Agent': agent, 'Accept-Language': 'zh-TW'}});
  if (!response.ok) throw new Error(`Nominatim ${response.status}`);
  const body = await response.json() as {address?: NominatimAddress};
  return body.address ? formatTwAddress(body.address) : null;
}
