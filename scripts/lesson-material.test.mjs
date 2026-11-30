import {test} from 'node:test';import assert from 'node:assert/strict';
import {compileReviewedMaterial} from './lesson-material.mjs';import {checkReviewedContent} from '../content.mjs';
const candidate={entryId:'ice',senseId:'ice#1',headword:'ice',partOfSpeech:'noun',definition:'Frozen water.',pronunciations:[{ipa:'aɪs',audioId:'ice00001',accent:'US',url:'https://media.merriam-webster.com/audio/prons/en/us/mp3/i/ice00001.mp3'}]};
const generated={status:'review_required',checked:false,model:'test',lesson:{word:'ice',partOfSpeech:'noun',definitionEn:'Frozen water.',definitionZh:'冰',cueEn:'Water that has frozen solid.',targetSense:'冰',examples:[{en:'The ice melted.',zh:'冰融化了。'},{en:'There is ice on the lake.',zh:'湖面有冰。'},{en:'Put some ice in the glass.',zh:'往杯子里放一些冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'}],forms:[],confusion:[],explanationZh:'通常为不可数名词，可以用量词表示数量。'}};
const review={approved:true,reviewedBy:'independent reviewer test',reviewedAt:'2026-11-30T08:00:00Z',evidence:'test fixture only',audioId:'ice00001'};
test('unreviewed generation never becomes ready and wrong-word/audio/sense cannot be combined',async()=>{
  for(const [c,g,r]of [[candidate,generated,null],[{...candidate,headword:'water'},generated,review],[candidate,{...generated,status:'quality_rejected'},review],[candidate,generated,{...review,audioId:'other'}]])
    await assert.rejects(()=>compileReviewedMaterial('ice',c,g,r));
});
test('reviewed materials keep dictionary audio/IPA, bind details in digest and survive the original check gate',async()=>{
  const {content,record}=await compileReviewedMaterial('ice',candidate,generated,review);
  assert.equal(content.ipa,'aɪs');assert.equal(content.audio.id,'ice00001');assert.equal(content.details.explanationZh,generated.lesson.explanationZh);
  await checkReviewedContent({id:'new-word',normalized:'ice'},content,[record]);
  const changed=structuredClone(content);changed.details.explanationZh='被篡改';await assert.rejects(()=>checkReviewedContent({normalized:'ice'},changed,[record]));
});
test('pronunciation-only corrections have distinct versions and both orders of review records preserve old and new materials',async()=>{
 const old=await compileReviewedMaterial('ice',candidate,generated,review);
 const corrected=structuredClone(candidate);corrected.pronunciations[0].ipa='ˈaɪs';
 const next=await compileReviewedMaterial('ice',corrected,generated,review);
 assert.notEqual(old.content.reviewId,next.content.reviewId);
 for(const records of [[old.record,next.record],[next.record,old.record]]){
  await checkReviewedContent({normalized:'ice'},old.content,records);
  await checkReviewedContent({normalized:'ice'},next.content,records);
 }
 assert.equal(old.content.ipa,'aɪs');
});
