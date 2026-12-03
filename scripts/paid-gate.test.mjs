import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';import {createPaidGate} from './paid-gate.mjs';
async function fixture(fn){const d=await mkdtemp(join(tmpdir(),'paid-gate-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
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

