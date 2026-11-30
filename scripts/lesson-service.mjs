import {norm} from '../core.mjs';
import {contentDigest,checkReviewedContent} from '../content.mjs';
import {audioUrl} from '../dictionary-provider.mjs';
import {prepareLesson} from './prepare-lesson.mjs';
import {compileReviewedMaterial} from './lesson-material.mjs';
// Backend orchestration: providers and the admission decision are explicit dependencies.
// No default reviewer, implicit paid retry, client secret or preselected word whitelist.
export function createLessonService({inspect,generate,review,store,policyVersion}){
 if(![inspect,generate,review].every(x=>typeof x==='function')||!store||typeof policyVersion!=='string'||!policyVersion.trim())throw Error('ADMISSION_POLICY_REQUIRED');
 const pending=new Map();let queue=Promise.resolve();
 async function prepare(word,signal){
  const live=()=>{if(signal?.aborted)throw Error('CANCELLED');};live();
  const raw=await inspect(word);
  live();
  const candidates=(raw?.candidates||[]).filter(c=>(norm(c.headword||'')===word||c.matchedForm===word)&&c.definition&&c.partOfSpeech);
  if(!candidates.length)return {status:'not_found',reason:'词典未找到匹配词条，请检查拼写。'};
  const candidate=candidates.find(c=>c.pronunciations?.some(p=>p.accent==='US'&&p.ipa&&p.audioId&&p.url===audioUrl(p.audioId)));
  if(!candidate)return {status:'review_required',reason:'已找到词义，但还没有这个词义对应的可靠原音。'};
  const fingerprint=await contentDigest({candidate,policyVersion});
  const identity={word,senseId:candidate.senseId,accent:'US',difficulty:'basic',version:'admission-20261130.1-'+fingerprint};
  const existing=await store.get(identity);
  if(existing?.value.status==='ready'){
   await checkReviewedContent({normalized:word},existing.value.content,[existing.value.record]);
   return structuredClone(existing.value);
  }
  const draft=await prepareLesson(word,candidate.definition,{candidate,store,generate:input=>{live();return generate(input,{signal});}});
  live();
  const generated=draft.value.generated;
  if(generated.status!=='review_required')return {status:'review_required',reason:'生成内容未通过质量检查，保留词表，未进入学习。'};
  let rejected;
  try{const row=await store.getOrCreate(identity,async()=>{
   live();
   const decision=await review({word,candidate,generated},{signal});
   if(!decision?.approved){rejected=decision||{approved:false};throw Error('REVIEW_REQUIRED');}
   const pronunciation=candidate.pronunciations.find(p=>p.accent==='US'&&p.ipa&&p.url===audioUrl(p.audioId));
   const compiled=await compileReviewedMaterial(word,candidate,generated,{...decision,audioId:pronunciation.audioId});
   if(decision.method==='ai')compiled.record.method='ai';
   return {status:'ready',...compiled,reviewEvidence:decision};
  });
  if(row.value.status==='ready')await checkReviewedContent({normalized:word},row.value.content,[row.value.record]);
  return structuredClone(row.value);
  }catch(error){
   if(error.message!=='REVIEW_REQUIRED')throw error;
   await store.getOrCreate({...identity,version:'review-result-'+fingerprint+'-'+crypto.randomUUID()},async()=>({decision:rejected,at:new Date().toISOString()}));
   return {status:'review_required',reason:'生成讲解仍需核对，未作为合格教材使用。'};
  }
 }
 function lookup(input,{signal}={}){
  if(typeof input!=='string'||input.length>100||!/^[a-zA-Z]+(?:[ '\-’][a-zA-Z]+)*$/.test(norm(input)))return Promise.reject(Error('INVALID_WORD'));
  const word=norm(input);if(pending.has(word))return pending.get(word);
  const job=queue.then(()=>prepare(word,signal)).finally(()=>pending.delete(word));queue=job.catch(()=>{});pending.set(word,job);return job;
 }
 return {lookup};
}

