import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createLessonWorker,LessonCoordinator} from './lesson-worker.mjs';
import {createWorker,DictionaryQuota} from './dictionary-worker.mjs';
import {createDurableLessonStore,createDurablePaidGate} from './scripts/durable-lesson-store.mjs';
import {checkReviewedContent,contentDigest} from './content.mjs';
import {GENERATION_PROMPT_VERSION} from './scripts/q3b-qwen.mjs';
import {reviewFields} from './scripts/semantic-review.mjs';

const listedRows=(rows,{prefix=''}={})=>new Map([...rows].filter(([key])=>key.startsWith(prefix)).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,value])=>[key,structuredClone(value)]));
class MemoryStorage {
 constructor(){this.rows=new Map();this.queue=Promise.resolve();this.fail=null;}
 async get(key){return structuredClone(this.rows.get(key));}
 async put(key,value){if(this.fail?.(key,value))throw Error('TEST_STORAGE_FAILURE');this.rows.set(key,structuredClone(value));}
 async list(options){return listedRows(this.rows,options);}
 transaction(fn){const task=this.queue.then(async()=>{const rows=structuredClone(this.rows);const tx={get:async key=>structuredClone(rows.get(key)),put:async(key,value)=>{if(this.fail?.(key,value))throw Error('TEST_STORAGE_FAILURE');rows.set(key,structuredClone(value));},list:async options=>listedRows(rows,options)};const value=await fn(tx);this.rows=rows;return value;});this.queue=task.catch(()=>{});return task;}
}
const identity={word:'ice',senseId:'ice#1',accent:'US',difficulty:'basic',version:'TEST-1'};
test('cloud ready admission binds the generation teaching contract, not only the review model',async()=>{
 const t=await fixture();assert.equal((await (await t.send()).json()).status,'ready');
 const rows=Object.values((await createDurableLessonStore(t.storage).exportBackup()).entries);
 const ready=rows.find(row=>row.value.status==='ready');
 assert(ready.value.admission.policyVersion.includes('|generation:'+GENERATION_PROMPT_VERSION));
});
const flashModel='qwen3.7-flash-2026-07-15',plusModel='qwen3.7-plus-2026-05-26';
const origin='https://site.example';
const loginPassword='TEST-ONLY-simple-password';
test('deployed dual flow uses Flash generation, independent Plus and GLM audit, repair and durable cached admission',async()=>{
 const deployment=await readFile(new URL('./wrangler.toml',import.meta.url),'utf8');
 const flags=Object.fromEntries([...deployment.matchAll(/^(LESSON_[A-Z_]+)\s*=\s*"(true|false)"\s*$/gm)].map(([,key,value])=>[key,value]));
 assert.equal(flags.LESSON_DUAL_REVIEW_ENABLED,'true');
 let generations=0,secondary=0;const t=await fixture({flags:{...flags,GLM_API_KEY:'TEST-GLM',LESSON_LOGIN_SALT:'0'.repeat(32),LESSON_LOGIN_HASH:'0'.repeat(64)},provider:async(input,calls)=>{
  const sent=JSON.parse(calls.at(-1).options.body);let result;
  if(sent.model===flashModel){generations++;result={...lesson,definitionZh:input.revision?'冰':'错误测试定义'};}
  else {assert(['qwen3.7-plus-2026-05-26','glm-5.3-flash'].includes(sent.model));assert.equal(input.auditMode,undefined);const reject=sent.model==='glm-5.3-flash'&&++secondary===1;
   const issues=reject?[{field:'definitionZh',quote:'错误测试定义',reasonZh:'测试定义与所选义项不符。',suggestionZh:'按冻结的水这一义项修正。'}]:[];
   result={verdict:reject?'rejected':'approved',issues,fieldChecks:Object.keys(reviewFields(input.draft)).map(field=>({field,judgment:issues.some(i=>i.field===field)?'error':'correct',reasonEn:'Synthetic evidence comparison for this field.'}))};}
  return Response.json({id:'TEST-response-'+calls.length,model:sent.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 const r=await t.send();assert.equal(r.status,200);const result=await r.json();assert.equal(result.status,'ready');assert.equal(result.content.chinese,'冰');assert.equal(generations,2);
 const requests=t.calls.filter(c=>c.url.endsWith('/chat/completions'));const models=requests.map(c=>JSON.parse(c.options.body).model);assert.equal(models.length,6);for(const offset of [0,3]){assert.equal(models[offset],flashModel);assert.deepEqual(models.slice(offset+1,offset+3).sort(),[plusModel,'glm-5.3-flash'].sort());}
 assert(requests.filter(c=>c.url.includes('open.bigmodel.cn')).every(c=>c.options.headers.Authorization==='Bearer TEST-GLM'));
 const before=t.calls.length;t.restart();assert.equal((await(await t.send()).json()).status,'ready');assert.equal(t.calls.length,before);
 const paid=await createDurablePaidGate(t.storage,{initialExposureNano:0,glmReviewApproved:true}).snapshot();assert.equal(paid.receipts.length,6);assert.equal(paid.knownNano,1760000);
});
test('GLM is review-only, explicitly approved, and its retained receipt cannot be rebound to another model',async()=>{
 const storage=new MemoryStorage(),operationKey='c'.repeat(64);let calls=0;const call=async reserve=>{calls++;await reserve(.04);return {usage:{costCny:.002},result:'retained'};};
 for(const [kind,approved]of [['generate',true],['review',false]])await assert.rejects(createDurablePaidGate(storage,{initialExposureNano:0,glmReviewApproved:approved}).run(kind,call,{operationKey,model:'glm-5.3-flash'}),/INVALID_PAID_MODEL/);
 assert.equal(calls,0);const gate=createDurablePaidGate(storage,{initialExposureNano:0,glmReviewApproved:true});await gate.run('review',call,{operationKey,model:'glm-5.3-flash'});assert.equal(calls,1);
 await gate.run('review',call,{operationKey,model:'glm-5.3-flash'});assert.equal(calls,1);await assert.rejects(gate.run('review',call,{operationKey,model:plusModel}),/INVALID_PAID_MODEL/);
 const snapshot=await createDurablePaidGate(storage,{initialExposureNano:0}).snapshot();assert.equal(snapshot.knownNano,2000000);
});
async function loginFixture(){
 const salt='00112233445566778899aabbccddeeff';
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(loginPassword),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:Uint8Array.from(salt.match(/../g),x=>parseInt(x,16)),iterations:100000,hash:'SHA-256'},key,256);
 const hash=[...new Uint8Array(bits)].map(x=>x.toString(16).padStart(2,'0')).join('');
 return fixture({flags:{LESSON_PASSWORD_LOGIN_ENABLED:'true',LESSON_LOGIN_SALT:salt,LESSON_LOGIN_HASH:hash}});
}
test('password login issues a scoped expiring session, never returns the owner key and does not use providers or paid storage',async()=>{
 const t=await loginFixture(),before=await t.storage.list({prefix:'paid:'});
 const response=await t.send({path:'/api/login',token:'',body:{password:loginPassword,remember:false}});assert.equal(response.status,200);
 const session=await response.json();assert.match(session.token,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(session.token,t.env.LESSON_ACCESS_TOKEN);assert(session.expiresAt>Date.now());assert(session.expiresAt<=Date.now()+12*3600000);
 assert.equal(t.calls.length,0);assert.equal(t.quotaCalls,0);assert.deepEqual(await t.storage.list({prefix:'paid:'}),before);assert(!JSON.stringify([...t.storage.rows]).includes(loginPassword));
 t.restart();const ready=await t.send({token:session.token});assert.equal(ready.status,200);assert.equal((await ready.json()).status,'ready');
 const logout=await t.send({path:'/api/logout',token:session.token,body:{}});assert.equal(logout.status,200);
 const calls=t.calls.length;assert.equal((await t.send({token:session.token})).status,403);assert.equal(t.calls.length,calls);
 assert.equal((await t.send()).status,200,'original owner credential remains compatible');
});
test('wrong passwords are persistently rate limited and never reach the dictionary, AI or paid ledger',async()=>{
 const t=await loginFixture();
 assert.equal((await t.send({path:'/api/login',from:'https://other.example',token:'',body:{password:loginPassword}})).status,403);
 for(let i=0;i<5;i++)assert.equal((await t.send({path:'/api/login',token:'',body:{password:'TEST-ONLY-wrong'}})).status,401);
 t.restart();assert.equal((await t.send({path:'/api/login',token:'',body:{password:loginPassword}})).status,429);
 assert.equal(t.calls.length,0);assert.equal(t.quotaCalls,0);assert.equal((await t.storage.list({prefix:'paid:'})).size,0);
});
test('changing the login verifier invalidates remembered sessions without changing original owner or financial data',async()=>{
 const t=await loginFixture(),r=await t.send({path:'/api/login',token:'',body:{password:loginPassword,remember:true}});assert.equal(r.status,200);const s=await r.json();assert(s.expiresAt<=Date.now()+7*86400000);
 t.env.LESSON_LOGIN_HASH='f'.repeat(64);t.restart();assert.equal((await t.send({token:s.token})).status,403);assert.equal(t.calls.length,0);
});
test('legacy requests require the same access code before consuming shared lesson dictionary quota',async()=>{
 const t=await fixture(),quota=new DictionaryQuota({storage:new MemoryStorage()}),names=[];let calls=0;
 t.env.QUOTA={getByName:name=>{names.push(name);return quota;}};
 const worker=createWorker({fetcher:async()=>{calls++;return Response.json(dictionary);}});
 const legacy=token=>worker.fetch(t.request({path:'/lookup',token}),t.env);
 for(const token of ['', 'wrong'])assert.equal((await legacy(token)).status,403);
 assert.equal(calls,0);assert.equal(names.length,0);
 assert.equal((await legacy(t.env.LESSON_ACCESS_TOKEN)).status,200);
 assert.equal((await t.send()).status,200);assert.deepEqual(names,['learners','learners']);
 const preflight=await worker.fetch(t.request({path:'/lookup',method:'OPTIONS',token:''}),t.env);
 assert.match(preflight.headers.get('Access-Control-Allow-Headers'),/Authorization/);
});
test('health rejects unrelated signing secrets and invalid key usages without touching providers or storage',async()=>{
 for(const kind of ['private-mismatch','private-usage','public-usage']){
  const t=await fixture();
  if(kind==='private-mismatch'){
   const other=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),jwk=JSON.parse(t.env.LESSON_SIGNING_PRIVATE_JWK);
   jwk.d=(await crypto.subtle.exportKey('jwk',other.privateKey)).d;t.env.LESSON_SIGNING_PRIVATE_JWK=JSON.stringify(jwk);
  }else{const key=kind==='private-usage'?'LESSON_SIGNING_PRIVATE_JWK':'LESSON_SIGNING_PUBLIC_JWK',jwk=JSON.parse(t.env[key]);jwk.key_ops=kind==='private-usage'?['verify']:['sign'];t.env[key]=JSON.stringify(jwk);}
  const response=await t.send({path:'/api/health',method:'GET',token:''});assert.equal(response.status,503,kind);assert.equal((await response.json()).configured,false);
  assert.equal(t.doCalls,0);assert.equal(t.calls.length,0);assert.equal(t.storage.rows.size,0);
 }
});
test('durable Plus generation needs its own explicit approval and remains charged to its model after restart',async()=>{
 const storage=new MemoryStorage(),operationKey='f'.repeat(64);let calls=0;
 const call=async reserve=>{await reserve(.1);calls++;return {usage:{costCny:.006},text:'Plus generated'};};
 await assert.rejects(()=>createDurablePaidGate(storage,{initialExposureNano:0}).run('generate',call,{operationKey,model:plusModel}),/INVALID_PAID_MODEL/);assert.equal(calls,0);
 const gate=createDurablePaidGate(storage,{initialExposureNano:0,plusGenerationApproved:true});assert.equal((await gate.run('generate',call,{operationKey,model:plusModel})).text,'Plus generated');
 const restarted=createDurablePaidGate(storage,{initialExposureNano:0,plusGenerationApproved:true});await restarted.run('generate',()=>assert.fail('duplicate charge'),{operationKey,model:plusModel});assert.equal(calls,1);
 const snapshot=await restarted.snapshot();assert.equal(snapshot.knownNano,6000000);assert.equal(snapshot.receipts[0].kind,'generate');assert.equal(snapshot.receipts[0].model,plusModel);
});
test('an owner-configured budget extension preserves the default cap and existing exposure',async()=>{
 const storage=new MemoryStorage(),operationKey='d'.repeat(64);let calls=0;
 const call=async reserve=>{await reserve(.1);calls++;return {usage:{costCny:.006},text:'budget test'};};
 const original=createDurablePaidGate(storage,{initialExposureNano:1200000000,plusGenerationApproved:true});
 await assert.rejects(()=>original.run('generate',call,{operationKey,model:plusModel}),/BUDGET_EXHAUSTED/);assert.equal(calls,0);
 const extended=createDurablePaidGate(storage,{initialExposureNano:1200000000,plusGenerationApproved:true,ceilingNano:2250000000});
 await extended.run('generate',call,{operationKey,model:plusModel});const snapshot=await extended.snapshot();
 assert.equal(snapshot.initialExposureNano,1200000000);assert.equal(snapshot.knownNano,6000000);assert.equal(snapshot.ceilingNano,2250000000);
 assert.equal((await original.snapshot()).ceilingNano,1250000000,'the default never rises implicitly');
 await extended.run('generate',call,{operationKey,model:plusModel});assert.equal(calls,1);
 for(const ceilingNano of [0,1250000001,2250000001,NaN])assert.throws(()=>createDurablePaidGate(storage,{initialExposureNano:0,ceilingNano}),/INVALID_BUDGET/);
});
test('a higher configured ceiling never clears an unknown paid receipt',async()=>{
 const storage=new MemoryStorage(),original=createDurablePaidGate(storage,{initialExposureNano:0,plusGenerationApproved:true});
 await assert.rejects(()=>original.run('generate',async reserve=>{await reserve(.1);throw Error('SYNTHETIC_NETWORK_FAILURE');},{operationKey:'e'.repeat(64),model:plusModel}),/GENERATION_BLOCKED/);
 const extended=createDurablePaidGate(storage,{initialExposureNano:0,ceilingNano:2250000000,plusGenerationApproved:true});
 await assert.rejects(()=>extended.run('generate',()=>assert.fail('unknown risk must block'),{operationKey:'f'.repeat(64),model:plusModel}),/GENERATION_BLOCKED/);
 const snapshot=await extended.snapshot();assert.equal(snapshot.unknownNano,100000000);assert.equal(snapshot.receipts.length,1);assert.equal(snapshot.status,'blocked');
});
test('only owner environment configuration can extend the cloud budget',async()=>{
 const flags={LESSON_PLUS_GENERATION_APPROVED:'true',LESSON_PLUS_REVIEW_APPROVED:'true',LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true'};
 const t=await fixture({baseline:'1200000000',flags});
 const original=t.request(),body=await original.clone().json();body.ceilingNano=2250000000;body.LESSON_TOTAL_BUDGET_NANO='2250000000';
 assert.equal((await createLessonWorker().fetch(new Request(original,{body:JSON.stringify(body)}),t.env)).status,429);
 assert.equal(t.calls.length,1,'only the dictionary was called; body cannot raise the cap');
 for(const limit of ['','0','2.25','2250000001',2250000000]){
  const invalid=await fixture({flags:{LESSON_TOTAL_BUDGET_NANO:limit}});assert.equal((await invalid.send()).status,503);assert.equal(invalid.doCalls,0);assert.equal(invalid.calls.length,0);
 }
 const approved=await fixture({baseline:'1200000000',flags:{...flags,LESSON_TOTAL_BUDGET_NANO:'2250000000'},provider:async input=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,input.auditMode?{verdict:'approved',issues:[],checkedFields:input.fieldPaths}:lesson))}}],usage:{prompt_tokens:100,completion_tokens:50}})});
 assert.equal((await (await approved.send()).json()).status,'ready');
 const snapshot=await createDurablePaidGate(approved.storage,{initialExposureNano:1200000000,ceilingNano:2250000000}).snapshot();
 assert.equal(snapshot.ceilingNano,2250000000);assert.equal(snapshot.initialExposureNano,1200000000);assert.equal(snapshot.receipts.length,2);
});
const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',cueEn:'Frozen water.',definitionEn:'Water that is frozen.',definitionZh:'冰',examples:[{en:'The ice melted.',zh:'冰化了。'},{en:'Put ice in the glass.',zh:'往杯里放冰。'},{en:'There is ice outside.',zh:'外面有冰。'}],usage:[{en:'a piece of ice',zh:'一块冰'},{en:'put ice in the glass',zh:'往杯子里放冰'}],forms:[],confusion:[],explanationZh:'词义与场景：通常不可数，可用量词计数。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量。\n\n用法二：put ice in the glass 表示往杯中放冰，第二句是一个具体指令。'};
const dictionary=[{meta:{id:'ice'},hwi:{hw:'ice',prs:[{ipa:'aɪs',sound:{audio:'ice00001'}}]},fl:'noun',def:[{sseq:[[['sense',{sn:'1',dt:[['text','frozen water'],['vis',[{t:'Ice covered the lake.'}]]]}]]]}]}];
const chinesePaths=['definitionZh','examples[0].zh','examples[1].zh','examples[2].zh','usage[0].zh','usage[1].zh','explanationZh'];
// Synthetic provider-protocol evidence; these fixtures do not prove AI accuracy.
function evidenced(input,result){
 if(input.auditMode!=='comprehensive')return result;
 return {...result,checks:input.detailFields.map(field=>({field,backTranslationEn:'Literal synthetic meaning of '+field,comparisonEn:'Synthetic field comparison retained for protocol testing.',judgment:result.issues.some(i=>i.field===field)?result.verdict==='uncertain'?'uncertain':'mismatch':'equivalent'}))};
}
const approved=input=>input.auditMode==='blind_translation'?{translations:chinesePaths.map(field=>({field,backTranslationEn:'Literal synthetic meaning of '+field,literalMeaningEn:'Literal synthetic explanation.'}))}:input.auditMode==='translation'?{verdict:'approved',issues:[],checks:chinesePaths.map(field=>({field,backTranslationEn:input.backTranslations.find(row=>row.field===field).backTranslationEn,comparisonEn:'The synthetic meanings agree.',judgment:'equivalent'}))}:{verdict:'approved',issues:[]};
async function fixture({baseline='0',provider,flags={}}={}){
 const storage=new MemoryStorage(),calls=[],background=[];let quotaCalls=0,doCalls=0;
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
 const publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const env={ALLOWED_ORIGIN:origin,LESSON_ACCESS_TOKEN:'TEST_ONLY_'+crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-',''),LESSON_GENERATION_ENABLED:'true',LESSON_ADMISSION_APPROVED:'true',MW_AUTOMATIC_QUERIES_APPROVED:'true',MW_RETENTION_APPROVED:'true',MW_API_KEY:'TEST-MW-KEY',QWEN_API_KEY:'TEST-QWEN-KEY',QWEN_BASE_URL:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',LESSON_INITIAL_EXPOSURE_NANO:baseline,LESSON_SIGNING_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey)),LESSON_SIGNING_PUBLIC_JWK:JSON.stringify(publicKey),...flags};
 const fetcher=async(url,options)=>{calls.push({url:String(url),options});if(String(url).startsWith('https://www.dictionaryapi.com/'))return Response.json(dictionary);const input=JSON.parse(JSON.parse(options.body).messages[1].content);return provider?provider(input,calls):Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(input.auditMode?approved(input):lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});};
 env.QUOTA={getByName:name=>{assert.equal(name,'learners');return {fetch:async()=>{quotaCalls++;return new Response('ok');}};}};
 const state={storage,waitUntil:task=>background.push(task)};let coordinator=new LessonCoordinator(state,env,{fetcher});
 env.LESSONS={getByName:name=>{assert.equal(name,'personal');return {fetch:request=>{doCalls++;return coordinator.fetch(request);}};}};
 const worker=createLessonWorker();
 const request=({token=env.LESSON_ACCESS_TOKEN,from=origin,method='POST',word='ice',wordId='word-id',requestId='request-id',path='/api/lookup',signal,body,ip='192.0.2.1'}={})=>new Request('https://service.example'+path,{method,signal,headers:{Origin:from,'CF-Connecting-IP':ip,...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(body??{word,wordId,requestId})}:{})});
 return {env,storage,calls,publicKey,request,send:options=>worker.fetch(request(options),env),backgroundDone:()=>Promise.all(background),restart:()=>{coordinator=new LessonCoordinator(state,env,{fetcher});},get quotaCalls(){return quotaCalls;},get doCalls(){return doCalls;}};
}
test('native response preserves refusal metadata and restart reuses the paid result',async()=>{
 const t=await fixture({provider:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({...lesson,explanationZh:'Frozen water is the selected meaning.'})}}],usage:{prompt_tokens:100,completion_tokens:50}})});
 const first=await (await t.send()).json();assert.equal(first.status,'review_required');assert.equal(first.failure.stage,'quality');assert.equal(first.failure.code,'PROGRAM_QUALITY_REJECTED');assert.deepEqual(first.failure.checks,['CHINESE_REQUIRED','TEACHING_LAYERS_INCOMPLETE']);assert(!JSON.stringify(first).includes('TEST-QWEN-KEY'));assert.equal(first.content,undefined);
 const modelCalls=()=>t.calls.filter(x=>x.url.includes('maas.aliyuncs.com')).length;const before=modelCalls();t.restart();assert.deepEqual((await (await t.send()).json()).failure,first.failure);assert.equal(modelCalls(),before);
});
test('actual comprehensive review uncertainty is reported without reclassifying it as an error',async()=>{
 const t=await fixture({flags:{LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true',LESSON_PLUS_REVIEW_APPROVED:'true',LESSON_REVISION_ENABLED:'true'},provider:async input=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,input.auditMode?{verdict:'uncertain',issues:[{field:'definitionZh',quote:'冰',reasonZh:'所选词义的对应关系尚不确定。',suggestionZh:'需要进一步核对。'}],checkedFields:input.fieldPaths}:lesson))}}],usage:{prompt_tokens:100,completion_tokens:50}})});
 const first=await (await t.send()).json();assert.equal(first.status,'review_required');assert.equal(first.failure.code,'REVIEW_UNCERTAIN');assert.equal(first.failure.stage,'review');assert.equal(first.content,undefined);assert.equal(first.failure.issues[0].field,'definitionZh');
 const calls=t.calls.filter(x=>x.url.includes('maas.aliyuncs.com')).length;t.restart();assert.equal((await (await t.send()).json()).failure.code,'REVIEW_UNCERTAIN');assert.equal(t.calls.filter(x=>x.url.includes('maas.aliyuncs.com')).length,calls);
});
test('legacy single Plus mode still uses Flash to write and revise a wrong embedded gloss',async()=>{
 const bad='词义与场景：ice 通常作不可数名词，a piece of ice 表示一杯冰。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量。\n\n用法二：put ice in the glass 表示往杯中放冰，第二句是一个具体指令。',good='词义与场景：ice 通常作不可数名词，a piece of ice 表示一块冰。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量。\n\n用法二：put ice in the glass 表示往杯中放冰，第二句是一个具体指令。';let generations=0,reviews=0;
 const deployConfig=await readFile(new URL('./wrangler.toml',import.meta.url),'utf8');
 const flags=Object.fromEntries([...deployConfig.matchAll(/^(LESSON_[A-Z_]+)\s*=\s*"(true|false)"\s*$/gm)].map(([,key,value])=>[key,value]));
 const t=await fixture({flags:{...flags,LESSON_DUAL_REVIEW_ENABLED:'false',LESSON_LOGIN_SALT:'0'.repeat(32),LESSON_LOGIN_HASH:'0'.repeat(64)},provider:async input=>{
  let result;
  if(input.auditMode){
   reviews++;assert.equal(input.auditMode,'comprehensive');assert(input.fieldPaths.includes('explanationZh'));
   const text=input.draft.explanationZh;assert([bad,good].includes(text));
   result={verdict:text===bad?'rejected':'approved',checkedFields:input.fieldPaths,issues:text===bad?[{field:'explanationZh',quote:'一杯冰',reasonZh:'piece 在这个搭配中表示一块，不是一杯。',suggestionZh:'将量词解释为一块。'}]:[]};
  }else{
   generations++;if(input.revision)assert.equal(input.revision.draft.explanationZh,bad);
   result={...lesson,explanationZh:input.revision?good:bad};
  }
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,result))}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 const first=await(await t.send()).json();assert.equal(first.status,'ready');assert.equal(first.content.details.explanationZh,good);assert.equal(generations,2);assert.equal(reviews,2);
 const requests=t.calls.filter(call=>call.url.endsWith('/chat/completions')).map(call=>JSON.parse(call.options.body));
 assert.deepEqual(requests.map(request=>request.model),[flashModel,plusModel,flashModel,plusModel]);
 const inputs=requests.map(request=>JSON.parse(request.messages[1].content));
 assert.deepEqual(inputs.map(input=>input.auditMode||(!input.revision?'generate':'revise')),['generate','comprehensive','revise','comprehensive']);
 const retained=Object.values((await createDurableLessonStore(t.storage).exportBackup()).entries);assert(retained.some(row=>row.value.generated?.lesson?.explanationZh===bad));
 const count=t.calls.length;t.restart();const cached=await(await t.send()).json();assert.equal(cached.status,'ready');assert.equal(cached.content.details.explanationZh,good);assert.equal(t.calls.length,count);
});
test('cloud admission rejects missing auth, foreign origins, disabled flags and unsafe configuration before the coordinator',async()=>{
 const t=await fixture();
 for(const options of [{token:''},{token:'wrong'},{from:'https://foreign.example'}])assert.equal((await t.send(options)).status,403);
 assert.equal(t.doCalls,0);assert.equal(t.calls.length,0);
 for(const [key,value]of [['LESSON_GENERATION_ENABLED','false'],['LESSON_ADMISSION_APPROVED','false'],['MW_RETENTION_APPROVED','false'],['QWEN_BASE_URL','http://unsafe.example/v1'],['LESSON_INITIAL_EXPOSURE_NANO',undefined],['LESSON_ACCESS_TOKEN','short'],['LESSON_SIGNING_PRIVATE_JWK','{}'],['QUOTA',undefined]]){
  const old=t.env[key];t.env[key]=value;const response=await t.send();assert.equal(response.status,503,key);assert.equal((await response.json()).code,'UNCONFIGURED');t.env[key]=old;
 }
 assert.equal(t.calls.length,0);
});
test('cloud preflight exposes only the exact site, POST and content/auth headers without dispatching work',async()=>{
 const t=await fixture(),response=await t.send({method:'OPTIONS',token:''});
 assert.equal(response.status,204);assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);assert.equal(response.headers.get('Access-Control-Allow-Methods'),'POST');assert.equal(response.headers.get('Access-Control-Allow-Headers'),'Content-Type, Authorization');
 assert.equal(t.doCalls,0);assert.equal(t.calls.length,0);assert.equal((await t.send({method:'GET'})).status,404);
});
test('cloud runtime fetch keeps its global receiver for dictionary and model requests',async()=>{
 const t=await fixture(),originalFetch=globalThis.fetch,receivers=[];let coordinator;
 try{
  globalThis.fetch=async function(url,options){
   receivers.push(this);assert.equal(this,undefined,'runtime fetch must not receive the coordinator as this');
   if(String(url).startsWith('https://www.dictionaryapi.com/'))return Response.json(dictionary);
   const input=JSON.parse(JSON.parse(options.body).messages[1].content);
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(input.auditMode?approved(input):lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});
  };
  coordinator=new LessonCoordinator({storage:t.storage},t.env);
 }finally{globalThis.fetch=originalFetch;}
 const response=await coordinator.fetch(t.request());assert.equal(response.status,200);
 assert.equal((await response.json()).status,'ready');assert.equal(receivers.length,5);
 assert(receivers.every(value=>value===undefined));
 assert.equal((await coordinator.fetch(t.request({requestId:'cached'}))).status,200);
 assert.equal(receivers.length,5,'the reviewed lesson is reused without another provider request');
});
test('a placeholder draft is retained and corrected before independent AI admission',async()=>{
 const t=await fixture({flags:{LESSON_PLUS_REVIEW_APPROVED:'true',LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true',LESSON_REVISION_ENABLED:'true'},provider:async input=>{
  const result=input.auditMode?{verdict:'approved',issues:[],checkedFields:input.fieldPaths}:input.revision?lesson:{...lesson,usage:[{en:'[noun] + is covered with ice',zh:'被冰覆盖'},{en:'a piece of ice',zh:'一块冰'}]};
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,result))}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 const response=await t.send();assert.equal(response.status,200);assert.equal((await response.json()).status,'ready');
 const rows=Object.values((await createDurableLessonStore(t.storage).exportBackup()).entries);
 assert(rows.some(row=>row.value.generated?.lesson?.usage?.[0]?.en.includes('[noun]')),'original draft is retained');
 assert(rows.some(row=>row.value.decision?.method==='rules'&&row.value.decision.approved===false));
 const ready=rows.find(row=>row.value.status==='ready');assert.equal(ready.value.content.usage,'a piece of ice');assert.equal(ready.value.reviewEvidence.method,'ai');
 assert.equal(t.calls.length,4,'dictionary, original draft, correction and final AI review');
 await t.send();assert.equal(t.calls.length,4,'a valid final result is cached');
});
test('a mechanically invalid semantic correction gets one retained quality repair before final AI review',async()=>{
 let generated=0,reviewed=0;
 const t=await fixture({flags:{LESSON_PLUS_REVIEW_APPROVED:'true',LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true',LESSON_REVISION_ENABLED:'true'},provider:async input=>{
  let result;
  if(input.auditMode){reviewed++;result={verdict:reviewed===1?'rejected':'approved',checkedFields:input.fieldPaths,issues:reviewed===1?[{field:'definitionZh',quote:'冰',reasonZh:'测试合成拒绝。',suggestionZh:'核对原定义。'}]:[]};}
  else{generated++;result=generated===2?{...lesson,partOfSpeech:'adjective'}:generated===3?{...lesson,definitionZh:'冻结的水形成的冰。'}:lesson;}
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,result))}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 const response=await t.send();assert.equal(response.status,200);assert.equal((await response.json()).status,'ready');
 assert.equal(generated,3);assert.equal(reviewed,2);
 const rows=Object.values((await createDurableLessonStore(t.storage).exportBackup()).entries);
 assert(rows.some(row=>row.value.generated?.status==='quality_rejected'),'invalid correction remains retained');
 assert(rows.some(row=>row.value.repairSource==='program-quality'));
 assert.equal(rows.find(row=>row.value.status==='ready').value.reviewEvidence.method,'ai');
 t.restart();await t.send();assert.equal(generated,3);assert.equal(reviewed,2);
});
test('a failed quality repair stays unadmitted and unchanged retries never keep charging',async()=>{
 let generated=0;
 const t=await fixture({flags:{LESSON_REVISION_ENABLED:'true'},provider:async input=>{
  assert.equal(input.auditMode,undefined,'invalid material must not reach AI admission');generated++;
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({...lesson,partOfSpeech:'adjective'})}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 assert.equal((await (await t.send()).json()).status,'review_required');assert.equal(generated,2);
 t.restart();assert.equal((await (await t.send()).json()).status,'review_required');assert.equal(generated,2);
 const rows=Object.values((await createDurableLessonStore(t.storage).exportBackup()).entries);
 assert.equal(rows.filter(row=>row.value.status==='ready').length,0);assert.equal(rows.filter(row=>row.value.generated).length,2);
});
test('AI can correct a semantic defect exposed by a quality repair without restarting paid work',async()=>{
 let generated=0,reviewed=0;
 const t=await fixture({flags:{LESSON_PLUS_REVIEW_APPROVED:'true',LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true',LESSON_REVISION_ENABLED:'true'},provider:async input=>{
  let result;
  if(input.auditMode){reviewed++;result={verdict:reviewed<3?'rejected':'approved',checkedFields:input.fieldPaths,issues:reviewed<3?[{field:'definitionZh',quote:input.draft.definitionZh,reasonZh:'合成语义问题，需按原词义修正。',suggestionZh:'修正定义，不更换目标词。'}]:[]};}
  else{generated++;result=generated===2?{...lesson,partOfSpeech:'adjective'}:{...lesson,definitionZh:generated===3?'冻结的水形成的冰。':generated===4?'固态的水，即冰。':lesson.definitionZh};}
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,result))}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 assert.equal((await (await t.send()).json()).status,'ready');assert.equal(generated,4);assert.equal(reviewed,3);
 t.restart();await t.send();assert.equal(generated,4);assert.equal(reviewed,3);
 const rows=Object.values((await createDurableLessonStore(t.storage).exportBackup()).entries);
 assert.equal(rows.filter(row=>row.value.generated).length,4);assert.equal(rows.find(row=>row.value.status==='ready').value.reviewEvidence.method,'ai');
});
test('repeated semantic rejection has a fixed correction bound and cached retries cannot reroll it',async()=>{
 let generated=0,reviewed=0;
 const t=await fixture({flags:{LESSON_PLUS_REVIEW_APPROVED:'true',LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true',LESSON_REVISION_ENABLED:'true'},provider:async input=>{
  let result;if(input.auditMode){reviewed++;result={verdict:'rejected',checkedFields:input.fieldPaths,issues:[{field:'definitionZh',quote:input.draft.definitionZh,reasonZh:'测试：持续有问题。',suggestionZh:'按原义修正。'}]};}
  else{generated++;result={...lesson,definitionZh:'冰，合成稿第'+generated+'份。'};}
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,result))}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 const failed=await (await t.send()).json();assert.equal(failed.status,'review_required');assert.equal(failed.failure.code,'REVIEW_ROUND_LIMIT');assert.equal(failed.failure.rounds,4);assert.equal(failed.failure.needsAttention,true);assert.equal(generated,4);assert.equal(reviewed,4);
 t.restart();assert.equal((await (await t.send()).json()).status,'review_required');assert.equal(generated,4);assert.equal(reviewed,4);
});
test('cloud generation signs only independently approved material and reuses durable ready content after restart',async()=>{
 const t=await fixture(),response=await t.send(),body=await response.json();assert.equal(response.status,200);assert.equal(body.status,'ready');
 await checkReviewedContent({normalized:'ice'},body.content,[],[t.publicKey]);assert.equal(body.content.serviceProof.record.method,'ai');assert.equal(t.calls.length,5);assert.equal(t.quotaCalls,1);
 const models=t.calls.filter(call=>call.options.body).map(call=>JSON.parse(call.options.body));assert.equal(models.length,4);assert(models.every(call=>call.model==='qwen3.7-flash-2026-07-15'));
 const raw=JSON.stringify(body);assert(!raw.includes('TEST-MW-KEY'));assert(!raw.includes('TEST-QWEN-KEY'));assert(!raw.includes('rawOutput'));
 t.restart();const reused=await (await t.send({requestId:'second',wordId:'legacy " <id> & value'})).json();assert.equal(reused.status,'ready');assert.equal(reused.requestId,'second');assert.equal(reused.wordId,'legacy " <id> & value');assert.equal(t.calls.length,5);
 const snapshot=await createDurablePaidGate(t.storage,{initialExposureNano:0}).snapshot();assert.equal(snapshot.receipts.length,4);assert.equal(snapshot.knownNano,240000);assert.equal(snapshot.unknownNano,0);assert.equal(snapshot.initialExposureNano,0);
});
test('cloud explicit Plus approval changes independent reviewers while generation and blind translation stay Flash',async()=>{
 const t=await fixture({flags:{LESSON_PLUS_REVIEW_APPROVED:'true'}}),response=await t.send();assert.equal((await response.json()).status,'ready');
 const models=t.calls.filter(call=>call.options.body).map(call=>JSON.parse(call.options.body).model);assert.deepEqual(models,[flashModel,plusModel,flashModel,plusModel]);
 const snapshot=await createDurablePaidGate(t.storage,{initialExposureNano:0}).snapshot();assert.deepEqual(snapshot.receipts.map(row=>row.model),models);assert.deepEqual(snapshot.receipts.map(row=>row.reservationNano),[10000000,100000000,10000000,100000000]);
 t.restart();assert.equal((await (await t.send()).json()).status,'ready');assert.equal(t.calls.length,5,'Plus-approved ready content is reused without another provider request');
});
test('cloud switching to Plus retains the Flash draft and obtains fresh model-bound review approvals',async()=>{
 const t=await fixture(),before=await (await t.send()).json();assert.equal(before.status,'ready');assert.equal(t.calls.length,5);
 t.env.LESSON_PLUS_REVIEW_APPROVED='true';t.restart();const after=await (await t.send()).json();assert.equal(after.status,'ready');assert.equal(t.calls.length,9);
 const models=t.calls.filter(call=>call.options.body).map(call=>JSON.parse(call.options.body).model);assert.deepEqual(models,[flashModel,flashModel,flashModel,flashModel,plusModel,flashModel,plusModel]);
 assert.notEqual(after.content.serviceProof.record.reviewEvidence,before.content.serviceProof.record.reviewEvidence);
 const snapshot=await createDurablePaidGate(t.storage,{initialExposureNano:0}).snapshot();assert.equal(snapshot.receipts.length,7);assert.equal(snapshot.knownNano,1500000);assert.equal(snapshot.unknownNano,0);
});
test('single Plus cloud trial requires Plus permission, signs the full review and survives restart without paying twice',async()=>{
 const checkedFields=['word','targetSense','partOfSpeech','cueEn','definitionEn','definitionZh','explanationZh','examples[0].en','examples[0].zh','examples[1].en','examples[1].zh','examples[2].en','examples[2].zh','usage[0].en','usage[0].zh','usage[1].en','usage[1].zh'];
 const t=await fixture({flags:{LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true'},provider:async input=>{
  if(input.auditMode){assert.equal(input.auditMode,'comprehensive');assert.deepEqual(input.fieldPaths,checkedFields);}
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,input.auditMode?{verdict:'approved',issues:[],checkedFields}:lesson))}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }});
 assert.equal((await t.send()).status,503);assert.equal(t.calls.length,0);
 t.env.LESSON_PLUS_REVIEW_APPROVED='true';const body=await (await t.send()).json();assert.equal(body.status,'ready');
 await checkReviewedContent({normalized:'ice'},body.content,[],[t.publicKey]);assert.equal(t.calls.length,3);
 assert.deepEqual(t.calls.filter(call=>call.options.body).map(call=>JSON.parse(call.options.body).model),[flashModel,plusModel]);
 const snapshot=await createDurablePaidGate(t.storage,{initialExposureNano:0}).snapshot();assert.equal(snapshot.knownNano,660000);assert.equal(snapshot.receipts.length,2);
 t.restart();assert.equal((await (await t.send()).json()).status,'ready');assert.equal(t.calls.length,3);
});
test('explicit cloud Plus authoring generates a fresh model-bound draft instead of reusing the Flash material',async()=>{
 const checkedFields=['word','targetSense','partOfSpeech','cueEn','definitionEn','definitionZh','explanationZh','examples[0].en','examples[0].zh','examples[1].en','examples[1].zh','examples[2].en','examples[2].zh','usage[0].en','usage[0].zh','usage[1].en','usage[1].zh'];
 const t=await fixture({flags:{LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true',LESSON_PLUS_REVIEW_APPROVED:'true'},provider:async input=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(evidenced(input,input.auditMode?{verdict:'approved',issues:[],checkedFields}:lesson))}}],usage:{prompt_tokens:100,completion_tokens:50}})});
 const before=await (await t.send()).json();assert.equal(before.status,'ready');assert.equal(t.calls.length,3);
 t.env.LESSON_PLUS_GENERATION_APPROVED='true';t.restart();const after=await (await t.send()).json();assert.equal(after.status,'ready');assert.equal(t.calls.length,6);
 assert.deepEqual(t.calls.filter(call=>call.options.body).map(call=>JSON.parse(call.options.body).model),[flashModel,plusModel,plusModel,plusModel]);
 const state=await createDurablePaidGate(t.storage,{initialExposureNano:0}).snapshot();assert.equal(state.receipts.length,4);assert.equal(state.knownNano,1860000);assert.deepEqual(state.receipts.map(x=>x.reservationNano),[10000000,100000000,100000000,100000000]);
 t.restart();await t.send();assert.equal(t.calls.length,6);assert.notEqual(after.content.serviceProof.record.reviewEvidence,before.content.serviceProof.record.reviewEvidence);
});
test('cloud signing mismatch fails before dictionary or model requests',async()=>{
 const t=await fixture(),pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);t.env.LESSON_SIGNING_PUBLIC_JWK=JSON.stringify(await crypto.subtle.exportKey('jwk',pair.publicKey));
 const response=await t.send();assert.equal(response.status,503);assert.equal((await response.json()).code,'UNCONFIGURED');assert.equal(t.calls.length,0);
 const second=await fixture(),privateJwk=JSON.parse(second.env.LESSON_SIGNING_PRIVATE_JWK);privateJwk.d=(await crypto.subtle.exportKey('jwk',pair.privateKey)).d;second.env.LESSON_SIGNING_PRIVATE_JWK=JSON.stringify(privateJwk);
 assert.equal((await second.send()).status,503);assert.equal(second.calls.length,0,'matching public fields cannot hide an unrelated private signing key');
});
test('cloud concurrent subscribers share one generated lesson while preserving their own request IDs',async()=>{
 const t=await fixture(),responses=await Promise.all([t.send({requestId:'first'}),t.send({requestId:'second'})]);
 const bodies=await Promise.all(responses.map(response=>response.json()));assert.deepEqual(bodies.map(body=>body.requestId),['first','second']);assert(bodies.every(body=>body.status==='ready'));assert.equal(t.calls.length,5);assert.equal(t.quotaCalls,1);
});
test('cloud unknown usage keeps its reservation and blocks every new paid call across restart',async()=>{
 const t=await fixture({provider:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}]})});
 assert.equal((await t.send()).status,429);assert.equal(t.calls.length,2);t.restart();assert.equal((await t.send()).status,429);assert.equal(t.calls.length,3,'dictionary may be rechecked, but the model is never retried');
 const snapshot=await createDurablePaidGate(t.storage,{initialExposureNano:0}).snapshot();assert.equal(snapshot.status,'blocked');assert.equal(snapshot.unknownNano,10000000);assert.equal(snapshot.knownNano,0);assert.equal(snapshot.receipts.length,1);
});
test('cloud disconnect settles an already sent operation without starting a paid review',async()=>{
 let release,started;const begun=new Promise(resolve=>started=resolve),t=await fixture({provider:async()=>{started();return new Promise(resolve=>release=resolve);}});
 const controller=new AbortController(),pending=t.send({signal:controller.signal});await begun;controller.abort();
 release(Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}}));assert.equal((await pending).status,503);await t.backgroundDone();
 const snapshot=await createDurablePaidGate(t.storage,{initialExposureNano:0}).snapshot();assert.equal(snapshot.knownNano,60000);assert.equal(snapshot.unknownNano,0);assert.equal(snapshot.receipts.length,1);assert.equal(t.calls.length,2);
});
test('cloud admission rejects malformed JSON and invalid word forms without dispatching a model',async()=>{
 const t=await fixture();assert.equal((await t.send({word:'ice/pear'})).status,400);assert.equal(t.calls.length,0);
 const response=await createLessonWorker().fetch(new Request('https://service.example/api/lookup',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+t.env.LESSON_ACCESS_TOKEN,'Content-Type':'application/json'},body:'{'}),t.env);assert.equal(response.status,400);assert.equal(t.calls.length,0);
});
test('durable lessons stay immutable, deduplicate concurrent generation and validate digests after restart',async()=>{
 const storage=new MemoryStorage(),store=createDurableLessonStore(storage);let calls=0;
 const generate=async()=>{calls++;return {text:'kept'};};const [a,b]=await Promise.all([store.getOrCreate(identity,generate),store.getOrCreate(identity,generate)]);assert.deepEqual(a,b);assert.equal(calls,1);
 assert.deepEqual(await createDurableLessonStore(storage).getOrCreate(identity,async()=>assert.fail('immutable cache generated twice')),a);
 const backup=await store.exportBackup(),key=await contentDigest(identity);assert.deepEqual(backup.entries[key],a);
});
test('durable lesson corruption and failed persistence never expose false cached content',async()=>{
 const storage=new MemoryStorage(),store=createDurableLessonStore(storage);await store.getOrCreate(identity,async()=>({text:'kept'}));
 const key='lesson:'+await contentDigest(identity),row=await storage.get(key);row.value.text='changed';await storage.put(key,row);await assert.rejects(()=>createDurableLessonStore(storage).get(identity),/INVALID_CACHE/);
 const next=new MemoryStorage();next.fail=key=>key.startsWith('lesson:');await assert.rejects(()=>createDurableLessonStore(next).getOrCreate(identity,async()=>({text:'not saved'})),/STORAGE/);next.fail=null;assert.equal(await createDurableLessonStore(next).get(identity),null);
});
test('durable paid receipts retain the initial exposure and bound actual results without any request-count limit',async()=>{
 const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:1230000000});let calls=0;
 const operationKey='1'.repeat(64),run=()=>gate.run('generate',async reserve=>{calls++;await reserve(.01);return {usage:{costCny:.001},text:'retained'};},{operationKey});
 assert.equal((await run()).text,'retained');assert.equal((await run()).text,'retained');assert.equal(calls,1);
 const restarted=createDurablePaidGate(storage,{initialExposureNano:1230000000});assert.equal((await restarted.run('generate',()=>assert.fail('duplicate paid request'),{operationKey})).text,'retained');
 const snapshot=await restarted.snapshot();assert.equal(snapshot.initialExposureNano,1230000000);assert.equal(snapshot.knownNano,1000000);assert.equal(snapshot.unknownNano,0);
 await assert.rejects(()=>createDurablePaidGate(storage,{initialExposureNano:0}).snapshot(),/BASELINE/);
 const fresh=new MemoryStorage(),free=createDurablePaidGate(fresh,{initialExposureNano:0});for(let i=0;i<130;i++)await free.run('review',async reserve=>{await reserve(.01);return {usage:{costCny:0}};},{operationKey:await contentDigest({i})});assert.equal((await free.snapshot()).receipts.length,130);
});
test('durable running reservations survive restart and cannot exceed the original money ceiling',async()=>{
 const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:1240000001});let calls=0;
 await assert.rejects(()=>gate.run('generate',async reserve=>{await reserve(.01);calls++;return {usage:{costCny:0}};},{operationKey:'2'.repeat(64)}),/BUDGET_EXHAUSTED/);assert.equal(calls,0);
 const interrupted=new MemoryStorage(),first=createDurablePaidGate(interrupted,{initialExposureNano:0});let release,started;const begun=new Promise(resolve=>started=resolve);
 const pending=first.run('generate',async reserve=>{await reserve(.01);started();return new Promise(resolve=>release=resolve);},{operationKey:'3'.repeat(64)});await begun;
 await assert.rejects(()=>createDurablePaidGate(interrupted,{initialExposureNano:0}).run('review',()=>assert.fail('running call retried'),{operationKey:'4'.repeat(64)}),/GENERATION_BLOCKED/);
 release({usage:{costCny:0}});await pending;assert.equal((await first.snapshot()).knownNano,0);
});
test('durable receipt corruption fails closed and never starts another provider call',async()=>{
 const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:0}),operationKey='5'.repeat(64);
 await gate.run('generate',async reserve=>{await reserve(.01);return {usage:{costCny:.001},rawOutput:'kept'};},{operationKey});
 const key=[...storage.rows.keys()].find(key=>key.startsWith('paid:receipt:')),row=await storage.get(key);row.result.rawOutput='changed';await storage.put(key,row);
 await assert.rejects(()=>createDurablePaidGate(storage,{initialExposureNano:0}).run('generate',()=>assert.fail('tampered receipt invoked provider'),{operationKey}),/INVALID_RECEIPT/);
});
test('durable ledger removal or dropping a retained receipt cannot reset charged exposure on restart',async()=>{
 for(const corruption of ['missing ledger','dropped receipt']){
  const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:0});
  await gate.run('generate',async reserve=>{await reserve(.01);return {usage:{costCny:.001}};},{operationKey:'6'.repeat(64)});
  if(corruption==='missing ledger')storage.rows.delete('paid:ledger');else{const ledger=await storage.get('paid:ledger');ledger.receiptKeys=[];await storage.put('paid:ledger',ledger);}
  await assert.rejects(()=>createDurablePaidGate(storage,{initialExposureNano:0}).snapshot(),/INVALID_RECEIPT/,corruption);
 }
});
test('durable completed receipts prevent duplicate charging when saving teaching content fails',async()=>{
 const t=await fixture();let failed=false;t.storage.fail=(key,value)=>{if(!failed&&key.startsWith('lesson:')&&value?.value?.generated){failed=true;return true;}return false;};
 assert.equal((await t.send()).status,503);assert.equal(t.calls.length,2);t.storage.fail=null;t.restart();const response=await t.send();assert.equal(response.status,200);assert.equal((await response.json()).status,'ready');assert.equal(t.calls.length,6,'the saved generation receipt is reused before the three review calls');
});
test('durable final material persistence failure reuses all completed generation and review receipts',async()=>{
 const t=await fixture();let failed=false;t.storage.fail=(key,value)=>{if(!failed&&key.startsWith('lesson:')&&value?.value?.status==='ready'){failed=true;return true;}return false;};
 assert.equal((await t.send()).status,503);assert.equal(t.calls.length,5);t.storage.fail=null;t.restart();const response=await t.send();assert.equal((await response.json()).status,'ready');assert.equal(t.calls.length,6,'only the dictionary is rechecked; all four paid responses are retained');
});
test('durable Plus review reserves ten fen, binds its actual model and reuses the result after restart',async()=>{
 const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:1140000000}),operationKey='7'.repeat(64);let calls=0;
 const result=await gate.run('review',async reserve=>{await reserve(.1);calls++;return {usage:{costCny:.09},rawReview:{verdict:'approved'}};},{operationKey,model:plusModel});assert.equal(calls,1);
 const restarted=createDurablePaidGate(storage,{initialExposureNano:1140000000}),reused=await restarted.run('review',()=>assert.fail('Plus review charged twice'),{operationKey,model:plusModel});assert.deepEqual(reused,result);
 const snapshot=await restarted.snapshot();assert.equal(snapshot.knownNano,90000000);assert.equal(snapshot.unknownNano,0);assert.equal(snapshot.receipts[0].model,plusModel);assert.equal(snapshot.receipts[0].reservationNano,100000000);
 await assert.rejects(()=>restarted.run('review',()=>assert.fail('model mismatch reused a receipt'),{operationKey,model:flashModel}),/INVALID_PAID_MODEL/);
 await assert.rejects(()=>restarted.run('review',async reserve=>{await reserve(.1);assert.fail('Plus exceeded the total money ceiling');},{operationKey:'8'.repeat(64),model:plusModel}),/BUDGET_EXHAUSTED/);
});
test('durable Plus unknown usage retains its larger risk reservation across restart',async()=>{
 const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:0});
 await assert.rejects(()=>gate.run('review',async reserve=>{await reserve(.1);return {usage:null};},{operationKey:'9'.repeat(64),model:plusModel}),/GENERATION_BLOCKED/);
 const restarted=createDurablePaidGate(storage,{initialExposureNano:0}),snapshot=await restarted.snapshot();assert.equal(snapshot.unknownNano,100000000);assert.equal(snapshot.knownNano,0);assert.equal(snapshot.receipts[0].model,plusModel);
 await assert.rejects(()=>restarted.run('generate',()=>assert.fail('unknown Plus usage must block new Flash spending'),{operationKey:'a'.repeat(64)}),/GENERATION_BLOCKED/);
});
test('durable Plus reservation fits the exact original money ceiling and leaves no extra Flash allowance',async()=>{
 const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:1150000000});await gate.run('review',async reserve=>{await reserve(.1);return {usage:{costCny:.1}};},{operationKey:'e'.repeat(64),model:plusModel});
 const snapshot=await gate.snapshot();assert.equal(snapshot.initialExposureNano+snapshot.knownNano+snapshot.unknownNano,1250000000);assert.equal(snapshot.ceilingNano,1250000000);
 await assert.rejects(()=>gate.run('generate',async reserve=>{await reserve(.01);assert.fail('money ceiling was widened');},{operationKey:'f'.repeat(64)}),/BUDGET_EXHAUSTED/);
});
test('durable model and reservation mismatches cannot invoke a provider or widen generation spending',async()=>{
 for(const [kind,model]of [['generate',plusModel],['review','unapproved-model']]){
  const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:0});await assert.rejects(()=>gate.run(kind,()=>assert.fail('invalid model reached the provider'),{operationKey:'b'.repeat(64),model}),/INVALID_PAID_MODEL/);assert.equal(storage.rows.size,0);
 }
 for(const [model,amount]of [[flashModel,.1],[plusModel,.01]]){
  const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:0});await assert.rejects(()=>gate.run('review',async reserve=>{await reserve(amount);assert.fail('incorrect reservation reached network');},{operationKey:'c'.repeat(64),model}),/INVALID_RESERVATION/);assert.equal((await gate.snapshot()).receipts.length,0);
 }
});
test('durable historical Flash receipts without a model remain readable and never become Plus approvals',async()=>{
 const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:0}),operationKey='d'.repeat(64);await gate.run('review',async reserve=>{await reserve(.01);return {usage:{costCny:.001},rawReview:{verdict:'approved'}};},{operationKey});
 const key=[...storage.rows.keys()].find(key=>key.startsWith('paid:receipt:')),row=await storage.get(key);row.schema=1;delete row.model;row.resultDigest=await contentDigest({id:row.id,kind:row.kind,operationKey:row.operationKey,reservationNano:row.reservationNano,costNano:row.costNano,result:row.result});await storage.put(key,row);
 const restarted=createDurablePaidGate(storage,{initialExposureNano:0});assert.equal((await restarted.run('review',()=>assert.fail('legacy Flash result regenerated'),{operationKey})).rawReview.verdict,'approved');
 await assert.rejects(()=>restarted.run('review',()=>assert.fail('legacy Flash approval reused for Plus'),{operationKey,model:plusModel}),/INVALID_PAID_MODEL/);
});
for(const [label,model,kind,amount,baseline]of [['Flash',flashModel,'generate',.01,1240000000],['Plus',plusModel,'review',.1,1150000000]])for(const status of ['complete','blocked','running']){
 test(`durable registry rejects a genuine older ledger omitting a retained ${label} ${status} receipt`,async()=>{
  const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:baseline});await gate.snapshot();
  const originalLedger=await storage.get('paid:ledger');let calls=0;
  const call=()=>gate.run(kind,async reserve=>{await reserve(amount);calls++;return {usage:status==='blocked'?null:{costCny:amount}};},{operationKey:'1'.repeat(64),model});
  if(status==='running')storage.fail=(key,value)=>key.startsWith('paid:receipt:')&&value?.status==='complete';
  if(status==='complete')await call();else await assert.rejects(call,status==='blocked'?/GENERATION_BLOCKED/:/TEST_STORAGE_FAILURE/);
  storage.fail=null;const retained=await storage.list({prefix:'paid:receipt:'});assert.equal(retained.size,1);assert.equal([...retained.values()][0].status,status);
  await storage.put('paid:ledger',originalLedger);assert.deepEqual(await storage.get('paid:ledger'),originalLedger,'restore the actual valid snapshot, without recomputing its digest');const before=structuredClone(storage.rows);
  const restarted=createDurablePaidGate(storage,{initialExposureNano:baseline});await assert.rejects(()=>restarted.snapshot(),/INVALID_RECEIPT/);
  await assert.rejects(()=>restarted.run(kind,async reserve=>{await reserve(amount);calls++;return {usage:{costCny:amount}};},{operationKey:'2'.repeat(64),model}),/INVALID_RECEIPT/);
  assert.equal(calls,1,'a stale valid ledger cannot authorize another paid operation');assert.deepEqual(storage.rows,before,'failure preserves the ledger and every original receipt');
 });
}
test('durable registry refuses first initialization when both metadata records are missing but a paid receipt remains',async()=>{
 const storage=new MemoryStorage(),gate=createDurablePaidGate(storage,{initialExposureNano:1240000000});let calls=0;
 await gate.run('generate',async reserve=>{await reserve(.01);calls++;return {usage:{costCny:.01}};},{operationKey:'3'.repeat(64)});
 storage.rows.delete('paid:ledger');storage.rows.delete('paid:initial-exposure');const before=structuredClone(storage.rows),restarted=createDurablePaidGate(storage,{initialExposureNano:1240000000});
 await assert.rejects(()=>restarted.snapshot(),/INVALID_RECEIPT/);await assert.rejects(()=>restarted.run('generate',async reserve=>{await reserve(.01);calls++;return {usage:{costCny:.01}};},{operationKey:'4'.repeat(64)}),/INVALID_RECEIPT/);
 assert.equal(calls,1);assert.deepEqual(storage.rows,before,'orphan receipt evidence is never erased or replaced by an empty ledger');
});

