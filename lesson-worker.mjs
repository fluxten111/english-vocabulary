import {norm} from './core.mjs';
import {publicLessonFailure} from './lesson-failure.mjs';
import {contentDigest} from './content.mjs';
import {inspectDictionaryResponse} from './dictionary-provider.mjs';
import {createLessonService} from './scripts/lesson-service.mjs';
import {createDurableLessonStore,createDurablePaidGate} from './scripts/durable-lesson-store.mjs';
import {generateSample,SAMPLE_MODEL,generationModelFor,generationProtocolVersion,PLUS_GENERATION_MODEL} from './scripts/q3b-qwen.mjs';
import {reviewGeneratedSample,reviewProtocolVersion,reviewModelFor} from './scripts/qwen-review.mjs';
import {runSemanticReview} from './scripts/semantic-review.mjs';
import {runDualReview,dualRequestDigest,modelForRole,DUAL_REVIEW_VERSION,DUAL_REVIEW_PROMPT} from './scripts/dual-review.mjs';
import {reviewDualSample} from './scripts/dual-review-provider.mjs';
import {sealMaterial} from './scripts/signed-material.mjs';
import {createLessonAuthentication,validatePasswordConfig,sessionBearer} from './scripts/lesson-auth.mjs';

function reply(origin,value,status=200){return Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':origin||'null','Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, Authorization','Vary':'Origin'}});}
function allowedOrigin(env){
 const value=env.ALLOWED_ORIGIN;let url;try{url=new URL(value);}catch{throw Error('UNCONFIGURED');}
 if(url.protocol!=='https:'||url.origin!==value||url.username||url.password)throw Error('UNCONFIGURED');return value;
}
function basicConfig(env,{binding=true}={}){
 if(env.LESSON_PASSWORD_LOGIN_ENABLED==='true')validatePasswordConfig(env);
 if(env.LESSON_GENERATION_ENABLED!=='true'||env.LESSON_ADMISSION_APPROVED!=='true'||env.MW_AUTOMATIC_QUERIES_APPROVED!=='true'||env.MW_RETENTION_APPROVED!=='true'||binding&&typeof env.LESSONS?.getByName!=='function'||typeof env.QUOTA?.getByName!=='function')throw Error('UNCONFIGURED');
 if(typeof env.LESSON_ACCESS_TOKEN!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(env.LESSON_ACCESS_TOKEN)||!['MW_API_KEY','QWEN_API_KEY'].every(key=>typeof env[key]==='string'&&env[key].length>0&&env[key].length<=512&&!/\s/.test(env[key])))throw Error('UNCONFIGURED');
 const ceiling=env.LESSON_TOTAL_BUDGET_NANO??'1250000000';
 if(!['1250000000','2250000000'].includes(ceiling))throw Error('UNCONFIGURED');
 const baseline=env.LESSON_INITIAL_EXPOSURE_NANO;
 if(typeof baseline!=='string'||!/^(?:0|[1-9]\d*)$/.test(baseline)||!Number.isSafeInteger(Number(baseline))||Number(baseline)>Number(ceiling))throw Error('UNCONFIGURED');
 let endpoint;try{endpoint=new URL(env.QWEN_BASE_URL);}catch{throw Error('UNCONFIGURED');}
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.port||endpoint.search||endpoint.hash||!/^[a-zA-Z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com$/.test(endpoint.hostname)||!/^\/compatible-mode\/v1\/?$/.test(endpoint.pathname))throw Error('UNCONFIGURED');
 let privateJwk,publicJwk;try{
  if(typeof env.LESSON_SIGNING_PRIVATE_JWK!=='string'||env.LESSON_SIGNING_PRIVATE_JWK.length>4096||typeof env.LESSON_SIGNING_PUBLIC_JWK!=='string'||env.LESSON_SIGNING_PUBLIC_JWK.length>4096)throw Error();
  privateJwk=JSON.parse(env.LESSON_SIGNING_PRIVATE_JWK);publicJwk=JSON.parse(env.LESSON_SIGNING_PUBLIC_JWK);
  for(const key of [privateJwk,publicJwk])if(key.kty!=='OKP'||key.crv!=='Ed25519'||typeof key.x!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(key.x))throw Error();
  if(typeof privateJwk.d!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(privateJwk.d)||publicJwk.d!==undefined||privateJwk.x!==publicJwk.x)throw Error();
 }catch{throw Error('UNCONFIGURED');}
 if(env.LESSON_SINGLE_PLUS_REVIEW_ENABLED==='true'&&env.LESSON_PLUS_REVIEW_APPROVED!=='true')throw Error('UNCONFIGURED');
 if(env.LESSON_PLUS_GENERATION_APPROVED==='true'&&env.LESSON_PLUS_REVIEW_APPROVED!=='true')throw Error('UNCONFIGURED');
 const dualReview=env.LESSON_DUAL_REVIEW_ENABLED==='true';
 if(dualReview&&(env.LESSON_PLUS_REVIEW_APPROVED!=='true'||env.LESSON_PLUS_GENERATION_APPROVED==='true'||typeof env.GLM_API_KEY!=='string'||!env.GLM_API_KEY.trim()||env.GLM_API_KEY.length>512||/\s/.test(env.GLM_API_KEY)))throw Error('UNCONFIGURED');
 return {origin:allowedOrigin(env),accessToken:env.LESSON_ACCESS_TOKEN,mwKey:env.MW_API_KEY,initialExposureNano:Number(baseline),ceilingNano:Number(ceiling),privateJwk,publicJwk,revise:env.LESSON_REVISION_ENABLED==='true',dualReview,...(dualReview?{glm:{apiKey:env.GLM_API_KEY}}:{}),qwen:{apiKey:env.QWEN_API_KEY,baseUrl:endpoint.href,model:SAMPLE_MODEL,reviewThinking:env.LESSON_REVIEW_THINKING_ENABLED==='true',plusReviewApproved:env.LESSON_PLUS_REVIEW_APPROVED==='true',singlePlusReview:env.LESSON_SINGLE_PLUS_REVIEW_ENABLED==='true',plusGenerationApproved:env.LESSON_PLUS_GENERATION_APPROVED==='true'}};
}
export function authorized(request,token){
 const value=request.headers.get('Authorization')||'',expected='Bearer '+token;let mismatch=value.length^expected.length;
 for(let index=0;index<expected.length;index++)mismatch|=expected.charCodeAt(index)^(value.charCodeAt(index)||0);return mismatch===0;
}
async function signingKey(config){
 try{
  const privateKey=await crypto.subtle.importKey('jwk',config.privateJwk,'Ed25519',false,['sign']);
  const publicKey=await crypto.subtle.importKey('jwk',config.publicJwk,'Ed25519',false,['verify']);
  const probe=new TextEncoder().encode('v012-cloud-key-check');
  if(!await crypto.subtle.verify('Ed25519',publicKey,await crypto.subtle.sign('Ed25519',privateKey,probe),probe))throw Error();
  return privateKey;
 }catch{throw Error('UNCONFIGURED');}
}
async function parseRequest(request){
 try{
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))throw Error();
  const text=await request.text();if(new TextEncoder().encode(text).length>2048)throw Error();const body=JSON.parse(text);
  if(!body||Array.isArray(body)||!['wordId','requestId'].every(key=>typeof body[key]==='string'&&body[key].length>0&&body[key].length<=100)||typeof body.word!=='string'||body.word.length>100||!/^[a-zA-Z]+(?:[ '\-’][a-zA-Z]+)*$/.test(norm(body.word)))throw Error();return body;
 }catch{throw Error('INVALID_REQUEST');}
}
async function admission(request,env,binding,authentication=null){
 let origin;try{origin=allowedOrigin(env);}catch{return {response:reply(null,{code:'UNCONFIGURED'},503)};}
 if(request.headers.get('Origin')!==origin)return {response:reply(origin,{code:'ORIGIN_DENIED'},403)};
 if(request.method==='OPTIONS')return {response:new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, Authorization','Vary':'Origin','Cache-Control':'no-store'}})};
 if(request.method!=='POST'||new URL(request.url).pathname!=='/api/lookup')return {response:reply(origin,{code:'NOT_FOUND'},404)};
 let config;try{config=basicConfig(env,{binding});}catch{return {response:reply(origin,{code:'UNCONFIGURED'},503)};}
 if(!authorized(request,config.accessToken)){
  let allowed=false;try{if(env.LESSON_PASSWORD_LOGIN_ENABLED==='true')allowed=authentication?await authentication.authorized(request):!!sessionBearer(request);}catch{return {response:reply(origin,{code:'LOGIN_UNAVAILABLE'},503)};}
  if(!allowed)return {response:reply(origin,{code:'ACCESS_DENIED'},403)};
 }
 try{return {config,body:await parseRequest(request.clone())};}catch{return {response:reply(origin,{code:'INVALID_REQUEST'},400)};}
}
async function authenticationRoute(request,env,authentication=null){
 const path=new URL(request.url).pathname;if(!['/api/login','/api/logout'].includes(path))return null;
 let origin;try{origin=allowedOrigin(env);}catch{return reply(null,{code:'UNCONFIGURED'},503);}
 if(request.headers.get('Origin')!==origin)return reply(origin,{code:'ORIGIN_DENIED'},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, Authorization','Vary':'Origin','Cache-Control':'no-store'}});
 if(request.method!=='POST'||env.LESSON_PASSWORD_LOGIN_ENABLED!=='true')return reply(origin,{code:'NOT_FOUND'},404);
 try{
  validatePasswordConfig(env);
  if(authentication)return reply(origin,await authentication[path==='/api/login'?'login':'logout'](request));
  if(typeof env.LESSONS?.getByName!=='function')throw Error();
  return await env.LESSONS.getByName('personal',{retry:{maxRetries:0}}).fetch(request);
 }catch(error){const code=['LOGIN_FAILED','LOGIN_RATE_LIMIT','INVALID_LOGIN'].includes(error.code)?error.code:'LOGIN_UNAVAILABLE';return reply(origin,{code},error.status&&code===error.code?error.status:503);}
}
export function createLessonWorker(){return {async fetch(request,env){
 const authenticationResponse=await authenticationRoute(request,env);if(authenticationResponse)return authenticationResponse;
 if(new URL(request.url).pathname==='/api/health'&&request.method==='GET'){
  let origin;try{origin=allowedOrigin(env);}catch{return reply(null,{code:'UNCONFIGURED'},503);}
  if(request.headers.get('Origin')!==origin)return reply(origin,{code:'ORIGIN_DENIED'},403);
  try{const config=basicConfig(env);await signingKey(config);return reply(origin,{configured:true,protocol:'v012-text-20261204',generationModel:generationModelFor(config.qwen),requiresAccessCode:true,publicKey:config.publicJwk});}
  catch{return reply(origin,{configured:false,code:'UNCONFIGURED'},503);}
 }
 const checked=await admission(request,env,true);if(checked.response)return checked.response;
 try{
  // The durable running receipt owns retries, including across service restarts.
  return await env.LESSONS.getByName('personal',{retry:{maxRetries:0}}).fetch(request);
 }catch{return reply(checked.config.origin,{code:'LOOKUP_FAILED'},503);}
}};}

export class LessonCoordinator {
 constructor(state,env,{fetcher=fetch}={}){this.state=state;this.storage=state.storage;this.env=env;this.fetcher=(...args)=>fetcher(...args);this.runtime=null;this.configDigest=null;this.authentication=createLessonAuthentication(this.storage,env);}
 async initialize(config){
  const fingerprint=await contentDigest(config);
  if(this.runtime){if(this.configDigest!==fingerprint)throw Error('UNCONFIGURED');return this.runtime;}
  this.configDigest=fingerprint;
  this.runtime=(async()=>{
   const privateKey=await signingKey(config);
   const gate=createDurablePaidGate(this.storage,{initialExposureNano:config.initialExposureNano,ceilingNano:config.ceilingNano,plusGenerationApproved:config.qwen.plusGenerationApproved,glmReviewApproved:config.dualReview});await gate.snapshot();
   const store=createDurableLessonStore(this.storage),reviewVersion=config.dualReview?DUAL_REVIEW_VERSION+'-'+await contentDigest(DUAL_REVIEW_PROMPT):reviewProtocolVersion(config.qwen),generationVersion=generationProtocolVersion(config.qwen),generationModel=generationModelFor(config.qwen);
   const paid=async(kind,input,signal,call)=>{
    const model=kind==='generate'?generationModel:reviewModelFor(input,config.qwen);
    const task=gate.run(kind,call,{signal,model,operationKey:await contentDigest({model,kind,promptVersion:kind==='generate'?generationVersion:reviewVersion,input})});
    // Settle a request already sent when the browser disconnects. The signal
    // still prevents starting any subsequent review or correction.
    this.state.waitUntil?.(task.catch(()=>{}));return task;
   };
   const generate=(input,{signal}={})=>paid('generate',input,signal,reserve=>generateSample(input,{config:config.qwen,approved:true,reserve,fetcher:this.fetcher,signal}));
   const review=(input,{signal}={})=>config.dualReview?runDualReview(input,{signal,request:async(role,data)=>{
    const task=gate.run('review',reserve=>reviewDualSample(role,data,{config,reserve,fetcher:this.fetcher,signal}),{signal,model:modelForRole(role),operationKey:await dualRequestDigest(role,data)});
    this.state.waitUntil?.(task.catch(()=>{}));return task;
   }}):runSemanticReview(input,request=>paid('review',request,signal,reserve=>reviewGeneratedSample(request,{config:config.qwen,approved:true,reserve,fetcher:this.fetcher,signal})),{singlePlusReview:config.qwen.singlePlusReview});
   const inspect=async word=>{
    const quota=await this.env.QUOTA.getByName('learners').fetch('https://quota.internal/check',{method:'POST'});if(!quota.ok)throw Error('DICTIONARY_QUOTA');
    const url=new URL('https://www.dictionaryapi.com/api/v3/references/learners/json/'+encodeURIComponent(norm(word)));url.searchParams.set('key',config.mwKey);
    const response=await this.fetcher(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('DICTIONARY_UNAVAILABLE');
    const text=await response.text();if(text.length>1000000)throw Error('DICTIONARY_UNAVAILABLE');return inspectDictionaryResponse(JSON.parse(text),word);
   };
   const service=createLessonService({store,inspect,policyVersion:'independent-ai-A-20261130.2|review:'+reviewVersion+'|generation:'+generationVersion+(generationModel===PLUS_GENERATION_MODEL?'|generator:'+generationModel:''),generationVersion,reviewVersion,generate,...(config.revise?{revise:generate}:{}),review});
   return {service,privateKey,publicKey:config.publicJwk};
  })();return this.runtime;
 }
 async fetch(request){
  const authenticationResponse=await authenticationRoute(request,this.env,this.authentication);if(authenticationResponse)return authenticationResponse;
  const checked=await admission(request,this.env,false,this.authentication);if(checked.response)return checked.response;const {config,body}=checked;
  try{
   const runtime=await this.initialize(config),result=await runtime.service.lookup(body.word,{signal:request.signal});
   const envelope={schema:1,requestId:body.requestId,wordId:body.wordId,normalizedForm:norm(body.word),provider:'merriam-webster/learners'};
   const failure=publicLessonFailure(result.failure);
   return reply(config.origin,result.status==='ready'?{...envelope,status:'ready',content:await sealMaterial(result,runtime.privateKey,runtime.publicKey)}:{...envelope,status:result.status==='not_found'?'not_found':'review_required',...(failure?{failure}:{})});
  }catch(error){
   const quota=['BUDGET_EXHAUSTED','GENERATION_BLOCKED','DICTIONARY_QUOTA'].includes(error.message),configuration=['UNCONFIGURED','INVALID_BASELINE','BASELINE_MISMATCH'].includes(error.message);
   return reply(config.origin,{code:quota?'QUOTA':configuration?'UNCONFIGURED':'LOOKUP_FAILED'},quota?429:503);
  }
 }
}
export default createLessonWorker();
