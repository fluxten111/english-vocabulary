import {open,readFile,rename,unlink,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {contentDigest} from '../content.mjs';
export const ON_DEMAND_AUTHORIZATION=Object.freeze({maxRequests:null,approvalId:'user-20261203-on-demand-no-count'});
export const PLUS_REVIEW_MODEL='qwen3.7-plus-2026-05-26';
const noCount=auth=>auth?.maxRequests===null&&auth.approvalId===ON_DEMAND_AUTHORIZATION.approvalId;
const approvedLimit=({maxRequests,approvalId}={})=>noCount({maxRequests,approvalId})?Infinity:maxRequests===60&&approvalId==='user-20261130-v012-60'?60:maxRequests===80&&approvalId==='user-20261202-v012-80'?80:maxRequests===90&&approvalId==='user-20261202-v012-90'?90:maxRequests===100&&approvalId==='user-20261202-v012-100'?100:maxRequests===125&&approvalId==='user-20261203-v012-125'?125:0;
const approvedCeiling=auth=>noCount(auth)||approvedLimit(auth)===125?1.25:1;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const identity=value=>typeof value==='string'&&/^[\w-]{1,80}$/.test(value);
const kind=value=>['generate','review'].includes(value);
const validCost=(value,limit=.01)=>Number.isFinite(value)&&value>=0&&value<=limit;
const allowedAmount=(amount,binding,authorization)=>amount===.01&&binding?.model===undefined||amount===.1&&noCount(authorization)&&
 (binding?.kind==='review'||binding?.kind==='generate'&&authorization.plusGenerationApproved===true)&&binding.model===PLUS_REVIEW_MODEL;
const reservationNanos=rows=>rows.reduce((sum,row)=>sum+Math.round(row.amountCny*1e9),0);
async function readJson(directory,name,code){
 try{return JSON.parse(await readFile(join(directory,name),'utf8'));}catch(error){if(error.code==='ENOENT')return undefined;throw Error(code);}
}
async function loadBudget(directory,{receiptReconciliation,currentAttempt}={}){
 let state=await readJson(directory,'budget.json','INVALID_BUDGET_STATE');
 if(state===undefined)state={schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:0,reservations:[]};
 if(!state||state.schema!==1||state.task!=='v012-20261130'||state.ceilingCny!==approvedCeiling(state.authorization)||
  !Array.isArray(state.reservations)||state.authorization&&!approvedLimit(state.authorization)||state.reservations.length>(approvedLimit(state.authorization)||10)||
  !state.reservations.every(r=>r&&identity(r.caseId)&&allowedAmount(r.amountCny,r,state.authorization))||new Set(state.reservations.map(r=>r.caseId)).size!==state.reservations.length)throw Error('INVALID_BUDGET_STATE');
 const reservedNanos=reservationNanos(state.reservations);
 if(!Number.isSafeInteger(reservedNanos)||state.reservedCny!==reservedNanos/1e9)throw Error('INVALID_BUDGET_STATE');
 const reservations=new Map(state.reservations.map(r=>[r.caseId,r]));
 for(const r of reservations.values())if((r.bindingVersion!==undefined||r.kind!==undefined||r.operationKey!==undefined||r.model!==undefined)&&
  (r.bindingVersion!==1||!kind(r.kind)||!digest(r.operationKey)))throw Error('INVALID_BUDGET_STATE');
 let gate=await readJson(directory,'online-paygate.json','INVALID_BUDGET_RECEIPT');
 const recovery=await readJson(directory,'online-paygate-recovery.json','INVALID_BUDGET_RECEIPT');
 if(recovery!==undefined){
  if(recovery?.schema!==1||!digest(recovery.previousDigest)||!recovery.state||!gate||!Array.isArray(gate.attempts)||!Array.isArray(recovery.state.attempts))throw Error('INVALID_BUDGET_RECEIPT');
  const same=await contentDigest(gate)===await contentDigest(recovery.state);
  if(!same){
   const before=gate.attempts.at(-1),after=recovery.state.attempts.at(-1);
   if(gate.status!=='running'||recovery.state.status!=='idle'||gate.schema!==1||recovery.state.schema!==1||
    gate.attempts.length!==recovery.state.attempts.length||!before||before.status!=='running'||before.receiptVersion!==2||!after||after.status!=='complete'||
    recovery.previousDigest!==await contentDigest(gate)||await contentDigest(gate.attempts.slice(0,-1))!==await contentDigest(recovery.state.attempts.slice(0,-1)))throw Error('INVALID_BUDGET_RECEIPT');
   const original={...after,status:'running',costCny:null};delete original.result;delete original.resultDigest;delete original.reservationDigest;
   if(await contentDigest(gate)!==await contentDigest({...recovery.state,status:'running',attempts:[...recovery.state.attempts.slice(0,-1),original]}))throw Error('INVALID_BUDGET_RECEIPT');
  }
  gate=recovery.state;
 }
 if(gate===undefined)gate={schema:1,status:'idle',attempts:[]};
 if(!gate||gate.schema!==1||!['idle','running','blocked'].includes(gate.status)||!Array.isArray(gate.attempts))throw Error('INVALID_BUDGET_RECEIPT');
 const mappings=new Map(),unreservedMappings=new Map();
 if(receiptReconciliation!==undefined){
  if(!receiptReconciliation||typeof receiptReconciliation.authorization!=='string'||!receiptReconciliation.authorization.trim()||receiptReconciliation.authorization.length>1000||!Array.isArray(receiptReconciliation.entries)||receiptReconciliation.unreservedAttempts!==undefined&&!Array.isArray(receiptReconciliation.unreservedAttempts))throw Error('INVALID_BUDGET_RECEIPT');
  for(const entry of receiptReconciliation.entries){
   if(!entry||!identity(entry.caseId)||!digest(entry.reservationDigest)||!digest(entry.attemptDigest)||mappings.has(entry.caseId))throw Error('INVALID_BUDGET_RECEIPT');
   mappings.set(entry.caseId,entry);
  }
  for(const entry of receiptReconciliation.unreservedAttempts??[]){
   if(!entry||!identity(entry.id)||!digest(entry.attemptDigest)||unreservedMappings.has(entry.id)||mappings.has(entry.id))throw Error('INVALID_BUDGET_RECEIPT');
   unreservedMappings.set(entry.id,entry);
  }
 }
 const receipts=new Map(),operations=new Set(),costs=new Map();let unreservedUnknown=0;
 for(const row of gate.attempts){
  if(!row||!identity(row.id)||receipts.has(row.id)||!['running','complete','blocked','cancelled'].includes(row.status))throw Error('INVALID_BUDGET_RECEIPT');
  receipts.set(row.id,row);const reservation=reservations.get(row.id),bound=reservation?.bindingVersion===1;
  const hasResult=row.result!==undefined||row.resultDigest!==undefined;
  const unreservedMapping=unreservedMappings.get(row.id);
  if(unreservedMapping){
   if(reservation||row.status!=='blocked'||row.costCny!==null||!kind(row.kind)||hasResult||row.receiptVersion!==undefined||row.reservationDigest!==undefined||
    row.bindingVersion!==undefined||row.model!==undefined||unreservedMapping.attemptDigest!==await contentDigest(row))throw Error('INVALID_BUDGET_RECEIPT');
   unreservedUnknown+=10000000;unreservedMappings.delete(row.id);
  }
  if(!reservation){
   const cancelled=row.status==='cancelled'&&row.costCny===0&&!hasResult&&row.reservationDigest===undefined;
   const pending=row.status==='running'&&row.costCny===null&&!hasResult&&row.reservationDigest===undefined&&currentAttempt?.id===row.id&&currentAttempt.kind===row.kind&&currentAttempt.operationKey===row.operationKey&&currentAttempt.model===row.model;
   if(!cancelled&&!pending&&!unreservedMapping)throw Error('INVALID_BUDGET_RECEIPT');
  }
  if(bound&&(row.kind!==reservation.kind||row.operationKey!==reservation.operationKey||row.model!==reservation.model||row.receiptVersion!==2))throw Error('INVALID_BUDGET_RECEIPT');
  if(row.reservationDigest!==undefined&&(!bound||row.reservationDigest!==await contentDigest(reservation)))throw Error('INVALID_BUDGET_RECEIPT');
  if(row.receiptVersion!==undefined&&row.receiptVersion!==2)throw Error('INVALID_BUDGET_RECEIPT');
  if(hasResult||row.status==='complete'&&(row.operationKey!==undefined||row.receiptVersion===2)){
   if(row.status!=='complete'||!kind(row.kind)||!digest(row.operationKey)||!row.result||!validCost(row.costCny,reservation?.amountCny??.01)||row.result.usage?.costCny!==row.costCny)throw Error('INVALID_BUDGET_RECEIPT');
   const binding=row.receiptVersion===2?{id:row.id,operationKey:row.operationKey,kind:row.kind,reservationDigest:row.reservationDigest,result:row.result}:{operationKey:row.operationKey,kind:row.kind,result:row.result};
   if(row.receiptVersion===2&&(!bound||!digest(row.reservationDigest))||row.resultDigest!==await contentDigest(binding))throw Error('INVALID_BUDGET_RECEIPT');
  }
  if(row.status==='complete'&&row.operationKey!==undefined){
   const operation=row.kind+':'+row.operationKey;if(operations.has(operation))throw Error('INVALID_BUDGET_RECEIPT');operations.add(operation);
  }
  if(row.status==='complete'&&bound)costs.set(row.id,Math.round(row.costCny*1e9));
  const mapping=mappings.get(row.id);
  if(mapping){
   if(bound||row.receiptVersion!==undefined||row.reservationDigest!==undefined||row.model!==undefined||row.status!=='complete'||!validCost(row.costCny)||
    mapping.reservationDigest!==await contentDigest(reservation)||mapping.attemptDigest!==await contentDigest(row))throw Error('INVALID_BUDGET_RECEIPT');
   costs.set(row.id,Math.round(row.costCny*1e9));mappings.delete(row.id);
  }
 }
 if(mappings.size||unreservedMappings.size||[...reservations.values()].some(r=>r.bindingVersion===1&&!receipts.has(r.caseId)))throw Error('INVALID_BUDGET_RECEIPT');
 const legacy=await readJson(directory,'run-state.json','INVALID_BUDGET_RECEIPT');
 if(legacy!==undefined){
  if(!legacy||legacy.schema!==1||legacy.task!=='v012-20261130'||!['running','complete','blocked'].includes(legacy.status)||legacy.results!==undefined&&!Array.isArray(legacy.results)||legacy.status==='complete'&&!Array.isArray(legacy.results))throw Error('INVALID_BUDGET_RECEIPT');
  for(const row of legacy.results??[])if(!row||!identity(row.caseId)||!reservations.has(row.caseId))throw Error('INVALID_BUDGET_RECEIPT');
 }
 let known=0,unknown=unreservedUnknown;
 for(const reservation of reservations.values())if(costs.has(reservation.caseId))known+=costs.get(reservation.caseId);else unknown+=Math.round(reservation.amountCny*1e9);
 if(!Number.isSafeInteger(known)||!Number.isSafeInteger(unknown)||!Number.isSafeInteger(known+unknown))throw Error('INVALID_BUDGET_STATE');
 return {state,receiptState:gate,recoveryPending:recovery!==undefined,knownCny:known/1e9,unknownCny:unknown/1e9,accountedCny:(known+unknown)/1e9,reservedCny:state.reservedCny,reservationCount:reservations.size,ceilingCny:state.ceilingCny};
}

// A read never rewrites old reservations or stores a stale apparent balance.
// Legacy settlement mappings must be supplied by an operator from a separately
// preserved, verified snapshot, never generated from the rows being validated.
export async function readSampleBudget(directory,options){const {state,...view}=await loadBudget(directory,options);return view;}

// This ledger is outside the repository, shared by all invocations of this sample.
// Reserving is deliberately irreversible here: an interrupted HTTP call may be billed.
export async function reserveSampleBudget(directory,caseId,amountCny,{maxRequests=10,approvalId,plusGenerationApproved=false,reservationBinding,receiptReconciliation}={}){
  if(typeof plusGenerationApproved!=='boolean'||typeof caseId!=='string'||!/^[\w-]{1,80}$/.test(caseId)||!allowedAmount(amountCny,reservationBinding,{maxRequests,approvalId,plusGenerationApproved}))throw Error('INVALID_RESERVATION');
  if(maxRequests!==10&&!approvedLimit({maxRequests,approvalId}))throw Error('BUDGET_APPROVAL_REQUIRED');
  if(reservationBinding!==undefined&&(!kind(reservationBinding?.kind)||!digest(reservationBinding.operationKey)))throw Error('INVALID_RESERVATION');
  await mkdir(directory,{recursive:true,mode:0o700});
  const lockPath=join(directory,'budget.lock');
  let lock;
  try{lock=await open(lockPath,'wx',0o600);}catch{throw Error('BUDGET_LOCKED');}
  const file=join(directory,'budget.json'),temporary=join(directory,`budget-${crypto.randomUUID()}.tmp`);
  try{
    const {state,accountedCny}=await loadBudget(directory,{receiptReconciliation,currentAttempt:reservationBinding?{id:caseId,...reservationBinding}:undefined});
    if(state.reservations.some(r=>r.caseId===caseId))throw Error('CASE_ALREADY_ATTEMPTED');
    const authorization={maxRequests,approvalId,...(plusGenerationApproved?{plusGenerationApproved:true}:{})},limit=approvedLimit(authorization)||maxRequests;
    const exposure=noCount(authorization)?accountedCny:state.reservedCny;
    const nextExposure=(Math.round(exposure*1e9)+Math.round(amountCny*1e9))/1e9;
    if(state.reservations.length>=limit||nextExposure>approvedCeiling(authorization))throw Error('BUDGET_EXHAUSTED');
    if(limit>(approvedLimit(state.authorization)||10)||plusGenerationApproved&&state.authorization?.plusGenerationApproved!==true){
      state.authorizationHistory??=[];state.authorizationHistory.push({authorization:state.authorization||{maxRequests:10},ceilingCny:state.ceilingCny,at:new Date().toISOString()});
      state.authorization=authorization;state.ceilingCny=approvedCeiling(state.authorization);
    }
    const reservation={caseId,amountCny,at:new Date().toISOString()};
    if(reservationBinding){Object.assign(reservation,{bindingVersion:1,kind:reservationBinding.kind,operationKey:reservationBinding.operationKey});if(reservationBinding.model!==undefined)reservation.model=reservationBinding.model;}
    state.reservations.push(reservation);
    state.reservedCny=reservationNanos(state.reservations)/1e9;
    delete state.accountedCny;
    const handle=await open(temporary,'wx',0o600);
    try{await handle.writeFile(JSON.stringify(state,null,2)+'\n');await handle.sync();}finally{await handle.close();}
    await rename(temporary,file);
    const dirHandle=await open(directory,'r');
    try{await dirHandle.sync();}finally{await dirHandle.close();}
    return reservation;
  }finally{
    await unlink(temporary).catch(()=>{});
    await lock.close();await unlink(lockPath);
  }
}
