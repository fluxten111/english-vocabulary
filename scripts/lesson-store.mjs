import {readFile,open,rename,unlink,realpath} from 'node:fs/promises';
import {dirname,resolve,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {canonical} from '../content.mjs';
const hash=value=>createHash('sha256').update(canonical(value)).digest('hex');
const fields=['word','senseId','accent','difficulty','version'];
export function lessonKey(identity){
  if(!identity||Object.keys(identity).length!==fields.length||!fields.every(k=>typeof identity[k]==='string'&&identity[k].trim()&&identity[k].length<=300)||!['US','UK'].includes(identity.accent))throw Error('INVALID_IDENTITY');
  return hash(identity);
}
function validateBackup(value){
  if(!value||value.schema!==1||!value.entries||Array.isArray(value.entries)||typeof value.entries!=='object'||Object.keys(value.entries).length>10000)throw Error('INVALID_CACHE');
  for(const [key,row]of Object.entries(value.entries)){
    if(!row||key!==lessonKey(row.identity)||!row.value||typeof row.value!=='object'||row.digest!==hash({identity:row.identity,value:row.value}))throw Error('INVALID_CACHE');
  }
  return value;
}
export function createLessonStore(file){
  file=resolve(file);
  const pending=new Map();
  async function privateFile(){
    const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
    let location;try{location=await realpath(file);}catch(e){if(e.code!=='ENOENT')throw e;location=resolve(await realpath(dirname(file)),file.slice(dirname(file).length+1));}
    const r=relative(root,location);if(r!== '..'&&!r.startsWith('../')&&!isAbsolute(r))throw Error('PRIVATE_CACHE_REQUIRED');
  }
  async function read(){await privateFile();try{const text=await readFile(file,'utf8');if(Buffer.byteLength(text)>20000000)throw Error('INVALID_CACHE');return validateBackup(JSON.parse(text));}catch(e){if(e.code==='ENOENT')return {schema:1,entries:{}};throw Error('INVALID_CACHE');}}
  async function write(state){
    validateBackup(state);const serialized=JSON.stringify(state)+'\n';if(Buffer.byteLength(serialized)>20000000)throw Error('INVALID_CACHE');
    validateBackup(JSON.parse(serialized));
    await privateFile();const temp=file+'.'+randomUUID()+'.tmp';
    try{const f=await open(temp,'wx',0o600);try{await f.writeFile(serialized);await f.sync();}finally{await f.close();}
      await rename(temp,file);const dir=await open(dirname(file),'r');try{await dir.sync();}finally{await dir.close();}
      await read();
    }finally{await unlink(temp).catch(()=>{});}
  }
  async function locked(fn){await privateFile();const l=await open(file+'.lock','wx',0o600);try{return await fn();}finally{await l.close();await unlink(file+'.lock');}}
  async function get(identity){const key=lessonKey(identity);return (await read()).entries[key]??null;}
  function getOrCreate(identity,generate){
    const key=lessonKey(identity);
    if(pending.has(key))return pending.get(key);
    const job=locked(async()=>{const state=await read();if(state.entries[key])return state.entries[key];
      const value=await generate();if(!value||typeof value!=='object')throw Error('INVALID_CACHE');
      const row={identity:structuredClone(identity),value:structuredClone(value),digest:hash({identity,value})};
      state.entries[key]=row;await write(state);return (await read()).entries[key];
    }).finally(()=>pending.delete(key));pending.set(key,job);return job;
  }
  async function restore(backup){const checked=structuredClone(validateBackup(backup));return locked(async()=>{const current=await read();
    for(const [key,row]of Object.entries(checked.entries))if(current.entries[key]&&current.entries[key].digest!==row.digest)throw Error('CACHE_CONFLICT');
    await write({schema:1,entries:{...current.entries,...checked.entries}});
  });}
  return {get,getOrCreate,exportBackup:read,restore};
}
