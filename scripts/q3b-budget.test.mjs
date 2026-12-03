import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reserveSampleBudget} from './q3b-budget.mjs';
import {contentDigest} from '../content.mjs';
test('explicit no-count authorization retains125 reservations and accounts only bound actual costs plus unknown reservations',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-no-count-'));try{
  const reservations=Array.from({length:125},(_,i)=>({caseId:'old-'+i,amountCny:0.01})),attempts=[];
  for(let i=0;i<124;i++){const row={id:'old-'+i,kind:'review',status:'complete',operationKey:i.toString(16).padStart(64,'0'),costCny:0.001,result:{usage:{costCny:0.001}}};row.resultDigest=await contentDigest({operationKey:row.operationKey,kind:row.kind,result:row.result});attempts.push(row);}
  attempts.push({id:'old-124',kind:'review',status:'blocked',costCny:null});
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts}));
  await writeFile(join(dir,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1.25,reservedCny:1.25,reservations,authorization:{maxRequests:125,approvalId:'user-20261203-v012-125'}}));
  const auth={maxRequests:null,approvalId:'user-20261203-on-demand-no-count'};
  await assert.rejects(()=>reserveSampleBudget(dir,'bad',.01,{...auth,approvalId:'wrong'}),/BUDGET_APPROVAL_REQUIRED/);
  await reserveSampleBudget(dir,'new-126',.01,auth);
  const after=JSON.parse(await readFile(join(dir,'budget.json')));assert.equal(after.reservations.length,126);assert.deepEqual(after.reservations.slice(0,125),reservations);assert.equal(after.reservedCny,1.26);assert.equal(after.accountedCny,.144);assert.equal(after.ceilingCny,1.25);assert.deepEqual(after.authorization,auth);assert.equal(after.authorizationHistory[0].authorization.maxRequests,125);
  attempts[0].result.usage.costCny=0;await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts}));
  await assert.rejects(()=>reserveSampleBudget(dir,'tampered',.01,auth),/INVALID_BUDGET_RECEIPT/);assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,126);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('no-count authorization still reserves unknown usage and cannot exceed the retained monetary ceiling',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-no-count-money-'));try{
  const auth={maxRequests:null,approvalId:'user-20261203-on-demand-no-count'};
  for(let i=0;i<125;i++)await reserveSampleBudget(dir,'unknown-'+i,.01,auth);
  await assert.rejects(()=>reserveSampleBudget(dir,'over-money',.01,auth),/BUDGET_EXHAUSTED/);
  const state=JSON.parse(await readFile(join(dir,'budget.json')));assert.equal(state.accountedCny,1.25);assert.equal(state.reservations.length,125);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('explicit125 authorization preserves100 old reservations, raises only its approved ceiling and rejects call126',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-125-'));try{
  const prior={maxRequests:100,approvalId:'user-20261202-v012-100'},auth={maxRequests:125,approvalId:'user-20261203-v012-125'};
  const reservations=Array.from({length:100},(_,i)=>({caseId:'prior-'+i,amountCny:0.01}));
  await writeFile(join(dir,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:1,reservations,authorization:prior}));
  await assert.rejects(()=>reserveSampleBudget(dir,'wrong',0.01,{...auth,approvalId:'wrong'}),/BUDGET_APPROVAL_REQUIRED/);
  for(let i=100;i<125;i++)await reserveSampleBudget(dir,'new-'+i,0.01,auth);
  await assert.rejects(()=>reserveSampleBudget(dir,'over',0.01,auth),/BUDGET_EXHAUSTED/);
  const after=JSON.parse(await readFile(join(dir,'budget.json')));assert.deepEqual(after.reservations.slice(0,100),reservations);assert.equal(after.ceilingCny,1.25);assert.equal(after.reservedCny,1.25);assert.deepEqual(after.authorizationHistory[0].authorization,prior);
  await assert.rejects(()=>reserveSampleBudget(dir,'default',0.01),/BUDGET_EXHAUSTED/);
  after.ceilingCny=2;await writeFile(join(dir,'budget.json'),JSON.stringify(after));await assert.rejects(()=>reserveSampleBudget(dir,'corrupt',0.01,auth),/INVALID_BUDGET_STATE/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('explicit hundred-call extension preserves ninety old reservations and stops at the original yuan ceiling',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-hundred-'));try{
  const reservations=Array.from({length:90},(_,i)=>({caseId:'old-'+i,amountCny:0.01}));
  await writeFile(join(dir,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:0.9,reservations,authorization:{maxRequests:90,approvalId:'user-20261202-v012-90'}}));
  const auth={maxRequests:100,approvalId:'user-20261202-v012-100'};
  await assert.rejects(()=>reserveSampleBudget(dir,'wrong',0.01,{...auth,approvalId:'wrong'}),/BUDGET_APPROVAL_REQUIRED/);
  for(let i=90;i<100;i++)await reserveSampleBudget(dir,'new-'+i,0.01,auth);
  await assert.rejects(()=>reserveSampleBudget(dir,'over',0.01,auth),/BUDGET_EXHAUSTED/);
  const b=JSON.parse(await readFile(join(dir,'budget.json')));assert.deepEqual(b.reservations.slice(0,90),reservations);assert.equal(b.reservedCny,1);assert.equal(b.ceilingCny,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('persistent sample reservations survive restart, reject repeated cases, and stop at ten',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'q3b-budget-'));
  try{
    for(let i=0;i<10;i++)await reserveSampleBudget(dir,`case-${i}`,0.01);
    await assert.rejects(()=>reserveSampleBudget(dir,'case-10',0.01),/BUDGET_EXHAUSTED/);
    await assert.rejects(()=>reserveSampleBudget(dir,'case-0',0.01),/CASE_ALREADY_ATTEMPTED/);
    const state=JSON.parse(await readFile(join(dir,'budget.json'),'utf8'));
    assert.equal(state.reservations.length,10);
    assert.equal(state.reservedCny,0.1);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('concurrent runs cannot over-reserve; corrupted or locked budget never permits a request',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'q3b-budget-'));
  try{
    const r=await Promise.allSettled(Array.from({length:12},(_,i)=>reserveSampleBudget(dir,`case-${i}`,0.01)));
    assert(r.some(x=>x.status==='fulfilled'));assert(r.some(x=>x.status==='rejected'));
    const file=join(dir,'budget.json');
    const state=JSON.parse(await readFile(file,'utf8'));assert(state.reservations.length<=10);
    await writeFile(file,'{"reservedCny":0}');
    await assert.rejects(()=>reserveSampleBudget(dir,'new',0.01),/INVALID_BUDGET_STATE/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('explicit 60-request authorization preserves old reservations and still enforces one yuan and sixty calls',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'q3b-expanded-'));
  const authorization={maxRequests:60,approvalId:'user-20261130-v012-60'};
  try{
    await reserveSampleBudget(dir,'old',0.01);
    const first=JSON.parse(await readFile(join(dir,'budget.json'),'utf8')).reservations[0];
    for(let i=1;i<60;i++)await reserveSampleBudget(dir,'extra-'+i,0.01,authorization);
    await assert.rejects(()=>reserveSampleBudget(dir,'over',0.01,authorization),/BUDGET_EXHAUSTED/);
    const after=JSON.parse(await readFile(join(dir,'budget.json'),'utf8'));
    assert.deepEqual(after.reservations[0],first);assert.equal(after.reservedCny,0.6);assert.equal(after.ceilingCny,1);
    assert.equal(after.authorization.approvalId,authorization.approvalId);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('additional twenty calls require exact new authorization, preserve old sixty, and stop at eighty',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-eighty-'));
 const original={maxRequests:60,approvalId:'user-20261130-v012-60'},expanded={maxRequests:80,approvalId:'user-20261202-v012-80'};
 try{
  const reservations=Array.from({length:60},(_,i)=>({caseId:'old-'+i,amountCny:0.01,at:'2026-12-01'}));
  await writeFile(join(dir,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:0.6,reservations,authorization:original}));
  await assert.rejects(()=>reserveSampleBudget(dir,'unauthorized',0.01,{...expanded,approvalId:'wrong'}),/BUDGET_APPROVAL_REQUIRED/);
  await assert.rejects(()=>reserveSampleBudget(dir,'old-limit',0.01,original),/BUDGET_EXHAUSTED/);
  for(let i=60;i<80;i++)await reserveSampleBudget(dir,'new-'+i,0.01,expanded);
  await assert.rejects(()=>reserveSampleBudget(dir,'over',0.01,expanded),/BUDGET_EXHAUSTED/);
  const after=JSON.parse(await readFile(join(dir,'budget.json')));
  assert.deepEqual(after.reservations.slice(0,60),reservations);assert.equal(after.reservedCny,0.8);assert.equal(after.ceilingCny,1);
  assert.deepEqual(after.authorization,expanded);
  await assert.rejects(()=>reserveSampleBudget(dir,'default-limit',0.01),/BUDGET_EXHAUSTED/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('explicit ninety-call quality revalidation retains all eighty-call history and stops at ninety',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-ninety-'));try{
  const reservations=Array.from({length:78},(_,i)=>({caseId:'prior-'+i,amountCny:0.01,at:'2026-12-02'}));
  await writeFile(join(dir,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:0.78,reservations,authorization:{maxRequests:80,approvalId:'user-20261202-v012-80'}}));
  const authorization={maxRequests:90,approvalId:'user-20261202-v012-90'};
  await assert.rejects(()=>reserveSampleBudget(dir,'wrong',0.01,{...authorization,approvalId:'wrong'}),/BUDGET_APPROVAL_REQUIRED/);
  for(let i=78;i<90;i++)await reserveSampleBudget(dir,'quality-'+i,0.01,authorization);
  await assert.rejects(()=>reserveSampleBudget(dir,'over',0.01,authorization),/BUDGET_EXHAUSTED/);
  const after=JSON.parse(await readFile(join(dir,'budget.json')));assert.deepEqual(after.reservations.slice(0,78),reservations);
  assert.equal(after.reservedCny,0.9);assert.equal(after.ceilingCny,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
