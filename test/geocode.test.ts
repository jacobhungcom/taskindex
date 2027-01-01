import { expect, it } from 'vitest';
import { formatTwAddress, geocodeAddress, parseTwAddress, politeFetch } from '../src/geocode';

it('splits Taiwanese addresses into city, district, road and number', () => {
  expect(parseTwAddress('100台北市中正區北平西路3號')).toEqual({city: '臺北市', district: '中正區', street: '北平西路', number: '3'});
  expect(parseTwAddress('SOGO · 106455台灣台北市大安區忠孝東路三段300號')).toEqual({city: '臺北市', district: '大安區', street: '忠孝東路三段', number: '300'});
  expect(parseTwAddress('100臺北市中正區黎明里忠孝西路一段12巷5弄3之1號')).toEqual({city: '臺北市', district: '中正區', street: '忠孝西路一段12巷5弄', number: '3之1'});
  expect(parseTwAddress('宜蘭縣宜蘭市中山路1號')).toEqual({city: '宜蘭縣', district: '宜蘭市', street: '中山路', number: '1'});
  expect(parseTwAddress('新北市萬里區中里路1號')).toMatchObject({district: '萬里區', street: '中里路'});
  expect(parseTwAddress('臺北市信義區市府路')).toEqual({city: '臺北市', district: '信義區', street: '市府路'});
  // 鎮/市 inside a district name must not end the district early.
  expect(parseTwAddress('桃園市平鎮區中豐路100號')).toEqual({city: '桃園市', district: '平鎮區', street: '中豐路', number: '100'});
  expect(parseTwAddress('臺南市新市區中興街1號')).toMatchObject({district: '新市區', street: '中興街'});
  expect(parseTwAddress('臺南市左鎮區中正路1號')).toMatchObject({district: '左鎮區', street: '中正路'});
  expect(parseTwAddress('新竹縣竹北市光明一路1號')).toMatchObject({city: '新竹縣', district: '竹北市', street: '光明一路'});
});

it('asks Nominatim with structured search, falling back from the house number to the road', async () => {
  const calls: URLSearchParams[] = [];
  const fake = (rows: unknown[][]) => (async (url: string, init?: RequestInit) => {
    expect(new Headers(init?.headers).get('User-Agent')).toBe('taskindex-selfhost/1.0');
    calls.push(new URL(url).searchParams);
    return new Response(JSON.stringify(rows[calls.length - 1] ?? []));
  }) as typeof fetch;
  expect(await geocodeAddress('100台北市中正區北平西路3號', fake([[{lat: '25.0478', lon: '121.5170'}]]))).toEqual({lat: 25.0478, lng: 121.517, precision: 'address'});
  expect(calls[0].get('street')).toBe('3 北平西路');
  expect(calls[0].get('city')).toBe('臺北市');
  expect(calls[0].get('countrycodes')).toBe('tw');
  calls.length = 0;
  expect(await geocodeAddress('臺北市中正區忠孝西路一段12巷99號', fake([[], [{lat: '25.05', lon: '121.55'}]]))).toEqual({lat: 25.05, lng: 121.55, precision: 'street'});
  expect(calls[1].get('street')).toBe('忠孝西路一段');
  calls.length = 0;
  expect(await geocodeAddress('宜蘭縣宜蘭市中正路129號', fake([[{lat: '24.757', lon: '121.753', category: 'highway', addresstype: 'road'}]]))).toEqual({lat: 24.757, lng: 121.753, precision: 'street'});
  expect([calls[0].get('county'), calls[0].get('city')]).toEqual(['宜蘭縣', '宜蘭市']);
  calls.length = 0;
  expect(await geocodeAddress('not an address', fake([]))).toBeNull();
  expect(calls[0].get('q')).toBe('not an address');
});

it('formats a reverse-geocoded address the Taiwanese way', () => {
  expect(formatTwAddress({house_number: '300', road: '忠孝東路三段', suburb: '大安區', city: '臺北市', postcode: '10654'})).toBe('10654臺北市大安區忠孝東路三段300號');
  expect(formatTwAddress({house_number: '448號', road: '中山路', town: '宜蘭市', county: '宜蘭縣', postcode: '260'})).toBe('260宜蘭縣宜蘭市中山路448號');
  expect(formatTwAddress({road: '市府路', suburb: '信義區', city: '臺北市'})).toBe('臺北市信義區市府路');
  expect(formatTwAddress({suburb: '信義區', city: '臺北市'})).toBeNull();
});

it('spaces Nominatim calls at least a second apart and answers repeats from the cache', async () => {
  let clock = 0; const waits: number[] = [], urls: string[] = [];
  const store = new Map<string, Response>();
  const cache = {match: async (r: Request) => store.get(r.url)?.clone(), put: async (r: Request, res: Response) => { store.set(r.url, res); }} as unknown as Cache;
  const polite = politeFetch({fetcher: (async (url: string) => { urls.push(url); return new Response('[]'); }) as typeof fetch, now: () => clock, sleep: async ms => { waits.push(ms as number); clock += ms as number; }, cache});
  await polite('https://n.test/a'); await polite('https://n.test/b'); await polite('https://n.test/a');
  expect(urls).toEqual(['https://n.test/a', 'https://n.test/b']);
  expect(waits).toEqual([1100]);
  const failing = politeFetch({fetcher: (async () => new Response('', {status: 503})) as typeof fetch, now: () => 0, sleep: async () => {}, cache});
  expect((await failing('https://n.test/c')).status).toBe(503);
  expect(store.has('https://n.test/c')).toBe(false);
});
