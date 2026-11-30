import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from './dictionary-worker.mjs';
const origin='https://fluxten111.github.io';
const env={ALLOWED_ORIGIN:origin,MW_API_KEY:'SYNTHETIC',Q3B_INSPECTION_ENABLED:'true',Q3B_INSPECTION_TOKEN:'SYNTHETIC-PREVIEW-TOKEN',
  QUOTA:{getByName:()=>({fetch:async()=>new Response('ok')})}};
const req=token=>new Request('https://preview.invalid/inspect',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token},body:JSON.stringify({requestId:'r',wordId:'w',word:'ice'})});
test('inspection is disabled by default and requires a separate preview token before any provider call',async()=>{
  let calls=0;const worker=createWorker({fetcher:async()=>{calls++;return Response.json([]);}});
  for(const patch of [{Q3B_INSPECTION_ENABLED:undefined},{Q3B_INSPECTION_TOKEN:''}])assert.equal((await worker.fetch(req('SYNTHETIC-PREVIEW-TOKEN'),{...env,...patch})).status,404);
  assert.equal((await worker.fetch(req('wrong'),env)).status,403);assert.equal(calls,0);
});
test('authenticated preview returns unreviewed exact candidates while public lookup permissions stay closed',async()=>{
  let calls=0;const worker=createWorker({fetcher:async()=>{calls++;return Response.json([{meta:{id:'ice'},hwi:{hw:'ice',prs:[{ipa:'aɪs',sound:{audio:'ice00001'}}]},fl:'noun',def:[{sseq:[[['sense',{sn:'1',dt:[['text','frozen water']]}]]]}]}]);}});
  const r=await worker.fetch(req('SYNTHETIC-PREVIEW-TOKEN'),env);assert.equal(r.status,200);
  const body=await r.json();assert.equal(body.status,'candidates');assert.equal(body.checked,false);assert.equal(body.candidates[0].definition,'frozen water');assert.equal(body.candidates[0].pronunciations[0].ipa,'aɪs');
  assert(!JSON.stringify(body).includes('SYNTHETIC'));
  const lookup=new Request('https://preview.invalid/lookup',{method:'POST',headers:{Origin:origin},body:'{}'});
  assert.equal((await worker.fetch(lookup,env)).status,503);assert.equal(calls,1);
});
