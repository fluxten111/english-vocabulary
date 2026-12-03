import {contentDigest} from '../content.mjs';
const normalize=s=>s.trim().replace(/\s+/g,' ').toLowerCase();
export function reviewDictionary(candidate){
 const d=Object.fromEntries(['entryId','senseId','partOfSpeech','definition'].map(k=>[k,candidate[k]]));
 d.examples=(candidate.examples||[]).filter(x=>typeof x==='string').slice(0,4).map(x=>x.slice(0,500));return d;
}
export function reviewFields(lesson){
 const fields={};
 for(const k of ['word','targetSense','partOfSpeech','cueEn','definitionEn','definitionZh','explanationZh'])if(typeof lesson[k]==='string')fields[k]=lesson[k];
 for(const [name,keys]of [['examples',['en','zh']],['usage',['en','zh']],['forms',['form','noteZh']],['confusion',['word','differenceZh']]])
  for(const [i,row]of (lesson[name]||[]).entries())for(const k of keys)if(typeof row[k]==='string')fields[`${name}[${i}].${k}`]=row[k];
 return fields;
}
export const translationFields=lesson=>Object.keys(reviewFields(lesson)).filter(k=>k.endsWith('Zh')||k.endsWith('.zh'));
export const reviewRequestDigest=input=>contentDigest({word:input.word,dictionary:reviewDictionary(input.candidate),draft:input.generated.lesson,auditMode:input.auditMode,priorIssues:input.priorIssues||[]});
const protocolIssue={field:'reviewProtocol',reasonZh:'审核意见未能可靠对应原文或与词典原例冲突，需复核审核结论。',suggestionZh:'保留原教材，重新核对完整词典证据与原文字段，不直接重写。'};
export function checkFocusedReview(result,input){
 const validText=x=>typeof x==='string'&&x.trim()&&x.length<=2000;
 const uncertain=()=>({approved:false,verdict:'uncertain',issues:[protocolIssue],revisionAllowed:false,needsRecheck:input.auditMode==='meaning'});
 if(!result||Object.keys(result).length!==(input.auditMode==='translation'?3:2)||!['approved','rejected','uncertain'].includes(result.verdict)||!Array.isArray(result.issues)||result.issues.length>6||
   (result.verdict==='approved')!==(result.issues.length===0))return uncertain();
 const fields=reviewFields(input.generated.lesson);
 if(!result.issues.every(i=>i&&Object.keys(i).length===4&&['field','quote','reasonZh','suggestionZh'].every(k=>validText(i[k]))&&
   Object.hasOwn(fields,i.field)&&fields[i.field].includes(i.quote)&&
   (input.auditMode!=='translation'||i.field.endsWith('Zh')||i.field.endsWith('.zh'))))return uncertain();
 if(input.auditMode==='translation'){
  const expected=translationFields(input.generated.lesson),rows=result.checks;
  if(!expected.length||!Array.isArray(rows)||rows.length!==expected.length||new Set(rows.map(c=>c?.field)).size!==expected.length||
    !rows.every(c=>c&&Object.keys(c).length===4&&expected.includes(c.field)&&['equivalent','mismatch','uncertain'].includes(c.judgment)&&
      ['backTranslationEn','comparisonEn'].every(k=>validText(c[k])&&c[k].length<=1800&&/[A-Za-z]/.test(c[k]))))return uncertain();
  const verdict=rows.some(c=>c.judgment==='uncertain')?'uncertain':rows.some(c=>c.judgment==='mismatch')?'rejected':'approved';
  if(result.verdict!==verdict||rows.some(c=>(c.judgment!=='equivalent')!==result.issues.some(i=>i.field===c.field)))return uncertain();
 }
 // Exact source examples are positive usage evidence. A contradictory rejection
 // requires a separate recheck, not automatic approval or rewriting the source.
 if(input.auditMode!=='translation'&&result.issues.some(i=>/^examples\[\d+\]\.en$/.test(i.field)&&
   reviewDictionary(input.candidate).examples.some(s=>normalize(s)===normalize(fields[i.field]))))return uncertain();
 return {approved:result.verdict==='approved',verdict:result.verdict,
  issues:result.issues.map(({field,reasonZh,suggestionZh})=>({field,reasonZh,suggestionZh})),
  revisionAllowed:result.verdict==='rejected',needsRecheck:false};
}
export async function runSemanticReview(input,request){
 const trail=[];
 const get=async(auditMode,priorIssues=[])=>{
  const req={...input,auditMode,priorIssues},r=await request(req);
  if(!r||r.method!=='ai'||r.auditMode!==auditMode||r.inputDigest!==await reviewRequestDigest(req))return {approved:false,verdict:'uncertain',issues:[protocolIssue],revisionAllowed:false,needsRecheck:false};
  trail.push(r);return r;
 };
 let meaning=await get('meaning');
 if(meaning.needsRecheck){
  const prior=Array.isArray(meaning.rawReview?.issues)?meaning.rawReview.issues:meaning.issues;
  const bounded=prior.slice(0,6).map(row=>Object.fromEntries(['field','quote','reasonZh','suggestionZh'].filter(k=>typeof row?.[k]==='string').map(k=>[k,row[k].slice(0,1000)])));
  meaning=await get('meaning_recheck',bounded);
 }
 let final=meaning;
 if(meaning.approved)final=await get('translation');
 const approved=!!meaning.approved&&!!final.approved&&trail.at(-1)?.auditMode==='translation';
 return {approved,method:'ai',verdict:approved?'approved':final.verdict||'uncertain',
  issues:approved?[]:final.issues||[protocolIssue],revisionAllowed:!approved&&final.revisionAllowed===true,
  reviewedBy:'Qwen independent meaning and translation requests',reviewedAt:new Date().toISOString(),
  evidence:'independent-dual-review:'+await contentDigest({word:input.word,lesson:input.generated.lesson,steps:trail.map(r=>({mode:r.auditMode,evidence:r.evidence,inputDigest:r.inputDigest}))}),
  auditTrail:trail};
}
