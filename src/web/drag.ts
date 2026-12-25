import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter';
import { autoScrollForElements, autoScrollWindowForElements } from '@atlaskit/pragmatic-drag-and-drop-auto-scroll/element';
import { moveOps, undoOps } from '../core/move';
export { moveOps, undoOps } from '../core/move';
import type { Entity, State } from '../core/types';
import type { Source, Target } from '../core/move';
import { t } from './i18n';

// Re-rendering replaces the dragged element and every drop target, which cancels the native drag.
// The page asks isDragging() before rendering and re-renders once the drag ends.
let dragging=false;
export const isDragging=()=>dragging;
export function watchDrags(onEnd:()=>void):()=>void {
  return monitorForElements({onDragStart:()=>{dragging=true;},onDrop:()=>{dragging=false;onEnd();}});
}
export function setupDrag(root:HTMLElement,options:{state:()=>State;view:()=>string;selected:()=>string[];commit:(source:Source,target:Target)=>void;switchLibrary:(mode:'projects'|'tags')=>void}):()=>void {
  const cleanup:(()=>void)[]=[];
  const clear=()=>root.querySelectorAll('.drop-top,.drop-bottom,.drop-center').forEach(el=>el.classList.remove('drop-top','drop-bottom','drop-center'));
  let hoverTimer:ReturnType<typeof setTimeout>|undefined;
  const cancelHover=()=>{clearTimeout(hoverTimer);hoverTimer=undefined;};
  for(const element of root.querySelectorAll<HTMLElement>('[data-library]'))cleanup.push(dropTargetForElements({element,
    canDrop:({source})=>['task','project','folder','tag'].includes(String(source.data.entity)),
    onDragEnter:()=>{cancelHover();hoverTimer=setTimeout(()=>{hoverTimer=undefined;options.switchLibrary(element.dataset.library as 'projects'|'tags');},500);},
    onDragLeave:cancelHover,onDrop:cancelHover,
  }));
  cleanup.push(cancelHover,monitorForElements({onDrop:cancelHover}));
  const entries=[...root.querySelectorAll<HTMLElement>('[data-row],[data-view^="project:"],[data-view^="folder:"],[data-view^="tag:"],[data-view="inbox"],[data-tree-inbox]')];
  const identity=(element:HTMLElement):{entity:Entity|'inbox';id:string}|null=>{
    if(element.dataset.row)return {entity:'task',id:element.dataset.row};
    if(element.dataset.treeInbox)return {entity:'inbox',id:'inbox'};
    const view=element.dataset.view??'';if(view==='inbox')return {entity:'inbox',id:'inbox'};
    const [entity,id]=view.split(':');return id&&['project','folder','tag'].includes(entity)?{entity:entity as Entity,id}:null;
  };
  const edgeAt=(element:HTMLElement,item:{entity:Entity|'inbox'},clientY:number):Target['edge']=>{
    if(item.entity==='inbox')return 'center';
    const box=element.getBoundingClientRect(),ratio=(clientY-box.top)/box.height;
    return ratio<.25?'top':ratio>.75?'bottom':'center';
  };
  const showEdge=(element:HTMLElement,edge:Target['edge'])=>{
    clear();element.classList.add(edge==='top'?'drop-top':edge==='bottom'?'drop-bottom':'drop-center');
  };
  // A tag dropped on a task row tags that task, or every selected task when it lands on a selected one
  // (option A, 2026-11-13). It runs as the reverse drop (tasks onto the tag), so undo and toasts match.
  const tagDrop=(data:{entity?:Entity;id?:string},item:{entity:Entity|'inbox';id:string})=>{
    if(data.entity!=='tag'||!data.id||item.entity!=='task')return null;
    const selected=options.selected(),ids=selected.includes(item.id)?selected:[item.id];
    return {source:{entity:'task' as Entity,ids},target:{entity:'tag' as Entity,id:data.id,edge:'center' as const}};
  };
  for(const element of entries){const item=identity(element);if(!item)continue;
    if(item.entity!=='inbox')cleanup.push(draggable({element,getInitialData:()=>({entity:item.entity,id:item.id}),onDragStart:()=>{if(item.entity==='task'){const count=options.selected().length;if(count>1)element.setAttribute('aria-label',`${count}${t('ui_drag_001')}`);}},onDrop:()=>{element.removeAttribute('aria-label');clear();}}));
    cleanup.push(dropTargetForElements({element,canDrop:({source})=>{
      const data=source.data as {entity?:Entity;id?:string};if(!data.entity||!data.id)return false;
      const tagged=tagDrop(data,item);if(tagged){const tag=options.state().entities.tag[tagged.target.id];return !!tag&&!tag.deleted&&!!moveOps(options.state(),tagged.source,tagged.target)?.length;}
      if(options.view().startsWith('tag:')||['calendar','flagged','completed','deleted','conflicts'].includes(options.view())){if(item.entity==='task')return false;}
      const ids=data.entity==='task'&&options.selected().includes(data.id)?options.selected():[data.id];
      // One action on a folder: turned into a project there (main.ts asks first).
      if(data.entity==='task'&&item.entity==='folder')return ids.length===1;
      return !!moveOps(options.state(),{entity:data.entity,ids},{...item,edge:'center'});
    },getData:({input})=>({...item,edge:edgeAt(element,item,input.clientY)}),
      onDragEnter:({location,source})=>showEdge(element,source.data.entity==='task'&&item.entity==='folder'||tagDrop(source.data,item)?'center':edgeAt(element,item,location.current.input.clientY)),
      onDrag:({location,source})=>showEdge(element,source.data.entity==='task'&&item.entity==='folder'||tagDrop(source.data,item)?'center':edgeAt(element,item,location.current.input.clientY)),onDragLeave:clear,onDrop:({source,location})=>{
      clear();const tagged=tagDrop(source.data,item);if(tagged){options.commit(tagged.source,tagged.target);return;}
      const data=source.data as {entity:Entity;id:string};const ids=data.entity==='task'&&options.selected().includes(data.id)?options.selected():[data.id];
      options.commit({entity:data.entity,ids},{...item,edge:edgeAt(element,item,location.current.input.clientY)});
    }}));
  }
  // E2E isolates scrolling behaviour to its own case so unrelated drag cases remain deterministic.
  if(localStorage.getItem('gtd-e2e-disable-auto-scroll')!=='1'){
    for(const selector of ['.content','.sidebar nav']){const element=root.querySelector<HTMLElement>(selector);if(element)cleanup.push(autoScrollForElements({element,getAllowedAxis:()=> 'vertical'}));}
    cleanup.push(autoScrollWindowForElements());
  }
  return ()=>{clear();cleanup.forEach(fn=>fn());};
}
