import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,readFile,writeFile,mkdir,rename} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createOnlineRuntime} from './online-runtime.mjs';import {checkReviewedContent,contentDigest} from '../content.mjs';
import {REVIEW_PROMPT_VERSION} from './qwen-review.mjs';
import {ON_DEMAND_AUTHORIZATION} from './q3b-budget.mjs';
test('an HTTPS runtime forwards explicit authentication without invoking a paid model',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'runtime-auth-'));try{
  const origin='https://vocabulary.example',config={apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'};let calls=0,inspections=0;
  const runtime=await createOnlineRuntime({directory:dir,origin,config,admissionApproved:true,authorize:request=>request.headers.get('Authorization')==='Bearer TEST-TOKEN',inspect:async()=>{inspections++;return {candidates:[]};},fetcher:async()=>{calls++;throw Error('unexpected model');}});
  const req=token=>new Request(origin+'/api/lookup',{method:'POST',headers:{Origin:origin,...(token?{Authorization:'Bearer TEST-TOKEN'}:{})},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  assert.equal((await runtime.handler(req(false))).status,403);assert.equal(inspections,0);
  const response=await runtime.handler(req(true));assert.equal(response.status,200);assert.equal((await response.json()).status,'not_found');assert.equal(inspections,1);assert.equal(calls,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('runtime forwards an explicit frozen legacy receipt mapping without resetting its125 reservations',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'runtime-reconciled-'));try{
  const reservations=Array.from({length:125},(_,i)=>({caseId:'old-'+i,amountCny:.01})),attempt={id:'old-0',kind:'generate',status:'complete',costCny:0};
  await writeFile(join(dir,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1.25,reservedCny:1.25,reservations,authorization:{maxRequests:125,approvalId:'user-20261203-v012-125'}}));
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[attempt]}));
  const receiptReconciliation={authorization:'TEST independently preserved snapshot',entries:[{caseId:'old-0',reservationDigest:await contentDigest(reservations[0]),attemptDigest:await contentDigest(attempt)}]};
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  let calls=0;const origin='http://127.0.0.1:8812',runtime=await createOnlineRuntime({directory:dir,origin,receiptReconciliation,admissionApproved:true,inspect:async()=>({candidates:[candidate]}),config:{apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'},fetcher:async()=>{calls++;return Response.json({}, {status:400});}});
  const response=await runtime.handler(new Request(origin+'/api/lookup',{method:'POST',headers:{Origin:origin},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})}));
  assert.equal(calls,1);assert.equal(response.status,429);
  const ledger=JSON.parse(await readFile(join(dir,'budget.json')));assert.equal(ledger.reservations.length,126);assert.deepEqual(ledger.reservations.slice(0,125),reservations);
 }finally{await rm(dir,{recursive:true,force:true});}
});
// Fixed synthetic fixture paths; deliberately independent of production enumeration.
const blindFixture=[
 {field:'definitionZh',backTranslationEn:'Frozen water.',literalMeaningEn:'The supplied noun denotes water in its solid state.'},
 {field:'examples[0].zh',backTranslationEn:'The ice melted.',literalMeaningEn:'The frozen water changed into liquid water.'},
 {field:'examples[1].zh',backTranslationEn:'Put ice into the glass.',literalMeaningEn:'The instruction places frozen water into a drinking vessel.'},
 {field:'examples[2].zh',backTranslationEn:'Ice is present outdoors.',literalMeaningEn:'Frozen water is located outside.'},
 {field:'usage[0].zh',backTranslationEn:'A piece of ice.',literalMeaningEn:'One separate portion of frozen water.'},
 {field:'usage[1].zh',backTranslationEn:'Put ice in the glass.',literalMeaningEn:'Place frozen water into a glass.'},
 {field:'explanationZh',backTranslationEn:'This noun is usually uncountable.',literalMeaningEn:'Ordinary use treats this noun as a substance rather than separate counted objects.'}
];
function reviewFixture(input,result){
 if(input.auditMode==='blind_translation'){
  assert.deepEqual(Object.keys(input).sort(),['auditMode','fields']);
  assert.deepEqual(Object.keys(input.fields).sort(),blindFixture.map(row=>row.field).sort());
  assert(Object.values(input.fields).every(value=>typeof value==='string'&&/[\u4e00-\u9fff]/.test(value)));
  return {translations:structuredClone(blindFixture)};
 }
 if(input.auditMode!=='translation')return result;
 assert.deepEqual(input.backTranslations,blindFixture,'translation must receive the independent Chinese-only result verbatim');
 return {...result,checks:input.backTranslations.map(({field,backTranslationEn})=>({field,backTranslationEn,comparisonEn:'This synthetic field agrees with the complete dictionary evidence.',judgment:result.issues.some(i=>i.field===field)?'mismatch':'equivalent'}))};
}
for(const plusGenerationApproved of [false,true])test('single Plus Node runtime signs one comprehensive review and reuses both receipts after restart; Plus authoring='+plusGenerationApproved,async()=>{
 const dir=await mkdtemp(join(tmpdir(),'single-plus-runtime-'));try{
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Frozen water.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'杯里放冰。'},{en:'Ice covers the lake.',zh:'湖面结冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'},{en:'put ice in the glass',zh:'往杯子里放冰'}],forms:[],confusion:[],explanationZh:'词义与场景：通常不可数。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量。\n\n用法二：put ice in the glass 表示往杯中放冰，第二句是一个具体指令。'};
  const checkedFields=['word','targetSense','partOfSpeech','cueEn','definitionEn','definitionZh','explanationZh','examples[0].en','examples[0].zh','examples[1].en','examples[1].zh','examples[2].en','examples[2].zh','usage[0].en','usage[0].zh','usage[1].en','usage[1].zh'];
  let calls=0;const options={directory:dir,origin:'http://127.0.0.1:8810',admissionApproved:true,budgetAuthorization:{...ON_DEMAND_AUTHORIZATION,...(plusGenerationApproved?{plusGenerationApproved:true}:{})},inspect:async()=>({candidates:[candidate]}),config:{apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15',plusReviewApproved:true,singlePlusReview:true,plusGenerationApproved},fetcher:async(url,request)=>{
   calls++;const body=JSON.parse(request.body),input=JSON.parse(body.messages[1].content);assert.equal(body.model,input.auditMode||plusGenerationApproved?'qwen3.7-plus-2026-05-26':'qwen3.7-flash-2026-07-15');
   if(input.auditMode)assert.equal(input.auditMode,'comprehensive');
   const checks=input.auditMode?input.detailFields.map(field=>({field,backTranslationEn:field==='definitionZh'?'Ice.':'Usually uncountable.',comparisonEn:'The synthetic statement agrees with frozen water and the noun usage.',judgment:'equivalent'})):[];
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(input.auditMode?{verdict:'approved',issues:[],checkedFields,checks}:lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});
  }};
  const req=()=>new Request(options.origin+'/api/lookup',{method:'POST',headers:{Origin:options.origin},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  if(plusGenerationApproved){for(const budgetAuthorization of [ON_DEMAND_AUTHORIZATION,{maxRequests:60,approvalId:'user-20261130-v012-60',plusGenerationApproved:true}])await assert.rejects(()=>createOnlineRuntime({...options,budgetAuthorization}),/PLUS_GENERATION_APPROVAL_REQUIRED/);assert.equal(calls,0);}
  const runtime=await createOnlineRuntime(options),body=await (await runtime.handler(req())).json();assert.equal(body.status,'ready');await checkReviewedContent({normalized:'ice'},body.content,[],[runtime.publicKey]);assert.equal(calls,2);
  const restarted=await createOnlineRuntime(options);assert.equal((await (await restarted.handler(req())).json()).status,'ready');assert.equal(calls,2);
  const receipts=JSON.parse(await readFile(join(dir,'online-paygate.json'))).attempts;assert.equal(receipts.length,2);assert.equal(receipts[1].model,'qwen3.7-plus-2026-05-26');if(plusGenerationApproved)assert.equal(receipts[0].model,'qwen3.7-plus-2026-05-26');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('explicit no-revision sample never charges a correction after an independent rejection',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'runtime-no-revision-'));try{
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',examples:['Ice covered the lake.'],pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Frozen water.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'杯里放冰。'},{en:'Ice covers the lake.',zh:'湖面结冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'},{en:'put ice in the glass',zh:'往杯子里放冰'}],forms:[],confusion:[],explanationZh:'词义与场景：通常不可数。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量。\n\n用法二：put ice in the glass 表示往杯中放冰，第二句是一个具体指令。'};
  let calls=0;const stages=[];const origin='http://127.0.0.1:8811',runtime=await createOnlineRuntime({directory:dir,origin,admissionApproved:true,allowRevision:false,inspect:async()=>({candidates:[candidate]}),config:{apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'},fetcher:async(url,r)=>{calls++;const input=JSON.parse(JSON.parse(r.body).messages[1].content);stages.push(input.auditMode??'generate');assert(calls<=2);if(calls===1)assert.deepEqual(input.dictionaryContext.examples,candidate.examples);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(calls===1?lesson:{verdict:'rejected',issues:[{field:'explanationZh',quote:'通常不可数。',reasonZh:'测试拒绝',suggestionZh:'测试需核对'}]})}}],usage:{prompt_tokens:100,completion_tokens:50}});}});
  const req=()=>new Request(origin+'/api/lookup',{method:'POST',headers:{Origin:origin},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  assert.equal((await (await runtime.handler(req())).json()).status,'review_required');
  assert.equal((await (await runtime.handler(req())).json()).status,'review_required');
  assert.equal(calls,2);assert.deepEqual(stages,['generate','meaning']);assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
for(const upgradedMode of ['thinking','plus'])test('live runtime requires explicit A policy, signs independently approved material, and caches without extra calls: '+upgradedMode,async()=>{
 const dir=await mkdtemp(join(tmpdir(),'online-runtime-'));try{
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Water that is frozen.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'往杯里放冰。'},{en:'There is ice outside.',zh:'外面有冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'},{en:'put ice in the glass',zh:'往杯子里放冰'}],forms:[],confusion:[],explanationZh:'词义与场景：通常不可数，可用量词计数。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量。\n\n用法二：put ice in the glass 表示往杯中放冰，第二句是一个具体指令。'};
  let calls=0;const stages=[];const options={directory:dir,origin:'http://127.0.0.1:8806',config:{apiKey:'TEST-KEY',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'},inspect:async()=>({candidates:[candidate]}),fetcher:async(url,request)=>{calls++;const body=JSON.parse(request.body),input=JSON.parse(body.messages[1].content);stages.push(input.auditMode??'generate');if(calls>4){assert.equal(body.enable_thinking,upgradedMode==='thinking'&&input.auditMode==='translation');assert.equal(body.model,upgradedMode==='plus'&&input.auditMode!=='blind_translation'?'qwen3.7-plus-2026-05-26':'qwen3.7-flash-2026-07-15');}return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(calls===1?lesson:reviewFixture(input,{verdict:'approved',issues:[]}))}}],usage:{prompt_tokens:100,completion_tokens:50}});}};
  await assert.rejects(()=>createOnlineRuntime(options),/ADMISSION_POLICY/);assert.equal(calls,0);
  const runtime=await createOnlineRuntime({...options,admissionApproved:true});
  const req=()=>new Request(options.origin+'/api/lookup',{method:'POST',headers:{Origin:options.origin,'Content-Type':'application/json'},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  const result=await (await runtime.handler(req())).json();assert.equal(result.status,'ready');assert.equal(result.content.serviceProof.record.method,'ai');
  await checkReviewedContent({normalized:'ice'},result.content,[],[runtime.publicKey]);assert.equal(calls,4);assert.deepEqual(stages,['generate','meaning','blind_translation','translation']);
  await runtime.handler(req());assert.equal(calls,4);
  const configFlag=upgradedMode==='plus'?'plusReviewApproved':'reviewThinking';options.config[configFlag]=true;const thinking=await createOnlineRuntime({...options,admissionApproved:true});options.config[configFlag]=false;
  const upgraded=await (await thinking.handler(req())).json();assert.equal(upgraded.status,'ready');assert.equal(calls,7,'new review mode must reuse generation and perform meaning, blind translation and translation checks');assert.deepEqual(stages,['generate','meaning','blind_translation','translation','meaning','blind_translation','translation']);
  assert.equal(upgraded.content.reviewId,result.content.reviewId,'unchanged content keeps its stable content-derived ID');
  assert.notEqual(upgraded.content.serviceProof.record.reviewEvidence,result.content.serviceProof.record.reviewEvidence);await thinking.handler(req());assert.equal(calls,7);
  assert.equal((await (await runtime.handler(req())).json()).content.serviceProof.record.reviewEvidence,result.content.serviceProof.record.reviewEvidence);assert.equal(calls,7,'old and new protocol decisions must coexist');
  if(upgradedMode==='plus'){
   const ledger=JSON.parse(await readFile(join(dir,'budget.json'))),receipts=JSON.parse(await readFile(join(dir,'online-paygate.json'))).attempts;
   assert.deepEqual(ledger.reservations.map(row=>row.amountCny),[.01,.01,.01,.01,.1,.01,.1]);assert.equal(ledger.reservedCny,.25);
   for(const [index,mode,model] of [[4,'meaning','qwen3.7-plus-2026-05-26'],[5,'blind_translation','qwen3.7-flash-2026-07-15'],[6,'translation','qwen3.7-plus-2026-05-26']]){
    const input={word:'ice',candidate,generated:receipts[0].result,auditMode:mode,priorIssues:[],backTranslations:mode==='translation'?blindFixture:[]};
    assert.equal(receipts[index].operationKey,await contentDigest({model,kind:'review',promptVersion:REVIEW_PROMPT_VERSION+'-plus-20260526',input}),'paid identity must name the actual model');
   }
  }
 }finally{await rm(dir,{recursive:true,force:true});}
});
for(const boundary of ['generate','review','blind_translation','translation','correction'])test('paid '+boundary+' survives a real cache rename failure and runtime restart without charging twice',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'runtime-save-failure-'));try{
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Water that is frozen.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'往杯里放冰。'},{en:'There is ice outside.',zh:'外面有冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'},{en:'put ice in the glass',zh:'往杯子里放冰'}],forms:[],confusion:[],explanationZh:'词义与场景：通常不可数。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量。\n\n用法二：put ice in the glass 表示往杯中放冰，第二句是一个具体指令。'};
  const corrected={...lesson,explanationZh:'词义与场景：通常不可数，可以用表示单独一块的量词结构来计量。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量。\n\n用法二：put ice in the glass 表示往杯中放冰，第二句是一个具体指令。'};
  let calls=0,preserved=false,failedSave=false;const stages=[],failureAt={generate:1,review:2,blind_translation:3,translation:4,correction:3}[boundary];const file=join(dir,'online-lessons.json'),options={directory:dir,origin:'http://127.0.0.1:8810',admissionApproved:true,config:{apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'},inspect:async()=>({candidates:[candidate]}),fetcher:async(url,request)=>{
   calls++;const input=JSON.parse(JSON.parse(request.body).messages[1].content);
   stages.push(input.auditMode??(input.revision?'correction':'generate'));
   if(calls===failureAt){failedSave=true;try{await rename(file,file+'.preserved');preserved=true;}catch(e){if(e.code!=='ENOENT')throw e;}await mkdir(file);}
   const output=input.draft?(boundary==='correction'&&input.draft.explanationZh===lesson.explanationZh?{verdict:'rejected',issues:[{field:'explanationZh',quote:'通常不可数。',reasonZh:'TEST需补充量词',suggestionZh:'TEST解释计量'}]}:{verdict:'approved',issues:[]}):input.revision?corrected:lesson;
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(reviewFixture(input,output))}}],usage:{prompt_tokens:100,completion_tokens:50}});
  }};
  const req=()=>new Request(options.origin+'/api/lookup',{method:'POST',headers:{Origin:options.origin},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  const first=await createOnlineRuntime(options);assert.equal((await first.handler(req())).status,503);assert.equal(failedSave,true);assert.equal(stages[failureAt-1],boundary==='review'?'meaning':boundary);
  await rm(file,{recursive:true});if(preserved)await rename(file+'.preserved',file);
  const restarted=await createOnlineRuntime(options),response=await restarted.handler(req()),value=await response.json();assert.equal(response.status,200);assert.equal(value.status,'ready');
  await checkReviewedContent({normalized:'ice'},value.content,[],[restarted.publicKey]);const expected=boundary==='correction'?6:4;assert.equal(calls,expected,'each generation/review must be charged only once');assert.deepEqual(stages,boundary==='correction'?['generate','meaning','correction','meaning','blind_translation','translation']:['generate','meaning','blind_translation','translation']);
  assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,expected);
  if(boundary==='correction'){assert.equal(value.content.details.explanationZh,corrected.explanationZh);const rows=Object.values(JSON.parse(await readFile(file)).entries);assert(rows.some(x=>x.value.generated?.lesson.explanationZh===lesson.explanationZh));assert(rows.some(x=>x.value.generated?.lesson.explanationZh===corrected.explanationZh));}
 }finally{await rm(dir,{recursive:true,force:true});}
});

