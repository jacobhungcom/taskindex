import './local-only.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const base=process.env.BASE_URL??'http://127.0.0.1:8787';
const admin=process.env.ADMIN_TOKEN;
const positive=(name,fallback)=>{
  const value=Number(process.env[name]??fallback);
  if(!Number.isSafeInteger(value)||value<1)throw new Error(`${name} must be a positive integer`);
  return value;
};
if(!admin)throw new Error('Set ADMIN_TOKEN');
const taskCount=positive('TASKS',300),rounds=positive('ROUNDS',20);
const userId=`bench${randomBytes(6).toString('hex')}`;
const headers={Authorization:`Bearer ${admin}`,'Content-Type':'application/json'};
const created=await fetch(`${base}/admin/tokens`,{method:'POST',headers,body:JSON.stringify({kind:'ai',name:'mcp-bench',userId})});
if(!created.ok)throw new Error(`Token creation failed: ${created.status} ${await created.text()}`);
const {token}=await created.json();
const authHeaders={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
const folderIds=Array.from({length:3},(_,i)=>`folder-${i}`);
const projectIds=Array.from({length:10},(_,i)=>`project-${i}`);
const tagIds=Array.from({length:5},(_,i)=>`tag-${i}`);
const setup=[
  ...folderIds.map((id,i)=>({op:'create',entity:'folder',id,fields:{name:`Folder ${i}`,parentId:i?folderIds[i-1]:null}})),
  ...projectIds.map((id,i)=>({op:'create',entity:'project',id,fields:{name:`Project ${i}`,folderId:folderIds[i%3],status:'active',kind:'parallel'}})),
  ...tagIds.map((id,i)=>({op:'create',entity:'tag',id,fields:{name:`Tag ${i}`,status:'active'}}))
];
const note='測試備註'.repeat(50);
const tasks=[];
for(let i=0;i<taskCount;i++){
  const id=`task-${i}`;
  const location=i>0&&i%3===0?{kind:'task',id:`task-${i-1}`}:{kind:'project',id:projectIds[i%projectIds.length]};
  tasks.push({op:'create',entity:'task',id,fields:{name:`Bench task ${i}`,location,...(i%2===0?{note}:{})}});
  if(i%2===0)tasks.push({op:'tagAdd',taskId:id,tagId:tagIds[i%tagIds.length]});
}
let parent=null,transactions=0;
for(const ops of [setup,...Array.from({length:Math.ceil(tasks.length/500)},(_,i)=>tasks.slice(i*500,(i+1)*500))]){
  const id=randomUUID();
  const tx={id,hlc:`${Date.now()+transactions}.0000.bench`,parents:parent?[parent]:[],payload:{v:1,ops}};
  const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:authHeaders,body:JSON.stringify({transactions:[tx]})});
  if(!response.ok)throw new Error(`Seeding failed: ${response.status} ${await response.text()}`);
  parent=id;transactions++;
}

let captured=null;
const parseTiming=value=>Object.fromEntries([...value.matchAll(/(?:^|,)\s*([a-z]+);dur=([0-9.]+)/g)].map(([,key,ms])=>[key,Number(ms)]));
const measuredFetch=async(input,init)=>{
  const response=await fetch(input,init);
  const url=input instanceof Request?input.url:String(input);
  const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();
  if(url.includes('/mcp')&&method==='POST'){
    const bytes=Buffer.byteLength(await response.clone().text());
    captured={bytes,timing:parseTiming(response.headers.get('Server-Timing')??'')};
  }
  return response;
};
const client=new Client({name:'gtd-bench',version:'0.1.0'});
const transport=new StreamableHTTPClientTransport(new URL(`${base}/mcp`),{
  requestInit:{headers:{Authorization:`Bearer ${token}`}},fetch:measuredFetch
});
const percentile=(values,p)=>{
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.max(0,Math.ceil(p*sorted.length)-1)];
};
const fmt=value=>value===undefined?'n/a':value.toFixed(1);
const fmtMs=value=>value===undefined?'n/a':`${value.toFixed(1)}ms`;
const bench=async(name,invoke)=>{
  const rows=[];
  for(let i=0;i<rounds;i++){
    captured=null;
    const started=performance.now();
    const answer=await invoke();
    const wall=performance.now()-started;
    if(!captured)throw new Error(`No MCP HTTP response captured for ${name}`);
    const metaQueryMs=answer?._meta?.['gtd/queryMs'],metaHandlerMs=answer?._meta?.['gtd/handlerMs'];
    rows.push({wall,...captured,metaQueryMs:typeof metaQueryMs==='number'?metaQueryMs:undefined,metaHandlerMs:typeof metaHandlerMs==='number'?metaHandlerMs:undefined});
  }
  const first=rows[0],timing=(key)=>{
    const values=rows.map(row=>row.timing[key]).filter(Number.isFinite);
    return values.length?percentile(values,0.5):undefined;
  };
  const metaValues=rows.map(row=>row.metaQueryMs).filter(Number.isFinite);
  const handlerValues=rows.map(row=>row.metaHandlerMs).filter(Number.isFinite);
  console.log(`${name.padEnd(31)} first=${fmtMs(first.wall)} p50=${fmtMs(percentile(rows.map(row=>row.wall),0.5))} p95=${fmtMs(percentile(rows.map(row=>row.wall),0.95))} bytes=${percentile(rows.map(row=>row.bytes),0.5)} auth=${fmtMs(timing('auth'))} mcp_setup=${fmtMs(timing('mcp'))} handler_meta=${fmtMs(handlerValues.length?percentile(handlerValues,0.5):undefined)} do_header=${fmtMs(timing('do'))} do_meta=${fmtMs(metaValues.length?percentile(metaValues,0.5):undefined)}`);
};
console.log(`MCP bench user=${userId} tasks=${taskCount} rounds=${rounds} seedTx=${transactions}`);
console.log('first=各項首回耗時（冷路徑觀察值）；bytes=HTTP 回應本文 p50；時間單位 ms');
console.log('Server-Timing 的 mcp_setup 只到建立串流回應；工具完成時間由 handler_meta 單列');
try{
  await client.connect(transport);
  const call=(name,args)=>client.callTool({name,arguments:args});
  const listed=await client.listTools();
  console.log(`tools/list + instructions bytes=${Buffer.byteLength(JSON.stringify({tools:listed.tools,instructions:client.getInstructions()}))}`);
  const sample=await call('overview',{});
  console.log('overview sample (first 40 lines):');
  console.log(JSON.stringify(JSON.parse(sample.content.find(x=>x.type==='text').text),null,2).split('\n').slice(0,40).join('\n'));
  await bench('tools/list',()=>client.listTools());
  await bench('overview',()=>call('overview',{}));
  await bench('list_tags',()=>call('list_tags',{}));
  await bench('list_projects full',()=>call('list_projects',{fields:'full'}));
  await bench('list_projects compact',()=>call('list_projects',{fields:'compact'}));
  await bench('list_tasks full',()=>call('list_tasks',{fields:'full'}));
  await bench('list_tasks compact',()=>call('list_tasks',{fields:'compact'}));
  await bench('list_tasks project compact',()=>call('list_tasks',{projectId:projectIds[0],fields:'compact'}));
  await bench('get_task',()=>call('get_task',{id:'task-0'}));
}finally{await client.close();}
