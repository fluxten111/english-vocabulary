import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {contentConfig} from './config.mjs';
import {reviewedLessons,reviewedContent} from './review-catalog.mjs';
import {reviewedLessons as oldLessons,reviewedContent as oldReviews} from './legacy-catalog.mjs';
import {createDictionaryClient,reviewedUpgrade,checkReviewedContent} from './content.mjs';
import {fresh,createBatch,act,transaction} from './core.mjs';
test('the deployed lesson runtime supports rejecting credential-bearing upstream redirects',async()=>{
 const config=await readFile(new URL('./wrangler.toml',import.meta.url),'utf8');
 const flags=config.match(/^compatibility_flags\s*=\s*(\[[^\n]*\])/m);
 assert(flags,'the retained compatibility date needs explicit fetch redirect error support');
 assert(JSON.parse(flags[1]).includes('fetch_redirect_error'));
 assert(!JSON.parse(flags[1]).includes('no_fetch_redirect_error'));
});
test('published client targets the protected text lesson API and can start a real remote lookup',()=>{
 assert.equal(contentConfig.generationEnabled,true);assert.equal(contentConfig.textOnly,true);
 assert.equal(contentConfig.generationRequiresAccessCode,true);assert.match(contentConfig.apiBase,/^https:\/\/[^/]+\/api$/);
 assert(contentConfig.servicePublicKeys?.length);assert.doesNotThrow(()=>createDictionaryClient(contentConfig).preflight());
});
test('all thirteen legacy lessons upgrade to detailed text without changing identities, attempts or confirmed position',async()=>{
 const db=fresh(),batch=createBatch(db,'apple,book,pear','legacy history'),session=db.sessions[0];
 for(const word of db.words)word.content=structuredClone(oldLessons[word.normalized]);
 act(db,session.id,'listened');act(db,session.id,'next');
 const before=structuredClone(db),upgrades=new Map();
 for(const [word,old] of Object.entries(oldLessons)){
  const next=await reviewedUpgrade({normalized:word,content:old},reviewedLessons,reviewedContent,contentConfig.servicePublicKeys);
  assert(next,word);assert(next.exampleTranslation,word);assert(next.details?.explanationZh,word);
  assert.equal(next.details.examples.length,2);assert.equal(next.details.usage.length,2);
  assert.equal(next.entryId,old.entryId);assert.equal(next.senseId,old.senseId);assert.deepEqual(next.audio,old.audio);
  const record=reviewedContent.find(r=>r.id===next.reviewId);assert.equal(record.method,'ai');assert(record.reviewEvidence);
  await checkReviewedContent({normalized:word},old,reviewedContent);upgrades.set(word,next);
 }
 const fakeStorage={text:JSON.stringify(db),getItem(){return this.text},setItem(key,value){this.text=value}};
 const after=transaction(fakeStorage,db,next=>{for(const word of next.words)word.content=upgrades.get(word.normalized)});
 assert.deepEqual(after.events,before.events);assert.deepEqual(after.sessions,before.sessions);assert.deepEqual(after.batches,before.batches);
 assert.deepEqual(after.words.map(w=>({id:w.id,surface:w.surface,normalized:w.normalized})),before.words.map(w=>({id:w.id,surface:w.surface,normalized:w.normalized})));
 for(const r of oldReviews)assert.deepEqual(reviewedContent.find(n=>n.id===r.id&&n.version===r.version),r);
 assert.equal(batch.wordIds.length,3);
});
