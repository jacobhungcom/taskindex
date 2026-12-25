import { expect,it } from 'vitest';
import { replay } from '../src/core/state';
import { searchGroups } from '../src/core/search';
import type { Item } from '../src/core/types';
const item=(id:string,fields:Record<string,unknown>,deleted=false):Item=>({id,deleted,tags:[],fields:Object.fromEntries(Object.entries(fields).map(([k,value])=>[k,{value,seq:1,txId:'x',hlc:'0'}]))});
function fixture(){const s=replay([]);s.entities.folder.f=item('f',{name:'Home',rank:'A'});s.entities.project.p2=item('p2',{name:'Top',rank:'C'});s.entities.project.p1=item('p1',{name:'Wine',folderId:'f',rank:'B'});
 for(const [id,loc,name,extra] of [['a','p1','Count wine',{}],['b','inbox','Buy wine rack',{note:''}],['c','p2','Clean',{note:'WINE glasses'}],['sub','a','Wine photos',{}],['done','inbox','wine done',{status:'completed'}],['gone','inbox','wine gone',{}]] as const)
  s.entities.task[id]=item(id,{name,location:loc==='inbox'?{kind:'inbox'}:{kind:loc==='a'?'task':'project',id:loc},rank:id,...extra},id==='gone');return s;}
it('groups name and note matches by inbox then library order, subtasks under their project',()=>{
 expect(searchGroups(fixture(),' wine ','remaining','Inbox').map(g=>[g.path,g.taskIds])).toEqual([['Inbox',['b']],['Home › Wine',['a','sub']],['Top',['c']]]);
});
it('everything adds finished tasks; deleted and empty queries never match',()=>{
 expect(searchGroups(fixture(),'wine','everything','Inbox')[0].taskIds).toEqual(['b','done']);
 expect(searchGroups(fixture(),'  ','everything','Inbox')).toEqual([]);
});
