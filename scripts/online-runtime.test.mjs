import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,readFile,mkdir,rename} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createOnlineRuntime} from './online-runtime.mjs';import {checkReviewedContent} from '../content.mjs';
// Fixed synthetic fixture paths; deliberately independent of production enumeration.
const reviewFixture=(input,result)=>input.auditMode!=='translation'?result:{...result,checks:['definitionZh','examples[0].zh','examples[1].zh','examples[2].zh','usage[0].zh','explanationZh'].map(field=>({field,backTranslationEn:'Literal synthetic Chinese meaning in English.',comparisonEn:'This synthetic field agrees with the complete dictionary evidence.',judgment:result.issues.some(i=>i.field===field)?'mismatch':'equivalent'}))};
test('explicit no-revision sample never charges a correction after an independent rejection',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'runtime-no-revision-'));try{
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',examples:['Ice covered the lake.'],pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Frozen water.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'杯里放冰。'},{en:'Ice covers the lake.',zh:'湖面结冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'}],forms:[],confusion:[],explanationZh:'通常不可数。'};
  let calls=0;const origin='http://127.0.0.1:8811',runtime=await createOnlineRuntime({directory:dir,origin,admissionApproved:true,allowRevision:false,inspect:async()=>({candidates:[candidate]}),config:{apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'},fetcher:async(url,r)=>{calls++;const input=JSON.parse(JSON.parse(r.body).messages[1].content);assert(calls<=2);if(calls===1)assert.deepEqual(input.dictionaryContext.examples,candidate.examples);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(calls===1?lesson:{verdict:'rejected',issues:[{field:'explanationZh',quote:'通常不可数。',reasonZh:'测试拒绝',suggestionZh:'测试需核对'}]})}}],usage:{prompt_tokens:100,completion_tokens:50}});}});
  const req=()=>new Request(origin+'/api/lookup',{method:'POST',headers:{Origin:origin},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  assert.equal((await (await runtime.handler(req())).json()).status,'review_required');
  assert.equal((await (await runtime.handler(req())).json()).status,'review_required');
  assert.equal(calls,2);assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('live runtime requires explicit A policy, signs independently approved material, and caches without extra calls',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'online-runtime-'));try{
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Water that is frozen.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'往杯里放冰。'},{en:'There is ice outside.',zh:'外面有冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'}],forms:[],confusion:[],explanationZh:'通常不可数，可用量词计数。'};
  let calls=0;const options={directory:dir,origin:'http://127.0.0.1:8806',config:{apiKey:'TEST-KEY',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'},inspect:async()=>({candidates:[candidate]}),fetcher:async(url,request)=>{calls++;const body=JSON.parse(request.body),input=JSON.parse(body.messages[1].content);if(calls>3)assert.equal(body.enable_thinking,input.auditMode==='translation');return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(calls===1?lesson:reviewFixture(input,{verdict:'approved',issues:[]}))}}],usage:{prompt_tokens:100,completion_tokens:50}});}};
  await assert.rejects(()=>createOnlineRuntime(options),/ADMISSION_POLICY/);assert.equal(calls,0);
  const runtime=await createOnlineRuntime({...options,admissionApproved:true});
  const req=()=>new Request(options.origin+'/api/lookup',{method:'POST',headers:{Origin:options.origin,'Content-Type':'application/json'},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  const result=await (await runtime.handler(req())).json();assert.equal(result.status,'ready');assert.equal(result.content.serviceProof.record.method,'ai');
  await checkReviewedContent({normalized:'ice'},result.content,[],[runtime.publicKey]);assert.equal(calls,3);
  await runtime.handler(req());assert.equal(calls,3);
  options.config.reviewThinking=true;const thinking=await createOnlineRuntime({...options,admissionApproved:true});options.config.reviewThinking=false;
  const upgraded=await (await thinking.handler(req())).json();assert.equal(upgraded.status,'ready');assert.equal(calls,5,'new review mode must reuse generation but perform both independent checks');
  assert.equal(upgraded.content.reviewId,result.content.reviewId,'unchanged content keeps its stable content-derived ID');
  assert.notEqual(upgraded.content.serviceProof.record.reviewEvidence,result.content.serviceProof.record.reviewEvidence);await thinking.handler(req());assert.equal(calls,5);
  assert.equal((await (await runtime.handler(req())).json()).content.serviceProof.record.reviewEvidence,result.content.serviceProof.record.reviewEvidence);assert.equal(calls,5,'old and new protocol decisions must coexist');
 }finally{await rm(dir,{recursive:true,force:true});}
});
for(const boundary of ['generate','review','translation','correction'])test('paid '+boundary+' survives a real cache rename failure and runtime restart without charging twice',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'runtime-save-failure-'));try{
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Water that is frozen.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'往杯里放冰。'},{en:'There is ice outside.',zh:'外面有冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'}],forms:[],confusion:[],explanationZh:'通常不可数。'};
  const corrected={...lesson,explanationZh:'通常不可数，用 a piece of ice 表示一块。'};
  let calls=0,preserved=false;const file=join(dir,'online-lessons.json'),options={directory:dir,origin:'http://127.0.0.1:8810',admissionApproved:true,config:{apiKey:'TEST',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'},inspect:async()=>({candidates:[candidate]}),fetcher:async(url,request)=>{
   calls++;const input=JSON.parse(JSON.parse(request.body).messages[1].content);
   if(calls===(boundary==='generate'?1:boundary==='review'?2:3)){try{await rename(file,file+'.preserved');preserved=true;}catch(e){if(e.code!=='ENOENT')throw e;}await mkdir(file);}
   const output=input.draft?(boundary==='correction'&&input.draft.explanationZh===lesson.explanationZh?{verdict:'rejected',issues:[{field:'explanationZh',quote:'通常不可数。',reasonZh:'TEST需补充量词',suggestionZh:'TEST解释计量'}]}:{verdict:'approved',issues:[]}):input.revision?corrected:lesson;
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(reviewFixture(input,output))}}],usage:{prompt_tokens:100,completion_tokens:50}});
  }};
  const req=()=>new Request(options.origin+'/api/lookup',{method:'POST',headers:{Origin:options.origin},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  const first=await createOnlineRuntime(options);assert.equal((await first.handler(req())).status,503);
  await rm(file,{recursive:true});if(preserved)await rename(file+'.preserved',file);
  const restarted=await createOnlineRuntime(options),response=await restarted.handler(req()),value=await response.json();assert.equal(response.status,200);assert.equal(value.status,'ready');
  await checkReviewedContent({normalized:'ice'},value.content,[],[restarted.publicKey]);const expected=boundary==='correction'?5:3;assert.equal(calls,expected,'each generation/review must be charged only once');
  assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,expected);
  if(boundary==='correction'){assert.equal(value.content.details.explanationZh,corrected.explanationZh);const rows=Object.values(JSON.parse(await readFile(file)).entries);assert(rows.some(x=>x.value.generated?.lesson.explanationZh===lesson.explanationZh));assert(rows.some(x=>x.value.generated?.lesson.explanationZh===corrected.explanationZh));}
 }finally{await rm(dir,{recursive:true,force:true});}
});

