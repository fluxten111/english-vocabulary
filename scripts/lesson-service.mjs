import {norm} from '../core.mjs';
import {contentDigest,checkReviewedContent} from '../content.mjs';
import {audioUrl} from '../dictionary-provider.mjs';
import {prepareLesson} from './prepare-lesson.mjs';
import {compileReviewedMaterial} from './lesson-material.mjs';
import {reviewDictionary} from './semantic-review.mjs';
import {publicLessonFailure} from '../lesson-failure.mjs';
// Backend orchestration: providers and the admission decision are explicit dependencies.
// No default reviewer, implicit paid retry, client secret or preselected word whitelist.
export function createLessonService({inspect,generate,review,revise,store,policyVersion,generationVersion,reviewVersion='20261201.1'}){
 if(![inspect,generate,review].every(x=>typeof x==='function')||!store||typeof policyVersion!=='string'||!policyVersion.trim())throw Error('ADMISSION_POLICY_REQUIRED');
 const pending=new Map();let queue=Promise.resolve();
 const blocked=(stage,code,reason,details={})=>({status:'review_required',reason,failure:publicLessonFailure({stage,code,...details})});
 const qualityFailure=(material,stage)=>blocked(material.status==='uncertain'&&stage==='quality'?'generation':stage,material.status==='uncertain'?'GENERATION_UNCERTAIN':'PROGRAM_QUALITY_REJECTED','生成或修正内容未通过检查，原稿和词表已保留。',{
  checks:(material.quality?.issues||[]).map(x=>x.code),
  issues:(material.quality?.issues||[]).filter(x=>x.code==='EXPLANATION_LANGUAGE').map(x=>({field:'explanationZh',reasonZh:x.message}))
 });
 const matches=(candidate,word)=>candidate&&(norm(candidate.headword||'')===word||candidate.matchedForm===word)&&candidate.definition&&candidate.partOfSpeech;
 const identityFor=async(word,candidate)=>({word,senseId:candidate.senseId,accent:'US',difficulty:'basic',version:'admission-20261130.1-'+await contentDigest({candidate,policyVersion})});
 async function readyFromCache(word){
  // Ready rows carry their original dictionary evidence and admission policy.
  // The store validates all row digests before exposing this local index. Old
  // rows can also be resolved using a retained draft's original candidate.
  const rows=Object.values((await store.exportBackup()).entries);
  const ready=rows.filter(row=>row.identity.word===word&&row.identity.accent==='US'&&row.identity.difficulty==='basic'&&row.value.status==='ready');
  for(const row of ready){
   let candidates=[];
   if(row.value.admission?.policyVersion===policyVersion)candidates=[row.value.admission.candidate];
   else if(!row.value.admission)candidates=rows.filter(x=>x.identity.word===word&&x.value.candidate).map(x=>x.value.candidate);
   for(const candidate of candidates){
    if(!matches(candidate,word))throw Error('INVALID_CACHE');
    const identity=await identityFor(word,candidate);
    if(!Object.keys(identity).every(key=>identity[key]===row.identity[key])){
     if(row.value.admission?.policyVersion===policyVersion)throw Error('INVALID_CACHE');
     continue;
    }
    const content=row.value.content;
    if(content?.entryId!==candidate.entryId||content.senseId!==candidate.senseId||content.partOfSpeech!==candidate.partOfSpeech||
      !candidate.pronunciations?.some(p=>p.accent==='US'&&p.ipa===content.ipa&&p.audioId===content.audio?.id&&p.url===content.audio?.url&&p.url===audioUrl(p.audioId)))throw Error('INVALID_CACHE');
    await checkReviewedContent({normalized:word},content,[row.value.record]);
    return structuredClone(row.value);
   }
  }
  return null;
 }
 async function prepare(word,signal){
  const live=()=>{if(signal?.aborted)throw Error('CANCELLED');};live();
  const cached=await readyFromCache(word);live();if(cached)return cached;
  const raw=await inspect(word);
  live();
  const candidates=(raw?.candidates||[]).filter(c=>matches(c,word));
  if(!candidates.length)return {status:'not_found',reason:'词典未找到匹配词条，请检查拼写。'};
  const selected=candidates.find(c=>c.pronunciations?.some(p=>p.accent==='US'&&p.ipa&&p.audioId&&p.url===audioUrl(p.audioId)));
  if(!selected)return blocked('dictionary','DICTIONARY_AUDIO_MISSING','已找到词义，但还没有这个词义对应的可靠原音。');
  const contrastSenses=candidates.filter(c=>c.entryId===selected.entryId&&c.partOfSpeech===selected.partOfSpeech&&c.senseId!==selected.senseId)
   .slice(0,3).map(c=>({senseId:c.senseId,definition:c.definition.slice(0,300),examples:(c.examples||[]).filter(x=>typeof x==='string').slice(0,1).map(x=>x.slice(0,240))}));
  const candidate=contrastSenses.length?{...selected,contrastSenses}:selected;
  const fingerprint=await contentDigest({candidate,policyVersion});
  const identity=await identityFor(word,candidate);
  const existing=await store.get(identity);
  if(existing?.value.status==='ready'){
   await checkReviewedContent({normalized:word},existing.value.content,[existing.value.record]);
   return structuredClone(existing.value);
  }
  const draft=await prepareLesson(word,candidate.definition,{candidate,store,generationVersion,generate:input=>{live();return generate(input,{signal});}});
  live();
  let qualityRepairs=0;
  async function repairQuality(material){
   if(material?.status!=='quality_rejected'||typeof revise!=='function'||qualityRepairs||!Array.isArray(material.quality?.issues))return material;
   const issues=material.quality.issues.filter(x=>typeof x?.code==='string'&&typeof x.message==='string').slice(0,6).map(x=>({field:'quality.'+x.code.slice(0,100),reasonZh:x.message.slice(0,400),suggestionZh:'修正这项程序质量问题，保留当前目标词、词性和所选词义。每条例句和搭配须包含目标词或真正屈折；改写整句，不换成别的目标词。不要省略其他教学字段。'}));
   if(!issues.length)return material;qualityRepairs++;
   const key={...identity,version:'quality-correction-20261204.1-'+await contentDigest({candidate,policyVersion,generationVersion,draft:material.lesson,issues})};
   const row=await store.getOrCreate(key,async()=>{
    live();return {repairSource:'program-quality',generated:await revise({word,targetSenseHint:candidate.definition,dictionaryContext:reviewDictionary(candidate),revision:{draft:material.lesson,issues}},{signal})};
   });live();return row.value.generated;
  }
  let generated=await repairQuality(draft.value.generated);
  if(generated.status!=='review_required')return qualityFailure(generated,qualityRepairs?'correction':'quality');
  async function decide(material){
   live();
   if(typeof revise!=='function')return review({word,candidate,generated:material},{signal});
   const key={...identity,version:'decision-'+reviewVersion+'-'+await contentDigest({candidate,policyVersion,lesson:material.lesson})};
   const row=await store.getOrCreate(key,async()=>{
    live();
    // Migrate only a provably bound old AI rejection, never an unbound prior verdict.
    const dictionary=Object.fromEntries(['entryId','senseId','partOfSpeech','definition'].map(k=>[k,candidate[k]]));
    const old=Object.values((await store.exportBackup()).entries).filter(x=>x.identity.word===word&&x.identity.senseId===candidate.senseId&&x.identity.version.startsWith('review-result-'+fingerprint+'-'));
    for(const x of reviewVersion==='20261201.1'?old:[]){const d=x.value.decision;
     if(d?.approved===false&&d.method==='ai'&&['rejected','uncertain'].includes(d.rawReview?.verdict)&&d.evidence==='independent-ai-review:'+await contentDigest({dictionary,draft:material.lesson,result:d.rawReview}))return {decision:d};
    }
    live();return {decision:await review({word,candidate,generated:material},{signal})};
   });return row.value.decision;
  }
  let decision=await decide(generated);live();
  for(let corrections=0;corrections<2&&!decision?.approved&&decision?.revisionAllowed!==false&&typeof revise==='function'&&Array.isArray(decision?.issues)&&decision.issues.length;corrections++){
   const key={...identity,version:'correction-20261201.1-'+await contentDigest({candidate,policyVersion,draft:generated.lesson,issues:decision.issues})};
   const previous=generated,issues=decision.issues;
   const corrected=await store.getOrCreate(key,async()=>{
    live();const dictionaryContext=reviewDictionary(candidate);
    return {generated:await revise({word,targetSenseHint:candidate.definition,dictionaryContext,revision:{draft:previous.lesson,issues}},{signal})};
   });live();generated=await repairQuality(corrected.value.generated);
   if(generated?.status!=='review_required')return qualityFailure(generated,'correction');
   decision=await decide(generated);live();
  }
  if(!decision?.approved){
   if(typeof revise!=='function')await store.getOrCreate({...identity,version:'review-result-'+fingerprint+'-'+crypto.randomUUID()},async()=>({decision:decision||{approved:false},at:new Date().toISOString()}));
   return blocked('review',(decision?.verdict??decision?.rawReview?.verdict)==='uncertain'?'REVIEW_UNCERTAIN':'CONTENT_REJECTED','生成讲解仍需核对，未作为合格教材使用。',{issues:decision?.issues});
  }
  const row=await store.getOrCreate(identity,async()=>{
   live();
   const pronunciation=candidate.pronunciations.find(p=>p.accent==='US'&&p.ipa&&p.url===audioUrl(p.audioId));
   const compiled=await compileReviewedMaterial(word,candidate,generated,{...decision,audioId:pronunciation.audioId});
   if(decision.method==='ai')compiled.record.method='ai';
   return {status:'ready',...compiled,reviewEvidence:decision,admission:{policyVersion,candidate:structuredClone(candidate)}};
  });
  if(row.value.status==='ready')await checkReviewedContent({normalized:word},row.value.content,[row.value.record]);
  return structuredClone(row.value);
 }
 function lookup(input,{signal}={}){
  if(typeof input!=='string'||input.length>100||!/^[a-zA-Z]+(?:[ '\-’][a-zA-Z]+)*$/.test(norm(input)))return Promise.reject(Error('INVALID_WORD'));
  if(signal?.aborted)return Promise.reject(Error('CANCELLED'));
  const word=norm(input);let job=pending.get(word);
  if(!job||job.controller.signal.aborted){
   job={controller:new AbortController(),subscribers:new Set(),done:false};
   job.promise=queue.then(()=>prepare(word,job.controller.signal)).finally(()=>{job.done=true;if(pending.get(word)===job)pending.delete(word);});
   queue=job.promise.catch(()=>{});pending.set(word,job);
  }
  return new Promise((resolve,reject)=>{
   const subscriber={};job.subscribers.add(subscriber);
   const detach=()=>{signal?.removeEventListener('abort',cancel);job.subscribers.delete(subscriber);if(!job.done&&!job.subscribers.size)job.controller.abort();};
   const cancel=()=>{
    detach();
    // The final subscriber releases ownership only after an already-sent
    // response is saved. Other subscribers can leave independently at once.
    if(job.controller.signal.aborted)job.promise.then(()=>reject(Error('CANCELLED')),()=>reject(Error('CANCELLED')));
    else reject(Error('CANCELLED'));
   };
   signal?.addEventListener('abort',cancel,{once:true});
   job.promise.then(value=>{detach();resolve(structuredClone(value));},error=>{detach();reject(error);});
   if(signal?.aborted)cancel();
  });
 }
 return {lookup};
}

