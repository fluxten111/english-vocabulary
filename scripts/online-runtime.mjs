import {readFile,open,lstat,realpath} from 'node:fs/promises';import {join,relative,isAbsolute} from 'node:path';import {fileURLToPath} from 'node:url';
import {createLessonStore} from './lesson-store.mjs';import {createPaidGate} from './paid-gate.mjs';import {generateSample} from './q3b-qwen.mjs';
import {reviewGeneratedSample} from './qwen-review.mjs';import {createLessonService} from './lesson-service.mjs';import {sealMaterial} from './signed-material.mjs';import {createLessonHandler} from './lesson-http.mjs';
async function signingKeys(directory){
 const dir=await realpath(directory),root=await realpath(fileURLToPath(new URL('../',import.meta.url))),r=relative(root,dir);
 if(r!=='..'&&!r.startsWith('../')&&!isAbsolute(r))throw Error('PRIVATE_CACHE_REQUIRED');
 const file=join(dir,'online-signing.private.json');const info=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
 if(info?.isSymbolicLink()||info&&(info.mode&0o077)!==0)throw Error('PRIVATE_KEY_PERMISSIONS');
 let data;
 if(info)data=JSON.parse(await readFile(file,'utf8'));
 else{const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);data={publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey),privateKey:await crypto.subtle.exportKey('jwk',pair.privateKey)};
  const f=await open(file,'wx',0o600);try{await f.writeFile(JSON.stringify(data));await f.sync();}finally{await f.close();}
 }
 if(data.publicKey?.d||data.publicKey?.crv!=='Ed25519'||data.privateKey?.crv!=='Ed25519')throw Error('INVALID_SIGNING_KEY');
 const privateKey=await crypto.subtle.importKey('jwk',data.privateKey,'Ed25519',false,['sign']),publicKey=await crypto.subtle.importKey('jwk',data.publicKey,'Ed25519',false,['verify']);
 const probe=new TextEncoder().encode('v012-key-check');
 if(!await crypto.subtle.verify('Ed25519',publicKey,await crypto.subtle.sign('Ed25519',privateKey,probe),probe))throw Error('INVALID_SIGNING_KEY');
 return {privateKey,publicKey:data.publicKey};
}
export async function createOnlineRuntime({directory,origin,config,inspect,admissionApproved=false,legacyReconciliation,fetcher=fetch}){
 if(admissionApproved!==true)throw Error('ADMISSION_POLICY_REQUIRED');
 const keys=await signingKeys(directory),gate=createPaidGate(directory,{legacyReconciliation}),store=createLessonStore(join(directory,'online-lessons.json'));
 const service=createLessonService({store,inspect,policyVersion:'independent-ai-A-20261130.2',
  generate:(input,{signal}={})=>gate.run('generate',reserve=>generateSample(input,{config,approved:true,reserve,fetcher,signal}),{signal}),
  revise:(input,{signal}={})=>gate.run('generate',reserve=>generateSample(input,{config,approved:true,reserve,fetcher,signal}),{signal}),
  review:(input,{signal}={})=>gate.run('review',reserve=>reviewGeneratedSample(input,{config,approved:true,reserve,fetcher,signal}),{signal})});
 return {publicKey:keys.publicKey,handler:createLessonHandler({origin,service,seal:result=>sealMaterial(result,keys.privateKey,keys.publicKey)})};
}

