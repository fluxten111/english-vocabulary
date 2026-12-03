import {readFile,open,rename,unlink,realpath,lstat} from 'node:fs/promises';
import {join,relative,isAbsolute} from 'node:path';import {fileURLToPath} from 'node:url';
import {reserveSampleBudget} from './q3b-budget.mjs';
import {createHash} from 'node:crypto';
import {contentDigest} from '../content.mjs';
// Never persist raw errors: fetchers and providers may include credentials or URLs.
function failureCode(error){
 let message;try{message=error?.message;}catch{return 'UNCLASSIFIED_FAILURE';}
 if(typeof message!=='string')return 'UNCLASSIFIED_FAILURE';
 return /^QWEN_HTTP_[1-5]\d{2}$/.test(message)||
  ['CANCELLED','QWEN_NETWORK_OR_TIMEOUT','INVALID_REVIEW','INVALID_GENERATION','UNKNOWN_USAGE','USAGE_EXCEEDS_RESERVATION','BUDGET_EXHAUSTED','SAMPLE_TOO_LARGE'].includes(message)?message:'UNCLASSIFIED_FAILURE';
}
export function createPaidGate(directory,{legacyReconciliation,budgetAuthorization={maxRequests:60,approvalId:'user-20261130-v012-60'}}={}){
 const authorization={...budgetAuthorization};
 let queue=Promise.resolve();
 async function runOne(kind,call,signal,operationKey){
  const live=()=>{if(signal?.aborted)throw Error('CANCELLED');};live();
  if(!['generate','review'].includes(kind)||typeof call!=='function')throw Error('INVALID_PAID_CALL');
  if(operationKey!==undefined&&(typeof operationKey!=='string'||!/^[a-f0-9]{64}$/.test(operationKey)))throw Error('INVALID_PAID_CALL');
  const dir=await realpath(directory),root=await realpath(fileURLToPath(new URL('../',import.meta.url))),r=relative(root,dir);
  if(r!=='..'&&!r.startsWith('../')&&!isAbsolute(r))throw Error('PRIVATE_CACHE_REQUIRED');
  const path=join(dir,'online-paygate.json');
  if((await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e;return null;}))?.isSymbolicLink())throw Error('PRIVATE_CACHE_REQUIRED');
  // Same cross-process lock as the original sample runner; never bypass an active run.
  const lockPath=join(dir,'run.lock');
  let lock;try{lock=await open(lockPath,'wx',0o600);}catch{throw Error('GENERATION_BLOCKED');}
  async function save(state){
   const temp=path+'.'+crypto.randomUUID()+'.tmp';try{
    const f=await open(temp,'wx',0o600);try{await f.writeFile(JSON.stringify(state));await f.sync();}finally{await f.close();}
    await rename(temp,path);const d=await open(dir,'r');try{await d.sync();}finally{await d.close();}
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
   // Audit rows include pre-reservation cancellations; only the shared ledger caps charged calls.
   if(state.schema!==1||state.status!=='idle'||!Array.isArray(state.attempts))throw Error('GENERATION_BLOCKED');
   live();
   // Validate every reusable response before lookup: a damaged binding must not
   // redirect a response or masquerade as a cache miss and spend again.
   for(const row of state.attempts){
    const hasResult=row.result!==undefined||row.resultDigest!==undefined;
    if(!hasResult&&!(row.status==='complete'&&row.operationKey!==undefined))continue;
    if(row.status!=='complete'||!['generate','review'].includes(row.kind)||typeof row.operationKey!=='string'||!/^[a-f0-9]{64}$/.test(row.operationKey)||
       !row.result||!Number.isFinite(row.costCny)||row.costCny<0||row.costCny>0.01||row.result.usage?.costCny!==row.costCny||
       row.resultDigest!==await contentDigest({operationKey:row.operationKey,kind:row.kind,result:row.result})){
     state.status='blocked';await save(state);throw Error('GENERATION_BLOCKED');
    }
   }
   const receipt=operationKey&&state.attempts.find(x=>x.kind===kind&&x.operationKey===operationKey&&x.status==='complete');
   if(receipt){
    live();return structuredClone(receipt.result);
   }
   const attempt={id:'online-'+crypto.randomUUID(),kind,status:'running',at:new Date().toISOString(),costCny:null};
   if(operationKey)attempt.operationKey=operationKey;
   if(legacyReconciliation)attempt.legacyReconciliation=legacyReconciliation;
   state.attempts.push(attempt);state.status='running';await save(state);
   let reserved=false;
   try{
    live();const result=await call(async amount=>{
     live();
     if(reserved)throw Error('DOUBLE_RESERVATION');
     await reserveSampleBudget(dir,attempt.id,amount,authorization);reserved=true;
     live();
    });
    if(!reserved||!Number.isFinite(result?.usage?.costCny)||result.usage.costCny<0||result.usage.costCny>0.01)throw Error('UNKNOWN_USAGE');
    // Persist the paid response before releasing the gate, so a later lesson-cache
    // save failure can recover the exact result instead of requesting it again.
    if(operationKey){attempt.result=structuredClone(result);attempt.resultDigest=await contentDigest({operationKey,kind,result:attempt.result});}
    attempt.status='complete';attempt.costCny=result.usage.costCny;state.status='idle';await save(state);return structuredClone(result);
   }catch(error){
    const code=failureCode(error);
    if(code==='CANCELLED'){attempt.status='cancelled';attempt.costCny=0;state.status='idle';await save(state);throw error;}
    attempt.status='blocked';attempt.errorCode=code;state.status='blocked';await save(state);throw Error('GENERATION_BLOCKED');
   }
  }finally{await lock.close();await unlink(lockPath);}
 }
 return {run:(kind,call,{signal,operationKey}={})=>{const job=queue.then(()=>runOne(kind,call,signal,operationKey));queue=job.catch(()=>{});return job;}};
}

