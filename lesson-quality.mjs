import {norm} from './core.mjs';
// Deliberately conservative mechanical checks, never a claim of semantic accuracy.
export function inspectLessonQuality(lesson){
  const issues=[],add=(code,message)=>issues.push({code,message});
  if(!lesson||typeof lesson!=='object')return {acceptable:false,semanticReviewed:false,issues:[{code:'INVALID_LESSON',message:'内容结构不完整。'}]};
  const text=JSON.stringify(lesson);
  const latinPhonetics=/(?:音标|读音|发音|IPA|pronunciation|pronounced)\s*(?:为|是|[:：])?\s*(?:\/[a-z.]{1,30}\/|\[[a-z.]{1,30}\])/iu;
  const standalonePhonetics=/(?:^|[\s"'：:（(])(?:\/[a-z.]{1,30}\/|\[[a-z.]{1,30}\])(?=$|[\s"'，。；;：:）).])/iu;
  if(/[əɪʊɔæɑɒʌɜɚɝʃʒθðŋˈˌːˑ]/u.test(text)||latinPhonetics.test(text)||standalonePhonetics.test(text))add('GENERATED_PHONETICS','发音和音标必须取自词典，不能由AI编写。');
  const chinese=[lesson.definitionZh,lesson.explanationZh,...(lesson.examples||[]).map(x=>x.zh),...(lesson.usage||[]).map(x=>x.zh),...(lesson.forms||[]).map(x=>x.noteZh),...(lesson.confusion||[]).map(x=>x.differenceZh)];
  if(chinese.some(x=>typeof x!=='string'||!/[\u3400-\u9fff]/u.test(x)))add('CHINESE_REQUIRED','中文讲解或译文缺失。');
  const examples=(lesson.examples||[]).map(x=>typeof x.en==='string'?norm(x.en):'');
  if(examples.length!==3||new Set(examples).size!==3||examples.includes(''))add('DUPLICATE_EXAMPLES','需要三条不同的自然例句及译文。');
  if(typeof lesson.word==='string'&&typeof lesson.cueEn==='string'&&norm(lesson.cueEn).includes(norm(lesson.word)))add('ANSWER_IN_CUE','默认情境提示不能含答案拼写。');
  if(/词源|源自拉丁|源自希腊/u.test(lesson.explanationZh||''))add('UNVERIFIED_ETYMOLOGY','未经核实的词源不进入教材。');
  return {acceptable:issues.length===0,issues,semanticReviewed:false};
}
