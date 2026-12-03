import {open,readFile,rename,unlink,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const approvedLimit=({maxRequests,approvalId}={})=>maxRequests===60&&approvalId==='user-20261130-v012-60'?60:maxRequests===80&&approvalId==='user-20261202-v012-80'?80:maxRequests===90&&approvalId==='user-20261202-v012-90'?90:maxRequests===100&&approvalId==='user-20261202-v012-100'?100:maxRequests===125&&approvalId==='user-20261203-v012-125'?125:0;
const approvedCeiling=auth=>approvedLimit(auth)===125?1.25:1;

// This ledger is outside the repository, shared by all invocations of this sample.
// Reserving is deliberately irreversible here: an interrupted HTTP call may be billed.
export async function reserveSampleBudget(directory,caseId,amountCny,{maxRequests=10,approvalId}={}){
  if(typeof caseId!=='string'||!/^[\w-]{1,80}$/.test(caseId)||amountCny!==0.01)throw Error('INVALID_RESERVATION');
  if(maxRequests!==10&&!approvedLimit({maxRequests,approvalId}))throw Error('BUDGET_APPROVAL_REQUIRED');
  await mkdir(directory,{recursive:true,mode:0o700});
  const lockPath=join(directory,'budget.lock');
  let lock;
  try{lock=await open(lockPath,'wx',0o600);}catch{throw Error('BUDGET_LOCKED');}
  const file=join(directory,'budget.json'),temporary=join(directory,`budget-${crypto.randomUUID()}.tmp`);
  try{
    let state;
    try{state=JSON.parse(await readFile(file,'utf8'));}
    catch(error){if(error.code!=='ENOENT')throw Error('INVALID_BUDGET_STATE');
      state={schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:0,reservations:[]};}
    if(state.schema!==1||state.task!=='v012-20261130'||state.ceilingCny!==approvedCeiling(state.authorization)||
      !Array.isArray(state.reservations)||state.authorization&&!approvedLimit(state.authorization)||state.reservations.length>(approvedLimit(state.authorization)||10)||
      state.reservedCny!==state.reservations.length/100||
      !state.reservations.every(r=>r&&typeof r.caseId==='string'&&r.amountCny===0.01)||
      new Set(state.reservations.map(r=>r.caseId)).size!==state.reservations.length)
      throw Error('INVALID_BUDGET_STATE');
    if(state.reservations.some(r=>r.caseId===caseId))throw Error('CASE_ALREADY_ATTEMPTED');
    if(state.reservations.length>=maxRequests||state.reservedCny+amountCny>approvedCeiling({maxRequests,approvalId}))throw Error('BUDGET_EXHAUSTED');
    if(maxRequests>(approvedLimit(state.authorization)||10)){
      state.authorizationHistory??=[];state.authorizationHistory.push({authorization:state.authorization||{maxRequests:10},ceilingCny:state.ceilingCny,at:new Date().toISOString()});
      state.authorization={maxRequests,approvalId};state.ceilingCny=approvedCeiling(state.authorization);
    }
    state.reservations.push({caseId,amountCny,at:new Date().toISOString()});
    state.reservedCny=state.reservations.length/100;
    const handle=await open(temporary,'wx',0o600);
    try{await handle.writeFile(JSON.stringify(state,null,2)+'\n');await handle.sync();}finally{await handle.close();}
    await rename(temporary,file);
    const dirHandle=await open(directory,'r');
    try{await dirHandle.sync();}finally{await dirHandle.close();}
  }finally{
    await unlink(temporary).catch(()=>{});
    await lock.close();await unlink(lockPath);
  }
}
