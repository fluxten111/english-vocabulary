import {test} from 'node:test';import assert from 'node:assert/strict';
import {createPreparer,createDictionaryClient,validatePreparedResponse,checkReviewedContent,contentDigest,MAX_WAIT_MS} from './content.mjs';
import {fresh,createBatch,ready} from './core.mjs';
test('an explicit auth denial invalidates only the session sent with that request',async()=>{
 let token='A'.repeat(43),resolve;const denied=[];
 const client=createDictionaryClient({apiBase:'https://service.example/api',automaticQueriesApproved:true,contentRetentionApproved:true,generationRequiresAccessCode:true},{getAccessToken:()=>token,onAccessDenied:value=>denied.push(value),fetcher:()=>new Promise(r=>{resolve=r;})});
 const pending=client({id:'one',surface:'ice',normalized:'ice'},{requestId:'one'});token='B'.repeat(43);resolve(Response.json({code:'ACCESS_DENIED'},{status:403}));
 await assert.rejects(()=>pending,e=>e.code==='ACCESS_REQUIRED');assert.deepEqual(denied,['A'.repeat(43)]);
});
test('recalled reviewed content cannot be readmitted from a remote or local cache; a new verified review is accepted',async()=>{
 const t=await reviewed();const config={apiBase:'https://service.example/api',automaticQueriesApproved:true,contentRetentionApproved:true,recalledReviewIds:[t.content.reviewId]};
 const options={requestId:'request-one'},fetcher=async()=>new Response(JSON.stringify(t.response));
 await assert.rejects(()=>createDictionaryClient(config,{reviews:[t.record],fetcher})(t.word,options),e=>e.code==='RECALLED_CONTENT');
 await assert.rejects(()=>createDictionaryClient(config,{reviews:[t.record],lessons:{apple:t.content},fetcher})(t.word,options),e=>e.code==='RECALLED_CONTENT');
 const updated={...t.content,reviewId:'corrected-review'},record={...t.record,id:updated.reviewId,digest:await contentDigest(updated)};
 const client=createDictionaryClient(config,{reviews:[record],fetcher:async()=>new Response(JSON.stringify({...t.response,content:updated}))});
 assert.equal((await client(t.word,options)).content.reviewId,'corrected-review');
});
test('HTTP is allowed only for explicitly isolated loopback preview, never arbitrary remote endpoints',()=>{
 const config={apiBase:'http://127.0.0.1:8804/api',automaticQueriesApproved:true,contentRetentionApproved:true};
 assert.throws(()=>createDictionaryClient(config).preflight(),/尚未启用/);
 assert.doesNotThrow(()=>createDictionaryClient({...config,localPreview:true}).preflight());
 assert.throws(()=>createDictionaryClient({...config,localPreview:true,apiBase:'http://evil.invalid'}).preflight(),/尚未启用/);
});
test('a protected generation endpoint gets only the current memory access code and never sends an unauthenticated request',async()=>{
 let calls=0,token='';const lookup=createDictionaryClient({apiBase:'https://service.example/api',automaticQueriesApproved:true,contentRetentionApproved:true,generationRequiresAccessCode:true},{getAccessToken:()=>token,fetcher:async(url,options)=>{
  calls++;assert.equal(url,'https://service.example/api/lookup');assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(JSON.parse(options.body).word,'ice');
  return Response.json({schema:1,requestId:'r',wordId:'w',normalizedForm:'ice',provider:'merriam-webster/learners',status:'review_required'});
 }});
 const word={id:'w',surface:'ice',normalized:'ice'};for(const missing of ['', 'short', 'x'.repeat(43)+'\nother']){token=missing;await assert.rejects(()=>lookup(word,{requestId:'r'}),e=>e.code==='ACCESS_REQUIRED');}assert.equal(calls,0);
 token='A'.repeat(43);assert.equal((await lookup(word,{requestId:'r'})).status,'review_required');token='B'.repeat(43);await lookup(word,{requestId:'r'});assert.equal(calls,2);
});
const flush=async()=>{for(let i=0;i<25;i++)await Promise.resolve()};
function clock(){let t=0,n=0;const timers=new Map();return{now:()=>t,set:(fn,ms)=>{const id=++n;timers.set(id,{at:t+ms,fn});return id},clear:id=>timers.delete(id),async advance(ms){const end=t+ms;while(true){const next=[...timers].filter(([,x])=>x.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;t=next[1].at;timers.delete(next[0]);next[1].fn();await flush()}t=end;await flush()},get count(){return timers.size}}}
function setup({n=12,lookup=async()=>({status:'ready'}),commit,requestWaitMs}={}){const d=fresh();createBatch(d,Array.from({length:n},(_,i)=>'word'+String.fromCharCode(97+i)).join(','),'test');const b=d.batches[0],c=clock(),usable=new Set(),states=[],calls=[];let commits=0;const p=createPreparer({getBatch:()=>b,getWords:()=>d.words,usable:w=>usable.has(w.id),lookup:(w,o)=>{calls.push(w.id);return lookup(w,o)},commit:async(batch,w,r,guard)=>{guard();if(commit)return commit(batch,w,r,guard);usable.add(w.id);commits++},publish:(id,s)=>{states.push(s);b.preparation=s},requestWaitMs,now:c.now,setTimer:c.set,clearTimer:c.clear,makeId:()=>crypto.randomUUID()});return{d,b,c,p,states,calls,usable,get commits(){return commits}}}
test('online generation can finish after 60 seconds without restarting the request or extending the batch deadline',async()=>{
 let respond;const t=setup({n:1,requestWaitMs:MAX_WAIT_MS,lookup:()=>new Promise(resolve=>{respond=resolve;})});
 const pending=t.p.run(t.b.id);await flush();await t.c.advance(75000);
 assert.equal(t.calls.length,1);assert.equal(t.p.isRunning(t.b.id),true);
 respond({status:'ready'});const result=await pending;
 assert.equal(result.status,'ready');assert.equal(result.deadlineAt,MAX_WAIT_MS);assert.equal(t.commits,1);
});
test('重复点击同批次不重复请求；前五词先于后续',async()=>{const t=setup();const first=t.p.run(t.b.id),second=t.p.run(t.b.id);assert.equal(first,second);await first;assert.deepEqual(t.calls,t.d.words.map(w=>w.id));assert.equal(t.commits,12);assert.equal(t.states.at(-1).status,'ready');assert.equal(t.c.count,0)});
test('真实硬截止150秒，忽略取消的迟到结果不能保存',async()=>{let resolve;const t=setup({n:12,lookup:()=>new Promise(r=>{resolve=r})});const pending=t.p.run(t.b.id);await flush();await t.c.advance(MAX_WAIT_MS);const end=await pending;assert.equal(end.status,'timeout');assert.equal(end.elapsedMs,150000);assert.equal(t.p.isRunning(t.b.id),false);resolve?.({status:'ready'});await flush();assert.equal(t.commits,0);assert.equal(t.c.count,0)});
test('单次15秒，最多重试一次，之后结束而非永久等待',async()=>{const t=setup({n:1,lookup:()=>new Promise(()=>{})});const p=t.p.run(t.b.id);await flush();await t.c.advance(30000);const result=await p;assert.equal(t.calls.length,2);assert.equal(result.status,'partial');assert.equal(result.items[t.d.words[0].id].code,'REQUEST_TIMEOUT');assert.equal(t.c.count,0)});
test('重试创建新任务，旧任务迟到不覆盖新结果',async()=>{const resolvers=[];const t=setup({n:1,lookup:()=>new Promise(r=>resolvers.push(r))});const old=t.p.run(t.b.id);await flush();const newer=t.p.run(t.b.id,{retry:true});await flush();resolvers[0]({status:'ready'});await flush();assert.equal(t.commits,0);resolvers[1]({status:'ready'});await newer;await old;assert.equal(t.commits,1)});
test('保存失败不计为就绪，停止继续推进',async()=>{const t=setup({n:1,commit:()=>false});const end=await t.p.run(t.b.id);assert.equal(end.code,'SAVE_FAILED');assert.equal(end.ready,0)});
test('无配置立即结束，实际不会调用fetch',async()=>{let requests=0;const lookup=createDictionaryClient({apiBase:''},{fetcher:()=>{requests++;throw Error()}});const t=setup({n:12,lookup});const end=await t.p.run(t.b.id);assert.equal(end.status,'unconfigured');assert.equal(requests,0);assert.equal(t.c.count,0)});
test('未确认用途不发起词典请求',async()=>{let count=0;const lookup=createDictionaryClient({apiBase:'https://example.invalid',automaticQueriesApproved:false},{fetcher:()=>count++});await assert.rejects(()=>lookup({id:'w',surface:'apple'},{requestId:'r'}),e=>e.code==='PERMISSION_REQUIRED');assert.equal(count,0)});
test('词义待核对不冒充就绪',async()=>{const t=setup({n:1,lookup:async()=>({status:'review_required'})});const end=await t.p.run(t.b.id);assert.equal(end.ready,0);assert.equal(end.needsReview,1);assert.equal(end.status,'partial')});
test('刷新不能重置150秒预算；未来时间戳不能延长预算',async()=>{const t=setup({n:1,lookup:()=>new Promise(()=>{})});t.b.preparation={status:'preparing',startedAt:-149000};const pending=t.p.run(t.b.id);await flush();await t.c.advance(1000);assert.equal((await pending).status,'timeout');const u=setup({n:1,lookup:()=>new Promise(()=>{})});u.b.preparation={status:'preparing',startedAt:999999};const p=u.p.run(u.b.id);await flush();await u.c.advance(150000);const final=await p;assert.equal(final.deadlineAt,150000);assert(final.elapsedMs<=150000)});
async function reviewed(){const word={id:'word-id',surface:'apple',normalized:'apple'};const content={checked:true,entryId:'apple',senseId:'apple:1',reviewId:'review-one',reviewVersion:'1',cue:'A round fruit.',audio:{kind:'dictionary',id:'audio-id',url:'https://example.invalid/audio.mp3',source:'TEST ONLY',accent:'US',license:'TEST ONLY'},ipa:'test',ipaAccent:'US',ipaSource:'TEST ONLY',definition:'Definition.',definitionSource:'TEST ONLY',example:'Example.',exampleSource:'TEST ONLY'};const record={id:'review-one',version:'1',reviewedBy:'test reviewer',reviewedAt:'2026-10-28T00:00:00Z',normalizedForm:'apple',provider:'merriam-webster/learners',entryId:'apple',senseId:'apple:1',accent:'US',digest:await contentDigest(content)};const response={schema:1,requestId:'request-one',wordId:word.id,normalizedForm:'apple',provider:record.provider,status:'ready',content};return{word,content,record,response}}
test('必须有真实存在的核对记录；伪造核对编号不能过关',async()=>{const t=await reviewed();await assert.rejects(()=>validatePreparedResponse(t.word,t.response,'request-one',[]));await validatePreparedResponse(t.word,t.response,'request-one',[t.record])});
test('返回的词、请求编号、词义或内容变化均拒绝',async()=>{const t=await reviewed();for(const patch of [{wordId:'wrong'},{requestId:'stale'},{normalizedForm:'pear'},{content:{...t.content,senseId:'pear:1'}},{content:{...t.content,example:'Altered'}}]){await assert.rejects(()=>validatePreparedResponse(t.word,{...t.response,...patch},'request-one',[t.record]))}});

test('审核多轮失败提示保留到页面准备状态',async()=>{
 const t=setup({n:1,lookup:async()=>({status:'review_required',failure:{code:'REVIEW_ROUND_LIMIT',rounds:4,needsAttention:true}})});
 const end=await t.p.run(t.b.id);assert.equal(end.ready,0);assert.equal(end.needsReview,1);assert.equal(Object.values(end.items)[0].code,'REVIEW_ROUND_LIMIT');
});
