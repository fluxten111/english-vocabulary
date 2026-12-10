import {canonical,contentDigest} from '../content.mjs';

const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const identityFields=['word','senseId','accent','difficulty','version'];
const FLASH_MODEL='qwen3.7-flash-2026-07-15',PLUS_MODEL='qwen3.7-plus-2026-05-26',GLM_MODEL='glm-5.3-flash';
const FLASH_RESERVATION_NANO=10000000,PLUS_RESERVATION_NANO=100000000,CEILING_NANO=1250000000;
function reservationFor(kind,model){if(model===FLASH_MODEL)return FLASH_RESERVATION_NANO;if(['generate','review'].includes(kind)&&model===PLUS_MODEL)return PLUS_RESERVATION_NANO;if(kind==='review'&&model===GLM_MODEL)return 40000000;throw Error('INVALID_PAID_MODEL');}
const receiptModel=row=>row.schema===1?FLASH_MODEL:row.model;
function jsonCopy(value,code){
 try{const copy=JSON.parse(JSON.stringify(value));if(canonical(copy)!==canonical(value))throw Error();return copy;}catch{throw Error(code);}
}
function checkIdentity(identity){
 if(!identity||Object.keys(identity).length!==identityFields.length||!identityFields.every(key=>typeof identity[key]==='string'&&identity[key].trim()&&identity[key].length<=300)||!['US','UK'].includes(identity.accent))throw Error('INVALID_IDENTITY');
}
async function checkRow(row,key){
 if(!row||Object.keys(row).length!==3||!row.value||typeof row.value!=='object'||Array.isArray(row.value))throw Error('INVALID_CACHE');
 checkIdentity(row.identity);jsonCopy(row,'INVALID_CACHE');
 if(await contentDigest(row.identity)!==key||row.digest!==await contentDigest({identity:row.identity,value:row.value}))throw Error('INVALID_CACHE');
 return row;
}
const indexKey='lesson:index';
async function lessonIndex(storage){
 const index=await storage.get(indexKey);
 if(index===undefined)return [];
 if(!Array.isArray(index)||new Set(index).size!==index.length||!index.every(hex))throw Error('INVALID_CACHE');
 return index;
}
export function createDurableLessonStore(storage){
 const pending=new Map();
 async function readOne(tx,identity,key){
  const index=await lessonIndex(tx),row=await tx.get('lesson:'+key);
  if(row===undefined){if(index.includes(key))throw Error('INVALID_CACHE');return null;}
  if(!index.includes(key))throw Error('INVALID_CACHE');
  await checkRow(row,key);if(canonical(identity)!==canonical(row.identity))throw Error('INVALID_CACHE');return structuredClone(row);
 }
 async function get(identity){checkIdentity(identity);const key=await contentDigest(identity);return storage.transaction(tx=>readOne(tx,identity,key));}
 async function getOrCreate(identity,generate){
  checkIdentity(identity);identity=jsonCopy(identity,'INVALID_IDENTITY');const key=await contentDigest(identity);
  if(pending.has(key))return structuredClone(await pending.get(key));
  const task=(async()=>{
   const old=await get(identity);if(old)return old;
   // External providers are never invoked inside a retryable storage transaction.
   const value=jsonCopy(await generate(),'INVALID_CACHE');
   const row={identity,value,digest:await contentDigest({identity,value})};await checkRow(row,key);
   return storage.transaction(async tx=>{
    const existing=await readOne(tx,identity,key);if(existing)return existing;
    const index=await lessonIndex(tx);await tx.put('lesson:'+key,row);await tx.put(indexKey,[...index,key]);return structuredClone(row);
   });
  })().finally(()=>pending.delete(key));pending.set(key,task);return structuredClone(await task);
 }
 async function exportBackup(){return storage.transaction(async tx=>{
  const entries={};for(const key of await lessonIndex(tx)){const row=await tx.get('lesson:'+key);await checkRow(row,key);entries[key]=structuredClone(row);}return {schema:1,entries};
 });}
 return {get,getOrCreate,exportBackup};
}

