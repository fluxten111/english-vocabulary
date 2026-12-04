import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectLessonQuality} from './lesson-quality.mjs';
const lesson={word:'record',targetSense:'记录',partOfSpeech:'verb',cueEn:'to store information',definitionEn:'To store information for later use.',definitionZh:'记录信息。',examples:[{en:'Record the date.',zh:'记下日期。'},{en:'We record the meeting.',zh:'我们录制会议。'},{en:'It records the temperature.',zh:'它记录温度。'}],usage:[{en:'record something',zh:'记录某事。'}],forms:[],confusion:[],explanationZh:'作为动词，表示把信息保存下来，以便以后查阅。'};
// Grammar meaning is deliberately outside this mechanical gate. A structural pass
// must never be reported as semantic approval, for true OR false advice.
const requireSemanticReview=explanationZh=>{const q=inspectLessonQuality({...lesson,explanationZh});assert.equal(q.acceptable,true,explanationZh);assert.equal(q.semanticReviewed,false,explanationZh);};
test('mandatory article claims require independent semantic judgment, never program approval',()=>{
 for(const text of ['注意 lantern 是可数名词，单数前需加冠词 a 或 the，复数直接加 s。','作为可数名词，单数形式前必须使用冠词 a/an/the。','单数名词前需要带冠词。','单数可数名词通常需要限定词，例如 a/an/the、my 或 this。','单数名词前不一定需要加冠词，也可使用 my。','在本例中，单数名词前需加冠词 a，表示一盏灯。','单数名词前无需加冠词的说法也不适用于所有场景。'])requireSemanticReview(text);
});
test('negated, disputed and mixed article claims do not get a semantic verdict from regex',()=>{
 for(const text of ['单数可数名词前不总是需要加冠词，例如 my lantern 和 this lantern 都不用冠词。','单数名词前不是必须加冠词，可以说 my lantern。','“单数名词前必须加冠词”这个说法是错误的。','并非所有名词都需要冠词，但单数名词前必须加冠词。'])requireSemanticReview(text);
});
test('conditions, synonymous scopes and quoted refutations retain complete text for independent review',()=>{
 for(const text of ['在没有其他限定词时，单数可数名词前需要加冠词。','单数可数名词在没有其他限定词时需要加冠词。','“单数名词前必须加冠词”，这种说法是错误的。','单数名词前通常需要加冠词，也可以用 my 或 this。','在 carry a lantern 这个搭配中，单数名词前需加冠词 a，表示一盏灯。'])requireSemanticReview(text);
});
test('dictionary POS mismatch and derived-only adjective examples or usages are blocked before semantic approval',()=>{
 const c={partOfSpeech:'adjective'},draft={...lesson,word:'reliable',partOfSpeech:'adjective',examples:[{en:'She is reliable.',zh:'她很可靠。'},{en:'This is a reliable car.',zh:'这是辆可靠的车。'},{en:'We need a reliable driver.',zh:'我们需要可靠的司机。'}],usage:[{en:'a reliable worker',zh:'可靠的员工'}]};
 assert.equal(inspectLessonQuality(draft,c).acceptable,true);
 for(const [patch,code] of [[{partOfSpeech:'noun'},'DICTIONARY_POS_MISMATCH'],[{examples:[draft.examples[0],draft.examples[1],{en:'We value reliability.',zh:'我们重视可靠性。'}]},'TARGET_FORM_REQUIRED'],[{usage:[{en:'rely on someone',zh:'依靠某人'}]},'TARGET_FORM_REQUIRED']]){
  const q=inspectLessonQuality({...draft,...patch},c);assert.equal(q.acceptable,false);assert(q.issues.some(i=>i.code===code));
 }
 const hyphen={...draft,word:'well-known',examples:draft.examples.map((e,i)=>({en:['She is well-known.','A well-known writer arrived.','The place is well-known.'][i],zh:e.zh})),usage:[{en:'a well-known writer',zh:'著名作家'}]};
 assert.equal(inspectLessonQuality(hyphen,c).acceptable,true);
 assert.equal(inspectLessonQuality(lesson,{partOfSpeech:'verb'}).acceptable,true,'genuine verb inflection still allowed');
});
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
test('new-generation Chinese explanation format rejects mixed English without editing or declaring semantics',()=>{
 for(const explanationZh of ['常见搭配 graze in a meadow 表示在草地上放牧。','这个 café 用法需要另行解释。','这里用 Ａ 表示一个。']){
  const draft={...lesson,explanationZh},before=structuredClone(draft);
  const q=inspectLessonQuality(draft,undefined,{chineseExplanationOnly:true});
  assert.equal(q.acceptable,false);assert(q.issues.some(x=>x.code==='EXPLANATION_LANGUAGE'));
  assert.equal(q.semanticReviewed,false);assert.deepEqual(draft,before);
  assert.equal(inspectLessonQuality(draft).acceptable,true,'legacy format keeps its original checks');
 }
 const q=inspectLessonQuality(lesson,undefined,{chineseExplanationOnly:true});
 assert.equal(q.acceptable,true);assert.equal(q.semanticReviewed,false);assert.equal(lesson.examples[0].en,'Record the date.');
});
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

test('grammar placeholders in teaching patterns are not mistaken for generated IPA',()=>{
 for(const placeholder of ['noun','verb','adjective','adverb','pronoun','subject','object']){
  const value={...lesson,usage:[{en:'record + ['+placeholder+']',zh:'按词性填入相应内容。'}]};
  assert.equal(inspectLessonQuality(value).acceptable,true,placeholder);
 }
 for(const explanationZh of ['音标为 [noun]。','IPA: [verb]','读音 [ju]。','请比较 [rekord]。','请比较 /noun/。','读音写作 [noun]。','发音可记为 [verb]。','英语读音是 pronounced as [object]。']){
  assert.equal(inspectLessonQuality({...lesson,explanationZh}).acceptable,false,explanationZh);
 }
 for(const en of ['pronounced as [noun]','pronunciation is [verb]','IPA [object]','Pronounce record as [verb].','The phonetics are [noun].','Pronouncing it as [object].','The transcriptions are [verb].','It sounds like [noun].'])assert.equal(inspectLessonQuality({...lesson,usage:[{en,zh:'发音提示。'}]}).acceptable,false,en);
});
