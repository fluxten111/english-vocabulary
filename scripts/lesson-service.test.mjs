import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createLessonService} from './lesson-service.mjs';import {createLessonStore} from './lesson-store.mjs';import {contentDigest} from '../content.mjs';
import {compileReviewedMaterial} from './lesson-material.mjs';
const candidate={entryId:'ice',senseId:'ice#1',headword:'ice',partOfSpeech:'noun',definition:'water frozen solid',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
const generated={status:'review_required',usage:{costCny:0.001},lesson:{word:'ice',partOfSpeech:'noun',definitionEn:'Water frozen solid.',definitionZh:'冰',cueEn:'Water frozen solid.',targetSense:'冰',examples:[{en:'The ice melted.',zh:'冰融化了。'},{en:'Put ice in the glass.',zh:'杯里放冰。'},{en:'There is ice outside.',zh:'外面有冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'}],forms:[],confusion:[],explanationZh:'表示物质时通常不可数。'}};
async function fixture(fn){const dir=await mkdtemp(join(tmpdir(),'lesson-service-'));try{await fn(createLessonStore(join(dir,'cache.json')));}finally{await rm(dir,{recursive:true,force:true});}}
test('revision reviews receive retained prior concerns and restart does not repeat a completed paid stage',()=>fixture(async store=>{
 const concern={field:'explanationZh',quote:'仅天然形成',reasonZh:'形成方式不是所选词义的必要条件。',suggestionZh:'去掉必要来源限制，保留所选词义。'};
 const bad={...generated,lesson:{...generated.lesson,explanationZh:'冰仅天然形成。'}};let calls=0,revisions=0;
 const options={store,policyVersion:'retained-concerns',generationVersion:'flash-test',reviewVersion:'dual-test',inspect:async()=>({candidates:[candidate]}),generate:async()=>bad,
  revise:async()=>{revisions++;return generated;},review:async request=>{calls++;if(calls===1)return {approved:false,verdict:'rejected',revisionAllowed:true,issues:[concern]};assert.deepEqual(request.priorIssues,[concern]);return {approved:true,method:'ai',reviewedBy:'TEST dual',reviewedAt:'2026-12-09T00:00:00Z',evidence:'TEST dual evidence',issues:[]};}};
 assert.equal((await createLessonService(options).lookup('ice')).status,'ready');assert.equal((await createLessonService(options).lookup('ice')).status,'ready');assert.equal(calls,2);assert.equal(revisions,1);
}));
test('four failed review rounds retain every draft and decision and report investigation without paying again on restart',()=>fixture(async store=>{
 let generations=0,revisions=0,reviews=0;
 const options={store,policyVersion:'round-limit',generationVersion:'flash-test',reviewVersion:'plus-test',
  inspect:async()=>({candidates:[candidate]}),
  generate:async()=>{generations++;return {...generated,model:'TEST-Flash'};},
  revise:async()=>{revisions++;return {...generated,model:'TEST-Flash',lesson:{...generated.lesson,explanationZh:'第'+revisions+'次修订，仍需核对。'}};},
  review:async()=>{reviews++;return {approved:false,method:'ai',verdict:'rejected',revisionAllowed:true,issues:[{field:'explanationZh',reasonZh:'合成审核拒绝',suggestionZh:'修正这段讲解'}]};}};
 for(let i=0;i<2;i++){
  const result=await createLessonService(options).lookup('ice');
  assert.equal(result.status,'review_required');assert.equal(result.failure.code,'REVIEW_ROUND_LIMIT');assert.equal(result.failure.rounds,4);assert.equal(result.failure.needsAttention,true);assert.equal(result.content,undefined);
 }
 assert.deepEqual([generations,revisions,reviews],[1,3,4]);
 const rows=Object.values((await store.exportBackup()).entries).map(row=>row.value);
 const rounds=rows.filter(row=>row.kind==='lesson-workflow-round');
 assert.deepEqual(rounds.map(row=>row.round),[1,2,3,4]);assert(rounds.every(row=>row.material.lesson&&row.decision.issues.length));
 assert.equal(rows.filter(row=>row.kind==='lesson-workflow-stop').length,1);
}));
test('unchanged Flash revision stops early and reuses stored drafts on restart',()=>fixture(async store=>{
 let writes=0,checks=0;
 const options={store,policyVersion:'unchanged',inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,
 revise:async()=>{writes++;return structuredClone(generated);},review:async()=>{checks++;return {approved:false,revisionAllowed:true,issues:[{field:'explanationZh',reasonZh:'需要修正'}]};}};
 for(let i=0;i<2;i++){
  const r=await createLessonService(options).lookup('ice');assert.equal(r.failure.code,'REVISION_UNCHANGED');assert.equal(r.failure.rounds,2);assert.equal(r.content,undefined);
 }
 assert.deepEqual([writes,checks],[1,1]);
 const rows=Object.values((await store.exportBackup()).entries).map(x=>x.value);
 assert.equal(rows.filter(x=>x.kind==='lesson-workflow-round').length,2);
}));
test('a recalled lesson cannot be reviewed again or returned from cache; corrections preserve the original',()=>fixture(async store=>{
 const approval={approved:true,method:'ai',reviewedBy:'TEST independent',reviewedAt:'2026-12-05T00:00:00Z',evidence:'TEST'};
 const {content:bad}=await compileReviewedMaterial('ice',candidate,generated,{...approval,audioId:'ice00001'});
 let revisions=0,reviews=0,lookups=0;
 const options={store,policyVersion:'recall-recovery',inspect:async()=>{lookups++;return {candidates:[candidate]};},generate:async()=>generated,
  review:async()=>{reviews++;return approval;},revise:async input=>{
   revisions++;assert.deepEqual(input.revision.draft,generated.lesson);
   return {...generated,lesson:{...generated.lesson,explanationZh:'冰通常用作不可数名词；需要计数时用量词。'}};
  }};
 assert.equal((await createLessonService(options).lookup('ice')).content.reviewId,bad.reviewId);
 const recalledReviewIds=[bad.reviewId];
 const next=await createLessonService({...options,recalledReviewIds}).lookup('ice');
 assert.equal(next.status,'ready');assert.notEqual(next.content.reviewId,bad.reviewId);
 assert.equal((await createLessonService({...options,recalledReviewIds}).lookup('ice')).content.reviewId,next.content.reviewId);
 assert.deepEqual([revisions,reviews,lookups],[1,2,2]);
 const rows=Object.values((await store.exportBackup()).entries);
 assert(rows.some(row=>row.value.content?.reviewId===bad.reviewId));
 const blocked=await createLessonService({...options,policyVersion:'no-revision',revise:undefined,recalledReviewIds}).lookup('ice');
 assert.equal(blocked.status,'review_required');assert.equal(blocked.content,undefined);assert.equal(reviews,2);
}));
test('cached format refusal identifies the check without recharging or exposing the draft',()=>fixture(async store=>{
 let calls=0;const draft={...generated,status:'quality_rejected',quality:{issues:[{code:'EXPLANATION_LANGUAGE',message:'详细说明不能混写英文。'}]}};
 const options={store,policyVersion:'failure-metadata',inspect:async()=>({candidates:[candidate]}),generate:async()=>{calls++;return draft;},review:async()=>assert.fail('format refusal must not enter semantic approval')};
 for(let i=0;i<2;i++){
  const r=await createLessonService(options).lookup('ice');assert.equal(r.status,'review_required');assert.equal(r.failure.stage,'quality');assert.equal(r.failure.code,'PROGRAM_QUALITY_REJECTED');assert.deepEqual(r.failure.checks,['EXPLANATION_LANGUAGE']);assert.equal(r.content,undefined);assert.equal(r.lesson,undefined);
 }assert.equal(calls,1);
}));
test('an unsuccessful format correction reports the correction stage and retains both drafts',()=>fixture(async store=>{
 const rejected=text=>({...generated,status:'quality_rejected',quality:{issues:[{code:'EXPLANATION_LANGUAGE',message:'详细说明需要调整。'}]},lesson:{...generated.lesson,explanationZh:text}});
 const original=rejected('原稿 ice'),revised=rejected('修订稿 ice');
 const service=createLessonService({store,policyVersion:'failure-after-repair',inspect:async()=>({candidates:[candidate]}),generate:async()=>original,revise:async()=>revised,review:async()=>assert.fail('invalid format cannot be approved')});
 const r=await service.lookup('ice');assert.equal(r.failure.stage,'correction');assert.equal(r.failure.code,'PROGRAM_QUALITY_REJECTED');
 const rows=Object.values((await store.exportBackup()).entries);assert(rows.some(x=>x.value.generated?.lesson.explanationZh==='原稿 ice'));assert(rows.some(x=>x.value.generated?.lesson.explanationZh==='修订稿 ice'));assert.equal(r.content,undefined);
}));
test('semantic uncertainty and missing dictionary audio remain distinct refusals',()=>fixture(async store=>{
 const options={store,policyVersion:'failure-other-stages',inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,review:async()=>({approved:false,revisionAllowed:false,rawReview:{verdict:'uncertain'},issues:[{field:'definitionZh',reasonZh:'本次词义需要核对。',quote:'private source'}]})};
 const r=await createLessonService(options).lookup('ice');assert.equal(r.failure.code,'REVIEW_UNCERTAIN');assert.deepEqual(r.failure.issues,[{field:'definitionZh',reasonZh:'本次词义需要核对。'}]);
 const noAudio=await createLessonService({...options,policyVersion:'missing-audio',inspect:async()=>({candidates:[{...candidate,pronunciations:[]}]}),generate:async()=>assert.fail('missing audio must not generate')}).lookup('ice');assert.equal(noAudio.failure.code,'DICTIONARY_AUDIO_MISSING');assert.equal(noAudio.failure.stage,'dictionary');
}));
test('a structurally valid false article rule reaches independent review and rejection preserves the draft without admission',()=>fixture(async store=>{
 const bad='注意 lantern 是可数名词，单数前需加冠词 a 或 the，复数直接加 s。',material={...generated,lesson:{...generated.lesson,explanationZh:bad}};let reviews=0,generations=0;
 const options={store,policyVersion:'article-semantic-boundary',inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return material;},revise:async()=>assert.fail('a non-revisable rejection must not rewrite the draft'),review:async input=>{
  reviews++;assert.equal(input.generated.lesson.explanationZh,bad);
  return {approved:false,revisionAllowed:false,method:'ai',issues:[{field:'explanationZh',quote:bad,reasonZh:'冠词不是所有限定词；my 和 this 也可使用。',suggestionZh:'区分冠词和限定词。'}]};
 }};
 const result=await createLessonService(options).lookup('ice');assert.equal(result.status,'review_required');assert.equal(result.content,undefined);assert.equal(reviews,1);
 const retained=Object.values((await store.exportBackup()).entries);assert(retained.some(row=>row.value.generated?.lesson?.explanationZh===bad));assert(!retained.some(row=>row.value.status==='ready'));
 assert.equal((await createLessonService(options).lookup('ice')).status,'review_required');assert.equal(reviews,1);assert.equal(generations,1);
}));
test('neighboring dictionary senses reach generation and review as contrast evidence without replacing the selected meaning',()=>fixture(async store=>{
 const other={...candidate,senseId:'ice#2',definition:'an unfriendly manner',examples:['Her voice was ice.']};let reviewed;
 const service=createLessonService({store,policyVersion:'contrast-test',inspect:async()=>({candidates:[candidate,other]}),generate:async input=>{
  assert.equal(input.dictionaryContext.definition,'water frozen solid');assert.deepEqual(input.dictionaryContext.contrastSenses,[{senseId:'ice#2',definition:'an unfriendly manner',examples:['Her voice was ice.']}]);return generated;
 },review:async input=>{reviewed=input;return {approved:false,revisionAllowed:false,issues:[]};}});
 assert.equal((await service.lookup('ice')).status,'review_required');assert.equal(reviewed.candidate.definition,'water frozen solid');assert.equal(reviewed.candidate.contrastSenses[0].senseId,'ice#2');
}));
test('automatic wrong-sense correction retains the selected sense and its bounded contrast evidence',()=>fixture(async store=>{
 const other={...candidate,senseId:'ice#2',definition:'an unfriendly manner',examples:['Her voice was ice.']};let revisions=0;
 const corrected={...generated,lesson:{...generated.lesson,explanationZh:'通常不可数，表示水冻结后的物质。'}};
 const service=createLessonService({store,policyVersion:'contrast-correction-test',inspect:async()=>({candidates:[candidate,other]}),generate:async()=>generated,
  review:async({generated:material})=>({approved:material.lesson.explanationZh===corrected.lesson.explanationZh,method:'ai',reviewedBy:'TEST independent',reviewedAt:'2026-12-03T00:00:00Z',evidence:'TEST',issues:material.lesson.explanationZh===corrected.lesson.explanationZh?[]:[{field:'explanationZh',reasonZh:'测试：需守住当前词义',suggestionZh:'测试：只解释冻结的水'}]}),
  revise:async input=>{revisions++;assert.equal(input.dictionaryContext.definition,'water frozen solid');assert.deepEqual(input.dictionaryContext.contrastSenses,[{senseId:'ice#2',definition:'an unfriendly manner',examples:['Her voice was ice.']}]);return corrected;}});
 assert.equal((await service.lookup('ice')).status,'ready');assert.equal(revisions,1);
}));
test('uncertain review evidence cannot trigger automatic rewriting even when issues and a reviser exist',()=>fixture(async store=>{
 let revisions=0;const options={store,policyVersion:'uncertain-proof',inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,
 review:async()=>({approved:false,revisionAllowed:false,issues:[{field:'reviewProtocol',reasonZh:'意见与原文冲突',suggestionZh:'先复核审核意见'}]}),revise:async()=>{revisions++;return generated;}};
 assert.equal((await createLessonService(options).lookup('ice')).status,'review_required');assert.equal(revisions,0);
 assert.equal((await createLessonService(options).lookup('ice')).status,'review_required');assert.equal(revisions,0);
}));
test('changed review version does not reuse a prior draft verdict, while same version reuses its decision',()=>fixture(async store=>{
 let reviews=0;const options={store,policyVersion:'review-version-test',inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,
  review:async()=>{reviews++;return {approved:false,issues:[{field:'examples',reasonZh:'测试需核对',suggestionZh:'测试建议'}]};},revise:async()=>generated};
 await createLessonService({...options,reviewVersion:'old'}).lookup('ice');assert.equal(reviews,1);
 await createLessonService({...options,reviewVersion:'old'}).lookup('ice');assert.equal(reviews,1);
 await createLessonService({...options,reviewVersion:'new'}).lookup('ice');assert.equal(reviews,2);
}));
test('rejected draft is revised once, independently reviewed again, and restart reuses the admitted correction',()=>fixture(async store=>{
 let generations=0,revisions=0,reviews=0;const corrected={...generated,lesson:{...generated.lesson,explanationZh:'通常不可数；用 a piece of 表示一块。'}};
 const options={store,policyVersion:'revision-test',inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return generated;},
  review:async({generated:g})=>{reviews++;return {approved:g.lesson.explanationZh===corrected.lesson.explanationZh,method:'ai',issues:g.lesson.explanationZh===generated.lesson.explanationZh?[{field:'explanationZh',reasonZh:'缺少量词说明',suggestionZh:'补充计量方式'}]:[],reviewedBy:'TEST independent',reviewedAt:'2026-12-01T00:00:00Z',evidence:'TEST'};},
  revise:async input=>{revisions++;assert.equal(input.revision.draft.explanationZh,generated.lesson.explanationZh);assert.equal(input.revision.issues[0].field,'explanationZh');return corrected;}};
 const value=await createLessonService(options).lookup('ice');assert.equal(value.status,'ready');assert.equal(value.content.details.explanationZh,corrected.lesson.explanationZh);assert.equal(value.record.method,'ai');
 assert.deepEqual(await createLessonService({...options,generationVersion:'new-prompt-keeps-ready'}).lookup('ice'),value);assert.deepEqual([generations,revisions,reviews],[1,1,2]);
 assert(Object.values((await store.exportBackup()).entries).some(x=>x.value.generated?.lesson.explanationZh===generated.lesson.explanationZh));
}));
test('a failed correction stays blocked without paid rerolls after restart; cancellation prevents correction',()=>fixture(async store=>{
 let revisions=0,reviews=0;const options={store,policyVersion:'revision-blocked',inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,
  review:async()=>{reviews++;return {approved:false,issues:[{field:'examples',reasonZh:'词义不匹配',suggestionZh:'按当前词义改写'}]};},revise:async()=>{revisions++;return generated;}};
 const a=await createLessonService(options).lookup('ice');assert.equal(a.status,'review_required');assert.equal(a.content,undefined);
 assert.equal((await createLessonService(options).lookup('ice')).status,'review_required');assert.equal(revisions,1);assert.equal(reviews,1,'identical revised draft must reuse its rejection, not reroll approval');
 const c=new AbortController();let cancelledRevisions=0;
 await assert.rejects(()=>createLessonService({...options,policyVersion:'revision-cancel',review:async()=>{c.abort();return {approved:false,issues:[{field:'examples',reasonZh:'需修订',suggestionZh:'核对词义'}]};},revise:async()=>{cancelledRevisions++;return generated;}}).lookup('ice',{signal:c.signal}),/CANCELLED/);assert.equal(cancelledRevisions,0);
}));
test('only a prior rejection cryptographically bound to this draft can skip its initial AI request',()=>fixture(async store=>{
 const policyVersion='bound-rejection-test',fingerprint=await contentDigest({candidate,policyVersion});
 const dictionary=Object.fromEntries(['entryId','senseId','partOfSpeech','definition'].map(k=>[k,candidate[k]]));
 const rawReview={verdict:'rejected',issues:[{field:'explanationZh',reasonZh:'缺少计量例子',suggestionZh:'补充量词说明'}]};
 const decision={approved:false,method:'ai',rawReview,issues:rawReview.issues,evidence:'independent-ai-review:'+await contentDigest({dictionary,draft:generated.lesson,result:rawReview})};
 await store.getOrCreate({word:'ice',senseId:candidate.senseId,accent:'US',difficulty:'basic',version:'review-result-'+fingerprint+'-TEST'},async()=>({decision}));
 let reviews=0,revisions=0;const options={store,policyVersion,inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,review:async()=>{reviews++;return {approved:true,reviewedBy:'TEST',reviewedAt:'2026-12-01T00:00:00Z',evidence:'TEST'};},revise:async()=>{revisions++;return {...generated,lesson:{...generated.lesson,explanationZh:'通常不可数，a piece of 表示一块。'}};}};
 assert.equal((await createLessonService(options).lookup('ice')).status,'ready');assert.deepEqual([revisions,reviews],[1,1]);
 await fixture(async other=>{await other.getOrCreate({word:'ice',senseId:candidate.senseId,accent:'US',difficulty:'basic',version:'review-result-'+fingerprint+'-BAD'},async()=>({decision:{...decision,evidence:'wrong-digest'}}));
  reviews=0;revisions=0;assert.equal((await createLessonService({...options,store:other}).lookup('ice')).status,'ready');assert.deepEqual([revisions,reviews],[0,1]);});
}));
test('new dictionary word traverses generation and explicit independent review once; parallel and restarted calls reuse durable materials',()=>fixture(async store=>{
 let generations=0,reviews=0;const options={store,inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return generated;},review:async()=>{reviews++;return {approved:true,reviewedBy:'TEST independent reviewer',evidence:'TEST ONLY',reviewedAt:'2026-11-30T10:00:00Z'};},policyVersion:'test-only'};
 const service=createLessonService(options);const [a,b]=await Promise.all([service.lookup('ice'),service.lookup('ice')]);assert.equal(a.status,'ready');assert.equal(b.content.reviewId,a.content.reviewId);
 assert.equal(generations,1);assert.equal(reviews,1);assert.deepEqual(await createLessonService(options).lookup('ice'),a);assert.equal(generations,1);assert.equal(reviews,1);
}));
test('explicit admission policy revision preserves prior material and independently prepares a new version',()=>fixture(async store=>{
 let generations=0,reviews=0;
 const options={store,inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return generated;},
  review:async()=>{reviews++;return {approved:true,reviewedBy:'TEST',reviewedAt:'2026-12-02T00:00:00Z',evidence:'TEST'};}};
 const old=await createLessonService({...options,policyVersion:'policy-one'}).lookup('ice');
 const revised=await createLessonService({...options,policyVersion:'policy-two',generationVersion:'new-generation'}).lookup('ice');
 assert.equal(old.status,'ready');assert.equal(revised.status,'ready');assert.deepEqual([generations,reviews],[2,2]);
 await createLessonService({...options,policyVersion:'policy-two',generationVersion:'new-generation'}).lookup('ice');assert.deepEqual([generations,reviews],[2,2]);
 assert.equal(Object.values((await store.exportBackup()).entries).filter(x=>x.value.status==='ready').length,2);
}));
test('unknown words and missing exact audio never spend generation budget',()=>fixture(async store=>{
 for(const c of [[],[{...candidate,pronunciations:[]}],[{...candidate,headword:'water'}]]){
 const service=createLessonService({store,inspect:async()=>({candidates:c}),generate:()=>assert.fail('paid generation'),review:()=>assert.fail('review'),policyVersion:'test'});
 const r=await service.lookup('ice');assert.notEqual(r.status,'ready');
 }
}));
test('unapproved or rejected materials never enter learning, and failures do not become cached success',()=>fixture(async store=>{
 const service=createLessonService({store,inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,review:async()=>({approved:false,reason:'未能核实词义'}),policyVersion:'test'});
 const r=await service.lookup('ice');assert.equal(r.status,'review_required');assert.equal(r.content,undefined);
}));
test('pending admission preserves the draft and later independent approval resumes without regenerating',()=>fixture(async store=>{
 let approved=false,generations=0,reviews=0;
 const options={store,policyVersion:'test',inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return {...generated,rawOutput:'TEST original draft'};},review:async()=>{reviews++;return {approved,reviewedBy:'TEST reviewer',reviewedAt:'2026-11-30T10:00:00Z',evidence:'TEST approval'};}};
 assert.equal((await createLessonService(options).lookup('ice')).status,'review_required');
 const backup=await store.exportBackup();assert(Object.values(backup.entries).some(row=>row.value.generated?.rawOutput==='TEST original draft'));
 approved=true;assert.equal((await createLessonService(options).lookup('ice')).status,'ready');assert.equal(generations,1);assert.equal(reviews,2);
}));
test('restored ready-only cache from the previous service is usable even when generation is unavailable',()=>fixture(async store=>{
 const options={store,inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,review:async()=>({approved:true,reviewedBy:'TEST reviewer',reviewedAt:'2026-11-30T10:00:00Z',evidence:'TEST approval'}),policyVersion:'test'};
 const original=await createLessonService(options).lookup('ice');const backup=await store.exportBackup();
 backup.entries=Object.fromEntries(Object.entries(backup.entries).filter(([,row])=>row.identity.version.startsWith('admission-')));
 await fixture(async restored=>{await restored.restore(backup);const result=await createLessonService({...options,store:restored,generate:()=>assert.fail('ready cache must not regenerate'),review:()=>assert.fail('ready cache must not review again')}).lookup('ice');assert.deepEqual(result,original);});
}));
test('a cancelled client saves the completed draft but never starts another paid review',()=>fixture(async store=>{
 let finish,reviews=0,generations=0;const controller=new AbortController();
 const options={store,policyVersion:'test-cancel',inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return new Promise(resolve=>finish=resolve);},review:async()=>{reviews++;return {approved:true,reviewedBy:'TEST',reviewedAt:'2026-11-30T10:00:00Z',evidence:'TEST'};}};
 const job=createLessonService(options).lookup('ice',{signal:controller.signal});const rejected=assert.rejects(job,/CANCELLED/);
 while(!finish)await new Promise(setImmediate);controller.abort();finish(generated);await rejected;assert.equal(reviews,0);
 assert.equal((await createLessonService(options).lookup('ice')).status,'ready');assert.equal(generations,1);assert.equal(reviews,1);
}));
test('cancellation during dictionary lookup or cached draft acquisition never starts generation',()=>fixture(async store=>{
 for(const boundary of ['inspect','draft']){
  const controller=new AbortController();let generations=0;
  const options={store:boundary==='draft'?{...store,getOrCreate:async(id,create)=>{controller.abort();return store.getOrCreate(id,create);}}:store,policyVersion:'cancel-'+boundary,
   inspect:async()=>{if(boundary==='inspect')controller.abort();return {candidates:[candidate]};},
   generate:async()=>{generations++;return generated;},review:()=>assert.fail('must not review')};
  await assert.rejects(()=>createLessonService(options).lookup('ice',{signal:controller.signal}),/CANCELLED/);assert.equal(generations,0);
 }
}));
test('cancelling one subscriber does not cancel another subscriber sharing the same new word',()=>fixture(async store=>{
 let finish,generations=0,reviews=0;const a=new AbortController(),b=new AbortController();
 const service=createLessonService({store,policyVersion:'independent-subscribers',inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return new Promise(resolve=>finish=resolve);},review:async()=>{reviews++;return {approved:true,reviewedBy:'TEST',reviewedAt:'2026-12-03T00:00:00Z',evidence:'TEST'};}});
 const first=service.lookup('ice',{signal:a.signal}),second=service.lookup('ice',{signal:b.signal}),cancelled=assert.rejects(first,/CANCELLED/);
 while(!finish)await new Promise(setImmediate);a.abort();finish(generated);await cancelled;
 const result=await second;assert.equal(result.status,'ready');assert.equal(b.signal.aborted,false);assert.deepEqual([generations,reviews],[1,1]);
}));
test('all subscribers may cancel while a later caller safely resumes the saved draft',()=>fixture(async store=>{
 let finish,generations=0,reviews=0;const a=new AbortController(),b=new AbortController();
 const service=createLessonService({store,policyVersion:'all-subscribers-cancel',inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return new Promise(resolve=>finish=resolve);},review:async()=>{reviews++;return {approved:true,reviewedBy:'TEST',reviewedAt:'2026-12-03T00:00:00Z',evidence:'TEST'};}});
 const first=service.lookup('ice',{signal:a.signal}),second=service.lookup('ice',{signal:b.signal}),cancelled=Promise.all([assert.rejects(first,/CANCELLED/),assert.rejects(second,/CANCELLED/)]);
 while(!finish)await new Promise(setImmediate);a.abort();b.abort();const resumed=service.lookup('ice');finish(generated);await cancelled;
 assert.equal((await resumed).status,'ready');assert.deepEqual([generations,reviews],[1,1]);assert.equal((await service.lookup('ice')).status,'ready');
 const aborted=new AbortController();aborted.abort();await assert.rejects(()=>service.lookup('ice',{signal:aborted.signal}),/CANCELLED/);assert.deepEqual([generations,reviews],[1,1]);
}));
test('a restarted service reads its policy-bound ready cache before querying an unavailable dictionary',()=>fixture(async store=>{
 let inspections=0,generations=0;const options={store,policyVersion:'cache-before-network',inspect:async()=>{inspections++;return {candidates:[candidate]};},generate:async()=>{generations++;return generated;},review:async()=>({approved:true,reviewedBy:'TEST',reviewedAt:'2026-12-03T00:00:00Z',evidence:'TEST'})};
 const original=await createLessonService(options).lookup('ice');assert.equal(original.status,'ready');
 const offline=createLessonService({...options,inspect:()=>assert.fail('ready cache must not require dictionary network'),generate:()=>assert.fail('cached material must not be regenerated')});
 assert.deepEqual(await offline.lookup('ice'),original);assert.deepEqual([inspections,generations],[1,1]);
 await assert.rejects(()=>createLessonService({...options,policyVersion:'new-policy',inspect:async()=>{throw Error('DICTIONARY_OFFLINE');}}).lookup('ice'),/DICTIONARY_OFFLINE/);
}));
test('cache-first rejects mismatched dictionary evidence without falling through to paid generation',()=>fixture(async store=>{
 const options={store,policyVersion:'cache-binding',inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,review:async()=>({approved:true,reviewedBy:'TEST',reviewedAt:'2026-12-03T00:00:00Z',evidence:'TEST'})};
 await createLessonService(options).lookup('ice');const original=await store.exportBackup();
 for(const change of [row=>row.value.admission.candidate.headword='water',row=>row.value.admission.candidate.senseId='other-sense',row=>row.value.admission.candidate.pronunciations[0].ipa='wrong']){
  const backup=structuredClone(original),row=Object.values(backup.entries).find(x=>x.value.status==='ready');change(row);row.digest=await contentDigest({identity:row.identity,value:row.value});
  await fixture(async restored=>{await restored.restore(backup);const before=await restored.exportBackup();await assert.rejects(()=>createLessonService({...options,store:restored,inspect:()=>assert.fail('bad ready evidence cannot become a miss'),generate:()=>assert.fail('bad ready evidence cannot cause another payment')}).lookup('ice'),/INVALID_CACHE/);assert.deepEqual(await restored.exportBackup(),before);});
 }
}));
test('legacy ready rows reuse matching retained dictionary evidence without changing their immutable records',()=>fixture(async store=>{
 const options={store,policyVersion:'legacy-cache-binding',inspect:async()=>({candidates:[candidate]}),generate:async()=>generated,review:async()=>({approved:true,reviewedBy:'TEST',reviewedAt:'2026-12-03T00:00:00Z',evidence:'TEST'})};
 await createLessonService(options).lookup('ice');const backup=await store.exportBackup(),row=Object.values(backup.entries).find(x=>x.value.status==='ready');delete row.value.admission;row.digest=await contentDigest({identity:row.identity,value:row.value});
 await fixture(async restored=>{await restored.restore(backup);const before=await restored.exportBackup();assert.deepEqual(await createLessonService({...options,store:restored,inspect:()=>assert.fail('retained dictionary evidence must be reused')}).lookup('ice'),row.value);assert.deepEqual(await restored.exportBackup(),before);});
}));

