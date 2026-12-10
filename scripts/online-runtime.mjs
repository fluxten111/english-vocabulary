import {readFile,open,lstat,realpath} from 'node:fs/promises';import {join,relative,isAbsolute} from 'node:path';import {fileURLToPath} from 'node:url';
import {createLessonStore} from './lesson-store.mjs';import {createPaidGate} from './paid-gate.mjs';import {generateSample,generationModelFor,generationProtocolVersion,PLUS_GENERATION_MODEL} from './q3b-qwen.mjs';
import {reviewGeneratedSample,reviewProtocolVersion,reviewModelFor,PLUS_REVIEW_MODEL} from './qwen-review.mjs';import {createLessonService} from './lesson-service.mjs';import {sealMaterial} from './signed-material.mjs';import {createLessonHandler} from './lesson-http.mjs';
import {contentDigest} from '../content.mjs';
import {runSemanticReview} from './semantic-review.mjs';
import {ON_DEMAND_AUTHORIZATION} from './q3b-budget.mjs';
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
export async function createOnlineRuntime({directory,origin,authorize,config,inspect,admissionApproved=false,legacyReconciliation,receiptReconciliation,budgetAuthorization=ON_DEMAND_AUTHORIZATION,policyVersion='independent-ai-A-20261130.2',allowRevision=true,fetcher=fetch}){
 if(admissionApproved!==true)throw Error('ADMISSION_POLICY_REQUIRED');
 config={...config};const reviewVersion=reviewProtocolVersion(config);
 const generationVersion=generationProtocolVersion(config),generationModel=generationModelFor(config);
 if(generationModel===PLUS_GENERATION_MODEL&&(config.plusReviewApproved!==true||budgetAuthorization.plusGenerationApproved!==true||budgetAuthorization.maxRequests!==null||budgetAuthorization.approvalId!==ON_DEMAND_AUTHORIZATION.approvalId))throw Error('PLUS_GENERATION_APPROVAL_REQUIRED');
 const keys=await signingKeys(directory),gate=createPaidGate(directory,{legacyReconciliation,receiptReconciliation,budgetAuthorization}),store=createLessonStore(join(directory,'online-lessons.json'));
 const charged=async(kind,input,signal,call)=>{
  const model=kind==='generate'?generationModel:reviewModelFor(input,config);
  return gate.run(kind,call,{signal,operationKey:await contentDigest({model,kind,promptVersion:kind==='generate'?generationVersion:reviewVersion,input}),...(model===PLUS_REVIEW_MODEL?{model}:{})});
 };
 const service=createLessonService({store,inspect,policyVersion:policyVersion+'|review:'+reviewVersion+'|generation:'+generationVersion+(generationModel===PLUS_GENERATION_MODEL?'|generator:'+generationModel:''),generationVersion,reviewVersion,
  generate:(input,{signal}={})=>charged('generate',input,signal,reserve=>generateSample(input,{config,approved:true,reserve,fetcher,signal})),
  revise:allowRevision===false?undefined:(input,{signal}={})=>charged('generate',input,signal,reserve=>generateSample(input,{config,approved:true,reserve,fetcher,signal})),
  review:(input,{signal}={})=>runSemanticReview(input,request=>charged('review',request,signal,reserve=>reviewGeneratedSample(request,{config,approved:true,reserve,fetcher,signal})),{singlePlusReview:config.singlePlusReview===true}) });
 return {publicKey:keys.publicKey,handler:createLessonHandler({origin,authorize,service,seal:result=>sealMaterial(result,keys.privateKey,keys.publicKey)})};
}

