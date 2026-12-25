/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import worker, { type Env } from '../src/worker';
const call=(path:string,method='GET',token='test-admin-token',body?:unknown)=>worker.fetch(new Request('https://example.test'+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),env as Env);
async function tokens(){const userId='onboarding-'+crypto.randomUUID();const make=async(kind:string)=>(await (await call('/admin/tokens','POST',undefined,{userId,kind,name:'onboarding test'})).json() as {token:string}).token;return {device:await make('device'),other:await make('device'),ai:await make('ai')};}
it('remembers the first-run guide per account, for every device of that account',async()=>{
 const {device,other,ai}=await tokens();
 expect(await (await call('/v1/onboarding','GET',device)).json()).toEqual({seen:false});
 expect((await call('/v1/onboarding','PUT',device,{seen:true})).status).toBe(200);
 expect(await (await call('/v1/onboarding','GET',other)).json()).toEqual({seen:true});
 expect((await call('/v1/onboarding','PUT',device,{seen:false})).status).toBe(200);
 expect(await (await call('/v1/onboarding','GET',other)).json()).toEqual({seen:false});
});
it('rejects AI tokens and bad bodies',async()=>{
 const {device,ai}=await tokens();
 expect((await call('/v1/onboarding','GET',ai)).status).toBe(403);
 for(const body of [{},{seen:'yes'},null,[]])expect((await call('/v1/onboarding','PUT',device,body)).status).toBe(400);
 expect((await call('/v1/onboarding','POST',device,{seen:true})).status).toBe(404);
});
