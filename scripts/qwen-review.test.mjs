import {test} from 'node:test';import assert from 'node:assert/strict';import {reviewGeneratedSample} from './qwen-review.mjs';
const config={apiKey:'TEST-KEY',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'};
const input={word:'ice',candidate:{entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water'},generated:{lesson:{word:'ice',definitionZh:'冰'}}};
test('independent review reserves first and sends only dictionary evidence and draft in a separate conversation',async()=>{
 const order=[];const r=await reviewGeneratedSample(input,{config,approved:true,reserve:async()=>order.push('reserve'),fetcher:async(url,options)=>{
  order.push('fetch');const p=JSON.parse(options.body);assert.equal(p.messages.length,2);assert(p.messages[0].content.includes('independent'));assert.equal(p.max_tokens,1200);
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({verdict:'approved',issues:[]})}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 assert.deepEqual(order,['reserve','fetch']);assert.equal(r.approved,true);assert.equal(r.method,'ai');assert(r.evidence);assert.equal(r.usage.costCny,0.00006);
});
test('unapproved models/endpoints never fetch; rejection and uncertainty never approve',async()=>{
 let calls=0;await assert.rejects(()=>reviewGeneratedSample(input,{config:{...config,model:'expensive'},approved:true,reserve:async()=>{},fetcher:async()=>{calls++;}}));assert.equal(calls,0);
 for(const verdict of ['rejected','uncertain']){const r=await reviewGeneratedSample(input,{config,approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({verdict,issues:[{field:'definitionZh',reasonZh:'词义不一致',suggestionZh:'按词典修改'}]})}}],usage:{prompt_tokens:100,completion_tokens:50}})});assert.equal(r.approved,false);}
});
test('approval with unresolved issues or malformed verdict is not accepted',async()=>{
 await assert.rejects(()=>reviewGeneratedSample(input,{config,approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({verdict:'approved',issues:[{field:'word',reasonZh:'错误',suggestionZh:'修改'}]})}}]})}),/INVALID_REVIEW/);
});
test('review cancellation during reservation prevents a network request',async()=>{
 const c=new AbortController();await assert.rejects(()=>reviewGeneratedSample(input,{config,approved:true,signal:c.signal,reserve:async()=>c.abort(),fetcher:()=>assert.fail('must not fetch')}),/CANCELLED/);
});

