import { expect,it } from 'vitest';
import { normalizeUrl, urlLabel, validTaskUrl } from '../src/core/url';
import { validatePayload } from '../src/core/payload';
import { replay, query } from '../src/core/state';
it('accepts web and app links and normalizes typed input',()=>{
 expect(normalizeUrl(' example.com/moving ')).toBe('https://example.com/moving');
 expect(normalizeUrl('http://a.b/x?y=1')).toBe('http://a.b/x?y=1');
 expect(normalizeUrl('  ')).toBeNull();expect(normalizeUrl('localhost:8080/x')).toBe('https://localhost:8080/x');
 for(const ok of ['things:///show?id=lW2FYS4u9lb','obsidian://open?vault=a&file=b','mailto:a@b.com','ftp://a.b'])expect(normalizeUrl(ok),ok).toBe(ok);
 for(const bad of ['javascript:alert(1)','JavaScript:alert(1)','javascript://x%0Aalert(1)','vbscript:x','data:text/html,<script>','file:///etc/passwd','blob:https://a.b/x','about:blank','has space.com','https://','obsidian:','java\tscript:x'])expect(normalizeUrl(bad),bad).toBeUndefined();
 expect(validTaskUrl(null)).toBe(true);expect(validTaskUrl('https://'+'a'.repeat(2050))).toBe(false);
});
it('labels links by host and short path',()=>{
 expect(urlLabel('https://www.example.com/moving?x=1')).toBe('example.com/moving');
 expect(urlLabel('https://example.com/')).toBe('example.com');
 expect(urlLabel('https://example.com/a/b',false)).toBe('example.com');
 expect(urlLabel('things:///show?id=lW2FYS4u9lb')).toBe('things:///show?id=lW2FYS4u9lb');
});
it('payload validation keeps url on tasks only and query exposes it',()=>{
 const ops=(entity:string,url:unknown)=>({v:1,ops:[{op:'create',entity,id:'x1',fields:{name:'n',url}}]});
 expect(validatePayload(ops('task','https://example.com'))).toBe(true);
 expect(validatePayload(ops('task','javascript:alert(1)'))).toBe(false);
 expect(validatePayload(ops('project','https://example.com'))).toBe(false);
 const s=replay([]);s.entities.task.t={id:'t',deleted:false,tags:[],fields:{name:{value:'n',seq:1,txId:'x',hlc:'0'},location:{value:{kind:'inbox'},seq:1,txId:'x',hlc:'0'},url:{value:'https://example.com',seq:1,txId:'x',hlc:'0'}}};
 expect(query(s,{})[0].url).toBe('https://example.com');
});
