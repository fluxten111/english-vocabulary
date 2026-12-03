import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewGeneratedSample} from './qwen-review.mjs';
import {runSemanticReview,checkFocusedReview} from './semantic-review.mjs';
const config={apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'};
// Synthetic evidence, never a private provider response or user learning record.
const input={word:'support',candidate:{entryId:'TEST-support',senseId:'TEST-support#1',partOfSpeech:'verb',definition:'to help something succeed',examples:['They support an unpopular cause.']},generated:{lesson:{word:'support',partOfSpeech:'verb',definitionEn:'To help something succeed.',definitionZh:'支持',examples:[{en:'They support an unpopular cause.',zh:'他们支持一个不受欢迎的原因。'}],usage:[{en:'support a plan',zh:'支持计划'}],forms:[],confusion:[],explanationZh:'表示支持某个计划或主张。'}}};
const response=result=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}],usage:{prompt_tokens:100,completion_tokens:50}});
const checkFields=['definitionZh','examples[0].zh','usage[0].zh','explanationZh'];
const checks=()=>checkFields.map(field=>({field,backTranslationEn:'Literal English meaning of the Chinese text.',comparisonEn:'The complete meaning is consistent with the supplied evidence.',judgment:'equivalent'}));
const comparisonFixture=(result,mode)=>mode!=='translation'?result:{...result,checks:checks().map(c=>({...c,judgment:result.issues.some(i=>i.field===c.field)?result.verdict==='uncertain'?'uncertain':'mismatch':'equivalent'}))};
test('a bare translation approval cannot pass without a complete per-field comparison',()=>{
 const result=checkFocusedReview({verdict:'approved',issues:[]},{...input,auditMode:'translation'});
 assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
});
test('translation coverage is exact, nonempty, and consistent with verdict and quoted issues',()=>{
 const req={...input,auditMode:'translation'},good={verdict:'approved',issues:[],checks:checks()};
 assert.equal(checkFocusedReview(good,req).approved,true);
 for(const rows of [good.checks.slice(1),[...good.checks,good.checks[0]],good.checks.map((c,i)=>i?c:{...c,field:'missing.zh'}),good.checks.map((c,i)=>i?c:{...c,backTranslationEn:''}),good.checks.map((c,i)=>i?c:{...c,judgment:'mismatch'})]){
  const r=checkFocusedReview({...good,checks:rows},req);assert.equal(r.approved,false);assert.equal(r.revisionAllowed,false);
 }
 const badChecks=checks();badChecks[1]={...badChecks[1],judgment:'mismatch',backTranslationEn:'They support unpopular reasons.',comparisonEn:'The original English describes a social cause, not a reason for an event.'};
 const rejected={verdict:'rejected',checks:badChecks,issues:[{field:'examples[0].zh',quote:'不受欢迎的原因',reasonZh:'此处为事业或主张，不是事件原因。',suggestionZh:'按实际语境翻译。'}]};
 assert.equal(checkFocusedReview(rejected,req).revisionAllowed,true);
 const unsure=structuredClone(rejected);unsure.checks[0].judgment='uncertain';unsure.verdict='uncertain';unsure.issues.push({field:'definitionZh',quote:'支持',reasonZh:'测试：证据不足。',suggestionZh:'复核。'});
 assert.equal(checkFocusedReview(unsure,req).verdict,'uncertain');assert.equal(checkFocusedReview(unsure,req).revisionAllowed,false);
});
test('optional Chinese notes also require comparison evidence and oversized or non-English evidence fails closed',()=>{
 const req={...input,auditMode:'translation',generated:{lesson:{...input.generated.lesson,forms:[{form:'supported',noteZh:'过去式'}],confusion:[{word:'help',differenceZh:'帮助'}]}}};
 const good={verdict:'approved',issues:[],checks:[...checks(),...['forms[0].noteZh','confusion[0].differenceZh'].map(field=>({field,backTranslationEn:'A grammatical or usage statement.',comparisonEn:'The statement agrees with the actual form and context.',judgment:'equivalent'}))]};
 assert.equal(checkFocusedReview(good,req).approved,true);
 for(const bad of [{...good,checks:checks()},...['backTranslationEn','comparisonEn'].flatMap(key=>['仅中文','x'.repeat(1801)].map(value=>({...good,checks:good.checks.map((row,i)=>i?row:{...row,[key]:value})})))]){
  assert.equal(checkFocusedReview(bad,req).approved,false);assert.equal(checkFocusedReview(bad,req).revisionAllowed,false);
 }
});
test('structured translation accepts known usage within2400 tokens and stops on a truncated response without retry',async()=>{
 const request={...input,auditMode:'translation'};
 const result=await reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(comparisonFixture({verdict:'approved',issues:[]},'translation'))}}],usage:{prompt_tokens:100,completion_tokens:1500}})});
 assert.equal(result.approved,true);assert.equal(result.usage.outputTokens,1500);
 let calls=0,reserves=0;
 await assert.rejects(()=>reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{reserves++;},fetcher:async()=>{calls++;return Response.json({choices:[{finish_reason:'length',message:{content:'{"verdict":'}}],usage:{prompt_tokens:100,completion_tokens:2400}});}}),/INVALID_REVIEW/);
 assert.equal(calls,1);assert.equal(reserves,1);
});
test('limited thinking is explicit, translation-only, and bounded including reasoning usage',async()=>{
 for(const auditMode of ['meaning','translation']){
  const r=await reviewGeneratedSample({...input,auditMode},{config:{...config,reviewThinking:true},approved:true,reserve:async()=>{},fetcher:async(url,options)=>{
   const body=JSON.parse(options.body);assert.equal(body.enable_thinking,auditMode==='translation');
   if(auditMode==='translation'){assert.equal(body.thinking_budget,1024);assert.equal(body.max_completion_tokens,3424);assert.equal(body.max_tokens,undefined);}
   else{assert.equal(body.max_tokens,1200);assert.equal(body.thinking_budget,undefined);}
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(comparisonFixture({verdict:'approved',issues:[]},auditMode))}}],usage:{prompt_tokens:100,completion_tokens:auditMode==='translation'?3000:50}});
  }});assert.equal(r.approved,true);
 }
 await assert.rejects(()=>reviewGeneratedSample({...input,auditMode:'translation'},{config:{...config,reviewThinking:'true'},approved:true,reserve:()=>assert.fail('invalid mode must not reserve')}),/INVALID_REVIEW_MODE/);
 for(const tokens of [3434,3435]){
  const call=()=>reviewGeneratedSample({...input,auditMode:'translation'},{config:{...config,reviewThinking:true},approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(comparisonFixture({verdict:'approved',issues:[]},'translation'))}}],usage:{prompt_tokens:100,completion_tokens:tokens}})});
  if(tokens===3434)assert.equal((await call()).usage.outputTokens,tokens);else await assert.rejects(call,/USAGE_EXCEEDS_RESERVATION/);
 }
});
test('every focused review satisfies the provider JSON-object prompt contract',async()=>{
 for(const auditMode of ['meaning','meaning_recheck','translation']){
  const result=await reviewGeneratedSample({...input,auditMode},{config,approved:true,reserve:async()=>{},fetcher:async(url,options)=>{
   const body=JSON.parse(options.body);assert.equal(body.response_format.type,'json_object');
   assert.ok(body.messages.some(m=>/\bjson\b/i.test(m.content)),'JSON-object mode requires an explicit JSON instruction in messages');
   assert.equal(body.max_tokens,auditMode==='translation'?2400:1200);
   return response(comparisonFixture({verdict:'approved',issues:[]},auditMode));
  }});assert.equal(result.approved,true);
 }
});
function reviewer(outputs){const stages=[];let reserves=0;return {stages,get reserves(){return reserves;},call:async request=>reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{reserves++;},fetcher:async(url,r)=>{const data=JSON.parse(JSON.parse(r.body).messages[1].content);stages.push(data.auditMode);return response(comparisonFixture(outputs[stages.length-1],data.auditMode));}})};}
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
