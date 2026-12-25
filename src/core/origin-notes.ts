import type { Item, State } from './types';

export const ORIGIN_NOTE={'zh-TW':'從 iCloud 搬來・','en':'Moved from iCloud · '} as const;
type NoteOp={op:'set';entity:'task'|'project'|'tag';id:string;field:'note';value:string};
const noteOf=(item:Item)=>typeof item.fields.note?.value==='string'?item.fields.note.value:'';
const marked=(item:Item)=>noteOf(item).split('\n').some(line=>Object.values(ORIGIN_NOTE).some(p=>line.startsWith(p)));

/** After a merge: one line at the end of the note of everything that came from iCloud. Folders have no note.
 *  `moved` is every id from iCloud, `sent` the ones created by what this phone just uploaded. Once any item carries the line, another
 *  phone only marks what it brought itself, so a line the user deleted does not come back. */
export function originNoteOps(state:State,moved:string[],sent:string[],date:string,language:'zh-TW'|'en'):NoteOp[] {
 const items=(ids:string[])=>{const wanted=new Set(ids);return (['task','project','tag'] as const).flatMap(entity=>Object.values(state.entities[entity]).filter(i=>wanted.has(i.id)&&!i.deleted).map(item=>({entity,item})));};
 const from=new Set(moved),all=items(moved),todo=all.some(x=>marked(x.item))?items(sent.filter(id=>from.has(id))):all;
 return todo.filter(x=>!marked(x.item)).map(({entity,item})=>{const note=noteOf(item).trimEnd(),line=ORIGIN_NOTE[language]+date;return {op:'set' as const,entity,id:item.id,field:'note' as const,value:note?note+'\n'+line:line};});
}
