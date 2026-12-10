import {test} from 'node:test';import assert from 'node:assert/strict';
import {reviewDualSample} from './dual-review-provider.mjs';
import {dualRequestDigest,modelForRole} from './dual-review.mjs';
const config={qwen:{apiKey:'TEST-QWEN',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',plusReviewApproved:true},glm:{apiKey:'TEST-GLM'}};
const data={word:'ice',draft:{definitionZh:'冰'},fieldPaths:['definitionZh']};
test('production dual provider binds roles, exact prompts, independent keys and known usage before admission',async()=>{
 for(const role of ['primary','secondary']){
  const order=[];const r=await reviewDualSample(role,data,{config,reserve:async n=>order.push(n),fetcher:async(url,req)=>{order.push('fetch');const body=JSON.parse(req.body);assert.equal(body.model,modelForRole(role));assert.equal(req.redirect,'error');assert.deepEqual(JSON.parse(body.messages[1].content),data);assert.equal(req.headers.Authorization,'Bearer '+(role==='primary'?'TEST-QWEN':'TEST-GLM'));assert.equal(new URL(url).host,role==='primary'?'test.cn-beijing.maas.aliyuncs.com':'open.bigmodel.cn');return Response.json({id:'test-id',model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({verdict:'approved',issues:[],fieldChecks:[]})}}],usage:{prompt_tokens:100,completion_tokens:50}});}});
  assert.deepEqual(order,[role==='primary'?.1:.04,'fetch']);assert.equal(r.inputDigest,await dualRequestDigest(role,data));assert.equal(r.model,modelForRole(role));assert.equal(r.usage.costCny,role==='primary'?.0006:.00022);
 }
});
test('provider never reserves without valid role, approved credentials and fixed destinations; cancellation stops before I/O',async()=>{
 const never={reserve:()=>assert.fail('must not reserve'),fetcher:()=>assert.fail('must not fetch')};
 for(const [role,c]of [['other',config],['primary',{...config,qwen:{...config.qwen,plusReviewApproved:false}}],['primary',{...config,qwen:{...config.qwen,baseUrl:'https://untrusted.invalid'}}],['secondary',{...config,glm:{apiKey:''}}]])await assert.rejects(reviewDualSample(role,data,{config:c,...never}));
 const controller=new AbortController();controller.abort();await assert.rejects(reviewDualSample('primary',data,{config,signal:controller.signal,...never}),/CANCELLED/);
});
test('incomplete output and unknown or excessive usage never become completed review receipts',async()=>{
 for(const change of [{choices:[{finish_reason:'length',message:{content:'{}'}}]},{usage:null},{usage:{prompt_tokens:100000,completion_tokens:1}},{model:'other'}]){
  await assert.rejects(reviewDualSample('primary',data,{config,reserve:async()=>{},fetcher:async()=>Response.json({id:'test-id',model:modelForRole('primary'),choices:[{finish_reason:'stop',message:{content:'{}'}}],usage:{prompt_tokens:100,completion_tokens:50},...change})}));
 }
});
