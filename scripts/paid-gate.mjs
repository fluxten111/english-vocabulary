import {readFile,open,rename,unlink,realpath,lstat} from 'node:fs/promises';
import {join,relative,isAbsolute} from 'node:path';import {fileURLToPath} from 'node:url';
import {reserveSampleBudget} from './q3b-budget.mjs';
export function createPaidGate(directory){
 let queue=Promise.resolve();
 async function runOne(kind,call){
  if(!['generate','review'].includes(kind)||typeof call!=='function')throw Error('INVALID_PAID_CALL');
  const dir=await realpath(directory),root=await realpath(fileURLToPath(new URL('../',import.meta.url))),r=relative(root,dir);
  if(r!=='..'&&!r.startsWith('../')&&!isAbsolute(r))throw Error('PRIVATE_CACHE_REQUIRED');
  const path=join(dir,'online-paygate.json');
  if((await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e;return null;}))?.isSymbolicLink())throw Error('PRIVATE_CACHE_REQUIRED');
  let lock;try{lock=await open(path+'.lock','wx',0o600);}catch{throw Error('GENERATION_BLOCKED');}
  async function save(state){
   const temp=path+'.'+crypto.randomUUID()+'.tmp';try{
    const f=await open(temp,'wx',0o600);try{await f.writeFile(JSON.stringify(state));await f.sync();}finally{await f.close();}
    await rename(temp,path);const d=await open(dir,'r');try{await d.sync();}finally{await d.close();}
   }finally{await unlink(temp).catch(()=>{});}
  }
  try{
   let state;try{state=JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw Error('GENERATION_BLOCKED');state={schema:1,status:'idle',attempts:[]};}
   if(state.schema!==1||state.status!=='idle'||!Array.isArray(state.attempts)||state.attempts.length>60)throw Error('GENERATION_BLOCKED');
   const attempt={id:'online-'+crypto.randomUUID(),kind,status:'running',at:new Date().toISOString(),costCny:null};
   state.attempts.push(attempt);state.status='running';await save(state);
   let reserved=false;
   try{
    const result=await call(async amount=>{
     if(reserved)throw Error('DOUBLE_RESERVATION');
     await reserveSampleBudget(dir,attempt.id,amount,{maxRequests:60,approvalId:'user-20261130-v012-60'});reserved=true;
    });
    if(!reserved||!Number.isFinite(result?.usage?.costCny)||result.usage.costCny<0||result.usage.costCny>0.01)throw Error('UNKNOWN_USAGE');
    attempt.status='complete';attempt.costCny=result.usage.costCny;state.status='idle';await save(state);return result;
   }catch{
    attempt.status='blocked';state.status='blocked';await save(state);throw Error('GENERATION_BLOCKED');
   }
  }finally{await lock.close();await unlink(path+'.lock');}
 }
 return {run:(kind,call)=>{const job=queue.then(()=>runOne(kind,call));queue=job.catch(()=>{});return job;}};
}

