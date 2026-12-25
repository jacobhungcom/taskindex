// Where the vertical leg of a bar-to-bar dependency line runs (docs/timeline.md, "前置任務的線"). Units are the
// caller's own (web px, iPhone pt); the iPhone has a Swift copy of this rule (TimelineLinkShape.column), keep both alike.
//
// 1. The preferred column (the plain L, or the stub beside the bar) is kept when it touches nothing in the rows between.
// 2. Otherwise the nearest free column: bars, due flags and points are separate obstacles (each widened by `pad`), so the
//    gap between a bar and its flag counts. The column stays at least `entryGap` before the successor's start; an FS
//    line never goes back further left than its own bar (only `maxBack` past its finish for a short bar), an SS line
//    at most `stub + maxBack` left of its start, and SS never leaves on the right (it would read as FS).
//    A narrow gap (under `narrow`) gets its middle, a wider one keeps `clear` more from its edges, so the line does not
//    hug a bar's end and read as coming out of it;
//    `taken` are other lines' vertical legs in the same rows, kept `pad * 2` away (2026-11-12, two lines 17px apart).
// 3. No free column: the preferred one, drawn through, with a break where it crosses (cross = true).
export type DepColumnInput={finish:boolean;barLeft:number;barRight:number;entry:number;preferred:number;obstacles:[number,number][];
 pad:number;entryGap:number;stub:number;maxBack:number;minX:number;narrow:number;clear:number;taken?:number[]};
export type DepColumn={x:number;moved:boolean;cross:boolean};

export function depColumn(o:DepColumnInput):DepColumn{
 const widen=(list:[number,number][])=>list.map(([l,r])=>[Math.min(l,r)-o.pad,Math.max(l,r)+o.pad] as [number,number]);
 if(!widen(o.obstacles).some(([l,r])=>o.preferred>=l&&o.preferred<=r))return {x:o.preferred,moved:false,cross:false};
 const wide=widen([...o.obstacles,...(o.taken??[]).map(t=>[t-o.pad,t+o.pad] as [number,number])]).sort((p,q)=>p[0]-q[0]);
 const lo=Math.max(o.minX,o.finish?Math.min(o.barLeft+o.pad,o.barRight-o.maxBack):o.barLeft-o.stub-o.maxBack);
 const hi=Math.min(o.entry-o.entryGap,o.finish?Infinity:o.barRight-o.pad);
 // Free stretches of [lo, hi]: the complement of the merged obstacles.
 const free:[number,number][]=[];let at=lo;
 for(const [l,r] of wide){if(r<at)continue;if(l>hi)break;if(l>at)free.push([at,Math.min(l,hi)]);at=Math.max(at,r);}
 if(at<hi)free.push([at,hi]);
 let best:number|undefined;
 for(const [l,r] of free){if(r-l<1)continue;const c=r-l<o.narrow?(l+r)/2:Math.min(r-o.clear,Math.max(l+o.clear,o.preferred));if(best===undefined||Math.abs(c-o.preferred)<Math.abs(best-o.preferred))best=c;}
 return best===undefined?{x:o.preferred,moved:false,cross:true}:{x:best,moved:true,cross:false};
}
