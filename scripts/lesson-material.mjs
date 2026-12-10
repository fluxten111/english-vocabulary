import {norm} from '../core.mjs';
import {contentDigest,checkReviewedContent} from '../content.mjs';
import {audioUrl} from '../dictionary-provider.mjs';
import {inspectLessonQuality} from '../lesson-quality.mjs';
async function buildLessonContent(word,candidate,generated,audioId){
  const lesson=generated?.lesson;
  if(generated?.status!=='review_required'||!inspectLessonQuality(lesson).acceptable||norm(lesson.word)!==norm(word)||
    (norm(candidate?.headword||'')!==norm(word)&&candidate?.matchedForm!==norm(word))||
    norm(candidate.partOfSpeech)!==norm(lesson.partOfSpeech))throw Error('INVALID_MATERIAL');
  const pronunciation=candidate.pronunciations?.find(p=>p.audioId===audioId&&p.accent==='US');
  if(!pronunciation?.ipa||pronunciation.url!==audioUrl(pronunciation.audioId))throw Error('INVALID_DICTIONARY_AUDIO');
  const version='2026-11-30.1';
  const textSource=generated.authoring==='editor_revision'?'AI文字修订 · 独立核对所选词义':'千问文字 · 独立核对所选词义';
  const content={checked:true,entryId:candidate.entryId,senseId:candidate.senseId,reviewVersion:version,
    cue:lesson.cueEn,ipa:pronunciation.ipa,ipaAccent:'US',ipaSource:'Merriam-Webster Learner’s Dictionary · '+candidate.senseId,
    audio:{kind:'dictionary',id:pronunciation.audioId,url:pronunciation.url,source:'Merriam-Webster Learner’s Dictionary',accent:'US',license:'© Merriam-Webster · 原站录音'},
    definition:lesson.definitionEn,definitionSource:textSource,chinese:lesson.definitionZh,chineseSource:textSource,
    example:lesson.examples[0].en,exampleTranslation:lesson.examples[0].zh,exampleSource:textSource,
    partOfSpeech:candidate.partOfSpeech,usage:lesson.usage[0].en,usageSource:textSource,
    details:{schema:1,explanationZh:lesson.explanationZh,examples:lesson.examples.slice(1),usage:lesson.usage,forms:lesson.forms,confusion:lesson.confusion}};
  content.reviewId='v012-'+await contentDigest({word:norm(word),content});
  return content;
}
export async function lessonReviewId(word,candidate,generated,audioId){
  return (await buildLessonContent(word,candidate,generated,audioId)).reviewId;
}
export async function compileReviewedMaterial(word,candidate,generated,review){
  if(!review?.approved||typeof review.reviewedBy!=='string'||!review.reviewedBy.trim()||!Number.isFinite(Date.parse(review.reviewedAt))||!review.evidence)throw Error('REVIEW_REQUIRED');
  const content=await buildLessonContent(word,candidate,generated,review.audioId);
  const {reviewId,reviewVersion:version}=content;
  const record={id:reviewId,version,normalizedForm:norm(word),provider:'merriam-webster/learners',entryId:content.entryId,senseId:content.senseId,
    accent:'US',reviewedBy:review.reviewedBy,reviewedAt:review.reviewedAt,reviewEvidence:review.evidence,digest:await contentDigest(content)};
  await checkReviewedContent({normalized:norm(word)},content,[record]);return {content,record};
}
