import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runDualReview,dualRequestDigest,modelForRole,validateAudit} from './dual-review.mjs';
import {reviewFields} from './semantic-review.mjs';

const lesson={word:'bridge',targetSense:'a structure over water',partOfSpeech:'noun',cueEn:'crossing',definitionEn:'a structure over water',definitionZh:'桥',explanationZh:'这座桥横跨河流。',examples:[{en:'The bridge crosses the river.',zh:'这座桥横跨河流。'}],usage:[],forms:[],confusion:[]};
const input={word:'bridge',candidate:{entryId:'bridge',senseId:'bridge#1',partOfSpeech:'noun',definition:'a structure over water',examples:[]},generated:{model:'qwen3.7-flash-2026-07-15',lesson}};
const issue={field:'explanationZh',quote:'这座桥',reasonZh:'测试所述限制需要修正。',suggestionZh:'测试：保留有依据的范围。'};
function audit(draft,issues=[]){return {verdict:issues.length?'rejected':'approved',issues,fieldChecks:Object.keys(reviewFields(draft)).map(field=>({field,judgment:issues.some(x=>x.field===field)?'error':'correct',reasonEn:'Matches the selected evidence.'}))};}
async function reply(role,data,result=audit(data.draft)){return {model:modelForRole(role),inputDigest:await dualRequestDigest(role,data),result,responseId:'TEST-'+role,reviewedAt:'2026-12-09T00:00:00Z'};}
test('both independent roles see the same complete draft, not the other current verdict',async()=>{
 const calls=[];const result=await runDualReview(input,{request:async(role,data)=>{calls.push({role,data});assert.equal(data.primaryReview,undefined);return reply(role,data);}});
 assert.deepEqual(calls.map(x=>x.role).sort(),['primary','secondary']);assert.deepEqual(calls[0].data.draft,lesson);assert.deepEqual(calls[1].data.draft,lesson);assert.notEqual(calls[0].data,calls[1].data);
 assert.equal(result.approved,true);assert.equal(result.method,'ai');assert.equal(result.auditTrail.length,2);assert(result.evidence.startsWith('independent-dual-review:'));
});
test('secondary substantive rejection blocks an approving primary and preserves the exact feedback',async()=>{
 const result=await runDualReview(input,{request:(role,data)=>reply(role,data,audit(data.draft,role==='secondary'?[issue]:[]))});
 assert.equal(result.approved,false);assert.equal(result.verdict,'rejected');assert.equal(result.revisionAllowed,true);assert.deepEqual(result.issues,[issue]);assert.equal(result.auditTrail[0].result.verdict,'approved');
});
test('primary rejection is not silently discarded when the secondary approves',async()=>{
 const result=await runDualReview(input,{request:(role,data)=>reply(role,data,audit(data.draft,role==='primary'?[issue]:[]))});assert.equal(result.approved,false);assert.deepEqual(result.issues,[issue]);
});
test('incomplete field coverage, invented quotes and inconsistent verdicts fail closed',async()=>{
 const missing=audit(lesson);missing.fieldChecks.pop();assert.equal(validateAudit(missing,lesson).valid,false);
 const invented=audit(lesson,[{...issue,quote:'原文没有的句子'}]);assert.equal(validateAudit(invented,lesson).valid,false);
 const inconsistent=audit(lesson,[issue]);inconsistent.verdict='approved';assert.equal(validateAudit(inconsistent,lesson).valid,false);
 const result=await runDualReview(input,{request:(role,data)=>reply(role,data,role==='primary'?missing:audit(data.draft))});assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
});
test('feedback admitted for automatic revision respects the actual Flash issue limits',()=>{
 for(const key of ['reasonZh','suggestionZh']){const tooLong={...issue,[key]:'字'.repeat(1001)};assert.equal(validateAudit(audit(lesson,[tooLong]),lesson).valid,false);}
});
test('mixed Chinese reasons cannot approve a draft even when both models say correct',async()=>{
 const mixed=audit(lesson);for(const row of mixed.fieldChecks)row.reasonEn=`已核对 ${row.field}，与原文一致。`;
 assert.equal(validateAudit(mixed,lesson).valid,false);
 for(const invalidRoles of [['primary'],['secondary'],['primary','secondary']]){
  const result=await runDualReview(input,{request:(role,data)=>reply(role,data,invalidRoles.includes(role)?mixed:audit(data.draft))});
  assert.equal(result.approved,false);assert.equal(result.verdict,'uncertain');assert.equal(result.revisionAllowed,false);
  assert.equal(result.issues[0].field,'reviewProtocol');
 }
});
test('English comparison permits Chinese citations without accepting Chinese claims or quote-only reasons',()=>{
 for(const [reason,valid]of [
  ["Chinese gloss '桥' faithfully renders the selected structure-over-water sense.",true],
  ['Chinese gloss “桥” faithfully renders the selected structure-over-water sense.',true],
  ["The noun's gloss '桥' matches the selected sense.",true],
  ["We don't narrow '桥' beyond the selected sense.",true],
  ["'桥' paraphrases the structure-over-water meaning in Chinese.",true],
  ['Chinese gloss 桥 matches the selected structure-over-water sense.',true],
  ['Chinese gloss 河流 matches the selected structure-over-water sense.',false],
  ['definitionZh 桥',false],
  ["definitionZh '桥'",false],
  ["'桥' 已核对 definitionZh，与原文一致。",false],
  ["'桥'",false]
 ]){
  const result=audit(lesson);result.fieldChecks.find(x=>x.field==='definitionZh').reasonEn=reason;
  assert.equal(validateAudit(result,lesson).valid,valid,reason);
 }
});
test('an unbound or swapped model response cannot approve another draft',async()=>{
 for(const mode of ['model','digest']){const result=await runDualReview(input,{request:async(role,data)=>{const r=await reply(role,data);if(role==='secondary'){if(mode==='model')r.model=modelForRole('primary');else r.inputDigest='unrelated';}return r;}});assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);}
});
test('one malformed language response retries only that role on the identical draft and retains both billed replies',async()=>{
 const calls=[];const result=await runDualReview(input,{request:(role,data)=>{
  calls.push({role,data});const value=audit(data.draft);
  if(role==='secondary'&&!data.reviewProtocolCorrection)value.fieldChecks[0].reasonEn='已核对 word，与原文一致。';
  if(data.reviewProtocolCorrection){assert.equal(role,'secondary');assert.deepEqual(data.draft,lesson);assert.deepEqual(data.reviewProtocolCorrection,{code:'REASON_EN_LANGUAGE',fields:['word'],attempt:1});}
  return reply(role,data,value);
 }});
 assert.equal(result.approved,true);assert.deepEqual(calls.map(x=>x.role).sort(),['primary','secondary','secondary']);
 assert.equal(result.auditTrail[1].protocolAttempts[0].validation.valid,false);assert.equal(result.auditTrail[1].validation.valid,true);
});
test('format retry cannot override a semantic rejection and stops after one invalid retry',async()=>{
 for(const repair of [true,false]){
  let secondary=0;const result=await runDualReview(input,{request:(role,data)=>{
   const value=audit(data.draft,role==='primary'?[issue]:[]);
   if(role==='secondary'){secondary++;if(!repair||!data.reviewProtocolCorrection)value.fieldChecks[0].reasonEn='中文声明 word。';}
   return reply(role,data,value);
  }});
  assert.equal(secondary,2);assert.equal(result.approved,false);assert.equal(result.verdict,repair?'rejected':'uncertain');
  assert.equal(result.revisionAllowed,repair);if(repair)assert.deepEqual(result.issues,[issue]);
 }
});
test('a role cannot erase its own rejected or uncertain semantic finding through a format retry',async()=>{
 for(const verdict of ['rejected','uncertain']){
  let secondary=0;const result=await runDualReview(input,{request:(role,data)=>{
   const value=audit(data.draft,role==='secondary'?[issue]:[]);
   if(role==='secondary'){
    secondary++;value.verdict=verdict;
    if(verdict==='uncertain')value.fieldChecks.find(x=>x.field===issue.field).judgment='uncertain';
    value.fieldChecks[0].reasonEn='已核对 word，与原文一致。';
   }
   return reply(role,data,value);
  }});
  assert.equal(secondary,1);assert.equal(result.approved,false);assert.equal(result.revisionAllowed,false);
  assert.deepEqual(result.auditTrail[1].result.issues,[issue]);
 }
});
test('prior concerns reach both reviewers as evidence and bind the request digest',async()=>{
 const withHistory={...input,priorIssues:[issue]};const result=await runDualReview(withHistory,{request:async(role,data)=>{assert.deepEqual(data.priorIssues,[issue]);const without={...data,priorIssues:[]};assert.notEqual(await dualRequestDigest(role,data),await dualRequestDigest(role,without));return reply(role,data);}});assert.equal(result.approved,true);
});
test('uncertainty is not approval and does not trigger blind rewriting',async()=>{
 const result=await runDualReview(input,{request:(role,data)=>{const r=audit(data.draft,[issue]);r.verdict='uncertain';r.fieldChecks.find(x=>x.field===issue.field).judgment='uncertain';return reply(role,data,role==='secondary'?r:audit(data.draft));}});assert.equal(result.approved,false);assert.equal(result.verdict,'uncertain');assert.equal(result.revisionAllowed,false);
});
test('cancellation before dispatch makes no provider calls',async()=>{
 const controller=new AbortController();controller.abort();let calls=0;await assert.rejects(runDualReview(input,{signal:controller.signal,request:()=>{calls++;}}),/CANCELLED/);assert.equal(calls,0);
});
test('one provider failure still awaits the other already-sent receipt',async()=>{
 let finish,begin,settled=false;const began=new Promise(resolve=>{begin=resolve;});const pending=runDualReview(input,{request:async(role,data)=>{if(role==='primary')throw Error('TEST failure');await new Promise(resolve=>{finish=resolve;begin();});return reply(role,data);}}).then(()=>{settled=true;},()=>{settled=true;});
 await began;assert.equal(settled,false);finish();await pending;assert.equal(settled,true);
});
