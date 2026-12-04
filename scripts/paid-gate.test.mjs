import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,readFile,writeFile,mkdir,rename} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';import {createPaidGate} from './paid-gate.mjs';
import * as budget from './q3b-budget.mjs';
import {contentDigest} from '../content.mjs';
const plusModel='qwen3.7-plus-2026-05-26';
test('explicit Plus authoring settles and reuses a generation receipt without extending old review-only authorization',()=>fixture(async d=>{
 let calls=0;const call=async reserve=>{await reserve(.1);calls++;return {usage:{costCny:.006},text:'Plus generated'};},operationKey='f'.repeat(64);
 await assert.rejects(()=>createPaidGate(d,{budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION}).run('generate',call,{operationKey,model:plusModel}),/INVALID_PAID_CALL/);assert.equal(calls,0);
 await createPaidGate(d,{budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION}).run('generate',async reserve=>{await reserve(.01);calls++;return {usage:{costCny:.001}};},{operationKey:'e'.repeat(64)});
 const old=JSON.parse(await readFile(join(d,'budget.json'))).reservations[0];
 const options={budgetAuthorization:{...budget.ON_DEMAND_AUTHORIZATION,plusGenerationApproved:true}};
 assert.equal((await createPaidGate(d,options).run('generate',call,{operationKey,model:plusModel})).text,'Plus generated');
 assert.equal((await createPaidGate(d,options).run('generate',call,{operationKey,model:plusModel})).text,'Plus generated');assert.equal(calls,2);
 const view=await budget.readSampleBudget(d);assert.equal(view.knownCny,.007);assert.equal(view.unknownCny,0);assert.equal(view.ceilingCny,1.25);
 const ledger=JSON.parse(await readFile(join(d,'budget.json')));assert.deepEqual(ledger.reservations[0],old);assert.equal(ledger.authorization.plusGenerationApproved,true);assert.equal(ledger.authorizationHistory.at(-1).authorization.plusGenerationApproved,undefined);
 const receipt=JSON.parse(await readFile(join(d,'online-paygate.json'))).attempts.at(-1);assert.equal(receipt.kind,'generate');assert.equal(receipt.model,plusModel);
}));
test('Plus review settles against its own tenth-yuan reservation and reuses only the bound model',()=>fixture(async d=>{
 const options={budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION};let calls=0;
 await createPaidGate(d,options).run('generate',async reserve=>{calls++;await reserve(.01);return {usage:{costCny:.001}};},{operationKey:'0'.repeat(64)});
 const oldBudget=JSON.parse(await readFile(join(d,'budget.json'))).reservations[0],oldReceipt=JSON.parse(await readFile(join(d,'online-paygate.json'))).attempts[0];
 const call=async reserve=>{calls++;await reserve(.1);assert.equal((await budget.readSampleBudget(d)).unknownCny,.1);return {text:'Plus checked',usage:{costCny:.032000001}};};
 const result=await createPaidGate(d,options).run('review',call,{operationKey:'1'.repeat(64),model:plusModel});assert.equal(result.text,'Plus checked');
 const ledger=JSON.parse(await readFile(join(d,'budget.json'))),state=JSON.parse(await readFile(join(d,'online-paygate.json'))),view=await budget.readSampleBudget(d);
 assert.deepEqual(ledger.reservations[0],oldBudget);assert.deepEqual(state.attempts[0],oldReceipt);assert.equal(ledger.reservedCny,.11);assert.equal(ledger.reservations[1].amountCny,.1);assert.equal(ledger.reservations[1].model,plusModel);assert.equal(state.attempts[1].model,plusModel);
 assert.equal(view.knownCny,.033000001);assert.equal(view.unknownCny,0);assert.equal(view.accountedCny,.033000001);
 await createPaidGate(d,options).run('review',call,{operationKey:'1'.repeat(64),model:plusModel});assert.equal(calls,2);
 await assert.rejects(()=>createPaidGate(d,options).run('review',call,{operationKey:'1'.repeat(64)}),/GENERATION_BLOCKED/);assert.equal(calls,2);
}));
for(const costCny of [null,.100000001])test('unknown or oversized Plus usage retains the full tenth-yuan risk: '+costCny,()=>fixture(async d=>{
 let calls=0;const options={budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION};
 await assert.rejects(()=>createPaidGate(d,options).run('review',async reserve=>{calls++;await reserve(.1);return {usage:costCny===null?null:{costCny}};},{operationKey:'2'.repeat(64),model:plusModel}),/GENERATION_BLOCKED/);
 assert.equal(calls,1);assert.equal((await budget.readSampleBudget(d)).unknownCny,.1);
 await assert.rejects(()=>createPaidGate(d,options).run('review',()=>{calls++;},{operationKey:'3'.repeat(64),model:plusModel}),/GENERATION_BLOCKED/);assert.equal(calls,1);
}));
for(const mutation of ['attempt model','reservation model','reservation amount'])test('Plus binding rejects '+mutation+' tampering before any paid call',()=>fixture(async d=>{
 let calls=0;const options={budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION},call=async reserve=>{calls++;await reserve(.1);return {usage:{costCny:.02}};},operationKey='4'.repeat(64);
 await createPaidGate(d,options).run('review',call,{operationKey,model:plusModel});
 const p=join(d,'online-paygate.json'),b=join(d,'budget.json'),state=JSON.parse(await readFile(p)),ledger=JSON.parse(await readFile(b));
 if(mutation==='attempt model')delete state.attempts[0].model;
 if(mutation==='reservation model')delete ledger.reservations[0].model;
 if(mutation==='reservation amount'){ledger.reservations[0].amountCny=.01;ledger.reservedCny=.01;}
 await writeFile(p,JSON.stringify(state));await writeFile(b,JSON.stringify(ledger));
 await assert.rejects(()=>createPaidGate(d,options).run('review',call,{operationKey,model:plusModel}),/GENERATION_BLOCKED/);assert.equal(calls,1);
}));
async function fixture(fn){const d=await mkdtemp(join(tmpdir(),'paid-gate-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
test('last paid result, cache hit and restart expose current integer-nano costs without rewriting budget',()=>fixture(async d=>{
 const options={budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION},key='1'.repeat(64);let calls=0;
 const pending=[];const call=async reserve=>{calls++;await reserve(.01);pending.push((await budget.readSampleBudget(d)).accountedCny);return {usage:{costCny:.000000001}};};
 await createPaidGate(d,options).run('generate',call,{operationKey:key});
 const original=await readFile(join(d,'budget.json'),'utf8'),view=await budget.readSampleBudget(d);
 assert.equal(view.knownCny,.000000001);assert.equal(view.unknownCny,0);assert.equal(view.accountedCny,.000000001);
 assert.equal(JSON.parse(original).accountedCny,undefined);
 await createPaidGate(d,options).run('generate',call,{operationKey:key});assert.equal(calls,1);
 assert.equal((await budget.readSampleBudget(d)).accountedCny,.000000001);assert.equal(await readFile(join(d,'budget.json'),'utf8'),original);
 await createPaidGate(d,options).run('review',call,{operationKey:'2'.repeat(64)});
 assert.equal((await budget.readSampleBudget(d)).accountedCny,.000000002);assert.deepEqual(pending,[.01,.010000001]);
 await assert.rejects(()=>readFile(join(d,'online-paygate-recovery.json')),e=>e.code==='ENOENT');
}));
for(const corruption of ['changed id','duplicate id','copied receipt changed id','changed reservation kind','changed reservation operation','orphan receipt'])test('settlement identity damage blocks reuse and further charging: '+corruption,()=>fixture(async d=>{
 let calls=0;const key='3'.repeat(64),call=async reserve=>{calls++;await reserve(.01);return {usage:{costCny:.001}};};
 await createPaidGate(d,{budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION}).run('generate',call,{operationKey:key});
 const p=join(d,'online-paygate.json'),b=join(d,'budget.json'),state=JSON.parse(await readFile(p)),ledger=JSON.parse(await readFile(b));
 if(corruption==='changed id')state.attempts[0].id='different';
 if(corruption==='duplicate id')state.attempts.push(structuredClone(state.attempts[0]));
 if(corruption==='copied receipt changed id'){state.attempts.push({...state.attempts[0],id:'copied'});ledger.reservations.push({caseId:'copied',amountCny:.01});ledger.reservedCny=.02;}
 if(corruption==='changed reservation kind')ledger.reservations[0].kind='review';
 if(corruption==='changed reservation operation')ledger.reservations[0].operationKey='4'.repeat(64);
 if(corruption==='orphan receipt'){ledger.reservations=[];ledger.reservedCny=0;}
 await writeFile(p,JSON.stringify(state));await writeFile(b,JSON.stringify(ledger));
 await assert.rejects(()=>createPaidGate(d,{budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION}).run('generate',call,{operationKey:key}),/GENERATION_BLOCKED/);assert.equal(calls,1);
 assert.equal(JSON.parse(await readFile(b)).reservations.length,ledger.reservations.length);
}));
for(const damage of ['missing','stale'])test('completed paid history cannot initialize or reuse a '+damage+' shared ledger',()=>fixture(async d=>{
 let calls=0;const key='5'.repeat(64),call=async reserve=>{calls++;await reserve(.01);return {usage:{costCny:.001}};};
 await createPaidGate(d).run('generate',call,{operationKey:key});
 const p=join(d,'budget.json');if(damage==='missing')await rm(p);else{const b=JSON.parse(await readFile(p));b.reservations=[];b.reservedCny=0;await writeFile(p,JSON.stringify(b));}
 await assert.rejects(()=>createPaidGate(d).run('generate',call,{operationKey:key}),/GENERATION_BLOCKED/);assert.equal(calls,1);
 if(damage==='missing')await assert.rejects(()=>readFile(p),e=>e.code==='ENOENT');else assert.equal(JSON.parse(await readFile(p)).reservations.length,0);
}));
test('old sample completion cannot recreate a missing shared budget',()=>fixture(async d=>{
 await writeFile(join(d,'run-state.json'),JSON.stringify({schema:1,task:'v012-20261130',status:'complete',results:Array.from({length:5},(_,i)=>({caseId:'W0'+i,status:'review_required',usage:{costCny:.001}}))}));
 let calls=0;await assert.rejects(()=>createPaidGate(d).run('generate',()=>{calls++;throw Error('unexpected call');}),/GENERATION_BLOCKED/);assert.equal(calls,0);
 await assert.rejects(()=>readFile(join(d,'budget.json')),e=>e.code==='ENOENT');
}));
test('even a consistently rebound second receipt cannot settle the same operation twice',()=>fixture(async d=>{
 const key='8'.repeat(64);let calls=0;const call=async reserve=>{calls++;await reserve(.01);return {usage:{costCny:.001}};};
 await createPaidGate(d).run('generate',call,{operationKey:key});
 const p=join(d,'online-paygate.json'),b=join(d,'budget.json'),state=JSON.parse(await readFile(p)),ledger=JSON.parse(await readFile(b));
 const reservation={...ledger.reservations[0],caseId:'another-id'},row={...state.attempts[0],id:'another-id',reservationDigest:await contentDigest(reservation)};
 row.resultDigest=await contentDigest({id:row.id,operationKey:row.operationKey,kind:row.kind,reservationDigest:row.reservationDigest,result:row.result});
 ledger.reservations.push(reservation);ledger.reservedCny=.02;state.attempts.push(row);await writeFile(p,JSON.stringify(state));await writeFile(b,JSON.stringify(ledger));
 await assert.rejects(()=>createPaidGate(d).run('generate',call,{operationKey:key}),/GENERATION_BLOCKED/);assert.equal(calls,1);
}));
test('a reserved orphan attempt cannot start again after its ledger disappears',()=>fixture(async d=>{
 await writeFile(join(d,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[{id:'orphan',kind:'generate',operationKey:'9'.repeat(64),receiptVersion:2,status:'cancelled',costCny:0,reservationDigest:'a'.repeat(64)}]}));
 let calls=0;await assert.rejects(()=>createPaidGate(d).run('generate',()=>{calls++;}),/GENERATION_BLOCKED/);assert.equal(calls,0);
 await assert.rejects(()=>readFile(join(d,'budget.json')),e=>e.code==='ENOENT');
}));
test('only unreserved cancellation history permits a genuinely fresh first reservation',()=>fixture(async d=>{
 await writeFile(join(d,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts:[{id:'cancelled',kind:'generate',status:'cancelled',costCny:0}]}));
 await createPaidGate(d).run('generate',async reserve=>{await reserve(.01);return {usage:{costCny:.001}};});
 assert.equal(JSON.parse(await readFile(join(d,'budget.json'))).reservations.length,1);assert.equal((await budget.readSampleBudget(d)).accountedCny,.001);
}));
for(const [label,kind,amount,cost,model]of [['Flash','generate',.01,.002,undefined],['Plus','review',.1,.032,plusModel]])test('a completed '+label+' charge survives primary receipt rename failure, restart and replay without another call',()=>fixture(async d=>{
 let calls=0;const path=join(d,'online-paygate.json'),key='6'.repeat(64),options={budgetAuthorization:budget.ON_DEMAND_AUTHORIZATION};
 const call=async reserve=>{calls++;await reserve(amount);await rename(path,path+'.preserved');await mkdir(path);return {text:'paid result',usage:{costCny:cost}};};
 await assert.rejects(()=>createPaidGate(d,options).run(kind,call,{operationKey:key,model}));
 const recovery=JSON.parse(await readFile(join(d,'online-paygate-recovery.json')));assert.equal(recovery.state.attempts.at(-1).status,'complete');assert.equal(recovery.state.attempts.at(-1).result.text,'paid result');
 await rm(path,{recursive:true});await rename(path+'.preserved',path);
 assert.equal((await budget.readSampleBudget(d)).accountedCny,cost);
 assert.equal((await createPaidGate(d,options).run(kind,call,{operationKey:key,model})).text,'paid result');assert.equal(calls,1);
 assert.equal(JSON.parse(await readFile(path)).status,'idle');await assert.rejects(()=>readFile(join(d,'online-paygate-recovery.json')),e=>e.code==='ENOENT');
 await createPaidGate(d,options).run('review',async reserve=>{await reserve(.01);return {usage:{costCny:.003}};},{operationKey:'7'.repeat(64)});
 assert.equal((await budget.readSampleBudget(d)).accountedCny,label==='Plus'?.035:.005);assert.equal(JSON.parse(await readFile(join(d,'budget.json'))).reservations.length,2);
}));
test('a fully written primary consumes an identical leftover recovery before the next paid call',()=>fixture(async d=>{
 const key='b'.repeat(64);let calls=0;const call=async reserve=>{calls++;await reserve(.01);return {usage:{costCny:.001}};};
 await createPaidGate(d).run('generate',call,{operationKey:key});
 const state=JSON.parse(await readFile(join(d,'online-paygate.json'))),running=structuredClone(state);running.status='running';const row=running.attempts.at(-1);row.status='running';row.costCny=null;delete row.result;delete row.resultDigest;delete row.reservationDigest;
 await writeFile(join(d,'online-paygate-recovery.json'),JSON.stringify({schema:1,previousDigest:await contentDigest(running),state}));
 await createPaidGate(d).run('review',call,{operationKey:'c'.repeat(64)});assert.equal(calls,2);
 assert.equal((await budget.readSampleBudget(d)).accountedCny,.002);await assert.rejects(()=>readFile(join(d,'online-paygate-recovery.json')),e=>e.code==='ENOENT');
}));
test('a recoverable paid result is retained when a temporarily missing budget blocks validation',()=>fixture(async d=>{
 let calls=0;const operationKey='f'.repeat(64),call=async reserve=>{calls++;await reserve(.01);return {usage:{costCny:.001}};};
 await createPaidGate(d).run('generate',call,{operationKey});
 const p=join(d,'online-paygate.json'),b=join(d,'budget.json'),original=await readFile(p,'utf8'),ledger=await readFile(b,'utf8');
 await writeFile(join(d,'online-paygate-recovery.json'),JSON.stringify({schema:1,previousDigest:'0'.repeat(64),state:JSON.parse(original)}));
 await rm(b);await assert.rejects(()=>createPaidGate(d).run('generate',call,{operationKey}),/GENERATION_BLOCKED/);
 assert.equal(await readFile(p,'utf8'),original);assert.equal(calls,1);
 await writeFile(b,ledger);await createPaidGate(d).run('generate',call,{operationKey});assert.equal(calls,1);
 assert.equal((await budget.readSampleBudget(d)).accountedCny,.001);await assert.rejects(()=>readFile(join(d,'online-paygate-recovery.json')),e=>e.code==='ENOENT');
}));
test('a recovery cannot change an earlier paid row even with a matching current primary digest',()=>fixture(async d=>{
 const key='d'.repeat(64);let calls=0;const p=join(d,'online-paygate.json');
 const call=async reserve=>{calls++;await reserve(.01);return {usage:{costCny:.001}};};
 await createPaidGate(d).run('generate',call,{operationKey:key});
 const state=JSON.parse(await readFile(p)),snapshot=structuredClone(state);snapshot.attempts[0].at='changed';
 await writeFile(join(d,'online-paygate-recovery.json'),JSON.stringify({schema:1,previousDigest:await contentDigest(state),state:snapshot}));
 await assert.rejects(()=>createPaidGate(d).run('generate',call,{operationKey:key}),/GENERATION_BLOCKED/);assert.equal(calls,1);
 assert.equal(JSON.parse(await readFile(join(d,'budget.json'))).reservations.length,1);
}));
test('paid JSON persistence hashes the exact serialized result for successful replay',()=>fixture(async d=>{
 let calls=0;const operationKey='e'.repeat(64),call=async reserve=>{calls++;await reserve(.01);return {omitted:undefined,date:new Date('2026-12-03T00:00:00Z'),usage:{costCny:.001}};};
 const first=await createPaidGate(d).run('generate',call,{operationKey}),replayed=await createPaidGate(d).run('generate',call,{operationKey});
 assert.deepEqual(replayed,first);assert.equal(replayed.date,'2026-12-03T00:00:00.000Z');assert.equal(Object.hasOwn(replayed,'omitted'),false);assert.equal(calls,1);assert.equal((await budget.readSampleBudget(d)).accountedCny,.001);
}));
test('online gate forwards only explicit extra-twenty authorization without resetting sixty previous reservations',()=>fixture(async d=>{
 const reservations=Array.from({length:60},(_,i)=>({caseId:'old-'+i,amountCny:0.01}));
 await writeFile(join(d,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:0.6,reservations,authorization:{maxRequests:60,approvalId:'user-20261130-v012-60'}}));
 const budgetAuthorization={maxRequests:80,approvalId:'user-20261202-v012-80'};
 await createPaidGate(d,{budgetAuthorization}).run('generate',async reserve=>{await reserve(0.01);return {usage:{costCny:0.001}};});
 const after=JSON.parse(await readFile(join(d,'budget.json')));assert.equal(after.reservations.length,61);assert.deepEqual(after.reservations.slice(0,60),reservations);
 assert.equal(after.authorization.approvalId,budgetAuthorization.approvalId);
}));
test('completed operation receipts survive restart, bind exact operation, and reject corrupted result',()=>fixture(async d=>{
 const operationKey='a'.repeat(64);let calls=0;const call=async reserve=>{calls++;await reserve(0.01);return {lesson:{text:'已生成的内容'},usage:{costCny:0.001}};};
 const first=await createPaidGate(d).run('generate',call,{operationKey});first.lesson.text='caller mutation';
 assert.equal((await createPaidGate(d).run('generate',call,{operationKey})).lesson.text,'已生成的内容');assert.equal(calls,1);
 await createPaidGate(d).run('generate',call,{operationKey:'b'.repeat(64)});assert.equal(calls,2);
 const file=join(d,'online-paygate.json'),s=JSON.parse(await readFile(file));s.attempts[0].result.lesson.text='corrupt';await writeFile(file,JSON.stringify(s));
 await assert.rejects(()=>createPaidGate(d).run('generate',call,{operationKey}),/GENERATION_BLOCKED/);assert.equal(calls,2);
}));
test('new online calls preserve the shared ledger and account for generation plus review',()=>fixture(async d=>{
 const g=createPaidGate(d);for(const kind of ['generate','review'])await g.run(kind,async reserve=>{await reserve(0.01);return {usage:{costCny:0.001}};});
 const b=JSON.parse(await readFile(join(d,'budget.json'),'utf8'));assert.equal(b.reservations.length,2);assert.equal(b.reservedCny,0.02);
 const s=JSON.parse(await readFile(join(d,'online-paygate.json'),'utf8'));assert.equal(s.status,'idle');assert.equal(s.attempts.length,2);
}));
for(const scenario of ['changed key: original request','changed key: redirected request','changed kind: original request','changed kind: redirected request','missing key','missing result']){
 test('receipt binding corruption blocks before reuse or another reservation: '+scenario,()=>fixture(async d=>{
  const operationKey='a'.repeat(64),redirectedKey='b'+'a'.repeat(63);let calls=0;
  const call=async reserve=>{calls++;await reserve(0.01);return {lesson:{text:'operation A'},usage:{costCny:0.001}};};
  await createPaidGate(d).run('generate',call,{operationKey});
  const file=join(d,'online-paygate.json'),s=JSON.parse(await readFile(file));
  if(scenario.startsWith('changed key'))s.attempts[0].operationKey=redirectedKey;
  else if(scenario.startsWith('changed kind'))s.attempts[0].kind='review';
  else if(scenario==='missing key')delete s.attempts[0].operationKey;
  else delete s.attempts[0].result;
  await writeFile(file,JSON.stringify(s));
  const key=scenario==='changed key: redirected request'?redirectedKey:operationKey;
  const kind=scenario==='changed kind: redirected request'?'review':'generate';
  await assert.rejects(()=>createPaidGate(d).run(kind,call,{operationKey:key}),/GENERATION_BLOCKED/);
  assert.equal(JSON.parse(await readFile(file)).status,'blocked');
  await assert.rejects(()=>createPaidGate(d).run('generate',call,{operationKey:'c'.repeat(64)}),/GENERATION_BLOCKED/);
  assert.equal(calls,1);assert.equal(JSON.parse(await readFile(join(d,'budget.json'))).reservations.length,1);
 }));
}
test('legacy blocked/running state and shared run lock prevent switching paid entrypoints',()=>fixture(async d=>{
 let calls=0;const call=async reserve=>{calls++;await reserve(0.01);return {usage:{costCny:0.001}};};
 for(const status of ['blocked','running']){await writeFile(join(d,'run-state.json'),JSON.stringify({schema:1,task:'v012-20261130',status,results:[]}));await assert.rejects(()=>createPaidGate(d).run('generate',call),/GENERATION_BLOCKED/);}
 assert.equal(calls,0);await rm(join(d,'run-state.json'));await writeFile(join(d,'run.lock'),'TEST');
 await assert.rejects(()=>createPaidGate(d).run('generate',call),/GENERATION_BLOCKED/);assert.equal(calls,0);
}));
test('explicit reconciliation applies only to its exact old blocked state and retains reservations',()=>fixture(async d=>{
 const text=JSON.stringify({schema:1,task:'v012-20261130',status:'blocked',results:[]});await writeFile(join(d,'run-state.json'),text);
 const legacyReconciliation={stateDigest:createHash('sha256').update(text).digest('hex'),authorization:'TEST explicit recovery; prior reservation retained'};
 await createPaidGate(d,{legacyReconciliation}).run('generate',async reserve=>{await reserve(0.01);return {usage:{costCny:0.001}};});
 await writeFile(join(d,'run-state.json'),text+' ');await assert.rejects(()=>createPaidGate(d,{legacyReconciliation}).run('generate',()=>assert.fail('changed state')),/GENERATION_BLOCKED/);
 assert.equal(JSON.parse(await readFile(join(d,'budget.json'))).reservedCny,0.01);
}));
test('cancelled queued call never runs or reserves and does not block later calls',()=>fixture(async d=>{
 const g=createPaidGate(d);let release;const first=g.run('generate',async reserve=>{await reserve(0.01);return new Promise(resolve=>release=()=>resolve({usage:{costCny:0.001}}));});
 while(!release)await new Promise(setImmediate);const c=new AbortController();const second=g.run('review',()=>assert.fail('cancelled call'),{signal:c.signal});const rejected=assert.rejects(second,/CANCELLED/);c.abort();release();await first;await rejected;
 assert.equal(JSON.parse(await readFile(join(d,'budget.json'))).reservations.length,1);
 await g.run('review',async reserve=>{await reserve(0.01);return {usage:{costCny:0.001}};});
}));
test('unreserved cancelled audit entries do not consume the 60-call ledger allowance after restart',()=>fixture(async d=>{
 const reservations=Array.from({length:59},(_,i)=>({caseId:'TEST-'+i,amountCny:0.01}));
 await writeFile(join(d,'budget.json'),JSON.stringify({schema:1,task:'v012-20261130',ceilingCny:1,reservedCny:0.59,reservations,authorization:{maxRequests:60,approvalId:'user-20261130-v012-60'}}));
 const attempts=[...reservations.map(x=>({id:x.caseId,status:'complete',kind:'generate',costCny:0.001})),{id:'cancel-1',status:'cancelled',costCny:0},{id:'cancel-2',status:'cancelled',costCny:0}];
 await writeFile(join(d,'online-paygate.json'),JSON.stringify({schema:1,status:'idle',attempts}));
 await createPaidGate(d).run('review',async reserve=>{await reserve(0.01);return {usage:{costCny:0.001}};});
 assert.equal(JSON.parse(await readFile(join(d,'budget.json'))).reservations.length,60);
 assert.equal(JSON.parse(await readFile(join(d,'online-paygate.json'))).attempts.length,62);
 await assert.rejects(()=>createPaidGate(d).run('generate',async reserve=>{await reserve(0.01);assert.fail('must stop at ledger60');}),/GENERATION_BLOCKED/);
}));
test('failure or unknown usage blocks subsequent and restarted calls before fetch; no budget reset',()=>fixture(async d=>{
 let calls=0;const g=createPaidGate(d);await assert.rejects(()=>g.run('generate',async reserve=>{await reserve(0.01);calls++;return {usage:null};}),/GENERATION_BLOCKED/);
 await assert.rejects(()=>createPaidGate(d).run('review',async()=>{calls++;}),/GENERATION_BLOCKED/);assert.equal(calls,1);
 assert.equal(JSON.parse(await readFile(join(d,'budget.json'),'utf8')).reservedCny,0.01);
}));
for(const [message,expected] of [['QWEN_HTTP_400','QWEN_HTTP_400'],['QWEN_NETWORK_OR_TIMEOUT','QWEN_NETWORK_OR_TIMEOUT'],['INVALID_REVIEW','INVALID_REVIEW'],['UNKNOWN_USAGE','UNKNOWN_USAGE'],['sk-test-secret https://private.example/?token=secret','UNCLASSIFIED_FAILURE']]){
 test('blocked paid call persists only a safe diagnostic code: '+expected,()=>fixture(async d=>{
  let calls=0;
  await assert.rejects(()=>createPaidGate(d).run('review',async reserve=>{await reserve(0.01);calls++;throw Error(message);}),/GENERATION_BLOCKED/);
  const text=await readFile(join(d,'online-paygate.json'),'utf8'),state=JSON.parse(text);
  assert.equal(state.status,'blocked');assert.equal(state.attempts.at(-1).errorCode,expected);
  assert.equal(state.attempts.at(-1).costCny,null);assert.equal(JSON.parse(await readFile(join(d,'budget.json'))).reservedCny,0.01);
  assert.ok(!text.includes('sk-test-secret'));assert.ok(!text.includes('private.example'));
  await assert.rejects(()=>createPaidGate(d).run('review',()=>{calls++;}),/GENERATION_BLOCKED/);assert.equal(calls,1);
 }));
}
test('non-string and throwing error messages cannot enter diagnostics or break blocked persistence',()=>fixture(async d=>{
 for(const error of [{message:{toString:()=> 'QWEN_HTTP_400',secret:'SYNTHETIC_SECRET'}},{get message(){throw Error('SYNTHETIC_SECRET');}}]){
  const folder=join(d,crypto.randomUUID());await import('node:fs/promises').then(fs=>fs.mkdir(folder));
  await assert.rejects(()=>createPaidGate(folder).run('review',async reserve=>{await reserve(.01);throw error;}),/GENERATION_BLOCKED/);
  const text=await readFile(join(folder,'online-paygate.json'),'utf8'),state=JSON.parse(text);
  assert.equal(state.status,'blocked');assert.equal(state.attempts.at(-1).errorCode,'UNCLASSIFIED_FAILURE');assert.ok(!text.includes('SYNTHETIC_SECRET'));
 }
}));
test('changing message getter is read once before selecting a diagnostic or cancellation',()=>fixture(async d=>{
 let reads=0;const error={get message(){return ++reads===1?'QWEN_HTTP_400':'SYNTHETIC_SECRET';}};
 await assert.rejects(()=>createPaidGate(d).run('review',async reserve=>{await reserve(.01);throw error;}),/GENERATION_BLOCKED/);
 assert.equal(reads,1);assert.equal(JSON.parse(await readFile(join(d,'online-paygate.json'))).attempts.at(-1).errorCode,'QWEN_HTTP_400');
}));

