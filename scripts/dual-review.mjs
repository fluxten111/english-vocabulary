import {canonical,contentDigest} from '../content.mjs';
import {reviewDictionary,reviewFields} from './semantic-review.mjs';
import {DUAL_REVIEW_PROMPT} from './dual-review-prompt.mjs';
export {DUAL_REVIEW_PROMPT};
export const DUAL_REVIEW_VERSION='20261210.layers.6';
const models={primary:'qwen3.7-plus-2026-05-26',secondary:'glm-5.3-flash'};
export function modelForRole(role){if(!Object.hasOwn(models,role))throw Error('INVALID_REVIEW_ROLE');return models[role];}
export const dualRequestDigest=(role,data)=>contentDigest({version:DUAL_REVIEW_VERSION,model:modelForRole(role),prompt:DUAL_REVIEW_PROMPT,data});
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2000;
function englishComparison(reason,source,field){
 // Chinese quotations may appear inside an English comparison. Literal issue
 // quotes are separately bound below; preserve every original reason verbatim.
 const comparison=reason.replace(/(?<![\p{L}\p{N}])'([^'\n]+)'(?![\p{L}\p{N}])|"([^"\n]+)"|“([^”\n]+)”|(?<![\p{L}\p{N}])‘([^’\n]+)’(?![\p{L}\p{N}])/gu,(whole,...groups)=>{
  const quote=groups.slice(0,4).find(x=>x!==undefined);
  return /\p{Script=Han}/u.test(quote)?' ':whole;
 }).replace(/\p{Script=Han}+/gu,reference=>source.includes(reference)?' ':reference);
 return !/\p{Script=Han}/u.test(comparison)&&/[A-Za-z]{2,}/u.test(comparison.replaceAll(field,''));
}
export function validateAudit(result,lesson){
 const bad=reason=>({valid:false,reason});
 if(!result||Object.keys(result).sort().join(',')!=='fieldChecks,issues,verdict'||!Array.isArray(result.fieldChecks)||!Array.isArray(result.issues)||result.issues.length>8)return bad('shape');
 const fields=reviewFields(lesson),paths=Object.keys(fields),checks=result.fieldChecks;
 if(!paths.length||checks.length!==paths.length||new Set(checks.map(x=>x?.field)).size!==paths.length||checks.some(x=>!x||Object.keys(x).sort().join(',')!=='field,judgment,reasonEn'||!Object.hasOwn(fields,x.field)||!['correct','error','uncertain'].includes(x.judgment)||!text(x.reasonEn)||!englishComparison(x.reasonEn,fields[x.field],x.field)))return bad('coverage');
 if(result.issues.some(x=>!x||Object.keys(x).sort().join(',')!=='field,quote,reasonZh,suggestionZh'||!Object.hasOwn(fields,x.field)||!['quote','reasonZh','suggestionZh'].every(k=>text(x[k]))||x.reasonZh.length>1000||x.suggestionZh.length>1000||!fields[x.field].includes(x.quote)||checks.find(c=>c.field===x.field)?.judgment==='correct'))return bad('issue_binding');
 if(checks.some(x=>x.judgment!=='correct'&&!result.issues.some(i=>i.field===x.field)))return bad('missing_issue');
 const verdict=checks.some(x=>x.judgment==='error')?'rejected':checks.some(x=>x.judgment==='uncertain')?'uncertain':'approved';
 return verdict===result.verdict?{valid:true,verdict}:bad('verdict');
}
// Providers persist billed receipts independently. This combines only responses
// bound to this exact draft, role, prompt and prior concerns; neither is truth.
export async function runDualReview(input,{request,signal}={}){
 if(signal?.aborted)throw Error('CANCELLED');
 if(typeof request!=='function'||!input?.candidate||!input.generated?.lesson||!Array.isArray(input.priorIssues||[]))throw Error('INVALID_DUAL_REVIEW_INPUT');
 const data={word:input.word,dictionary:reviewDictionary(input.candidate),draft:structuredClone(input.generated.lesson),fieldPaths:Object.keys(reviewFields(input.generated.lesson)),priorIssues:structuredClone(input.priorIssues||[])};
 const roles=['primary','secondary'];
 const replies=await Promise.allSettled(roles.map(async role=>{
  async function audit(payload){
   const digest=await dualRequestDigest(role,payload);
   if(signal?.aborted)throw Error('CANCELLED');
   const value=await request(role,structuredClone(payload),{signal});
   const validation=value?.model===modelForRole(role)&&value?.inputDigest===digest?validateAudit(value.result,data.draft):{valid:false,reason:'request_binding'};
   return {role,...value,validation};
  }
  const first=await audit(data);
  // Retry only a bound, otherwise-valid response with malformed reason language.
  // Never rewrite the lesson, change the other verdict, or hide a billed reply.
  const invalidFields=(Array.isArray(first.result?.fieldChecks)?first.result.fieldChecks:[]).filter(row=>text(row?.reasonEn)&&Object.hasOwn(reviewFields(data.draft),row.field)&&!englishComparison(row.reasonEn,reviewFields(data.draft)[row.field],row.field)).map(row=>row.field);
  if(first.validation.reason!=='coverage'||!invalidFields.length||first.result.verdict!=='approved'||first.result.issues?.length!==0)return first;
  const probe=structuredClone(first.result);
  for(const row of probe.fieldChecks)if(invalidFields.includes(row.field))row.reasonEn='Protocol language validation probe only.';
  if(!validateAudit(probe,data.draft).valid)return first;
  const final=await audit({...data,reviewProtocolCorrection:{code:'REASON_EN_LANGUAGE',fields:invalidFields,attempt:1}});
  return {...final,protocolAttempts:[first]};
 }));
 // Await both already-sent calls before returning a failure: the second receipt
 // may still be billable and must not be abandoned by Promise.all rejection.
 if(replies.some(x=>x.status==='rejected'))throw Error('DUAL_REVIEW_UNAVAILABLE');
 const auditTrail=replies.map(x=>x.value),invalid=auditTrail.some(x=>!x.validation.valid);
 const verdict=invalid||auditTrail.some(x=>x.result.verdict==='uncertain')?'uncertain':auditTrail.some(x=>x.result.verdict==='rejected')?'rejected':'approved';
 const allIssues=invalid?[{field:'reviewProtocol',reasonZh:'联合审核结果未能完整绑定当前稿件与审核角色，未放行。',suggestionZh:'保留已收费回执，核对协议后继续；不要重新生成教材来掩盖审核问题。'}]:auditTrail.flatMap(x=>x.result.issues);
 const issues=[...new Map(allIssues.map(i=>[canonical(i),structuredClone(i)])).values()];
 return {approved:verdict==='approved',verdict,method:'ai',revisionAllowed:verdict==='rejected'&&issues.length>0&&issues.length<=6,issues,auditTrail,
  reviewedBy:'Qwen3.7 Plus primary + GLM5.3 Flash secondary',reviewedAt:new Date().toISOString(),
  evidence:'independent-dual-review:'+await contentDigest({version:DUAL_REVIEW_VERSION,data,auditTrail})};
}
