import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createOnlineRuntime} from './online-runtime.mjs';import {checkReviewedContent} from '../content.mjs';
test('live runtime requires explicit A policy, signs independently approved material, and caches without extra calls',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'online-runtime-'));try{
  const candidate={headword:'ice',entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
  const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Water that is frozen.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'往杯里放冰。'},{en:'There is ice outside.',zh:'外面有冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'}],forms:[],confusion:[],explanationZh:'通常不可数，可用量词计数。'};
  let calls=0;const options={directory:dir,origin:'http://127.0.0.1:8806',config:{apiKey:'TEST-KEY',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'},inspect:async()=>({candidates:[candidate]}),fetcher:async()=>{calls++;return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(calls===1?lesson:{verdict:'approved',issues:[]})}}],usage:{prompt_tokens:100,completion_tokens:50}});}};
  await assert.rejects(()=>createOnlineRuntime(options),/ADMISSION_POLICY/);assert.equal(calls,0);
  const runtime=await createOnlineRuntime({...options,admissionApproved:true});
  const req=()=>new Request(options.origin+'/api/lookup',{method:'POST',headers:{Origin:options.origin,'Content-Type':'application/json'},body:JSON.stringify({word:'ice',wordId:'id',requestId:'r'})});
  const result=await (await runtime.handler(req())).json();assert.equal(result.status,'ready');assert.equal(result.content.serviceProof.record.method,'ai');
  await checkReviewedContent({normalized:'ice'},result.content,[],[runtime.publicKey]);assert.equal(calls,2);
  await runtime.handler(req());assert.equal(calls,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});

