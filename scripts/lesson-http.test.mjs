import {test} from 'node:test';import assert from 'node:assert/strict';import {createLessonHandler} from './lesson-http.mjs';
test('non-loopback hosting has no public paid route without explicit authentication',async()=>{
 const h=createLessonHandler({origin:'https://site.example',service:{lookup:()=>assert.fail('unauthenticated provider call')},seal:async()=>{}});
 const r=await h(new Request('https://service.example/api/lookup',{method:'POST',headers:{Origin:'https://site.example'},body:'{}'}));assert.equal(r.status,403);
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
test('ready response is signed, identity-bound and hides raw model outputs; provider errors are sanitized',async()=>{
 let fail=false;const h=createLessonHandler({origin,service:{lookup:async()=>{if(fail)throw Error('secret-provider-response');return {status:'ready',content:{id:'TEST'},record:{private:'not sent'},rawOutput:'not sent'};}},seal:async r=>({...r.content,serviceProof:'TEST signature'})});
 const req=()=>new Request(origin+'/api/lookup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
 const data=await (await h(req())).json();assert.equal(data.status,'ready');assert.equal(data.wordId,'id');assert.equal(data.requestId,'r');assert.equal(data.content.serviceProof,'TEST signature');assert.equal(data.rawOutput,undefined);assert.equal(data.record,undefined);
 fail=true;const r=await h(req());assert.equal(r.status,503);assert(!(await r.text()).includes('secret-provider-response'));
});

