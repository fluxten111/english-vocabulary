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

