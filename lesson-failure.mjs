// Bounded metadata for the existing authenticated lookup; no internal snapshots.
const stages={REVIEW_ROUND_LIMIT:['review'],REVISION_UNCHANGED:['review'],DICTIONARY_AUDIO_MISSING:['dictionary'],GENERATION_UNCERTAIN:['generation','correction'],PROGRAM_QUALITY_REJECTED:['quality','correction'],CONTENT_REJECTED:['review'],REVIEW_UNCERTAIN:['review']};
const checks=new Set(['INVALID_LESSON','GENERATED_PHONETICS','CHINESE_REQUIRED','EXPLANATION_LANGUAGE','DICTIONARY_POS_MISMATCH','TARGET_FORM_REQUIRED','DUPLICATE_EXAMPLES','ANSWER_IN_CUE','UNVERIFIED_ETYMOLOGY','TEACHING_LAYERS_INCOMPLETE']);
const roots=new Set(['word','targetSense','partOfSpeech','cueEn','definitionEn','definitionZh','explanationZh','examples','usage','forms','confusion']);
const field=value=>typeof value==='string'&&value.length<=80&&roots.has(value.split(/[.[]/u)[0])&&/^[a-zA-Z]+(?:\[(?:[0-9]|1[01])\])?(?:\.[a-zA-Z]+)?$/u.test(value);
export function publicLessonFailure(value){
 if(!value||!Object.hasOwn(stages,value.code)||!stages[value.code].includes(value.stage))return undefined;
 const result={stage:value.stage,code:value.code};
 if(['REVIEW_ROUND_LIMIT','REVISION_UNCHANGED'].includes(value.code)&&Number.isInteger(value.rounds)&&value.rounds>=1&&value.rounds<=4){result.rounds=value.rounds;result.needsAttention=true;}
 if(Array.isArray(value.checks))result.checks=[...new Set(value.checks.filter(x=>checks.has(x)))].slice(0,6);
 if(Array.isArray(value.issues))result.issues=value.issues.filter(x=>x&&field(x.field)&&typeof x.reasonZh==='string'&&x.reasonZh.trim()&&x.reasonZh.length<=400&&!/[\u0000-\u001f]/u.test(x.reasonZh)).slice(0,4).map(x=>({field:x.field,reasonZh:x.reasonZh}));
 return result;
}
