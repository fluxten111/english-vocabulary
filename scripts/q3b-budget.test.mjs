import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reserveSampleBudget} from './q3b-budget.mjs';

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
