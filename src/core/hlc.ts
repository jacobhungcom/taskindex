export const MAX_HLC_FUTURE_MS = 300_000;

export function parseHlc(value: string): { ms: number; counter: number } | null {
 const match = value.length <= 200 ? /^([0-9]{13})\.([0-9]{4})\.(.+)$/.exec(value) : null;
 return match && match[0] === value ? { ms: Number(match[1]), counter: Number(match[2]) } : null;
}

// Only clock adoption and new writes use this rule; historical replay stays unchanged.
export function acceptableHlc(value: string, nowMs: number): boolean {
 const parsed = parseHlc(value);
 return parsed !== null && Number.isFinite(nowMs) && parsed.ms <= Math.floor(nowMs) + MAX_HLC_FUTURE_MS;
}

export function selectHlc(values: (string | null)[], nowMs: number): string | null {
 let selected: string | null = null;
 for (const value of values) if (value !== null && acceptableHlc(value, nowMs) && (selected === null || value > selected)) selected = value;
 return selected;
}

export function nextHlc(last:string|null,nowMs:number,deviceId:string):string {
 const previous=last && acceptableHlc(last,nowMs) ? parseHlc(last):null;
 const previousMs=previous?.ms ?? -1;
 const ms=Math.max(Math.floor(nowMs),previousMs);
 const counter=ms===previousMs ? previous!.counter+1:0;
 const value=`${String(ms).padStart(13,'0')}.${String(counter).padStart(4,'0')}.${deviceId}`;
 if(!Number.isSafeInteger(ms)||ms<0||ms>9999999999999||counter>9999||!parseHlc(value))throw new Error('Invalid HLC');
 return value;
}