const ledgerKey='paid:ledger';
const baselineKey='paid:initial-exposure';
const ledgerBinding=ledger=>({schema:ledger.schema,initialExposureNano:ledger.initialExposureNano,receiptKeys:ledger.receiptKeys});
async function bindLedger(ledger){return {...ledgerBinding(ledger),digest:await contentDigest(ledgerBinding(ledger))};}
const receiptKey=(kind,operationKey)=>'paid:receipt:'+kind+':'+operationKey;
function costNano(result,reservationNano){
 const cost=result?.usage?.costCny,nano=Math.round(cost*1e9);
 if(!Number.isFinite(cost)||cost<0||cost>reservationNano/1e9||!Number.isSafeInteger(nano)||Math.abs(cost*1e9-nano)>.0001)throw Error('UNKNOWN_USAGE');
 return nano;
}
const receiptBinding=row=>({id:row.id,kind:row.kind,operationKey:row.operationKey,...(row.schema===2?{model:row.model}:{}),reservationNano:row.reservationNano,costNano:row.costNano,result:row.result});
async function checkReceipt(row,key){
 if(!row||![1,2].includes(row.schema)||typeof row.id!=='string'||!/^[\w-]{1,100}$/.test(row.id)||!['generate','review'].includes(row.kind)||!hex(row.operationKey)||key!==receiptKey(row.kind,row.operationKey)||!['running','blocked','complete'].includes(row.status))throw Error('INVALID_RECEIPT');
 try{if(row.schema===1&&row.model!==undefined||row.reservationNano!==reservationFor(row.kind,receiptModel(row)))throw Error();}catch{throw Error('INVALID_RECEIPT');}
 jsonCopy(row,'INVALID_RECEIPT');
 if(row.status==='complete'){
  try{if(row.costNano!==costNano(row.result,row.reservationNano)||row.resultDigest!==await contentDigest(receiptBinding(row)))throw Error();}catch{throw Error('INVALID_RECEIPT');}
 }else if(row.costNano!==null||row.result!==undefined||row.resultDigest!==undefined)throw Error('INVALID_RECEIPT');
 return row;
}
// Nanoyuan are integer billionths of CNY. The explicit retained baseline covers
// the old ledger's entire known/unknown exposure; this adapter never resets it.
export function createDurablePaidGate(storage,{initialExposureNano,plusGenerationApproved=false,glmReviewApproved=false,ceilingNano=CEILING_NANO}={}){
 if(![CEILING_NANO,2250000000].includes(ceilingNano))throw Error('INVALID_BUDGET');
 if(!Number.isSafeInteger(initialExposureNano)||initialExposureNano<0||initialExposureNano>ceilingNano)throw Error('INVALID_BASELINE');
 let queue=Promise.resolve();
 async function view(tx){
  let ledger=await tx.get(ledgerKey);const baseline=await tx.get(baselineKey),storedReceipts=await tx.list({prefix:'paid:receipt:'});
  // A valid older index is not proof that no later calls were charged. Read
  // the complete receipt registry in this same transaction, including startup.
  if(ledger===undefined&&baseline===undefined&&storedReceipts.size)throw Error('INVALID_RECEIPT');
  if(ledger===undefined&&baseline===undefined){ledger=await bindLedger({schema:1,initialExposureNano,receiptKeys:[]});await tx.put(baselineKey,{schema:1,initialExposureNano});await tx.put(ledgerKey,ledger);}
  else if(ledger===undefined||baseline===undefined||baseline.schema!==1||Object.keys(baseline).length!==2)throw Error('INVALID_RECEIPT');
  else if(baseline.initialExposureNano!==initialExposureNano)throw Error('BASELINE_MISMATCH');
  if(ledger.initialExposureNano!==initialExposureNano)throw Error('BASELINE_MISMATCH');
  if(ledger.schema!==1||Object.keys(ledger).length!==4||!Array.isArray(ledger.receiptKeys)||new Set(ledger.receiptKeys).size!==ledger.receiptKeys.length||ledger.digest!==await contentDigest(ledgerBinding(ledger)))throw Error('INVALID_RECEIPT');
  if(storedReceipts.size!==ledger.receiptKeys.length||ledger.receiptKeys.some(key=>!storedReceipts.has(key)))throw Error('INVALID_RECEIPT');
  const receipts=[],ids=new Set();let knownNano=0,unknownNano=0,status='idle';
  for(const key of ledger.receiptKeys){
   if(typeof key!=='string')throw Error('INVALID_RECEIPT');const row=await checkReceipt(storedReceipts.get(key),key);
   if(ids.has(row.id))throw Error('INVALID_RECEIPT');ids.add(row.id);receipts.push(row);
   if(row.status==='complete')knownNano+=row.costNano;else{unknownNano+=row.reservationNano;status=row.status==='blocked'||status==='blocked'?'blocked':'running';}
  }
  const exposed=initialExposureNano+knownNano+unknownNano;
  if(!Number.isSafeInteger(exposed)||exposed>ceilingNano)throw Error('INVALID_RECEIPT');
  return {ledger,initialExposureNano,knownNano,unknownNano,ceilingNano,status,receipts};
 }
 async function snapshot(){const {ledger,...result}=await storage.transaction(view);void ledger;return structuredClone(result);}
 async function runOne(kind,call,{operationKey,signal,model=FLASH_MODEL}={}){
  const live=()=>{if(signal?.aborted)throw Error('CANCELLED');};live();
  if(!['generate','review'].includes(kind)||!hex(operationKey)||typeof call!=='function')throw Error('INVALID_PAID_CALL');
  if(kind==='generate'&&model===PLUS_MODEL&&plusGenerationApproved!==true)throw Error('INVALID_PAID_MODEL');
  if(model===GLM_MODEL&&(kind!=='review'||glmReviewApproved!==true))throw Error('INVALID_PAID_MODEL');
  const reservationNano=reservationFor(kind,model);
  const key=receiptKey(kind,operationKey);
  const existing=await storage.transaction(async tx=>{const state=await view(tx),row=state.receipts.find(row=>row.kind===kind&&row.operationKey===operationKey);if(row&&receiptModel(row)!==model)throw Error('INVALID_PAID_MODEL');if(row?.status==='complete')return row.result;if(state.status!=='idle')throw Error('GENERATION_BLOCKED');return null;});
  if(existing!==null)return structuredClone(existing);
  let attempt=null;
  let result;
  try{
   result=await call(async amount=>{
    live();if(amount!==reservationNano/1e9||attempt)throw Error('INVALID_RESERVATION');
    // Only this transaction reserves money. Its commit precedes provider I/O.
    const row=await storage.transaction(async tx=>{
     const state=await view(tx);if(state.status!=='idle'||state.receipts.some(row=>row.kind===kind&&row.operationKey===operationKey))throw Error('GENERATION_BLOCKED');
     if(await tx.get(key)!==undefined)throw Error('INVALID_RECEIPT');
     if(state.initialExposureNano+state.knownNano+state.unknownNano+reservationNano>ceilingNano)throw Error('BUDGET_EXHAUSTED');
     const created={schema:2,id:crypto.randomUUID(),kind,operationKey,model,status:'running',reservationNano,costNano:null};
     await tx.put(key,created);await tx.put(ledgerKey,await bindLedger({...state.ledger,receiptKeys:[...state.ledger.receiptKeys,key]}));return created;
    });attempt=row;live();
   });
   if(!attempt)throw Error('RESERVATION_REQUIRED');result=jsonCopy(result,'UNKNOWN_USAGE');costNano(result,reservationNano);
  }catch(error){
   if(attempt)await storage.transaction(async tx=>{const current=await checkReceipt(await tx.get(key),key);if(current.id!==attempt.id||current.status!=='running')throw Error('INVALID_RECEIPT');await tx.put(key,{...current,status:'blocked'});});
   throw Error(attempt?'GENERATION_BLOCKED':error.message);
  }
  const completed={...attempt,status:'complete',costNano:costNano(result,reservationNano),result};completed.resultDigest=await contentDigest(receiptBinding(completed));
  // If receipt persistence fails, its durable running reservation blocks retry.
  await storage.transaction(async tx=>{const current=await checkReceipt(await tx.get(key),key);if(current.id!==attempt.id||current.status!=='running')throw Error('INVALID_RECEIPT');await tx.put(key,completed);});
  return structuredClone(result);
 }
 return {snapshot,run:(kind,call,options)=>{const task=queue.then(()=>runOne(kind,call,options));queue=task.catch(()=>{});return task;}};
}
