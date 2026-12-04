import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createLessonStore} from './lesson-store.mjs';import {prepareLesson} from './prepare-lesson.mjs';
import {reviewDictionary} from './semantic-review.mjs';
const candidate={entryId:'ice',senseId:'ice#1',headword:'ice',partOfSpeech:'noun',definition:'frozen water',pronunciations:[{accent:'US',ipa:'aɪs',audioId:'ice00001'}]};
test('generation and review retain later positive examples within the same bounded evidence',async()=>{
 const d=await mkdtemp(join(tmpdir(),'prepare-later-evidence-'));try{
  const c={...candidate,examples:['Ice covered the lake.','The ice melted.','Ice formed overnight.','The road has ice.','This is solid ice.','Put ice cubes in the glass.']};
  const expected=reviewDictionary(c);assert.deepEqual(expected.examples,c.examples);
  await prepareLesson('ice','frozen water',{candidate:c,store:createLessonStore(join(d,'cache.json')),generate:async input=>{
   assert.deepEqual(input.dictionaryContext,expected);return {status:'review_required'};
  }});
  const bounded=reviewDictionary({...c,examples:['x'.repeat(501),...Array(30).fill('A complete source example.')]});
  assert(bounded.examples.length<=16);assert(bounded.examples.reduce((n,s)=>n+s.length,0)<=2000);
  assert(bounded.examples.every(s=>s==='A complete source example.'),'do not truncate a long example into a new claim');
 }finally{await rm(d,{recursive:true,force:true});}
});
test('a POS-only dictionary correction gets a separate draft and both versions survive restart',async()=>{
 const d=await mkdtemp(join(tmpdir(),'prepare-pos-'));try{
  const file=join(d,'cache.json');let calls=0;
  const generate=async input=>{calls++;return {status:'review_required',lesson:{word:'ice',partOfSpeech:input.dictionaryContext.partOfSpeech}};};
  const first=await prepareLesson('ice','冰',{candidate,store:createLessonStore(file),generate});
  const changed={...candidate,partOfSpeech:'adjective'};
  const second=await prepareLesson('ice','冰',{candidate:changed,store:createLessonStore(file),generate});
  assert.equal(second.value.generated.lesson.partOfSpeech,'adjective');assert.equal(calls,2);
  assert.notDeepEqual(first.identity,second.identity);
  assert.deepEqual(await prepareLesson('ice','冰',{candidate:changed,store:createLessonStore(file),generate}),second);
  assert.deepEqual(await prepareLesson('ice','冰',{candidate,store:createLessonStore(file),generate}),first);assert.equal(calls,2);
 }finally{await rm(d,{recursive:true,force:true});}
});
test('initial generation receives bounded dictionary examples and changed evidence creates a distinct draft',async()=>{
 const d=await mkdtemp(join(tmpdir(),'prepare-evidence-'));try{
  const store=createLessonStore(join(d,'cache.json'));let calls=0;
  const c={...candidate,examples:['The ice melted.']};
  const options={store,candidate:c,generate:async input=>{calls++;assert.deepEqual(input.dictionaryContext.examples,calls===1?c.examples:['Ice covered the lake.']);return {status:'review_required'};}};
  await prepareLesson('ice','冰',options);
  await prepareLesson('ice','冰',options);
  await prepareLesson('ice','冰',{...options,candidate:{...c,examples:['Ice covered the lake.']}});
  assert.equal(calls,2);
 }finally{await rm(d,{recursive:true,force:true});}
});
test('dictionary-bound generation is single flight and reused without a second paid request; changed source is separate',async()=>{
 const d=await mkdtemp(join(tmpdir(),'prepare-lesson-'));let calls=0;
 try{const store=createLessonStore(join(d,'cache.json'));const options={store,candidate,generate:async input=>{calls++;assert.equal(input.dictionaryContext.definition,'frozen water');return {status:'review_required',lesson:{word:'ice'}};}};
 const a=await prepareLesson('ice','冰',options),b=await prepareLesson('ice','冰',options);assert.deepEqual(a,b);assert.equal(calls,1);
 await prepareLesson('ice','冰',{...options,candidate:{...candidate,definition:'water frozen solid'},generate:async()=>{calls++;return {status:'review_required'};}});assert.equal(calls,2);
 }finally{await rm(d,{recursive:true,force:true});}
});
test('no matching dictionary audio or wrong headword never causes a paid generation',async()=>{
 for(const c of [{...candidate,headword:'water'},{...candidate,pronunciations:[]}])await assert.rejects(()=>prepareLesson('ice','冰',{candidate:c,generate:()=>assert.fail('must not call')}),/DICTIONARY_MATERIAL_REQUIRED/);
});
test('an explicit changed generation prompt gets a separate draft; restarting the same version does not reroll',async()=>{
 const d=await mkdtemp(join(tmpdir(),'prepare-version-'));try{
  const store=createLessonStore(join(d,'cache.json'));let calls=0;
  const options={candidate,store,generate:async()=>({status:'review_required',lesson:{word:'ice',draft:++calls}})};
  const old=await prepareLesson('ice','冰',options);
  const revised=await prepareLesson('ice','冰',{...options,generationVersion:'20261202.1'});
  assert.equal(old.value.generated.lesson.draft,1);assert.equal(revised.value.generated.lesson.draft,2);
  assert.deepEqual(await prepareLesson('ice','冰',{...options,generationVersion:'20261202.1'}),revised);assert.equal(calls,2);
  assert.deepEqual(await store.get(old.identity),old);
 }finally{await rm(d,{recursive:true,force:true});}
});
