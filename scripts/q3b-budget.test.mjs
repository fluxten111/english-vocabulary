import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reserveSampleBudget} from './q3b-budget.mjs';
import * as budget from './q3b-budget.mjs';
import {contentDigest} from '../content.mjs';
const noCountAuthorization={maxRequests:null,approvalId:'user-20261203-on-demand-no-count'};
const plusModel='qwen3.7-plus-2026-05-26';
test('no-count Plus review reserves its full tenth yuan and preserves every old cent reservation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-plus-'));try{
  await reserveSampleBudget(dir,'old-flash',.01);const old=JSON.parse(await readFile(join(dir,'budget.json'))).reservations[0];
  const reservationBinding={kind:'review',operationKey:'1'.repeat(64),model:plusModel};
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'running',attempts:[{id:'plus',...reservationBinding,receiptVersion:2,status:'running',costCny:null}]}));
  await reserveSampleBudget(dir,'plus',.1,{...noCountAuthorization,reservationBinding});
  const state=JSON.parse(await readFile(join(dir,'budget.json'))),view=await budget.readSampleBudget(dir);
  assert.deepEqual(state.reservations[0],old);assert.equal(state.reservations[1].model,plusModel);assert.equal(state.reservations[1].amountCny,.1);assert.equal(state.reservedCny,.11);
  assert.equal(view.unknownCny,.11);assert.equal(view.accountedCny,.11);assert.equal(view.ceilingCny,1.25);
  await assert.rejects(()=>reserveSampleBudget(dir,'plus',.1,{...noCountAuthorization,reservationBinding}),/CASE_ALREADY_ATTEMPTED/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
for(const [name,authorization,binding,amount] of [
 ['old sample profile',{}, {kind:'review',operationKey:'2'.repeat(64),model:plusModel},.1],
 ['old125 profile',{maxRequests:125,approvalId:'user-20261203-v012-125'}, {kind:'review',operationKey:'2'.repeat(64),model:plusModel},.1],
 ['missing model',noCountAuthorization,{kind:'review',operationKey:'2'.repeat(64)},.1],
 ['wrong model',noCountAuthorization,{kind:'review',operationKey:'2'.repeat(64),model:'qwen3.7-flash-2026-07-15'},.1],
 ['generation',noCountAuthorization,{kind:'generate',operationKey:'2'.repeat(64),model:plusModel},.1],
 ['under-reserved Plus',noCountAuthorization,{kind:'review',operationKey:'2'.repeat(64),model:plusModel},.01]
])test('Plus authorization cannot extend '+name,async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-plus-denied-'));try{
  await assert.rejects(()=>reserveSampleBudget(dir,'denied',amount,{...authorization,reservationBinding:binding}),/INVALID_RESERVATION|BUDGET_APPROVAL_REQUIRED/);
  await assert.rejects(()=>readFile(join(dir,'budget.json')),error=>error.code==='ENOENT');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('mixed unknown cent and tenth-yuan reservations stop exactly at the unchanged1.25 ceiling',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-plus-cap-'));try{
  const reservations=Array.from({length:115},(_,i)=>({caseId:'old-'+i,amountCny:.01}));
  await writeFile(join(dir,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1.25,reservedCny:1.15,reservations,authorization:{maxRequests:125,approvalId:'user-20261203-v012-125'}}));
  const reservationBinding={kind:'review',operationKey:'3'.repeat(64),model:plusModel};
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'running',attempts:[{id:'last-plus',...reservationBinding,receiptVersion:2,status:'running',costCny:null}]}));
  await reserveSampleBudget(dir,'last-plus',.1,{...noCountAuthorization,reservationBinding});
  const view=await budget.readSampleBudget(dir);assert.equal(view.unknownCny,1.25);assert.equal(view.reservedCny,1.25);
  await assert.rejects(()=>reserveSampleBudget(dir,'over',.01,noCountAuthorization),/BUDGET_EXHAUSTED/);
  assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,116);
 }finally{await rm(dir,{recursive:true,force:true});}
});
async function legacyFixture(dir){
 const reservations=[{caseId:'legacy-a',amountCny:.01},{caseId:'legacy-b',amountCny:.01}];
 const row={id:'legacy-a',kind:'generate',status:'complete',operationKey:'a'.repeat(64),costCny:.001,result:{usage:{costCny:.001}}};
 row.resultDigest=await contentDigest({operationKey:row.operationKey,kind:row.kind,result:row.result});
 const state={schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:.02,reservations};
 await writeFile(join(dir,'budget.json'),JSON.stringify(state));
 await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[row]}));
 return {state,row};
}
test('copied legacy receipt cannot settle two reservation identities',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-copy-'));try{
  const {row}=await legacyFixture(dir);
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[row,{...row,id:'legacy-b'}]}));
  await assert.rejects(()=>reserveSampleBudget(dir,'next',.01,noCountAuthorization),/INVALID_BUDGET_RECEIPT/);
  assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('legacy costs remain unknown by default and exact operator mapping cannot excuse later reservations',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-map-'));try{
  const {state,row}=await legacyFixture(dir),before=await readFile(join(dir,'budget.json'),'utf8');
  assert.equal((await budget.readSampleBudget(dir)).accountedCny,.02);
  const receiptReconciliation={authorization:'TEST operator snapshot',entries:[{caseId:row.id,reservationDigest:await contentDigest(state.reservations[0]),attemptDigest:await contentDigest(row)}]};
  const view=await budget.readSampleBudget(dir,{receiptReconciliation});assert.equal(view.knownCny,.001);assert.equal(view.unknownCny,.01);assert.equal(view.accountedCny,.011);
  assert.equal(await readFile(join(dir,'budget.json'),'utf8'),before,'read-only view must not rewrite historical rows');
  await reserveSampleBudget(dir,'later',.01,{...noCountAuthorization,receiptReconciliation});
  assert.equal((await budget.readSampleBudget(dir,{receiptReconciliation})).accountedCny,.021);
  row.costCny=.002;row.result.usage.costCny=.002;row.resultDigest=await contentDigest({operationKey:row.operationKey,kind:row.kind,result:row.result});
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[row]}));
  await assert.rejects(()=>reserveSampleBudget(dir,'changed',.01,{...noCountAuthorization,receiptReconciliation}),/INVALID_BUDGET_RECEIPT/);
  assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,3);
 }finally{await rm(dir,{recursive:true,force:true});}
});
for(const name of ['budget.json','online-paygate.json'])test('JSON null in '+name+' cannot be treated as a fresh missing ledger',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-null-'));try{
  await writeFile(join(dir,name),'null');
  await assert.rejects(()=>reserveSampleBudget(dir,'new',.01,noCountAuthorization),/INVALID_BUDGET_(STATE|RECEIPT)/);
  assert.equal(await readFile(join(dir,name),'utf8'),'null');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('an explicit frozen mapping can reconcile a complete pre-result legacy attempt only once',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-old-cost-'));try{
  const {state}=await legacyFixture(dir),row={id:'legacy-a',status:'complete',kind:'generate',costCny:.002};
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[row]}));
  assert.equal((await budget.readSampleBudget(dir)).accountedCny,.02);
  const receiptReconciliation={authorization:'TEST separately frozen cost',entries:[{caseId:row.id,reservationDigest:await contentDigest(state.reservations[0]),attemptDigest:await contentDigest(row)}]};
  assert.equal((await budget.readSampleBudget(dir,{receiptReconciliation})).accountedCny,.012);
  await assert.rejects(()=>reserveSampleBudget(dir,'new',.01,{...noCountAuthorization,receiptReconciliation:{...receiptReconciliation,entries:[...receiptReconciliation.entries,...receiptReconciliation.entries]}}),/INVALID_BUDGET_RECEIPT/);
  assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('exact frozen unreserved legacy failure keeps an additional unknown fee without fabricating a reservation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-unreserved-'));try{
  const {state,row}=await legacyFixture(dir),blocked={id:'legacy-unreserved',kind:'generate',status:'blocked',operationKey:'b'.repeat(64),costCny:null};
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[row,blocked]}));
  await assert.rejects(()=>reserveSampleBudget(dir,'default',.01,noCountAuthorization),/INVALID_BUDGET_RECEIPT/);
  const receiptReconciliation={authorization:'TEST independently frozen pre-reservation failure',entries:[],unreservedAttempts:[{id:blocked.id,attemptDigest:await contentDigest(blocked)}]};
  const before=await readFile(join(dir,'budget.json'),'utf8'),view=await budget.readSampleBudget(dir,{receiptReconciliation});
  assert.equal(view.knownCny,0);assert.equal(view.unknownCny,.03);assert.equal(view.accountedCny,.03);assert.equal(view.reservedCny,.02);assert.equal(view.reservationCount,2);assert.equal(await readFile(join(dir,'budget.json'),'utf8'),before);
  await reserveSampleBudget(dir,'new',.01,{...noCountAuthorization,receiptReconciliation});
  assert.equal((await budget.readSampleBudget(dir,{receiptReconciliation})).accountedCny,.04);assert.deepEqual(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.slice(0,2),state.reservations);
  blocked.operationKey='c'.repeat(64);await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[row,blocked]}));
  await assert.rejects(()=>reserveSampleBudget(dir,'tampered',.01,{...noCountAuthorization,receiptReconciliation}),/INVALID_BUDGET_RECEIPT/);
  assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,3);
 }finally{await rm(dir,{recursive:true,force:true});}
});
for(const mutation of [{status:'complete',costCny:.001},{receiptVersion:2},{reservationDigest:'a'.repeat(64)},{model:plusModel},{result:{usage:{costCny:.001}}}])test('operator unreserved exception cannot excuse a paid or newly bound orphan: '+JSON.stringify(mutation),async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-not-legacy-'));try{
  const blocked={id:'orphan',kind:'generate',operationKey:'d'.repeat(64),status:'blocked',costCny:null,...mutation};
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[blocked]}));
  const receiptReconciliation={authorization:'TEST cannot authorize a paid orphan',entries:[],unreservedAttempts:[{id:blocked.id,attemptDigest:await contentDigest(blocked)}]};
  await assert.rejects(()=>reserveSampleBudget(dir,'next',.01,{...noCountAuthorization,receiptReconciliation}),/INVALID_BUDGET_RECEIPT/);
  await assert.rejects(()=>readFile(join(dir,'budget.json')),e=>e.code==='ENOENT');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('explicit no-count authorization retains125 reservations and accounts only bound actual costs plus unknown reservations',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-no-count-'));try{
  const reservations=Array.from({length:125},(_,i)=>({caseId:'old-'+i,amountCny:0.01})),attempts=[];
  for(let i=0;i<124;i++){const row={id:'old-'+i,kind:'review',status:'complete',operationKey:i.toString(16).padStart(64,'0'),costCny:0.001,result:{usage:{costCny:0.001}}};row.resultDigest=await contentDigest({operationKey:row.operationKey,kind:row.kind,result:row.result});attempts.push(row);}
  attempts.push({id:'old-124',kind:'review',status:'blocked',costCny:null});
  await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts}));
  await writeFile(join(dir,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1.25,reservedCny:1.25,reservations,authorization:{maxRequests:125,approvalId:'user-20261203-v012-125'}}));
  const receiptReconciliation={authorization:'TEST preserved legacy snapshot',entries:await Promise.all(attempts.slice(0,124).map(async row=>({caseId:row.id,reservationDigest:await contentDigest(reservations.find(r=>r.caseId===row.id)),attemptDigest:await contentDigest(row)})))};
  const auth={maxRequests:null,approvalId:'user-20261203-on-demand-no-count',receiptReconciliation};
  await assert.rejects(()=>reserveSampleBudget(dir,'bad',.01,{...auth,approvalId:'wrong'}),/BUDGET_APPROVAL_REQUIRED/);
  await reserveSampleBudget(dir,'new-126',.01,auth);
  const after=JSON.parse(await readFile(join(dir,'budget.json')));assert.equal(after.reservations.length,126);assert.deepEqual(after.reservations.slice(0,125),reservations);assert.equal(after.reservedCny,1.26);assert.equal((await budget.readSampleBudget(dir,{receiptReconciliation})).accountedCny,.144);assert.equal(after.accountedCny,undefined);assert.equal(after.ceilingCny,1.25);assert.deepEqual(after.authorization,{maxRequests:auth.maxRequests,approvalId:auth.approvalId});assert.equal(after.authorizationHistory[0].authorization.maxRequests,125);
  attempts[0].result.usage.costCny=0;await writeFile(join(dir,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts}));
  await assert.rejects(()=>reserveSampleBudget(dir,'tampered',.01,auth),/INVALID_BUDGET_RECEIPT/);assert.equal(JSON.parse(await readFile(join(dir,'budget.json'))).reservations.length,126);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('no-count authorization still reserves unknown usage and cannot exceed the retained monetary ceiling',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'q3b-no-count-money-'));try{
  const auth={maxRequests:null,approvalId:'user-20261203-on-demand-no-count'};
  for(let i=0;i<125;i++)await reserveSampleBudget(dir,'unknown-'+i,.01,auth);
  await assert.rejects(()=>reserveSampleBudget(dir,'over-money',.01,auth),/BUDGET_EXHAUSTED/);
  const state=JSON.parse(await readFile(join(dir,'budget.json')));assert.equal((await budget.readSampleBudget(dir)).accountedCny,1.25);assert.equal(state.accountedCny,undefined);assert.equal(state.reservations.length,125);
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
