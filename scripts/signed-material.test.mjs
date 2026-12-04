import {test} from 'node:test';import assert from 'node:assert/strict';
import {sealMaterial} from './signed-material.mjs';import {checkReviewedContent,contentDigest} from '../content.mjs';import {reviewedLessons,reviewedContent} from '../review-catalog.mjs';
test('trusted server proof supports offline reload; changed lesson, forged signature and another key are rejected',async()=>{
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const content=structuredClone(reviewedLessons.apple),record=structuredClone(reviewedContent.find(r=>r.id===content.reviewId&&r.version===content.reviewVersion));
 const signed=await sealMaterial({content,record},pair.privateKey,publicKey);
 await checkReviewedContent({normalized:'apple'},signed,[],[publicKey]);
 await assert.rejects(()=>checkReviewedContent({normalized:'apple'},signed,[],[]));
 const changed=structuredClone(signed);changed.chinese='篡改内容';await assert.rejects(()=>checkReviewedContent({normalized:'apple'},changed,[],[publicKey]));
 const forged=structuredClone(changed);const b={...forged};delete b.serviceProof;forged.serviceProof.record.digest=await contentDigest(b);
 await assert.rejects(()=>checkReviewedContent({normalized:'apple'},forged,[],[publicKey]));
 const other=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);const otherPublic=await crypto.subtle.exportKey('jwk',other.publicKey);
 await assert.rejects(()=>checkReviewedContent({normalized:'apple'},signed,[],[otherPublic]));
 await checkReviewedContent({normalized:'apple'},content,reviewedContent);
});

test('trusted signed local catalog and signed old backups upgrade using the same configured public key',async()=>{
 const {createDictionaryClient,reviewedUpgrade}=await import('../content.mjs');
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const original=structuredClone(reviewedLessons.apple),oldRecord=structuredClone(reviewedContent.find(r=>r.id===original.reviewId&&r.version===original.reviewVersion));
 const signed=await sealMaterial({content:original,record:oldRecord},pair.privateKey,publicKey);
 const word={id:'w',surface:'apple',normalized:'apple',content:signed};let paid=0;
 const lookup=createDictionaryClient({servicePublicKeys:[publicKey]},{lessons:{apple:signed},reviews:[],fetcher:()=>{paid++;throw Error('No request expected')}});
 assert.equal((await lookup(word,{requestId:'r'})).status,'ready');assert.equal(paid,0);
 const next={...original,reviewId:'signed-upgrade',reviewVersion:'next',exampleTranslation:'我吃一个苹果。'};
 const record={...oldRecord,id:next.reviewId,version:next.reviewVersion,digest:await contentDigest(next),supersedes:[{id:oldRecord.id,version:oldRecord.version}]};
 assert.deepEqual(await reviewedUpgrade(word,{apple:next},[record],[publicKey]),next);
 assert.equal(await reviewedUpgrade(word,{apple:next},[record],[]),null);
});
