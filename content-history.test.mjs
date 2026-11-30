import {test} from 'node:test';import assert from 'node:assert/strict';
import {fresh,createBatch,act,validate} from './core.mjs';import {reviewedLessons} from './review-catalog.mjs';
test('new study attempts reference the material version without rewriting old events',()=>{
 const db=fresh();createBatch(db,'apple','test');db.words[0].content=structuredClone(reviewedLessons.apple);
 const s=db.sessions[0];act(db,s.id,'listened');const e=db.events.at(-1);
 assert.deepEqual(e.contentVersion,{reviewId:reviewedLessons.apple.reviewId,reviewVersion:reviewedLessons.apple.reviewVersion});
 const original=JSON.stringify(e);db.words[0].content.reviewVersion='new-version';assert.equal(JSON.stringify(e),original);
 assert.doesNotThrow(()=>validate(db));delete e.contentVersion;assert.doesNotThrow(()=>validate(db));
 e.contentVersion={reviewId:{bad:true},reviewVersion:'1'};assert.throws(()=>validate(db));
});
