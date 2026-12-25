import { icon } from './icons';
import { t } from './i18n';

export type SwipeAction='complete'|'delete'|'indent'|'outdent';
export type SwipeAxis='pending'|'horizontal'|'vertical';
export function swipeAxis(dx:number,dy:number,axis:SwipeAxis='pending'):SwipeAxis {
 if(axis!=='pending')return axis;
 if(Math.max(Math.abs(dx),Math.abs(dy))<10)return 'pending';
 if(Math.abs(dx)>Math.abs(dy)*1.5)return 'horizontal';
 if(Math.abs(dy)>Math.abs(dx)*1.5)return 'vertical';
 return 'pending';
}
export function swipeAction(dx:number,width:number,canIndent:boolean,canOutdent:boolean,canComplete=true):SwipeAction|null {
 if(width<=0||Math.abs(dx)<width*.25)return null;
 // Half a swipe moves; a full swipe completes a task or deletes it.
 if(Math.abs(dx)>width*.6)return dx>0?(canComplete?'complete':null):'delete';
 if(dx>0)return canIndent?'indent':null;
 return canOutdent?'outdent':null;
}
let swiping=false;
export const isSwiping=()=>swiping;
// Touch events let vertical movement retain native scrolling; mouse/native drag is untouched.
export function setupSwipe(root:HTMLElement,options:{blocked:()=>boolean;available:(id:string)=>{indent:boolean;outdent:boolean;complete:boolean}|null;completed:(id:string)=>boolean;execute:(id:string,action:SwipeAction)=>void;end:()=>void}):void {
 let gesture:{row:HTMLElement;id:string;touchId:number;x:number;y:number;dx:number;width:number;axis:SwipeAxis;content?:HTMLElement;back?:HTMLElement;draggable?:string|null;full?:boolean}|null=null;
 let suppressClickUntil=0,suppressId:string|null=null;
 const finish=(execute:boolean)=>{
  const g=gesture;if(!g)return;gesture=null;
  if(!g.content)return;
  const available=options.available(g.id),action=execute&&available?swipeAction(g.dx,g.width,available.indent,available.outdent,available.complete):null;
  const cleanup=()=>{
   g.content!.replaceWith(...g.content!.childNodes);g.back?.remove();g.row.classList.remove('is-swiping','swipe-return');
   if(g.draggable===null)g.row.removeAttribute('draggable');else g.row.setAttribute('draggable',g.draggable!);
   swiping=false;if(action)options.execute(g.id,action);options.end();
  };
  suppressClickUntil=Date.now()+500;suppressId=g.id;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){cleanup();return;}
  g.row.classList.add('swipe-return');g.content.style.transform='translateX(0)';window.setTimeout(cleanup,160);
 };
 root.addEventListener('touchstart',event=>{
  if(gesture){finish(false);return;}
  if(swiping||options.blocked()||event.touches.length!==1)return;
  const row=(event.target as HTMLElement).closest<HTMLElement>('[data-row]');
  if(!row||!options.available(row.dataset.row!))return;
  const touch=event.touches[0];gesture={row,id:row.dataset.row!,touchId:touch.identifier,x:touch.clientX,y:touch.clientY,dx:0,width:row.getBoundingClientRect().width,axis:'pending'};
 },{passive:true});
 root.addEventListener('touchmove',event=>{
  const g=gesture;if(!g)return;
  if(!g.row.isConnected){gesture=null;return;}
  if(event.touches.length!==1||options.blocked()){finish(false);return;}
  const touch=[...event.touches].find(x=>x.identifier===g.touchId);if(!touch)return;
  g.dx=touch.clientX-g.x;g.axis=swipeAxis(g.dx,touch.clientY-g.y,g.axis);
  if(g.axis==='vertical'){gesture=null;return;}
  if(g.axis!=='horizontal')return;
  if(!event.cancelable){finish(false);return;}event.preventDefault();
  if(!g.content){
   swiping=true;g.draggable=g.row.getAttribute('draggable');g.row.draggable=false;
   const content=document.createElement('div');content.className='swipe-content';while(g.row.firstChild)content.appendChild(g.row.firstChild);g.row.appendChild(content);g.content=content;
   const back=document.createElement('div');back.className='swipe-back';back.setAttribute('aria-hidden','true');g.row.insertBefore(back,g.row.firstChild);g.back=back;g.row.classList.add('is-swiping');
  }
  const available=options.available(g.id);if(!available){finish(false);return;}
  const action=swipeAction(g.dx,g.width,available.indent,available.outdent,available.complete),display=action??(g.dx>=0?'indent':'outdent');
  const full=Math.abs(g.dx)>g.width*.6;
  if(full&&!g.full)navigator.vibrate?.(10);g.full=full;
  g.row.dataset.swipeAction=action??'';
  g.back!.className=`swipe-back swipe-${display}${g.dx<0?' swipe-left':''}${display==='indent'||display==='outdent'?' swipe-full':''}`;
  const text=display==='complete'?t(options.completed(g.id)?'swipe.uncomplete':'swipe.complete'):t(`swipe.${display}`);
  g.back!.innerHTML=`${icon(display==='complete'?'check':display==='delete'?'trash':display,20)}<span>${text}</span>`;
  g.content.style.transform=`translateX(${Math.max(-g.width,Math.min(g.width,g.dx))}px)`;
 },{passive:false});
 root.addEventListener('touchend',event=>{if(gesture&&![...event.touches].some(x=>x.identifier===gesture!.touchId))finish(true);});
 root.addEventListener('touchcancel',()=>finish(false));
 root.addEventListener('dragstart',event=>{if(swiping)event.preventDefault();},true);
 root.addEventListener('click',event=>{if(Date.now()<suppressClickUntil&&(event.target as HTMLElement).closest<HTMLElement>('[data-row]')?.dataset.row===suppressId){event.preventDefault();event.stopImmediatePropagation();}},true);
 window.addEventListener('blur',()=>finish(false));
}