test('lesson health confirms full generation configuration without auth credentials, paid calls or ledger initialization',async()=>{
 const t=await fixture({baseline:'772205600',flags:{LESSON_PLUS_REVIEW_APPROVED:'true',LESSON_PLUS_GENERATION_APPROVED:'true',LESSON_SINGLE_PLUS_REVIEW_ENABLED:'true',LESSON_REVIEW_THINKING_ENABLED:'true'}});
 const response=await t.send({method:'GET',path:'/api/health',token:''});assert.equal(response.status,200);const value=await response.json();
 assert.equal(value.configured,true);assert.equal(value.protocol,'v012-text-20261204');assert.equal(value.generationModel,plusModel);assert.equal(value.requiresAccessCode,true);
 assert.deepEqual(value.publicKey,t.publicKey);assert(!JSON.stringify(value).includes(t.env.LESSON_ACCESS_TOKEN));assert(!JSON.stringify(value).includes('TEST-QWEN-KEY'));
 assert.equal(t.doCalls,0);assert.equal(t.calls.length,0);assert.equal(t.storage.rows.size,0);
 assert.equal((await t.send({method:'GET',path:'/api/health',from:'https://evil.example',token:''})).status,403);
 t.env.LESSON_ADMISSION_APPROVED='false';assert.equal((await t.send({method:'GET',path:'/api/health',token:''})).status,503);
});
