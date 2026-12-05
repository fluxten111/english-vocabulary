import {contentDigest} from '../content.mjs';
const normalize=s=>s.trim().replace(/\s+/g,' ').toLowerCase();
export function reviewDictionary(candidate){
 const d=Object.fromEntries(['entryId','senseId','partOfSpeech','definition'].map(k=>[k,candidate[k]]));
 d.examples=[];let characters=0;
 for(const example of candidate.examples||[]){
  if(typeof example!=='string'||!example.trim()||example.length>500||characters+example.length>2000)continue;
  d.examples.push(example);characters+=example.length;if(d.examples.length===16)break;
 }
 if(candidate.contrastSenses?.length)d.contrastSenses=candidate.contrastSenses;
 return d;
}
export function reviewFields(lesson){
 const fields={};
 for(const k of ['word','targetSense','partOfSpeech','cueEn','definitionEn','definitionZh','explanationZh'])if(typeof lesson[k]==='string')fields[k]=lesson[k];
 for(const [name,keys]of [['examples',['en','zh']],['usage',['en','zh']],['forms',['form','noteZh']],['confusion',['word','differenceZh']]])
  for(const [i,row]of (lesson[name]||[]).entries())for(const k of keys)if(typeof row[k]==='string')fields[`${name}[${i}].${k}`]=row[k];
 return fields;
}
export const translationFields=lesson=>Object.keys(reviewFields(lesson)).filter(k=>k.endsWith('Zh')||k.endsWith('.zh'));
export function validBackTranslations(rows,lesson){
 const expected=translationFields(lesson),text=x=>typeof x==='string'&&x.trim()&&x.length<=1800&&/[A-Za-z]/.test(x);
 return expected.length>0&&Array.isArray(rows)&&rows.length===expected.length&&new Set(rows.map(x=>x?.field)).size===expected.length&&
  rows.every(x=>x&&Object.keys(x).length===3&&expected.includes(x.field)&&text(x.backTranslationEn)&&text(x.literalMeaningEn));
}
export const reviewRequestDigest=input=>contentDigest({word:input.word,dictionary:reviewDictionary(input.candidate),draft:input.generated.lesson,generationModel:input.generated.model||null,auditMode:input.auditMode,priorIssues:input.priorIssues||[],backTranslations:input.backTranslations||[]});
const protocolIssue={field:'reviewProtocol',reasonZh:'审核意见未能可靠对应原文或与词典原例冲突，需复核审核结论。',suggestionZh:'保留原教材，重新核对完整词典证据与原文字段，不直接重写。'};
export function checkFocusedReview(result,input){
 const translation=input.auditMode==='translation'||input.auditMode==='translation_recheck';
 const comprehensive=input.auditMode==='comprehensive';
 const validText=x=>typeof x==='string'&&x.trim()&&x.length<=2000;
 const uncertain=()=>({approved:false,verdict:'uncertain',issues:[protocolIssue],revisionAllowed:false,needsRecheck:input.auditMode==='meaning'||input.auditMode==='translation'});
 if(!result||Object.keys(result).length!==(comprehensive?4:translation?3:2)||!['approved','rejected','uncertain'].includes(result.verdict)||!Array.isArray(result.issues)||result.issues.length>(comprehensive?4:6)||
   (result.verdict==='approved')!==(result.issues.length===0))return uncertain();
 const fields=reviewFields(input.generated.lesson);
 if(comprehensive&&(!Array.isArray(result.checkedFields)||result.checkedFields.length!==Object.keys(fields).length||
   new Set(result.checkedFields).size!==result.checkedFields.length||!result.checkedFields.every(key=>typeof key==='string'&&Object.hasOwn(fields,key))))return uncertain();
 if(!result.issues.every(i=>i&&Object.keys(i).length===4&&['field','quote','reasonZh','suggestionZh'].every(k=>validText(i[k]))&&
   Object.hasOwn(fields,i.field)&&fields[i.field].includes(i.quote)&&
   (!translation||i.field.endsWith('Zh')||i.field.endsWith('.zh'))&&
   (!comprehensive||['quote','reasonZh','suggestionZh'].every(key=>i[key].length<=100))))return uncertain();
 if(comprehensive){
  const expected=['definitionZh','explanationZh'].filter(key=>Object.hasOwn(fields,key)),rows=result.checks;
  if(!expected.length||!Array.isArray(rows)||rows.length!==expected.length||new Set(rows.map(c=>c?.field)).size!==expected.length||
    !rows.every(c=>c&&Object.keys(c).length===4&&expected.includes(c.field)&&['equivalent','mismatch','uncertain'].includes(c.judgment)&&
      ['backTranslationEn','comparisonEn'].every(key=>validText(c[key])&&c[key].length<=900&&/[A-Za-z]/.test(c[key])&&!/\p{Script=Han}/u.test(c[key]))))return uncertain();
  if(rows.some(c=>(c.judgment!=='equivalent')!==result.issues.some(i=>i.field===c.field))||
    rows.some(c=>c.judgment==='uncertain')&&result.verdict!=='uncertain'||
    rows.some(c=>c.judgment==='mismatch')&&result.verdict==='approved')return uncertain();
 }
 if(translation){
  const expected=translationFields(input.generated.lesson),rows=result.checks;
  if(!expected.length||!Array.isArray(rows)||rows.length!==expected.length||new Set(rows.map(c=>c?.field)).size!==expected.length||
    !rows.every(c=>c&&Object.keys(c).length===4&&expected.includes(c.field)&&['equivalent','mismatch','uncertain'].includes(c.judgment)&&
      ['backTranslationEn','comparisonEn'].every(k=>validText(c[k])&&c[k].length<=1800&&/[A-Za-z]/.test(c[k]))))return uncertain();
  if(input.backTranslations&&rows.some(c=>c.backTranslationEn!==input.backTranslations.find(x=>x.field===c.field)?.backTranslationEn))return uncertain();
  const verdict=rows.some(c=>c.judgment==='uncertain')?'uncertain':rows.some(c=>c.judgment==='mismatch')?'rejected':'approved';
  if(result.verdict!==verdict||rows.some(c=>(c.judgment!=='equivalent')!==result.issues.some(i=>i.field===c.field)))return uncertain();
 }
 // Exact source examples are positive usage evidence. A contradictory rejection
 // requires a separate recheck, not automatic approval or rewriting the source.
 if(!translation&&result.issues.some(i=>/^examples\[\d+\]\.en$/.test(i.field)&&
   reviewDictionary(input.candidate).examples.some(s=>normalize(s)===normalize(fields[i.field]))))return uncertain();
 return {approved:result.verdict==='approved',verdict:result.verdict,
  issues:result.issues.map(({field,reasonZh,suggestionZh})=>({field,reasonZh,suggestionZh})),
  revisionAllowed:result.verdict==='rejected',needsRecheck:false};
}
export async function runSemanticReview(input,request,{singlePlusReview=false}={}){
 const placeholders=(input.generated?.lesson?.usage||[]).flatMap((row,index)=>typeof row.en==='string'&&/\[[^\]\r\n]{1,80}\]/u.test(row.en)?[{field:`usage[${index}].en`,reasonZh:'新教材搭配仍是占位模板，未形成可直接核对中英文关系的具体表达。',suggestionZh:'保留原稿，改用包含目标词的自然短语或短句；中文准确说明词序、主宾角色及主动被动。'}]:[]).slice(0,4);
 if(placeholders.length)return {approved:false,method:'rules',verdict:'rejected',issues:placeholders,revisionAllowed:true,
  evidence:'concrete-usage-v1:'+await contentDigest({word:input.word,lesson:input.generated.lesson,issues:placeholders})};
 const trail=[];
 const get=async(auditMode,priorIssues=[],backTranslations=[])=>{
  const req={...input,auditMode,priorIssues,backTranslations},r=await request(req);
  if(!r||r.method!=='ai'||r.auditMode!==auditMode||r.inputDigest!==await reviewRequestDigest(req))return {approved:false,verdict:'uncertain',issues:[protocolIssue],revisionAllowed:false,needsRecheck:false};
  trail.push(r);return r;
 };
 if(singlePlusReview){
  const final=await get('comprehensive');
  return {approved:final.approved===true,method:'ai',verdict:final.verdict||'uncertain',issues:final.issues||[protocolIssue],revisionAllowed:final.revisionAllowed===true,
   reviewedBy:'Qwen Plus independent comprehensive request',reviewedAt:new Date().toISOString(),auditTrail:trail,
   evidence:'independent-comprehensive-review:'+await contentDigest({word:input.word,lesson:input.generated.lesson,steps:trail.map(r=>({mode:r.auditMode,evidence:r.evidence,inputDigest:r.inputDigest}))})};
 }
 let meaning=await get('meaning');
 if(meaning.needsRecheck){
  const prior=Array.isArray(meaning.rawReview?.issues)?meaning.rawReview.issues:meaning.issues;
  const bounded=prior.slice(0,6).map(row=>Object.fromEntries(['field','quote','reasonZh','suggestionZh'].filter(k=>typeof row?.[k]==='string').map(k=>[k,row[k].slice(0,1000)])));
  meaning=await get('meaning_recheck',bounded);
 }
 let final=meaning;
 if(meaning.approved){
  const blind=await get('blind_translation');
  final=blind.valid===true&&validBackTranslations(blind.translations,input.generated.lesson)?await get('translation',[],blind.translations):{verdict:'uncertain',issues:[protocolIssue],revisionAllowed:false};
  if(final.needsRecheck){
   const fields=reviewFields(input.generated.lesson),raw=final.rawReview;
   const prior=(raw?.checks||[]).filter(x=>x?.judgment!=='equivalent'&&typeof fields[x?.field]==='string').slice(0,6).map(x=>({field:x.field,quote:fields[x.field].slice(0,1000),reasonZh:String(x.comparisonEn||'逐项对照与总判断不一致。').slice(0,1000),suggestionZh:'复核这项差异是否为实质错误；不要为通过而改写正确内容。'}));
   const rechecked=await get('translation_recheck',prior,blind.translations);
   // A malformed first decision may be clarified into a rejection, never
   // rerolled into approval. Genuine uncertainty still cannot authorize edits.
   final=rechecked.verdict==='rejected'&&rechecked.revisionAllowed?rechecked:{verdict:'uncertain',issues:[protocolIssue],revisionAllowed:false};
  }
 }
 const approved=!!meaning.approved&&!!final.approved&&trail.at(-1)?.auditMode==='translation';
 return {approved,method:'ai',verdict:approved?'approved':final.verdict||'uncertain',
  issues:approved?[]:final.issues||[protocolIssue],revisionAllowed:!approved&&final.revisionAllowed===true,
  reviewedBy:'Qwen independent meaning and translation requests',reviewedAt:new Date().toISOString(),
  evidence:'independent-dual-review:'+await contentDigest({word:input.word,lesson:input.generated.lesson,steps:trail.map(r=>({mode:r.auditMode,evidence:r.evidence,inputDigest:r.inputDigest}))}),
  auditTrail:trail};
}
