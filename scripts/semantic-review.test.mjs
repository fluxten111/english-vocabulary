import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewGeneratedSample} from './qwen-review.mjs';
import {runSemanticReview,checkFocusedReview,reviewFields} from './semantic-review.mjs';
const config={apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'};
// Synthetic evidence, never a private provider response or user learning record.
const input={word:'support',candidate:{entryId:'TEST-support',senseId:'TEST-support#1',partOfSpeech:'verb',definition:'to help something succeed',examples:['They support an unpopular cause.']},generated:{lesson:{word:'support',partOfSpeech:'verb',definitionEn:'To help something succeed.',definitionZh:'支持',examples:[{en:'They support an unpopular cause.',zh:'他们支持一个不受欢迎的原因。'}],usage:[{en:'support a plan',zh:'支持计划'}],forms:[],confusion:[],explanationZh:'表示支持某个计划或主张。'}}};
test('new teaching usage requires concrete English rather than unchecked grammar placeholders',async()=>{
 for(const en of ['[Subject] + [Verb] ... support ...','[noun] + support','[object] with support']){
  const draft=structuredClone(input);draft.generated.lesson.usage[0].en=en;const before=structuredClone(draft);
  const result=await runSemanticReview(draft,()=>assert.fail('a placeholder must be corrected before paid approval'),{singlePlusReview:true});
  assert.equal(result.approved,false);assert.equal(result.method,'rules');assert.equal(result.revisionAllowed,true);
  assert.equal(result.issues[0].field,'usage[0].en');assert(result.evidence);assert.deepEqual(draft,before,'original draft is retained');
 }
});
const response=result=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}],usage:{prompt_tokens:100,completion_tokens:50}});
const checkFields=['definitionZh','examples[0].zh','usage[0].zh','explanationZh'];
const backTranslations=()=>checkFields.map(field=>({field,backTranslationEn:'Literal English meaning of the Chinese text.',literalMeaningEn:'Faithful literal meaning without source context.'}));
const requestFor=auditMode=>({...input,auditMode,...(auditMode==='translation'?{backTranslations:backTranslations()}:{})});
const checks=()=>checkFields.map(field=>({field,backTranslationEn:'Literal English meaning of the Chinese text.',comparisonEn:'The complete meaning is consistent with the supplied evidence.',judgment:'equivalent'}));
const detailChecks=(issues=[],verdict='approved')=>['definitionZh','explanationZh'].map(field=>({field,backTranslationEn:'Literal synthetic meaning of '+field,comparisonEn:'Synthetic comparison against the complete source.',judgment:issues.some(i=>i.field===field)?verdict==='uncertain'?'uncertain':'mismatch':'equivalent'}));
test('comprehensive approval requires explicit definition and explanation comparisons, not just field ticks',()=>{
 const request={...input,auditMode:'comprehensive'},checkedFields=Object.keys({word:0,partOfSpeech:0,definitionEn:0,definitionZh:0,explanationZh:0,'examples[0].en':0,'examples[0].zh':0,'usage[0].en':0,'usage[0].zh':0});
 const result=checkFocusedReview({verdict:'approved',issues:[],checkedFields},request);
 assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
});
test('comprehensive detail evidence must be complete, bounded and consistent with issues and verdict',()=>{
 const request={...input,auditMode:'comprehensive'},base={verdict:'approved',issues:[],checkedFields:Object.keys(reviewFields(input.generated.lesson)),checks:detailChecks()};
 assert.equal(checkFocusedReview(base,request).approved,true);
 for(const rows of [[],base.checks.slice(1),[base.checks[0],base.checks[0]],base.checks.map((r,i)=>i?r:{...r,field:'unknown'}),...['backTranslationEn','comparisonEn'].flatMap(key=>['仅中文','x'.repeat(901)].map(value=>base.checks.map((r,i)=>i?r:{...r,[key]:value}))),base.checks.map((r,i)=>i?r:{...r,judgment:'mismatch'}),base.checks.map((r,i)=>i?r:{...r,judgment:'uncertain'})]){
  const result=checkFocusedReview({...base,checks:rows},request);assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
 }
 const issue={field:'explanationZh',quote:input.generated.lesson.explanationZh,reasonZh:'合成角色不一致。',suggestionZh:'按原文核对角色。'},rejection={...base,verdict:'rejected',issues:[issue],checks:detailChecks([issue],'rejected')};
 assert.equal(checkFocusedReview(rejection,request).revisionAllowed,true);
 assert.equal(checkFocusedReview({...rejection,checks:base.checks},request).revisionAllowed,false);
 const uncertain={...rejection,verdict:'uncertain',checks:detailChecks([issue],'uncertain')};assert.equal(checkFocusedReview(uncertain,request).revisionAllowed,false);
 assert.equal(checkFocusedReview({...uncertain,verdict:'rejected'},request).revisionAllowed,false);
});
test('Chinese evidence with embedded target words or field names cannot masquerade as English detail comparisons',()=>{
 const request={...input,auditMode:'comprehensive'},base={verdict:'approved',issues:[],checkedFields:Object.keys(reviewFields(input.generated.lesson)),checks:detailChecks()};
 for(const key of ['backTranslationEn','comparisonEn'])for(const text of ['meadow：天然形成的草地','graze 表示放牧。','已核对 definitionZh，与原文一致。']){
  const result=checkFocusedReview({...base,checks:base.checks.map(row=>({...row,[key]:text}))},request);assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
 }
 assert.equal(checkFocusedReview(base,request).approved,true);
});
const comparisonFixture=(result,mode)=>mode==='blind_translation'?{translations:backTranslations()}:mode!=='translation'?result:{...result,checks:checks().map(c=>({...c,judgment:result.issues.some(i=>i.field===c.field)?result.verdict==='uncertain'?'uncertain':'mismatch':'equivalent'}))};
test('blind Chinese translation sends no English source or dictionary and is bound to every Chinese field',async()=>{
 const result=await reviewGeneratedSample({...input,auditMode:'blind_translation'},{config,approved:true,reserve:async()=>{},fetcher:async(url,options)=>{
  const body=JSON.parse(options.body),data=JSON.parse(body.messages[1].content);assert.deepEqual(Object.keys(data).sort(),['auditMode','fields']);
  assert.equal(data.fields['examples[0].zh'],'他们支持一个不受欢迎的原因。');assert.equal(data.word,undefined);assert.equal(data.dictionary,undefined);assert.equal(data.draft,undefined);assert(!JSON.stringify(data).includes('They support an unpopular cause.'));
  return response({translations:checkFields.map(field=>({field,backTranslationEn:'They support an unpopular reason.',literalMeaningEn:'A reason for an event, without adding missing context.'}))});
 }});assert.equal(result.valid,true);assert.equal(result.approved,undefined);assert.equal(result.translations.length,checkFields.length);
});
test('a bare translation approval cannot pass without a complete per-field comparison',()=>{
 const result=checkFocusedReview({verdict:'approved',issues:[]},{...input,auditMode:'translation'});
 assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
});
test('translation comparison cannot replace blind evidence, and malformed blind coverage cannot reach comparison',async()=>{
 const result=checkFocusedReview({verdict:'approved',issues:[],checks:checks()},{...requestFor('translation'),backTranslations:backTranslations().map(x=>({...x,backTranslationEn:'A different literal meaning.'}))});
 assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
 let calls=0;await assert.rejects(()=>reviewGeneratedSample({...input,auditMode:'translation'},{config,approved:true,reserve:()=>assert.fail('missing blind evidence must not reserve'),fetcher:()=>{calls++;}}),/INVALID_REVIEW_INPUT/);assert.equal(calls,0);
 const stages=[];const r=await runSemanticReview(input,async request=>{stages.push(request.auditMode);return reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{},fetcher:async()=>response(request.auditMode==='meaning'?{verdict:'approved',issues:[]}:{translations:backTranslations().slice(1)})});});
 assert.deepEqual(stages,['meaning','blind_translation']);assert.equal(r.approved,false);assert.equal(r.revisionAllowed,false);
});
test('a contradictory translation protocol gets one clarification that can reject but never reroll approval',async()=>{
 for(const verdict of ['rejected','approved']){
  const stages=[];const result=await runSemanticReview(input,request=>reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{},fetcher:async()=>{
   stages.push(request.auditMode);if(request.auditMode==='blind_translation')return response({translations:backTranslations()});
   if(request.auditMode==='meaning')return response({verdict:'approved',issues:[]});
   if(request.auditMode==='translation'){const rows=checks();rows[1].judgment='mismatch';return response({verdict:'approved',issues:[],checks:rows});}
   assert.equal(request.priorIssues[0].field,'examples[0].zh');return response(comparisonFixture({verdict,issues:verdict==='rejected'?[{field:'examples[0].zh',quote:'不受欢迎的原因',reasonZh:'这里的英文表示主张，中文表示事件原因。',suggestionZh:'保留英文，修正这一处译文。'}]:[]},'translation'));
  }}));
  assert.deepEqual(stages,['meaning','blind_translation','translation','translation_recheck']);assert.equal(result.approved,false);assert.equal(result.revisionAllowed,verdict==='rejected');assert.equal(result.verdict,verdict==='rejected'?'rejected':'uncertain');
 }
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
 const request=requestFor('translation');
 const result=await reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(comparisonFixture({verdict:'approved',issues:[]},'translation'))}}],usage:{prompt_tokens:100,completion_tokens:1500}})});
 assert.equal(result.approved,true);assert.equal(result.usage.outputTokens,1500);
 let calls=0,reserves=0;
 await assert.rejects(()=>reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{reserves++;},fetcher:async()=>{calls++;return Response.json({choices:[{finish_reason:'length',message:{content:'{"verdict":'}}],usage:{prompt_tokens:100,completion_tokens:2400}});}}),/INVALID_REVIEW/);
 assert.equal(calls,1);assert.equal(reserves,1);
});
test('limited thinking is explicit, translation-only, and bounded including reasoning usage',async()=>{
 for(const auditMode of ['meaning','blind_translation','translation']){
  const r=await reviewGeneratedSample(requestFor(auditMode),{config:{...config,reviewThinking:true},approved:true,reserve:async()=>{},fetcher:async(url,options)=>{
   const body=JSON.parse(options.body);assert.equal(body.enable_thinking,auditMode==='translation');
   if(auditMode==='translation'){assert.equal(body.thinking_budget,1024);assert.equal(body.max_completion_tokens,3424);assert.equal(body.max_tokens,undefined);}
   else{assert.equal(body.max_tokens,auditMode==='blind_translation'?2400:1200);assert.equal(body.thinking_budget,undefined);}
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(comparisonFixture({verdict:'approved',issues:[]},auditMode))}}],usage:{prompt_tokens:100,completion_tokens:auditMode==='translation'?3000:50}});
  }});assert.equal(auditMode==='blind_translation'?r.valid:r.approved,true);
 }
 await assert.rejects(()=>reviewGeneratedSample(requestFor('translation'),{config:{...config,reviewThinking:'true'},approved:true,reserve:()=>assert.fail('invalid mode must not reserve')}),/INVALID_REVIEW_MODE/);
 for(const tokens of [3434,3435]){
  const call=()=>reviewGeneratedSample(requestFor('translation'),{config:{...config,reviewThinking:true},approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(comparisonFixture({verdict:'approved',issues:[]},'translation'))}}],usage:{prompt_tokens:100,completion_tokens:tokens}})});
  if(tokens===3434)assert.equal((await call()).usage.outputTokens,tokens);else await assert.rejects(call,/USAGE_EXCEEDS_RESERVATION/);
 }
});
test('every focused review satisfies the provider JSON-object prompt contract',async()=>{
 for(const auditMode of ['meaning','meaning_recheck','blind_translation','translation']){
  const result=await reviewGeneratedSample(requestFor(auditMode),{config,approved:true,reserve:async()=>{},fetcher:async(url,options)=>{
   const body=JSON.parse(options.body);assert.equal(body.response_format.type,'json_object');
   assert.ok(body.messages.some(m=>/\bjson\b/i.test(m.content)),'JSON-object mode requires an explicit JSON instruction in messages');
   assert.equal(body.max_tokens,['translation','blind_translation'].includes(auditMode)?2400:1200);
   return response(comparisonFixture({verdict:'approved',issues:[]},auditMode));
  }});assert.equal(auditMode==='blind_translation'?result.valid:result.approved,true);
 }
});
function reviewer(outputs){const stages=[];let reserves=0,index=0;return {stages,get reserves(){return reserves;},call:async request=>reviewGeneratedSample(request,{config,approved:true,reserve:async()=>{reserves++;},fetcher:async(url,r)=>{const data=JSON.parse(JSON.parse(r.body).messages[1].content);stages.push(data.auditMode);if(data.auditMode==='blind_translation')return response({translations:backTranslations()});return response(comparisonFixture(outputs[index++],data.auditMode));}})};}
test('meaning approval alone cannot admit a lesson when the independent translation check finds an error',async()=>{
 const r=reviewer([{verdict:'approved',issues:[]},{verdict:'rejected',issues:[{field:'examples[0].zh',quote:'不受欢迎的原因',reasonZh:'此处cause是主张或事业，不是缘由。',suggestionZh:'按完整英语句义修正译文。'}]}]);
 const result=await runSemanticReview(input,r.call);assert.deepEqual(r.stages,['meaning','blind_translation','translation']);assert.equal(result.approved,false);assert.equal(result.revisionAllowed,true);assert.equal(result.issues[0].field,'examples[0].zh');assert.equal(r.reserves,3);
});
test('a rejection of an exact dictionary example triggers one separate evidence recheck, never a forced approval',async()=>{
 const bad={verdict:'rejected',issues:[{field:'examples[0].en',quote:'They support an unpopular cause.',reasonZh:'测试：声称原例不属于本义。',suggestionZh:'测试：替换原例。'}]};
 const r=reviewer([bad,{verdict:'approved',issues:[]},{verdict:'approved',issues:[]}]);
 const result=await runSemanticReview(input,r.call);assert.deepEqual(r.stages,['meaning','meaning_recheck','blind_translation','translation']);assert.equal(result.approved,true);assert.equal(result.auditTrail.length,4);assert.equal(input.generated.lesson.examples[0].en,'They support an unpopular cause.');
 const repeated=reviewer([bad,bad]);const blocked=await runSemanticReview(input,repeated.call);assert.equal(blocked.approved,false);assert.equal(blocked.revisionAllowed,false);assert.equal(repeated.reserves,2);
});
test('missing field or invented quotation is uncertain, preserves known usage, and cannot authorize rewriting',async()=>{
 for(const issue of [{field:'examples[99].zh',quote:'原因'},{field:'examples[0].zh',quote:'不存在的引文'}]){
  const r=await reviewGeneratedSample(requestFor('translation'),{config,approved:true,reserve:async()=>{},fetcher:async()=>response({verdict:'rejected',issues:[{...issue,reasonZh:'测试意见',suggestionZh:'测试建议'}]})});
  assert.equal(r.approved,false);assert.equal(r.verdict,'uncertain');assert.equal(r.revisionAllowed,false);assert.equal(r.usage.costCny,0.00006);
 }
});
test('both independent passes are bound to the same lesson and mode; a wrong-mode result cannot be reused',async()=>{
 const r=reviewer([{verdict:'approved',issues:[]}]);const first=await r.call({...input,auditMode:'meaning'});
 const result=await runSemanticReview(input,async()=>first);assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
 const changed={...input,generated:{lesson:{...input.generated.lesson,definitionZh:'另一个词义'}}};assert.equal((await runSemanticReview(changed,async()=>first)).approved,false);
});
test('single Plus review covers all fields in one bounded request and retains substantive quoted errors',async()=>{
 const checkedFields=['word','partOfSpeech','definitionEn','definitionZh','explanationZh','examples[0].en','examples[0].zh','usage[0].en','usage[0].zh'];
 for(const verdict of ['approved','rejected']){
  let calls=0;
  const result=await runSemanticReview(input,request=>reviewGeneratedSample(request,{config:{...config,plusReviewApproved:true,singlePlusReview:true},approved:true,reserve:async amount=>assert.equal(amount,.1),fetcher:async(url,options)=>{
   calls++;const body=JSON.parse(options.body),data=JSON.parse(body.messages[1].content);
   assert.equal(body.model,'qwen3.7-plus-2026-05-26');assert.equal(body.max_tokens,2000);assert.equal(body.enable_thinking,false);
   assert.equal(data.auditMode,'comprehensive');assert.deepEqual(data.fieldPaths,checkedFields);assert.equal(data.backTranslations,undefined);
   assert.deepEqual(data.detailFields,['definitionZh','explanationZh']);
   return response({verdict,checkedFields,checks:detailChecks(),issues:verdict==='approved'?[]:[{field:'examples[0].zh',quote:'不受欢迎的原因',reasonZh:'英文表示主张，译文变成事件原因。',suggestionZh:'按语境改为主张。'}]});
  }}),{singlePlusReview:true});
  assert.equal(calls,1);assert.equal(result.approved,verdict==='approved');assert.equal(result.revisionAllowed,verdict==='rejected');assert.equal(result.auditTrail.length,1);assert.equal(result.auditTrail[0].auditMode,'comprehensive');
  if(verdict==='rejected')assert.equal(result.issues[0].field,'examples[0].zh');
 }
});
test('single review cannot pass or rewrite with missing coverage, invented quotes, contradictory verdict or stale input',async()=>{
 const checkedFields=['word','partOfSpeech','definitionEn','definitionZh','explanationZh','examples[0].en','examples[0].zh','usage[0].en','usage[0].zh'];
 for(const raw of [
  {verdict:'approved',issues:[]},
  {verdict:'approved',issues:[],checkedFields:checkedFields.slice(1)},
  {verdict:'approved',issues:[],checkedFields:[...checkedFields,checkedFields[0]]},
  {verdict:'approved',checkedFields,issues:[{field:'definitionZh',quote:'支持',reasonZh:'测试',suggestionZh:'测试'}]},
  {verdict:'rejected',checkedFields,issues:[{field:'examples[0].zh',quote:'不存在的文字',reasonZh:'测试',suggestionZh:'测试'}]}
 ]){
  const result=await runSemanticReview(input,request=>reviewGeneratedSample(request,{config:{...config,plusReviewApproved:true,singlePlusReview:true},approved:true,reserve:async()=>{},fetcher:async()=>response({...raw,checks:detailChecks(raw.issues,raw.verdict)})}),{singlePlusReview:true});
  assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);assert.equal(result.verdict,'uncertain');assert.equal(result.auditTrail.length,1);
 }
 const approved=await reviewGeneratedSample({...input,auditMode:'comprehensive'},{config:{...config,plusReviewApproved:true,singlePlusReview:true},approved:true,reserve:async()=>{},fetcher:async()=>response({verdict:'approved',checkedFields,checks:detailChecks(),issues:[]})});
 const changed={...input,generated:{lesson:{...input.generated.lesson,definitionZh:'不同的词义'}}};
 assert.equal((await runSemanticReview(changed,async()=>approved,{singlePlusReview:true})).approved,false);
 const newEvidence={...input,candidate:{...input.candidate,contrastSenses:[{senseId:'support#2',definition:'to hold something up',examples:[]}]}};
 assert.equal((await runSemanticReview(newEvidence,async()=>approved,{singlePlusReview:true})).approved,false);
});
test('single-review issue limits prevent an oversized provider decision from authorizing an invalid paid revision',()=>{
 const checkedFields=['word','partOfSpeech','definitionEn','definitionZh','explanationZh','examples[0].en','examples[0].zh','usage[0].en','usage[0].zh'];
 const issue={field:'definitionZh',quote:'支持',reasonZh:'有实质错误',suggestionZh:'按原文修改'};
 for(const key of ['reasonZh','suggestionZh'])for(const length of [101,1001]){
  const result=checkFocusedReview({verdict:'rejected',checkedFields,checks:detailChecks([issue],'rejected'),issues:[{...issue,[key]:'x'.repeat(length)}]},{...input,auditMode:'comprehensive'});
  assert.equal(result.revisionAllowed,false);assert.equal(result.verdict,'uncertain');
 }
 assert.equal(checkFocusedReview({verdict:'rejected',checkedFields,checks:detailChecks([issue],'rejected'),issues:[{...issue,reasonZh:'x'.repeat(100)}]},{...input,auditMode:'comprehensive'}).revisionAllowed,true);
 const quote='x'.repeat(101),longInput={...input,auditMode:'comprehensive',generated:{lesson:{...input.generated.lesson,definitionZh:quote}}};
 assert.equal(checkFocusedReview({verdict:'rejected',checkedFields,checks:detailChecks([issue],'rejected'),issues:[{...issue,quote}]},longInput).revisionAllowed,false);
});
test('explicit short thinking for a comprehensive Plus review accounts for reasoning inside the completion cap',async()=>{
 const checkedFields=['word','partOfSpeech','definitionEn','definitionZh','explanationZh','examples[0].en','examples[0].zh','usage[0].en','usage[0].zh'];
 const result=await reviewGeneratedSample({...input,auditMode:'comprehensive'},{config:{...config,plusReviewApproved:true,singlePlusReview:true,reviewThinking:true},approved:true,reserve:async amount=>assert.equal(amount,.1),fetcher:async(url,options)=>{
  const body=JSON.parse(options.body);assert.equal(body.enable_thinking,true);assert.equal(body.thinking_budget,1024);assert.equal(body.max_completion_tokens,3024);assert.equal(body.max_tokens,undefined);
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({verdict:'approved',issues:[],checkedFields,checks:detailChecks()})}}],usage:{prompt_tokens:100,completion_tokens:1400}});
 }});
 assert.equal(result.approved,true);assert.equal(result.requestedThinking,true);assert.equal(result.requestedThinkingBudget,1024);assert.equal(result.usage.costCny,.0114);
});
