import {norm} from './core.mjs';
// Deliberately conservative mechanical checks, never a claim of semantic accuracy.
export function inspectLessonQuality(lesson,dictionaryContext){
  const issues=[],add=(code,message)=>issues.push({code,message});
  if(!lesson||typeof lesson!=='object')return {acceptable:false,semanticReviewed:false,issues:[{code:'INVALID_LESSON',message:'内容结构不完整。'}]};
  const text=JSON.stringify(lesson);
  const latinPhonetics=/(?:音标|读音|发音|IPA|pronunciation|pronounced)\s*(?:为|是|[:：])?\s*(?:\/[a-z.]{1,30}\/|\[[a-z.]{1,30}\])/iu;
  const standalonePhonetics=/(?:^|[\s"'：:（(])(?:\/[a-z.]{1,30}\/|\[[a-z.]{1,30}\])(?=$|[\s"'，。；;：:）).])/iu;
  // Conventional grammar slots are not transcriptions. Explicit pronunciation
  // labels and IPA characters still inspect the unmodified text.
  const pronunciationLabel=/(?:音标|读音|发音|\b(?:ipa|pronounc\w*|pronunci\w*|sounds?|phonetic\w*|transcri\w*)\b)/iu;
  const transcriptionText=JSON.stringify({...lesson,usage:Array.isArray(lesson.usage)?lesson.usage.map(row=>({...row,en:typeof row.en==='string'&&!pronunciationLabel.test(row.en)?row.en.replace(/\[(?:noun|verb|adjective|adverb|pronoun|subject|object)\]/giu,''):row.en})):lesson.usage});
  if(/[əɪʊɔæɑɒʌɜɚɝʃʒθðŋˈˌːˑ]/u.test(text)||latinPhonetics.test(text)||standalonePhonetics.test(transcriptionText))add('GENERATED_PHONETICS','发音和音标必须取自词典，不能由AI编写。');
  const chinese=[lesson.definitionZh,lesson.explanationZh,...(lesson.examples||[]).map(x=>x.zh),...(lesson.usage||[]).map(x=>x.zh),...(lesson.forms||[]).map(x=>x.noteZh),...(lesson.confusion||[]).map(x=>x.differenceZh)];
  if(chinese.some(x=>typeof x!=='string'||!/[\u3400-\u9fff]/u.test(x)))add('CHINESE_REQUIRED','中文讲解或译文缺失。');
  // Only a simple affirmative clause is mechanically rejected. Negated, disputed
  // or qualified claims need semantic review; this is not a grammar parser.
  const articleRule=chinese.filter(x=>typeof x==='string').flatMap(x=>x.split(/[。！？\n]/u))
    // Preserve sentence-level conditions and quotations. Only explicit contrast
    // boundaries are separated; a comma alone never discards a qualifier.
    .filter(sentence=>!/[“”‘’"'「」]|限定词|物主|指示词|如果|除非|条件|本例|本句|这个例句|该例句|在.+时/u.test(sentence))
    .flatMap(sentence=>sentence.split(/但是?|然而/u)).some(clause=>
    /单数[^。！？；;，,\n]{0,40}(?:必须|一定要|需要?|应该?)[^。！？；;，,\n]{0,12}(?:加|使用|带|用|有)[^。！？；;，,\n]{0,12}冠词/u.test(clause)&&
    !/(?:不|无|未|否|错误|通常|一般|往往|常常|大多|有时|可能|可以|取决于)/u.test(clause));
  if(articleRule)add('UNSCOPED_ARTICLE_RULE','不能把单数可数名词的限定词要求写成必须加冠词；my/this等也可作限定词，或仅解释具体例句。');
  const examples=(lesson.examples||[]).map(x=>typeof x.en==='string'?norm(x.en):'');
  if(dictionaryContext?.partOfSpeech&&norm(lesson.partOfSpeech||'')!==norm(dictionaryContext.partOfSpeech))add('DICTIONARY_POS_MISMATCH','讲解词性与本次词典词义不一致。');
  // Fixed-form teaching rows demonstrate the headword itself, not a derivation.
  // Noun/verb inflections still require the independent semantic reviewer.
  if(['adjective','adverb','preposition','pronoun','conjunction','determiner','interjection'].includes(norm(dictionaryContext?.partOfSpeech||''))&&typeof lesson.word==='string'){
    const escaped=norm(lesson.word).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const target=new RegExp(`(^|[^a-z])${escaped}(?=$|[^a-z])`,'i');
    if([...examples,...(lesson.usage||[]).map(x=>x.en)].some(x=>typeof x!=='string'||!target.test(x)))add('TARGET_FORM_REQUIRED','例句与搭配须直接示范当前词形；相关派生词应另列。');
  }
  if(examples.length!==3||new Set(examples).size!==3||examples.includes(''))add('DUPLICATE_EXAMPLES','需要三条不同的自然例句及译文。');
  if(typeof lesson.word==='string'&&typeof lesson.cueEn==='string'&&norm(lesson.cueEn).includes(norm(lesson.word)))add('ANSWER_IN_CUE','默认情境提示不能含答案拼写。');
  if(/词源|源自拉丁|源自希腊/u.test(lesson.explanationZh||''))add('UNVERIFIED_ETYMOLOGY','未经核实的词源不进入教材。');
  return {acceptable:issues.length===0,issues,semanticReviewed:false};
}
