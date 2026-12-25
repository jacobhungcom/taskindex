import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { dependentDrop, makeTransaction, visibleState } from '../src/web/sync';
import type { Pending } from '../src/web/sync';
const entry = (id:string,parents:string[],name:string):Pending=>({action:name,tx:{id,parents,hlc:`1760780000000.0000.dev`,payload:{v:1,ops:[{op:'create',entity:'task',id,fields:{name,location:{kind:'inbox'}}}]}}});
describe('web pending state',()=>{
 it('shows local edits without changing confirmed state',()=>{const confirmed=replay([]), pending=[entry('a',[],'A'),entry('b',['a'],'B')];const visible=visibleState(confirmed,pending,'dev');expect(Object.keys(visible.entities.task)).toEqual(['a','b']);expect(Object.keys(confirmed.entities.task)).toEqual([]);});
 it('drops rejected transactions and all dependent descendants',()=>{const pending=[entry('a',[],'A'),entry('b',['a'],'B'),entry('c',[],'C'),entry('d',['b','c'],'D')];const result=dependentDrop(pending,'a');expect(result.dropped.map(x=>x.tx.id)).toEqual(['a','b','d']);expect(result.kept.map(x=>x.tx.id)).toEqual(['c']);});
});

it('generates web writes without propagating a polluted last clock',()=>{
 const tx=makeTransaction(replay([]),[], '9999999999999.0000.old',1760780000000,'web');
 expect(tx.hlc).toBe('1760780000000.0000.web');
});
