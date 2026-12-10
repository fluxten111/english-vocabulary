import {norm} from '../core.mjs';
import {contentDigest,checkReviewedContent} from '../content.mjs';
import {audioUrl} from '../dictionary-provider.mjs';
import {prepareLesson} from './prepare-lesson.mjs';
import {compileReviewedMaterial,lessonReviewId} from './lesson-material.mjs';
import {contentConfig} from '../config.mjs';
import {reviewDictionary} from './semantic-review.mjs';
import {publicLessonFailure} from '../lesson-failure.mjs';
const confirmedRecallIssues={
 'v012-ed4653e399b54eb7a91ca9af7a8844a2aae2c9d0d1ad282d3ce1e0841ea563f1':{
  word:'meadow',
  explanationDigest:'acedf37147f455dd6e48fe8531672f4cecf9c5e04c4b3d12ca519899f5cc662f',
  issue:{
  field:'explanationZh',
  reasonZh:'详解把动物在草地上吃草错译为人放牧，又把通常平坦和自然生长写成草地的必要条件。',
  suggestionZh:'核对完整例句的主语与动词用法，区分动物吃草和人放牧牲畜；保留词典中“通常”的限定，不把形成方式写进定义。'
  }
 }
};
// Backend orchestration: providers and the admission decision are explicit dependencies.
// No default reviewer, implicit paid retry, client secret or preselected word whitelist.
export function createLessonService({inspect,generate,review,revise,store,policyVersion,generationVersion,reviewVersion='20261201.1',recalledReviewIds=contentConfig.recalledReviewIds}){
 if(![inspect,generate,review].every(x=>typeof x==='function')||!store||typeof policyVersion!=='string'||!policyVersion.trim())throw Error('ADMISSION_POLICY_REQUIRED');
 const pending=new Map();let queue=Promise.resolve();
 const blocked=(stage,code,reason,details={})=>({status:'review_required',reason,failure:publicLessonFailure({stage,code,...details})});
 const qualityFailure=(material,stage)=>blocked(material.status==='uncertain'&&stage==='quality'?'generation':stage,material.status==='uncertain'?'GENERATION_UNCERTAIN':'PROGRAM_QUALITY_REJECTED','生成或修正内容未通过检查，原稿和词表已保留。',{
  checks:(material.quality?.issues||[]).map(x=>x.code),
  issues:(material.quality?.issues||[]).filter(x=>x.code==='EXPLANATION_LANGUAGE').map(x=>({field:'explanationZh',reasonZh:x.message}))
 });
 const matches=(candidate,word)=>candidate&&(norm(candidate.headword||'')===word||candidate.matchedForm===word)&&candidate.definition&&candidate.partOfSpeech;
 const identityFor=async(word,candidate)=>({word,senseId:candidate.senseId,accent:'US',difficulty:'basic',version:'admission-20261130.1-'+await contentDigest({candidate,policyVersion})});
 const recalled=new Set(recalledReviewIds);
 const recalledFields=Object.entries(confirmedRecallIssues).filter(([id])=>recalled.has(id));
 async function recallId(word,id,explanation){
  if(recalled.has(id))return id;
  if(typeof explanation!=='string')return null;
  for(const [recalledId,known] of recalledFields){
   if(known.word!==word)continue;
   const normalized=explanation.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
   if(await contentDigest({word,explanation:normalized})===known.explanationDigest)return recalledId;
  }
  return null;
 }
 const recallForContent=(word,content)=>recallId(word,content?.reviewId,content?.details?.explanationZh);
 const sameIdentity=(a,b)=>Object.keys(a).every(key=>a[key]===b[key]);
 async function replacementIdentity(base){
  return {...base,version:base.version+'-recall-'+await contentDigest([...recalled].sort())};
 }
 async function activeIdentity(base,row){
  if(row?.value.status==='ready'&&await recallForContent(base.word,row.value.content))return replacementIdentity(base);
  return base;
 }
 async function readyFromCache(word){
  // Ready rows carry their original dictionary evidence and admission policy.
  // The store validates all row digests before exposing this local index. Old
  // rows can also be resolved using a retained draft's original candidate.
  const rows=Object.values((await store.exportBackup()).entries);
  const ready=rows.filter(row=>row.identity.word===word&&row.identity.accent==='US'&&row.identity.difficulty==='basic'&&row.value.status==='ready');
  for(const row of ready){
   if(await recallForContent(word,row.value.content))continue;
   let candidates=[];
   if(row.value.admission?.policyVersion===policyVersion)candidates=[row.value.admission.candidate];
   else if(!row.value.admission)candidates=rows.filter(x=>x.identity.word===word&&x.value.candidate).map(x=>x.value.candidate);
   for(const candidate of candidates){
    if(!matches(candidate,word))throw Error('INVALID_CACHE');
    const base=await identityFor(word,candidate);
    const previous=rows.find(item=>sameIdentity(base,item.identity));
    const identity=await activeIdentity(base,previous);
    if(!sameIdentity(identity,row.identity)){
     // Replacements from a previous recall list remain valid if their original
     // was recalled, their identity was bound to that list, and they are intact.
     const list=row.value.admission?.recallList;
     const priorId=await recallForContent(word,previous?.value.content);
     const validReplacement=priorId&&Array.isArray(list)&&list.includes(priorId)&&
       sameIdentity({...base,version:base.version+'-recall-'+await contentDigest(list)},row.identity);
     if(!validReplacement){
      if(row.value.admission?.policyVersion===policyVersion)throw Error('INVALID_CACHE');
      continue;
     }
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
  const base=await identityFor(word,candidate);
  const previous=await store.get(base);
  const identity=await activeIdentity(base,previous);
  const existing=identity===base?previous:await store.get(identity);
  if(existing?.value.status==='ready'&&!await recallForContent(word,existing.value.content)){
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
  const pronunciation=candidate.pronunciations.find(p=>p.accent==='US'&&p.ipa&&p.url===audioUrl(p.audioId));
  const reviewConcerns=[];
  async function decide(material,priorIssues=[]){
   live();
   const id=recalled.size?await lessonReviewId(word,candidate,material,pronunciation.audioId):null;
   const recalledId=await recallId(word,id,material.lesson.explanationZh);
   if(recalledId){
    return {approved:false,verdict:'rejected',revisionAllowed:true,issues:[confirmedRecallIssues[recalledId]?.issue||{
     field:'explanationZh',
     reasonZh:'这份教材的内容与已确认错误并召回的版本完全一致。',
     suggestionZh:'按词典所选定义重新解释，保留其限定词。引用英文用法时必须有完整语境，并逐项核对译文的施事、受事及动作；不要把示例场景写成定义。'
    }]};
   }
   const request={word,candidate,generated:material,...(priorIssues.length?{priorIssues:structuredClone(priorIssues)}:{})};
   if(typeof revise!=='function')return review(request,{signal});
   const key={...identity,version:'decision-'+reviewVersion+'-'+await contentDigest({candidate,policyVersion,lesson:material.lesson,...(priorIssues.length?{priorIssues}:{})})};
   const row=await store.getOrCreate(key,async()=>{
    live();
    // Migrate only a provably bound old AI rejection, never an unbound prior verdict.
    const dictionary=Object.fromEntries(['entryId','senseId','partOfSpeech','definition'].map(k=>[k,candidate[k]]));
    const old=Object.values((await store.exportBackup()).entries).filter(x=>x.identity.word===word&&x.identity.senseId===candidate.senseId&&x.identity.version.startsWith('review-result-'+fingerprint+'-'));
    for(const x of reviewVersion==='20261201.1'&&!priorIssues.length?old:[]){const d=x.value.decision;
     if(d?.approved===false&&d.method==='ai'&&['rejected','uncertain'].includes(d.rawReview?.verdict)&&d.evidence==='independent-ai-review:'+await contentDigest({dictionary,draft:material.lesson,result:d.rawReview}))return {decision:d};
    }
    live();return {decision:await review(request,{signal})};
   });return row.value.decision;
  }
  let round=1;
  const seen=new Set([await contentDigest(generated.lesson)]);
  async function recordRound(material,decision){
   await store.getOrCreate({...identity,version:'workflow-round-20261205.1-'+await contentDigest({candidate,policyVersion,generationVersion,reviewVersion,round,material})},async()=>({kind:'lesson-workflow-round',round,material,decision,at:new Date().toISOString()}));
  }
  async function stopWorkflow(code,decision){
   await store.getOrCreate({...identity,version:'workflow-stop-20261205.1-'+await contentDigest({candidate,policyVersion,generationVersion,reviewVersion,code,round})},async()=>({kind:'lesson-workflow-stop',code,rounds:round,needsAttention:true,at:new Date().toISOString()}));
   return blocked('review',code,code==='REVIEW_ROUND_LIMIT'?'已处理4轮仍未通过，稿件和审核记录已保存，需要排查。':'修订稿重复，已保存记录并停止重复生成，需要排查。',{issues:decision?.issues,rounds:round,needsAttention:true});
  }
  let decision=await decide(generated);live();await recordRound(generated,decision);
  for(let corrections=0;corrections<3&&!decision?.approved&&decision?.revisionAllowed!==false&&typeof revise==='function'&&Array.isArray(decision?.issues)&&decision.issues.length;corrections++){
   const key={...identity,version:'correction-20261201.1-'+await contentDigest({candidate,policyVersion,draft:generated.lesson,issues:decision.issues})};
   const previous=generated,issues=decision.issues;
   // Preserve substantive concerns as untrusted evidence for every later
   // review. A cosmetic edit must not erase the original semantic question.
   for(const issue of issues)if(!reviewConcerns.some(x=>JSON.stringify(x)===JSON.stringify(issue)))reviewConcerns.push(structuredClone(issue));
   const corrected=await store.getOrCreate(key,async()=>{
    live();const dictionaryContext=reviewDictionary(candidate);
    return {generated:await revise({word,targetSenseHint:candidate.definition,dictionaryContext,revision:{draft:previous.lesson,issues}},{signal})};
   });live();generated=await repairQuality(corrected.value.generated);
   if(generated?.status!=='review_required')return qualityFailure(generated,'correction');
   const digest=await contentDigest(generated.lesson);
   round++;
   if(seen.has(digest)){
    await recordRound(generated,{approved:false,verdict:'rejected',issues:decision.issues,reason:'REVISION_UNCHANGED'});
    return stopWorkflow('REVISION_UNCHANGED',decision);
   }
   seen.add(digest);
   decision=await decide(generated,reviewConcerns);live();await recordRound(generated,decision);
  }
  if(!decision?.approved){
   if(round===4)return stopWorkflow('REVIEW_ROUND_LIMIT',decision);
   if(typeof revise!=='function')await store.getOrCreate({...identity,version:'review-result-'+fingerprint+'-'+crypto.randomUUID()},async()=>({decision:decision||{approved:false},at:new Date().toISOString()}));
   return blocked('review',(decision?.verdict??decision?.rawReview?.verdict)==='uncertain'?'REVIEW_UNCERTAIN':'CONTENT_REJECTED','生成讲解仍需核对，未作为合格教材使用。',{issues:decision?.issues});
  }
  const row=await store.getOrCreate(identity,async()=>{
   live();
   const compiled=await compileReviewedMaterial(word,candidate,generated,{...decision,audioId:pronunciation.audioId});
   if(decision.method==='ai')compiled.record.method='ai';
   return {status:'ready',...compiled,reviewEvidence:decision,admission:{policyVersion,candidate:structuredClone(candidate),...(identity===base?{}:{recallList:[...recalled].sort()})}};
  });
  if(row.value.status==='ready'){
   if(await recallForContent(word,row.value.content))return blocked('review','CONTENT_REJECTED','这份讲解已撤回，未作为教材使用。');
   await checkReviewedContent({normalized:word},row.value.content,[row.value.record]);
  }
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

