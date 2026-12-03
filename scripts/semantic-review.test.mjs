import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewGeneratedSample} from './qwen-review.mjs';
import {runSemanticReview} from './semantic-review.mjs';
const config={apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'};
// Synthetic evidence, never a private provider response or user learning record.
const input={word:'support',candidate:{entryId:'TEST-support',senseId:'TEST-support#1',partOfSpeech:'verb',definition:'to help something succeed',examples:['They support an unpopular cause.']},generated:{lesson:{word:'support',partOfSpeech:'verb',definitionEn:'To help something succeed.',definitionZh:'支持',examples:[{en:'They support an unpopular cause.',zh:'他们支持一个不受欢迎的原因。'}],usage:[{en:'support a plan',zh:'支持计划'}],forms:[],confusion:[],explanationZh:'表示支持某个计划或主张。'}}};
const response=result=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}],usage:{prompt_tokens:100,completion_tokens:50}});
test('every focused review satisfies the provider JSON-object prompt contract',async()=>{
 for(const auditMode of ['meaning','meaning_recheck','translation']){
  const result=await reviewGeneratedSample({...input,auditMode},{config,approved:true,reserve:async()=>{},fetcher:async(url,options)=>{
   const body=JSON.parse(options.body);assert.equal(body.response_format.type,'json_object');
   assert.ok(body.messages.some(m=>/\bjson\b/i.test(m.content)),'JSON-object mode requires an explicit JSON instruction in messages');
   return response({verdict:'approved',issues:[]});
  }});assert.equal(result.approved,true);
 }
});
function reviewer(outputs){const stages=[];let reserves=0;return {stages,get reserves(){return reserves;},call:async request=>reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{reserves++;},fetcher:async(url,r)=>{const data=JSON.parse(JSON.parse(r.body).messages[1].content);stages.push(data.auditMode);return response(outputs[stages.length-1]);}})};}
test('meaning approval alone cannot admit a lesson when the independent translation check finds an error',async()=>{
 const r=reviewer([{verdict:'approved',issues:[]},{verdict:'rejected',issues:[{field:'examples[0].zh',quote:'不受欢迎的原因',reasonZh:'此处cause是主张或事业，不是缘由。',suggestionZh:'按完整英语句义修正译文。'}]}]);
 const result=await runSemanticReview(input,r.call);assert.deepEqual(r.stages,['meaning','translation']);assert.equal(result.approved,false);assert.equal(result.revisionAllowed,true);assert.equal(result.issues[0].field,'examples[0].zh');assert.equal(r.reserves,2);
});
test('a rejection of an exact dictionary example triggers one separate evidence recheck, never a forced approval',async()=>{
 const bad={verdict:'rejected',issues:[{field:'examples[0].en',quote:'They support an unpopular cause.',reasonZh:'测试：声称原例不属于本义。',suggestionZh:'测试：替换原例。'}]};
 const r=reviewer([bad,{verdict:'approved',issues:[]},{verdict:'approved',issues:[]}]);
 const result=await runSemanticReview(input,r.call);assert.deepEqual(r.stages,['meaning','meaning_recheck','translation']);assert.equal(result.approved,true);assert.equal(result.auditTrail.length,3);assert.equal(input.generated.lesson.examples[0].en,'They support an unpopular cause.');
 const repeated=reviewer([bad,bad]);const blocked=await runSemanticReview(input,repeated.call);assert.equal(blocked.approved,false);assert.equal(blocked.revisionAllowed,false);assert.equal(repeated.reserves,2);
});
test('missing field or invented quotation is uncertain, preserves known usage, and cannot authorize rewriting',async()=>{
 for(const issue of [{field:'examples[99].zh',quote:'原因'},{field:'examples[0].zh',quote:'不存在的引文'}]){
  const r=await reviewGeneratedSample({...input,auditMode:'translation'},{config,approved:true,reserve:async()=>{},fetcher:async()=>response({verdict:'rejected',issues:[{...issue,reasonZh:'测试意见',suggestionZh:'测试建议'}]})});
  assert.equal(r.approved,false);assert.equal(r.verdict,'uncertain');assert.equal(r.revisionAllowed,false);assert.equal(r.usage.costCny,0.00006);
 }
});
test('both independent passes are bound to the same lesson and mode; a wrong-mode result cannot be reused',async()=>{
 const r=reviewer([{verdict:'approved',issues:[]}]);const first=await r.call({...input,auditMode:'meaning'});
 const result=await runSemanticReview(input,async()=>first);assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
 const changed={...input,generated:{lesson:{...input.generated.lesson,definitionZh:'另一个词义'}}};assert.equal((await runSemanticReview(changed,async()=>first)).approved,false);
});
