import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectLessonQuality} from './lesson-quality.mjs';
const lesson={word:'record',targetSense:'记录',partOfSpeech:'verb',cueEn:'to store information',definitionEn:'To store information for later use.',definitionZh:'记录信息。',examples:[{en:'Record the date.',zh:'记下日期。'},{en:'We record the meeting.',zh:'我们录制会议。'},{en:'It records the temperature.',zh:'它记录温度。'}],usage:[{en:'record something',zh:'记录某事。'}],forms:[],confusion:[],explanationZh:'作为动词，表示把信息保存下来，以便以后查阅。'};
test('record output with AI IPA is rejected even inside a long Chinese explanation',()=>{
  const r=inspectLessonQuality({...lesson,explanationZh:'动词读音 /rɪˈkɔːd/，名词 /ˈrek.ɔːd/。'});
  assert.equal(r.acceptable,false);assert(r.issues.some(x=>x.code==='GENERATED_PHONETICS'));
});
test('missing Chinese, repeated examples and answer-bearing cues cannot pass mechanical quality checks',()=>{
  for(const [patch,code] of [[{confusion:[{word:'note',differenceZh:'A different kind of recording.'}]},'CHINESE_REQUIRED'],[{examples:[lesson.examples[0],lesson.examples[0],lesson.examples[0]]},'DUPLICATE_EXAMPLES'],[{cueEn:'A way to record data'},'ANSWER_IN_CUE']]){
    const r=inspectLessonQuality({...lesson,...patch});assert.equal(r.acceptable,false);assert(r.issues.some(x=>x.code===code));
  }
});
test('mechanical success still explicitly requires semantic review',()=>{const r=inspectLessonQuality(lesson);assert.equal(r.acceptable,true);assert.equal(r.semanticReviewed,false);});
test('Latin phonetic notations are rejected while normal slashes and hyphens remain allowed',()=>{
 for(const ipa of ['/juː/','/ju/','[ju]']){
  const r=inspectLessonQuality({...lesson,word:'you',explanationZh:'you 的读音为 '+ipa+'。'});
  assert.equal(r.acceptable,false,ipa);assert(r.issues.some(x=>x.code==='GENERATED_PHONETICS'));
 }
 const r=inspectLessonQuality({...lesson,explanationZh:'作动词时可用 record sth / record a meeting。well-known 含连字符。'});
 assert.equal(r.acceptable,true);
 for(const explanationZh of ['代词 he/she/it 后使用单数动词。','冠词 a/an/the 用于名词前。'])assert.equal(inspectLessonQuality({...lesson,explanationZh}).acceptable,true);
 assert.equal(inspectLessonQuality({...lesson,explanationZh:'请比较 /ju/。'}).acceptable,false);
 assert.equal(inspectLessonQuality({...lesson,explanationZh:'请比较 [ju]。'}).acceptable,false);
});
