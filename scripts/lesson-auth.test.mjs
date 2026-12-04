import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pbkdf2Sync} from 'node:crypto';
import {createLessonAuthentication,derivePasswordHash} from './lesson-auth.mjs';
const password='TEST-ONLY-password',salt='00112233445566778899aabbccddeeff';
function storage(){const rows=new Map([['paid:sentinel',{known:23,unknown:45}]]);let queue=Promise.resolve();return {rows,fail:null,get:async k=>structuredClone(rows.get(k)),transaction(fn){const task=queue.then(async()=>{const next=structuredClone(rows),result=await fn({get:async k=>structuredClone(next.get(k)),put:async(k,v)=>{if(this.fail?.(k))throw Error('TEST_SAVE_FAILURE');next.set(k,structuredClone(v));}});rows.clear();for(const [k,v]of next)rows.set(k,v);return result;});queue=task.catch(()=>{});return task;}};}
const request=(value=password,token='',ip='192.0.2.1',remember=false)=>new Request('https://service.example/api/login',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'CF-Connecting-IP':ip},body:JSON.stringify({password:value,remember})});
async function setup(){const store=storage(),env={LESSON_PASSWORD_LOGIN_ENABLED:'true',LESSON_LOGIN_SALT:salt,LESSON_LOGIN_HASH:await derivePasswordHash(password,salt)};let time=1000000;return {store,env,get time(){return time;},advance:ms=>time+=ms,auth:()=>createLessonAuthentication(store,env,{now:()=>time})};}
test('password verifier agrees with platform PBKDF2 and rejects unsupported input',async()=>{
 assert.equal(await derivePasswordHash(password,salt),pbkdf2Sync(password,Buffer.from(salt,'hex'),100000,32,'sha256').toString('hex'));
 await assert.rejects(()=>derivePasswordHash('short',salt));await assert.rejects(()=>derivePasswordHash(password,'bad'));
});
test('session expires and logout revokes across restarts, with no financial row changes or plaintext credentials',async()=>{
 const t=await setup(),before=structuredClone(t.store.rows.get('paid:sentinel')),first=await t.auth().login(request());
 assert.equal(await t.auth().authorized(request('',first.token)),true);t.advance(12*3600000);assert.equal(await t.auth().authorized(request('',first.token)),false);
 const second=await t.auth().login(request(password,'','192.0.2.1',true));assert.equal(second.expiresAt-t.time,7*86400000);
 await t.auth().logout(request('',second.token));assert.equal(await t.auth().authorized(request('',second.token)),false);
 const serialized=JSON.stringify([...t.store.rows]);assert(!serialized.includes(password));assert(!serialized.includes(second.token));assert.deepEqual(t.store.rows.get('paid:sentinel'),before);
});
test('parallel wrong attempts respect the persistent per-IP limit; a later window can log in',async()=>{
 const t=await setup(),a=t.auth();const results=await Promise.allSettled(Array.from({length:12},()=>a.login(request('TEST-ONLY-wrong'))));
 assert.equal(results.filter(r=>r.reason?.code==='LOGIN_FAILED').length,5);assert.equal(results.filter(r=>r.reason?.code==='LOGIN_RATE_LIMIT').length,7);
 await assert.rejects(()=>t.auth().login(request()),e=>e.code==='LOGIN_RATE_LIMIT');t.advance(900000);assert.match((await t.auth().login(request())).token,/^[A-Za-z0-9_-]{43}$/);
});
test('distributed attempts are bounded by a global limit without unbounded IP rows',async()=>{
 const t=await setup();for(let i=0;i<30;i++)await assert.rejects(()=>t.auth().login(request('TEST-ONLY-wrong','','192.0.2.'+(i+1))),e=>e.code==='LOGIN_FAILED');
 await assert.rejects(()=>t.auth().login(request(password,'','192.0.2.99')),e=>e.code==='LOGIN_RATE_LIMIT');assert.equal(Object.keys((await t.store.get('auth:attempts')).byIp).length,30);
});
test('failed session persistence cannot return a token, and corrupt session state never authorizes',async()=>{
 const t=await setup();t.store.fail=key=>key==='auth:sessions';await assert.rejects(()=>t.auth().login(request()),/TEST_SAVE_FAILURE/);assert.equal(await t.store.get('auth:sessions'),undefined);
 t.store.fail=null;t.store.rows.set('auth:sessions',{bad:{expiresAt:Infinity}});await assert.rejects(()=>t.auth().authorized(request('','A'.repeat(43))),e=>e.code==='LOGIN_UNAVAILABLE');
 assert.deepEqual(t.store.rows.get('paid:sentinel'),{known:23,unknown:45});
});
test('logout of an unknown session is idempotent and cannot create or rewrite storage',async()=>{
 const t=await setup(),before=structuredClone(t.store.rows);assert.deepEqual(await t.auth().logout(request('','A'.repeat(43))),{loggedOut:true});assert.deepEqual(t.store.rows,before);
});
