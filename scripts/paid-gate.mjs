import {readFile,open,rename,unlink,realpath,lstat} from 'node:fs/promises';
import {join,relative,isAbsolute} from 'node:path';import {fileURLToPath} from 'node:url';
import {reserveSampleBudget,readSampleBudget,PLUS_REVIEW_MODEL} from './q3b-budget.mjs';
import {createHash} from 'node:crypto';
import {contentDigest} from '../content.mjs';
// Never persist raw errors: fetchers and providers may include credentials or URLs.
function failureCode(error){
 let message;try{message=error?.message;}catch{return 'UNCLASSIFIED_FAILURE';}
 if(typeof message!=='string')return 'UNCLASSIFIED_FAILURE';
 return /^QWEN_HTTP_[1-5]\d{2}$/.test(message)||
  ['CANCELLED','QWEN_NETWORK_OR_TIMEOUT','INVALID_REVIEW','INVALID_GENERATION','UNKNOWN_USAGE','USAGE_EXCEEDS_RESERVATION','BUDGET_EXHAUSTED','SAMPLE_TOO_LARGE'].includes(message)?message:'UNCLASSIFIED_FAILURE';
}
export function createPaidGate(directory,{legacyReconciliation,receiptReconciliation,budgetAuthorization={maxRequests:60,approvalId:'user-20261130-v012-60'}}={}){
 const authorization={...budgetAuthorization};
 let queue=Promise.resolve();
 async function runOne(kind,call,signal,operationKey,model){
  const live=()=>{if(signal?.aborted)throw Error('CANCELLED');};live();
  if(!['generate','review'].includes(kind)||typeof call!=='function')throw Error('INVALID_PAID_CALL');
  if(operationKey!==undefined&&(typeof operationKey!=='string'||!/^[a-f0-9]{64}$/.test(operationKey)))throw Error('INVALID_PAID_CALL');
  if(model!==undefined&&(model!==PLUS_REVIEW_MODEL||kind==='generate'&&authorization.plusGenerationApproved!==true))throw Error('INVALID_PAID_CALL');
  const dir=await realpath(directory),root=await realpath(fileURLToPath(new URL('../',import.meta.url))),r=relative(root,dir);
  if(r!=='..'&&!r.startsWith('../')&&!isAbsolute(r))throw Error('PRIVATE_CACHE_REQUIRED');
  const path=join(dir,'online-paygate.json'),recoveryPath=join(dir,'online-paygate-recovery.json');
  let hasRecovery=false;
  for(const file of [path,recoveryPath]){
   const info=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
   if(info?.isSymbolicLink())throw Error('PRIVATE_CACHE_REQUIRED');if(file===recoveryPath&&info)hasRecovery=true;
  }
  // Same cross-process lock as the original sample runner; never bypass an active run.
  const lockPath=join(dir,'run.lock');
  let lock;try{lock=await open(lockPath,'wx',0o600);}catch{throw Error('GENERATION_BLOCKED');}
  async function save(state,target=path){
   const temp=target+'.'+crypto.randomUUID()+'.tmp';try{
    const f=await open(temp,'wx',0o600);try{await f.writeFile(JSON.stringify(state));await f.sync();}finally{await f.close();}
    await rename(temp,target);const d=await open(dir,'r');try{await d.sync();}finally{await d.close();}
   }finally{await unlink(temp).catch(()=>{});}
  }
  try{
   let legacyText;try{legacyText=await readFile(join(dir,'run-state.json'),'utf8');}catch(e){if(e.code!=='ENOENT')throw Error('GENERATION_BLOCKED');}
   if(legacyText!==undefined){
    let legacy;try{legacy=JSON.parse(legacyText);}catch{throw Error('GENERATION_BLOCKED');}
    const complete=legacy.schema===1&&legacy.task==='v012-20261130'&&legacy.status==='complete'&&Array.isArray(legacy.results)&&legacy.results.length===5&&legacy.results.every(x=>x.status!=='failed'&&x.usage);
    const reconciled=legacy.schema===1&&legacy.task==='v012-20261130'&&legacy.status==='blocked'&&Array.isArray(legacy.results)&&
     typeof legacyReconciliation?.authorization==='string'&&legacyReconciliation.authorization.trim()&&legacyReconciliation.authorization.length<=1000&&
     legacyReconciliation.stateDigest===createHash('sha256').update(legacyText).digest('hex');
    if(!complete&&!reconciled)throw Error('GENERATION_BLOCKED');
   }
   let state;try{state=JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw Error('GENERATION_BLOCKED');state={schema:1,status:'idle',attempts:[]};}
   let view;try{view=await readSampleBudget(dir,{receiptReconciliation});}catch{
    if(!hasRecovery&&state&&typeof state==='object'&&Array.isArray(state.attempts)){state.status='blocked';await save(state);}throw Error('GENERATION_BLOCKED');
   }
   state=view.receiptState;
   if(state.schema!==1||state.status!=='idle'||!Array.isArray(state.attempts))throw Error('GENERATION_BLOCKED');
   // A completed durable snapshot may remain after primary rename or cleanup
   // failure. Validate it with the shared ledger before consuming it.
   if(view.recoveryPending){await save(state);await unlink(recoveryPath);}
   live();
   const receipt=operationKey&&state.attempts.find(x=>x.kind===kind&&x.operationKey===operationKey&&x.status==='complete');
   if(receipt){
    if(receipt.model!==model)throw Error('GENERATION_BLOCKED');
    live();return structuredClone(receipt.result);
   }
   const id='online-'+crypto.randomUUID();
   const attempt={id,kind,operationKey:operationKey??await contentDigest({id,kind}),receiptVersion:2,status:'running',at:new Date().toISOString(),costCny:null};
   if(model!==undefined)attempt.model=model;
   if(legacyReconciliation)attempt.legacyReconciliation=legacyReconciliation;
   state.attempts.push(attempt);state.status='running';await save(state);
   const previousDigest=await contentDigest(state);
   let reserved=false,reservedAmount=0,result;
   try{
    live();result=await call(async amount=>{
     live();
     if(reserved)throw Error('DOUBLE_RESERVATION');
     const reservation=await reserveSampleBudget(dir,attempt.id,amount,{...authorization,receiptReconciliation,reservationBinding:{kind,operationKey:attempt.operationKey,...(model===undefined?{}:{model})}});reserved=true;reservedAmount=reservation.amountCny;
     attempt.reservationDigest=await contentDigest(reservation);
     live();
    });
    if(!reserved||!Number.isFinite(result?.usage?.costCny)||result.usage.costCny<0||result.usage.costCny>reservedAmount)throw Error('UNKNOWN_USAGE');
    result=JSON.parse(JSON.stringify(result));
   }catch(error){
    const code=failureCode(error);
    if(code==='CANCELLED'){attempt.status='cancelled';attempt.costCny=reserved?null:0;state.status='idle';await save(state);throw error;}
    attempt.status='blocked';attempt.errorCode=code;state.status='blocked';await save(state);throw Error('GENERATION_BLOCKED');
   }
   // Complete persistence is outside the provider-failure catch. A failed main
   // rename must never rewrite an already charged, recoverable result as blocked.
   attempt.result=result;attempt.resultDigest=await contentDigest({id:attempt.id,operationKey:attempt.operationKey,kind,reservationDigest:attempt.reservationDigest,result});
   attempt.status='complete';attempt.costCny=result.usage.costCny;state.status='idle';
   await save({schema:1,previousDigest,state},recoveryPath);
   await save(state);await unlink(recoveryPath);return structuredClone(result);
  }finally{await lock.close();await unlink(lockPath);}
 }
 return {run:(kind,call,{signal,operationKey,model}={})=>{const job=queue.then(()=>runOne(kind,call,signal,operationKey,model));queue=job.catch(()=>{});return job;}};
}

