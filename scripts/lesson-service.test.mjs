import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createLessonService} from './lesson-service.mjs';import {createLessonStore} from './lesson-store.mjs';
const candidate={entryId:'ice',senseId:'ice#1',headword:'ice',partOfSpeech:'noun',definition:'water frozen solid',pronunciations:[{ipa:'aɪs',accent:'US',audioId:'ice00001',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
const generated={status:'review_required',usage:{costCny:0.001},lesson:{word:'ice',partOfSpeech:'noun',definitionEn:'Water frozen solid.',definitionZh:'冰',cueEn:'Water frozen solid.',targetSense:'冰',examples:[{en:'The ice melted.',zh:'冰融化了。'},{en:'Put ice in the glass.',zh:'杯里放冰。'},{en:'There is ice outside.',zh:'外面有冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'}],forms:[],confusion:[],explanationZh:'表示物质时通常不可数。'}};
async function fixture(fn){const dir=await mkdtemp(join(tmpdir(),'lesson-service-'));try{await fn(createLessonStore(join(dir,'cache.json')));}finally{await rm(dir,{recursive:true,force:true});}}
test('new dictionary word traverses generation and explicit independent review once; parallel and restarted calls reuse durable materials',()=>fixture(async store=>{
 let generations=0,reviews=0;const options={store,inspect:async()=>({candidates:[candidate]}),generate:async()=>{generations++;return generated;},review:async()=>{reviews++;return {approved:true,reviewedBy:'TEST independent reviewer',evidence:'TEST ONLY',reviewedAt:'2026-11-30T10:00:00Z'};},policyVersion:'test-only'};
 const service=createLessonService(options);const [a,b]=await Promise.all([service.lookup('ice'),service.lookup('ice')]);assert.equal(a.status,'ready');assert.equal(b.content.reviewId,a.content.reviewId);
 assert.equal(generations,1);assert.equal(reviews,1);assert.deepEqual(await createLessonService(options).lookup('ice'),a);assert.equal(generations,1);assert.equal(reviews,1);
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

