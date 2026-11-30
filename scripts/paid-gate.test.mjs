import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createPaidGate} from './paid-gate.mjs';
async function fixture(fn){const d=await mkdtemp(join(tmpdir(),'paid-gate-'));try{await fn(d);}finally{await rm(d,{recursive:true,force:true});}}
test('new online calls preserve the shared ledger and account for generation plus review',()=>fixture(async d=>{
 const g=createPaidGate(d);for(const kind of ['generate','review'])await g.run(kind,async reserve=>{await reserve(0.01);return {usage:{costCny:0.001}};});
 const b=JSON.parse(await readFile(join(d,'budget.json'),'utf8'));assert.equal(b.reservations.length,2);assert.equal(b.reservedCny,0.02);
 const s=JSON.parse(await readFile(join(d,'online-paygate.json'),'utf8'));assert.equal(s.status,'idle');assert.equal(s.attempts.length,2);
}));
test('failure or unknown usage blocks subsequent and restarted calls before fetch; no budget reset',()=>fixture(async d=>{
 let calls=0;const g=createPaidGate(d);await assert.rejects(()=>g.run('generate',async reserve=>{await reserve(0.01);calls++;return {usage:null};}),/GENERATION_BLOCKED/);
 await assert.rejects(()=>createPaidGate(d).run('review',async()=>{calls++;}),/GENERATION_BLOCKED/);assert.equal(calls,1);
 assert.equal(JSON.parse(await readFile(join(d,'budget.json'),'utf8')).reservedCny,0.01);
}));

