// Shape of the dependsOn field (kept apart from dependencies.ts so payload.ts has no import cycle).
import { safeId } from './id';
export type DependencyType='FS'|'SS'|'FF'|'SF';
export type Dependency={taskId:string;type:DependencyType;lagDays:number};
export const DEPENDENCY_TYPES:DependencyType[]=['FS','SS','FF','SF'];
export const MAX_DEPENDENCIES=50,MAX_LAG_DAYS=3650;

const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export function validDependsOn(value:unknown):boolean {
 if(value===null)return true;
 if(!Array.isArray(value)||value.length>MAX_DEPENDENCIES)return false;
 const seen=new Set<string>();
 return value.every(d=>{
  if(!object(d)||!Object.keys(d).every(k=>['taskId','type','lagDays'].includes(k))||!safeId(d.taskId)||!DEPENDENCY_TYPES.includes(d.type as DependencyType))return false;
  if(!Number.isInteger(d.lagDays)||Math.abs(d.lagDays as number)>MAX_LAG_DAYS)return false;
  const key=`${d.taskId}|${d.type}`;if(seen.has(key))return false;seen.add(key);return true;
 });
}
