import {test} from 'node:test';import assert from 'node:assert/strict';import {createLessonHandler} from './lesson-http.mjs';
test('non-loopback hosting has no public paid route without explicit authentication',async()=>{
 const h=createLessonHandler({origin:'https://site.example',service:{lookup:()=>assert.fail('unauthenticated provider call')},seal:async()=>{}});
 const r=await h(new Request('https://service.example/api/lookup',{method:'POST',headers:{Origin:'https://site.example'},body:'{}'}));assert.equal(r.status,403);
});
test('authenticated HTTPS hosting supports only its exact browser origin and non-billable POST preflight',async()=>{
 let calls=0,auths=0;const origin='https://site.example',h=createLessonHandler({origin,authorize:async r=>{auths++;return r.headers.get('Authorization')==='Bearer TEST-ONLY';},service:{lookup:async()=>{calls++;return {status:'review_required'};}},seal:async()=>{}});
 const preflight=await h(new Request('https://service.example/api/lookup',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'Content-Type, Authorization'}}));
 assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);assert.match(preflight.headers.get('Access-Control-Allow-Headers'),/Authorization/);assert.deepEqual([calls,auths],[0,0]);
 const req=token=>new Request('https://service.example/api/lookup',{method:'POST',headers:{Origin:origin,...(token?{Authorization:token}:{})},body:JSON.stringify({word:'ice',wordId:'w',requestId:'r'})});
 assert.equal((await h(req())).status,403);const response=await h(req('Bearer TEST-ONLY'));assert.equal(response.status,200);assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);assert.equal(calls,1);
 const foreign=await h(new Request('https://service.example/api/lookup',{method:'OPTIONS',headers:{Origin:'https://other.example','Access-Control-Request-Method':'POST'}}));assert.equal(foreign.status,403);assert.equal(foreign.headers.get('Access-Control-Allow-Origin'),null);assert.equal(calls,1);
});
const origin='http://127.0.0.1:8804';
test('live HTTP entry rejects foreign origins and malformed requests before any preparation',async()=>{
 let calls=0;const h=createLessonHandler({origin,service:{lookup:async()=>{calls++;return {status:'review_required'};}},seal:async()=>{}});
 const req=(o,body)=>new Request(origin+'/api/lookup',{method:'POST',headers:{Origin:o,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await h(req('https://evil.invalid',{}))).status,403);
 assert.equal((await h(req(origin,{word:'ice',wordId:'id',requestId:'r'}))).status,200);
 assert.equal((await h(req(origin,{word:'ice<script>',wordId:'id',requestId:'r'}))).status,400);
 assert.equal(calls,1);
});
test('legacy word IDs containing ordinary quotes and angle brackets remain identity-bound JSON data',async()=>{
 const wordId='legacy " <id> & value';let selected;
 const h=createLessonHandler({origin,service:{lookup:async word=>{selected=word;return {status:'review_required'};}},seal:async()=>{}});
 const response=await h(new Request(origin+'/api/lookup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({word:'ice',wordId,requestId:'r'})}));
 assert.equal(response.status,200);assert.equal(selected,'ice');const value=await response.json();assert.equal(value.wordId,wordId);assert.equal(value.requestId,'r');
});
test('ready response is signed, identity-bound and hides raw model outputs; provider errors are sanitized',async()=>{
 let fail=false;const h=createLessonHandler({origin,service:{lookup:async()=>{if(fail)throw Error('secret-provider-response');return {status:'ready',content:{id:'TEST'},record:{private:'not sent'},rawOutput:'not sent'};}},seal:async r=>({...r.content,serviceProof:'TEST signature'})});
 const req=()=>new Request(origin+'/api/lookup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
 const data=await (await h(req())).json();assert.equal(data.status,'ready');assert.equal(data.wordId,'id');assert.equal(data.requestId,'r');assert.equal(data.content.serviceProof,'TEST signature');assert.equal(data.rawOutput,undefined);assert.equal(data.record,undefined);
 fail=true;const r=await h(req());assert.equal(r.status,503);assert(!(await r.text()).includes('secret-provider-response'));
});

