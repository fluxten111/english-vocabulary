import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,symlink} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
import {createLessonStore} from './lesson-store.mjs';
import {createHash} from 'node:crypto';
import {canonical} from '../content.mjs';
const identity={word:'ice',senseId:'ice#1',accent:'US',difficulty:'basic',version:'1'};
test('serialization changes in generation or restore preserve the existing cache and release the lock',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lesson-json-'));const file=join(dir,'cache.json');
 try{const store=createLessonStore(file);const kept=await store.getOrCreate(identity,async()=>({text:'keep'}));const original=await readFile(file,'utf8');
  for(const value of [{text:'new',optional:undefined},{text:'new',date:new Date('2026-11-30T00:00:00Z')}]){
   const next={...identity,version:'rejected'};
   await assert.rejects(()=>store.getOrCreate(next,async()=>value),/INVALID_CACHE/);
   assert.equal(await readFile(file,'utf8'),original);assert.deepEqual(await store.get(identity),kept);
   const backup=await store.exportBackup();const [key,row]=Object.entries(backup.entries)[0];
   row.value=value;row.digest=createHash('sha256').update(canonical({identity:row.identity,value})).digest('hex');backup.entries[key]=row;
   const empty=createLessonStore(join(dir,'restore.json'));
   await empty.getOrCreate({...identity,version:'existing'},async()=>({text:'keep'}));const beforeRestore=await readFile(join(dir,'restore.json'),'utf8');
   await assert.rejects(()=>empty.restore(backup),/INVALID_CACHE/);
   assert.equal(await readFile(join(dir,'restore.json'),'utf8'),beforeRestore);
   assert.equal((await empty.get({...identity,version:'existing'})).value.text,'keep');
  }
  await store.getOrCreate({...identity,version:'valid'},async()=>({text:'still works'}));
  assert.deepEqual(await store.get(identity),kept);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('cache cannot follow a private-looking symlink into the public repository',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lesson-private-'));
 try{await symlink(fileURLToPath(new URL('../',import.meta.url)),join(dir,'alias'));await assert.rejects(()=>createLessonStore(join(dir,'alias','not-created.json')).get(identity),/PRIVATE_CACHE_REQUIRED/);}
 finally{await rm(dir,{recursive:true,force:true});}
});
test('oversized generation is rejected before replacing a valid cache',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lesson-size-'));const file=join(dir,'cache.json');
 try{const store=createLessonStore(file);await store.getOrCreate(identity,async()=>({text:'keep'}));const old=await readFile(file,'utf8');
 await assert.rejects(()=>store.getOrCreate({...identity,version:'too-big'},async()=>({text:'x'.repeat(20000001)})),/INVALID_CACHE/);assert.equal(await readFile(file,'utf8'),old);}
 finally{await rm(dir,{recursive:true,force:true});}
});
test('same identity is generated once, survives restart, different senses and versions stay separate',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'lesson-store-'));const file=join(dir,'lessons.json');let calls=0;
  try{const store=createLessonStore(file);const generate=async()=>{calls++;return {text:'sample'};};
    const rows=await Promise.all([store.getOrCreate(identity,generate),store.getOrCreate(identity,generate)]);
    assert.equal(calls,1);assert.deepEqual(rows[0],rows[1]);
    assert.deepEqual(await createLessonStore(file).get(identity),rows[0]);
    await store.getOrCreate({...identity,senseId:'ice#2'},generate);await store.getOrCreate({...identity,version:'2'},generate);assert.equal(calls,3);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('corrupt backup is rejected before replacing cache; valid backup restores and tampering is detected',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'lesson-restore-'));const file=join(dir,'lessons.json');
  try{const store=createLessonStore(file);await store.getOrCreate(identity,async()=>({text:'first'}));
    const original=await readFile(file,'utf8');const backup=await store.exportBackup();
    const bad=structuredClone(backup);Object.values(bad.entries)[0].value.text='changed';
    await assert.rejects(()=>store.restore(bad),/INVALID_CACHE/);assert.equal(await readFile(file,'utf8'),original);
    const recovered=createLessonStore(join(dir,'restored.json'));await recovered.restore(backup);assert.deepEqual(await recovered.get(identity),await store.get(identity));
    await writeFile(file,JSON.stringify(bad));await assert.rejects(()=>store.get(identity),/INVALID_CACHE/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('failed generation and failed persistence never report a cached lesson',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'lesson-failure-'));
  try{const store=createLessonStore(join(dir,'lessons.json'));
    await assert.rejects(()=>store.getOrCreate(identity,async()=>{throw Error('NETWORK');}),/NETWORK/);assert.equal(await store.get(identity),null);
    const bad=createLessonStore(join(dir,'missing-parent','lessons.json'));
    await assert.rejects(()=>bad.getOrCreate(identity,async()=>({text:'never saved'})));
  }finally{await rm(dir,{recursive:true,force:true});}
});
