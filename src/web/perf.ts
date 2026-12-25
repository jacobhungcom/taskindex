// Opt-in, local console diagnostics only. No payloads, identifiers or telemetry.
export const perfEnabled=(()=>{try{return localStorage.getItem('gtd-perf')==='1';}catch{return false;}})();
type Entry={name:string;ms:number;bytes?:number;transactions?:number;pages?:number};
const entries:Entry[]=[];
let firstLoad=false;
export const perfStart=()=>perfEnabled?performance.now():0;
export function perfRecord(name:string,ms:number,extra:Partial<Entry>={}){
 if(!perfEnabled)return;
 const entry={name,ms,...extra};entries.push(entry);
 // Bound diagnostics for long-lived tabs.
 if(entries.length>10000)entries.splice(0,entries.length-10000);
 console.debug('[gtd-perf]',entry);
}
export const perfEnd=(name:string,start:number)=>{if(perfEnabled)perfRecord(name,performance.now()-start);};
export function perfFirstLoad(start:number){
 if(!perfEnabled||firstLoad)return;firstLoad=true;
 const pages=entries.filter(entry=>entry.name==='page');
 perfRecord('first-load',performance.now()-start,{pages:pages.length,bytes:pages.reduce((sum,page)=>sum+(page.bytes??0),0),transactions:pages.reduce((sum,page)=>sum+(page.transactions??0),0)});
}
if(perfEnabled)Object.defineProperty(window,'__gtdPerf',{value:entries});
