import {lessonDetailMarkup} from './lesson-detail.mjs';
import {createGenerationLogin} from './generation-login.mjs';
import {createInputChecker,inspectInput} from './spelling.mjs';
import * as feedback from './sentence-feedback.mjs';
import {createRecorder} from './recording.mjs';
// Controlled integration of actual app source. Capture only the startup audit promise
// so assertions wait for real readiness, rather than an arbitrary number of event-loop turns.
// No real audio or API calls.
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import vm from 'node:vm';
import {parseFragment} from 'parse5';
const markupElements=(html,predicate)=>{const found=[];const walk=node=>{if(node.tagName&&predicate(node))found.push(node);for(const child of node.childNodes||[])walk(child);};walk(parseFragment(html));return found;};
const attribute=(node,name)=>node.attrs.find(attr=>attr.name===name)?.value;
import * as core from './core.mjs';import * as content from './content.mjs';
import {createPlayback} from './media.mjs';
import {reviewedLessons as catalogLessons} from './review-catalog.mjs';
const actualInputCheck=createInputChecker({fetcher:async()=>new Response(fs.readFileSync(new URL('./assets/spelling-en-us.txt',import.meta.url),'utf8'))});
const settle=async()=>{for(let i=0;i<15;i++)await new Promise(setImmediate)};
async function setup({sessionStorageBlocked=false,loginService=null,recalledReviewIds=[],textOnly=false,phase='sound',lessonForm,secondMissing=false,allMissing=false,capturePendingAudit=false,backfillFirst=false,lookup,mediaDevices,mediaRecorder,auditDelayMs=0,feedbackService=null,inputChecker=null,audioPlay=null,hidden=false,autoFlushPlayback=true}={}){
  const db=core.fresh();core.createBatch(db,`${lessonForm||'worda'},wordb`,'TEST ONLY');const reviews=[];
  const contents=[];
  for(const [i,w]of db.words.entries()){
    const c=lessonForm&&i===0?catalogLessons[lessonForm]:{checked:true,entryId:w.normalized,senseId:w.normalized+'#1',reviewId:'review-'+i,reviewVersion:'1',cue:'A controlled test cue.',audio:{kind:'dictionary',id:'test-audio',url:'https://example.invalid/test.mp3',source:'TEST ONLY',accent:'US',license:'TEST ONLY'},ipa:'test',ipaAccent:'US',ipaSource:'TEST ONLY',definition:'Test definition.',definitionSource:'TEST ONLY',example:'Test example.',exampleSource:'TEST ONLY',chinese:'测试含义',chineseSource:'TEST ONLY'};
    contents.push(c);w.content=allMissing||(secondMissing&&i===1)?null:c;
    reviews.push({id:c.reviewId,version:c.reviewVersion,reviewedBy:'test',reviewedAt:'2026-10-28T00:00:00Z',normalizedForm:w.normalized,provider:'merriam-webster/learners',entryId:c.entryId,senseId:c.senseId,accent:'US',digest:await content.contentDigest(c)});
  }
  db.sessions[0].phase=phase;if(phase.endsWith('Retry'))db.sessions[0].queue=db.words.map(w=>w.id);
  const nodes=new Map, audios=[],ownAudios=[],mediaTimers=new Map,scrolls=[],anchors=[],authLocal=new Map(),authSession=new Map();let mediaTimer=0;let rootWrites=0, stored=JSON.stringify(db), preparer;
  const make=key=>{let html='',ownText='';return{key,children:[],listeners:new Map(),dataset:{},value:'',disabled:false,get textContent(){return ownText},set textContent(v){ownText=v;this.children=[]},
    get innerHTML(){return html},set innerHTML(value){html=value;
      // Replaced DOM descendants must not remain findable as live controls.
      const previewIds=['#phraseActions','#confirmAction','#ignoreInvalid','#skip'];
      if(key==='#parsed'||key==='#app')for(const id of previewIds)nodes.delete(id);
      if(key==='#app'){rootWrites++;for(const id of ['#spelling','#sentence','#lesson','#words','#name','#check','#wordfile','#parsed'])nodes.delete(id)}},
    append(...items){this.children.push(...items)},replaceChildren(...items){this.children=[];this.append(...items)},focus(){},scrollIntoView(){anchors.push(key)},addEventListener(type,handler){this.listeners.set(type,handler)},classList:{toggle(){}},setAttribute(){},removeAttribute(){},
    insertAdjacentHTML(pos,text){html+=text;if(text.includes('id="spelling"'))nodes.set('#spelling',make('#spelling'));if(text.includes('id="sentence"'))nodes.set('#sentence',make('#sentence'));},
  }};
  const document={hidden,addEventListener(){},createTextNode(text){return {textContent:text}},querySelector(key){if(key==='#meaningImage'){
    // A query must not invent an image before its markup is inserted.
    const contains=n=>!!n&&(n.innerHTML?.includes('id="meaningImage"')||(n.children||[]).some(contains));
    if(!contains(nodes.get('#lesson')))return null;
  }if(key==='#sentenceFeedback'){const find=n=>n.id==='sentenceFeedback'?n:(n.children||[]).map(find).find(Boolean);return [...nodes.values()].map(find).find(Boolean)||null;}if(['#spelling','#sentence','#resumePrepared'].includes(key))return nodes.get(key)||null;if(!nodes.has(key))nodes.set(key,make(key));return nodes.get(key)},querySelectorAll(){return[]},createElement(){return make('button')}};
  let feedbackHashCalls=0,reportStarted;const feedbackStarted=new Promise(resolve=>reportStarted=resolve);
  const mockFetch=async(url,options)=>{if(url.endsWith('/health'))return new Response(JSON.stringify({configured:true,qualityApproved:true}));const pending=feedbackService(JSON.parse(options.body),options);reportStarted();return new Response(JSON.stringify(await pending));};
  const ctx=vm.createContext({...core,...content,...feedback,sentenceFeedbackConfig:{enabled:!!feedbackService,apiBase:feedbackService?'https://feedback.test':''},createFeedbackClient:options=>feedback.createFeedbackClient({...options,fetcher:mockFetch}),fetch:mockFetch,feedbackRequest:async(...args)=>{if(feedbackService)await new Promise(resolve=>setTimeout(resolve,++feedbackHashCalls===1?20:100));return feedback.feedbackRequest(...args);},AbortController,console,document,structuredClone,
    checkReviewedContent:async(...args)=>{if(auditDelayMs)await new Promise(resolve=>setTimeout(resolve,auditDelayMs));return content.checkReviewedContent(...args)},
    localStorage:{getItem:k=>k==='vocab-v01'?stored:authLocal.get(k)??null,setItem:(k,v)=>k==='vocab-v01'?stored=v:authLocal.set(k,v),removeItem:k=>{assert.notEqual(k,'vocab-v01');authLocal.delete(k);}},
    sessionStorage:{getItem:k=>authSession.get(k)??null,setItem:(k,v)=>authSession.set(k,v),removeItem:k=>authSession.delete(k)},
    createGenerationLogin:(cfg,options)=>createGenerationLogin(cfg,{...options,fetcher:async(url,opts)=>loginService?loginService(url,opts):Response.json({code:'LOGIN_UNAVAILABLE'},{status:503})}),location:{hash:'#home'},
    window:{scrollX:0,scrollY:0,addEventListener(){},scrollTo(x,y){scrolls.push([x,y]);this.scrollX=x;this.scrollY=y;}},URL,Blob,createInputChecker:()=>inputChecker||actualInputCheck,inspectInput,setTimeout,clearTimeout,setInterval:()=>0,
    navigator:{mediaDevices:mediaDevices||{getUserMedia:async()=>{throw Error('denied')}}},
    createRecorder:options=>createRecorder({...options,getStream:()=>ctx.navigator.mediaDevices.getUserMedia({audio:true}),createMediaRecorder:stream=>new ctx.MediaRecorder(stream),makeUrl:()=>'blob:test-only',revokeUrl:()=>{},createAudio:url=>{const a={url,pause(){},play:()=>Promise.resolve()};ownAudios.push(a);return a;}}),
    MediaRecorder:mediaRecorder||class{constructor(stream){this.stream=stream;this.state='inactive'}start(){this.state='recording'}stop(){this.state='inactive'}},
    lessonDetailMarkup,reviewedContent:reviews,reviewedLessons:backfillFirst?{[db.words[0].normalized]:contents[0]}:{},contentConfig:{recalledReviewIds,textOnly,apiBase:'https://test.invalid',automaticQueriesApproved:true,contentRetentionApproved:true},
    createPlayback:options=>createPlayback({...options,setTimer:(fn,delayMs)=>{mediaTimers.set(++mediaTimer,{fn,delayMs});return mediaTimer},clearTimer:id=>mediaTimers.delete(id),createAudio:url=>{const a={url,paused:false,playCalls:0,play(){this.playCalls++;if(audioPlay)return audioPlay(this,audios.indexOf(this));this.paused=false;this.onplaying?.();return Promise.resolve()},pause(){this.paused=true;this.onpause?.()}};audios.push(a);return a}}),
    createDictionaryClient:()=>async(word,args)=>{
      if(lookup)return lookup(word,args,contents,reviews);
      return content.validatePreparedResponse(word,{schema:1,requestId:args.requestId,wordId:word.id,normalizedForm:word.normalized,provider:'merriam-webster/learners',status:'ready',content:contents[db.words.findIndex(w=>w.id===word.id)]},args.requestId,reviews);
    },
    createPreparer:options=>(preparer=content.createPreparer(options))
  });
  if(sessionStorageBlocked)Object.defineProperty(ctx,'sessionStorage',{get(){throw Error('TEST blocked session storage');}});
  const source=fs.readFileSync(new URL('./app.mjs',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/^void auditStoredContent\(\);$/m,'globalThis.__startupAudit = auditStoredContent();');
  // Capture the actual feedback task, including hashing; do not guess event-loop speed.
  vm.runInContext(source+'\nconst __actualFeedback=checkSentence;globalThis.__feedbackTasks=[];checkSentence=(...args)=>{const task=__actualFeedback(...args);__feedbackTasks.push(task);return task;};',ctx);let pendingAuditHtml=null;if(capturePendingAudit){vm.runInContext('active=db.sessions[0].id;render()',ctx);pendingAuditHtml=nodes.get('#lesson').innerHTML;}await ctx.__startupAudit;await settle();
  const advancePlayback=ms=>{for(const [id,timer]of [...mediaTimers]){if(timer.delayMs>ms)timer.delayMs-=ms;else{mediaTimers.delete(id);timer.fn();}}};
  const flushPlayback=()=>{if(autoFlushPlayback)advancePlayback(Infinity);};
  vm.runInContext('active=db.sessions[0].id;render()',ctx);flushPlayback();await settle();
  const button=text=>{const all=[];const walk=n=>{all.push(n);for(const c of n.children||[])walk(c)};walk(nodes.get('#lesson'));return all.find(n=>n.textContent===text)};
  const click=(attr,value,html=nodes.get('#app').innerHTML)=>{const node=markupElements(html,node=>node.tagName==='button'&&attribute(node,attr)===value)[0];assert(node,`missing ${attr} control`);if(node.attrs.some(attr=>attr.name==='disabled'))return;const target={dataset:Object.fromEntries(node.attrs.filter(attr=>attr.name.startsWith('data-')).map(attr=>[attr.name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase()),attr.value]))};target.closest=()=>target;return nodes.get('#app').listeners.get('click')({target});};
  const mountPreparation=batchId=>{const box=make('preparation');box.dataset.preparation=batchId;box.querySelector=()=>null;document.querySelectorAll=selector=>selector==='[data-preparation]'?[box]:[];return box;};
  return{click,mountPreparation,stored:()=>JSON.parse(stored),ctx,nodes,audios,ownAudios,db,contents,pendingAuditHtml,reviews,button,scrolls,anchors,advancePlayback,feedbackStarted,feedbackDone:()=>Promise.all(ctx.__feedbackTasks),element:pred=>{const walk=n=>pred(n)?n:(n.children||[]).map(walk).find(Boolean);return walk(nodes.get('#lesson'));},get preparer(){return preparer},get rootWrites(){return rootWrites},state:()=>JSON.parse(vm.runInContext('JSON.stringify(db)',ctx)),run:code=>{const value=vm.runInContext(code,ctx);flushPlayback();return value}};
}
test('blocked optional session storage does not prevent the original lesson from loading',async()=>{
 const t=await setup({sessionStorageBlocked:true,phase:'teach'});assert.match(t.element(n=>n.className==='lesson-content').innerHTML,/Test definition\./);assert.equal(t.state().sessions[0].phase,'teach');assert.equal(t.state().words.length,2);assert.equal(t.run('generationLogin.getToken()'),'');
});
test('password login and logout use simple input, keep secrets out of the lesson backup and leave all learning records unchanged',async()=>{
 const calls=[],token='A'.repeat(43),t=await setup({loginService:async(url,opts)=>{calls.push({url,opts});return Response.json(url.endsWith('/logout')?{loggedOut:true}:{token,expiresAt:Date.now()+3600000});}}),before=t.state();
 t.ctx.document.querySelector('#generationAccess').value='TEST-ONLY-password';t.ctx.document.querySelector('#rememberGenerationLogin').checked=true;
 await t.ctx.document.querySelector('#generationLoginForm').onsubmit({preventDefault(){}});
 assert.equal(t.run('generationLogin.getToken()'),token);assert.equal(t.nodes.get('#generationAccess').value,'');assert.equal(t.nodes.get('#generationLoginForm').hidden,true);assert.match(t.nodes.get('#generationAccessStatus').textContent,/已登录/);assert.deepEqual(t.state(),before);
 assert(!t.stored().words.some(w=>JSON.stringify(w).includes(token)));assert.equal(calls.length,1);
 await t.nodes.get('#logoutGenerationLogin').onclick();assert.equal(t.run('generationLogin.getToken()'),'');assert.equal(t.nodes.get('#generationLoginForm').hidden,false);assert.deepEqual(t.state(),before);
});
for(const status of [200,503])test('a slow old logout response cannot overwrite the successful status of a newer login: '+status,async()=>{
 let resolveLogout,count=0;const t=await setup({loginService:async url=>url.endsWith('/logout')?new Promise(r=>{resolveLogout=r;}):Response.json({token:(++count===1?'A':'B').repeat(43),expiresAt:Date.now()+3600000})});
 const form=t.ctx.document.querySelector('#generationLoginForm'),field=t.ctx.document.querySelector('#generationAccess');field.value='TEST-ONLY-password';await form.onsubmit({preventDefault(){}});
 const pending=t.nodes.get('#logoutGenerationLogin').onclick();field.value='TEST-ONLY-password';await form.onsubmit({preventDefault(){}});assert.equal(t.run('generationLogin.getToken()'),'B'.repeat(43));
 resolveLogout(Response.json(status===200?{loggedOut:true}:{code:'LOGIN_UNAVAILABLE'},{status}));await pending;assert.match(t.nodes.get('#generationAccessStatus').textContent,/已登录/);assert.equal(t.nodes.get('#generationLoginForm').hidden,true);
});
test('a slow old logout response cannot hide the password error from a newer login attempt',async()=>{
 let resolveLogout,count=0;const t=await setup({loginService:async url=>url.endsWith('/logout')?new Promise(r=>{resolveLogout=r;}):++count===1?Response.json({token:'A'.repeat(43),expiresAt:Date.now()+3600000}):Response.json({code:'LOGIN_FAILED'},{status:401})});
 const form=t.ctx.document.querySelector('#generationLoginForm'),field=t.ctx.document.querySelector('#generationAccess');field.value='TEST-ONLY-password';await form.onsubmit({preventDefault(){}});
 const pending=t.nodes.get('#logoutGenerationLogin').onclick();field.value='TEST-ONLY-wrong';await form.onsubmit({preventDefault(){}});assert.match(t.nodes.get('#generationAccessStatus').textContent,/密码不正确/);
 resolveLogout(Response.json({loggedOut:true}));await pending;assert.match(t.nodes.get('#generationAccessStatus').textContent,/密码不正确/);assert.equal(t.run('generationLogin.getToken()'),'');
});
test('a verified recall blocks learning without automatic payment and explicitly replaces only the recalled material',async()=>{
 const requested=[];const t=await setup({recalledReviewIds:['review-0'],lookup:async(word,args,contents,reviews)=>{
  requested.push(word.normalized);const next={...contents[0],reviewId:'corrected-review',definition:'An independently corrected meaning.'};
  reviews.push({...reviews[0],id:next.reviewId,digest:await content.contentDigest(next)});
  return content.validatePreparedResponse(word,{schema:1,requestId:args.requestId,wordId:word.id,normalizedForm:word.normalized,provider:'merriam-webster/learners',status:'ready',content:next},args.requestId,reviews);
 }});
 const before=t.state();assert.deepEqual(requested,[]);assert.equal(t.run('usable(db.words[0])'),false);assert.equal(t.run('usable(db.words[1])'),true);
 assert.equal(before.words[0].content.reviewId,'review-0');t.run('startPreparation(db.batches[0].id)');await t.preparer.run(before.batches[0].id);await settle();
 const after=t.state();assert.deepEqual(requested,['worda']);assert.equal(after.words[0].content.reviewId,'corrected-review');assert.equal(t.run('usable(db.words[0])'),true);
 assert.deepEqual(after.sessions,before.sessions);assert.deepEqual(after.events,before.events);assert.deepEqual(after.words.map(w=>w.id),before.words.map(w=>w.id));assert.deepEqual(after.words[1],before.words[1]);
});
test('a failed recall refresh keeps old content and history; a tampered recalled record cannot trigger paid replacement',async()=>{
 let calls=0;const t=await setup({recalledReviewIds:['review-0'],lookup:async()=>{calls++;throw Object.assign(Error('invalid response'),{code:'INVALID_RESPONSE'});}});const before=t.state();
 t.run('startPreparation(db.batches[0].id)');await t.preparer.run(before.batches[0].id);await settle();assert.equal(calls,1);
 assert.deepEqual(t.state().words,before.words);assert.deepEqual(t.state().sessions,before.sessions);assert.deepEqual(t.state().events,before.events);
 t.run("db.words[0].content.definition='Unrecognized local edit'");await t.run('auditStoredContent()');t.run('startPreparation(db.batches[0].id,true)');await t.preparer.run(before.batches[0].id);await settle();assert.equal(calls,1);assert.equal(t.state().words[0].content.definition,'Unrecognized local edit');
});
test('startup restores known local content without generating an unknown word from the same saved list',async()=>{
 const requested=[];const t=await setup({allMissing:true,backfillFirst:true,lookup:async(word,args,contents,reviews)=>{
  requested.push(word.normalized);return content.validatePreparedResponse(word,{schema:1,requestId:args.requestId,wordId:word.id,normalizedForm:word.normalized,provider:'merriam-webster/learners',status:'ready',content:contents[word.normalized==='worda'?0:1]},args.requestId,reviews);
 }});
 assert.deepEqual(requested,[]);const before=t.state();assert.equal(before.words[0].content.reviewId,t.contents[0].reviewId);assert.equal(before.words[1].content,null);
 assert.deepEqual(before.events,[]);assert.deepEqual(before.words.map(w=>w.id),t.db.words.map(w=>w.id));
 t.run('startPreparation(db.batches[0].id)');await t.preparer.run(before.batches[0].id);await settle();
 assert.deepEqual(requested,['wordb']);assert.equal(t.state().words[1].content.reviewId,t.contents[1].reviewId);assert.deepEqual(t.state().events,[]);
});
test('teaching autoplay waits one second and same-card rendering does not postpone the original deadline',async()=>{
 const t=await setup({phase:'teach',autoFlushPlayback:false}),first=t.audios[0];
 assert.equal(first.playCalls,0);assert.match(t.nodes.get('#mediaStatus').textContent,/即将播放/);
 t.advancePlayback(500);t.run('render();render()');t.advancePlayback(499);assert.equal(first.playCalls,0);
 t.advancePlayback(1);await settle();assert.equal(first.playCalls,1);assert.equal(t.state().sessions[0].listened,false);
 t.advancePlayback(1000);assert.equal(first.playCalls,1);
});
test('quick teaching-card changes or exit cancel pending audio; manual playback remains immediate and cancels its timer',async()=>{
 const t=await setup({phase:'teach',autoFlushPlayback:false}),first=t.audios[0];
 t.advancePlayback(400);t.button('下一步').onclick();const second=t.audios[1];
 t.advancePlayback(600);assert.equal(first.playCalls,0);assert.equal(second.playCalls,0);
 await t.button('播放词典录音').onclick();const manual=t.audios[2];assert.equal(manual.playCalls,1);
 t.advancePlayback(1000);assert.equal(first.playCalls,0);assert.equal(second.playCalls,0);assert.equal(manual.playCalls,1);
 const exited=await setup({phase:'teach',autoFlushPlayback:false}),pending=exited.audios[0];exited.run("go('home')");exited.advancePlayback(1000);assert.equal(pending.playCalls,0);assert.equal(exited.state().events.length,0);
});
test('teaching card autoplays once, keeps playback through same-card redraws and stops old audio on next word',async()=>{
 const t=await setup({phase:'teach'});assert.equal(t.audios.length,1);assert.equal(t.state().sessions[0].listened,false);
 const first=t.audios[0],late=first.onended;assert.equal(typeof late,'function');
 t.run('render();render()');assert.equal(t.audios.length,1);assert.equal(first.paused,false);assert.equal(first.onended,late);
 t.button('暂停播放').onclick();t.run('render()');assert.equal(t.audios.length,1);assert.equal(first.paused,true);
 await t.button('继续播放').onclick();assert.equal(first.paused,false);
 t.button('下一步').onclick();assert.equal(first.paused,true);assert.equal(t.audios.length,2);assert.equal(t.state().sessions[0].index,1);
 t.advancePlayback(1000);await settle();
 const before=t.state().events.length;late();assert.equal(t.state().events.length,before,'old completion cannot mark the new word heard');
 t.audios[1].onended();assert.equal(t.state().sessions[0].listened,true);
 t.run('render()');assert.equal(t.audios.length,2,'ending or redraw must not autoplay again');
 t.button('下一步').onclick();assert.equal(t.state().sessions[0].phase,'sentence');assert.equal(t.audios.length,2,'other phases retain their playback policy');
});
test('blocked teaching autoplay leaves manual retry available without falsely recording listening or looping',async()=>{
 const t=await setup({phase:'teach',audioPlay:(audio,index)=>index===0?Promise.reject(Error('NotAllowedError')):Promise.resolve()});
 assert.equal(t.audios.length,1);assert.equal(t.state().sessions[0].listened,false);assert.match(t.nodes.get('#mediaStatus').textContent,/播放失败/);
 t.run('render()');assert.equal(t.audios.length,1);assert(t.button('播放词典录音'));
 await t.button('播放词典录音').onclick();t.audios[1].onended();assert.equal(t.state().sessions[0].listened,true);
});
test('waiting and hidden teaching cards do not autoplay; visible entry and deliberate re-entry each play once',async()=>{
 const missing=await setup({phase:'teach',allMissing:true});assert.equal(missing.audios.length,0);
 const t=await setup({phase:'teach',hidden:true});assert.equal(t.audios.length,0);
 t.ctx.document.hidden=false;t.run('render()');await settle();assert.equal(t.audios.length,1);
 t.run("go('home');active=db.sessions[0].id;render()");await settle();assert.equal(t.audios.length,2);
 for(const phase of ['pronounce','spell']){const other=await setup({phase});assert.equal(other.audios.length,0);}
});
test('teach header keeps the working dictionary controls with word identity and preserves hidden answers elsewhere',async()=>{
 const t=await setup({phase:'teach',lessonForm:'apple'});
 const header=t.element(n=>n.className==='teaching-header');assert(header,'word and playback belong in one header');
 assert(header.children.some(n=>n.className==='word-heading'&&n.innerHTML.includes('apple')));
 const meta=header.children.find(n=>n.className==='lesson-meta');assert(meta);
 const audio=meta.children.find(n=>n.className==='audio-controls');assert(audio);
 const play=audio.children.find(n=>n.textContent==='播放词典录音');assert(play);await play.onclick();
 assert(t.audios.length>0);assert.equal(t.state().sessions[0].phase,'teach');
 for(const phase of ['sound','pronounce','spell']){const other=await setup({phase});assert.equal(other.element(n=>n.className==='teaching-header'),undefined);}
});
test('legacy teach image failure hides the image, while an old handler cannot affect a later phase',async()=>{
 const t=await setup({phase:'teach',lessonForm:'apple'}),image=t.ctx.document.querySelector('#meaningImage');
 assert(image);assert.equal(typeof image.onerror,'function');const late=image.onerror;
 image.onerror();assert.equal(image.hidden,true);assert.equal(image.onerror,null);
 image.hidden=false;t.run("perform('next')");late();assert.equal(image.hidden,false,'late image failure belongs to the old phase');
});
test('R5: result gives colored plain-language problems and has no correction choices',async()=>{
 const t=await setup();t.run("active=null;location.hash='#new';draft='pear；youuu、pear     ice、bear/ice';render()");
 await t.nodes.get('#check').onclick();
 const html=t.nodes.get('#parsed').innerHTML;
 assert.match(html,/需要调整/);assert.match(html,/没有查到这个单词/);
 assert.match(html,/input-result--missing/);assert.match(html,/input-result--invalid/);
 assert.match(html,/输入框/);assert.doesNotMatch(html,/id="ignoreInvalid"|id="phraseActions"/);
});
test('Q3a：缺项页显示终态并能主动先学就绪词，保存失败不改变队列',async()=>{
 const t=await setup({secondMissing:true,lookup:async()=>({status:'review_required'})});
 t.audios[0].onended();t.button('下一个').onclick();
 assert.match(t.nodes.get('#lesson').innerHTML,/本词内容待补充/);
 const choose=t.nodes.get('#waitingActions')?.children.find(n=>n.textContent.startsWith('先学本组已就绪词'));
 assert(choose,'缺项时必须有主动先学入口');assert.equal(choose.disabled,false);
 const before=t.state();t.run("localStorage.setItem=()=>{throw Error('full')}");choose.onclick();
 assert.deepEqual(t.state(),before);assert.match(t.nodes.get('#error').textContent,/没有完成/);
});
test('Q3a：主动选择后保留缺项和原词表，旧音频失效；从头再学清除旧队列',async()=>{
 const t=await setup({secondMissing:true,lookup:async()=>({status:'review_required'})});
 const staleEnded=t.audios[0].onended;t.audios[0].onended();t.button('下一个').onclick();
 const original=t.state().batches[0];
 t.nodes.get('#waitingActions').children.find(n=>n.textContent.startsWith('先学本组已就绪词')).onclick();
 const s=t.state().sessions[0];assert(s.studyPlan);assert.equal(s.phase,'pronounce');
 assert.deepEqual(t.state().batches[0],original);const events=t.state().events.length;staleEnded();assert.equal(t.state().events.length,events);
 t.run("active=null;resumeId=db.sessions[0].id;render()");
 t.nodes.get('#resumeActions').children.find(n=>n.textContent==='从头再学').onclick();
 assert.equal(t.state().sessions[0].studyPlan,undefined);assert.equal(t.state().sessions[0].phase,'sound');assert.equal(t.state().sessions[0].restarts,1);
});
test('Q3 input：完整短语保留；仅回输入框主动修改，尚未保存',async()=>{
 const t=await setup();t.run("active=null;location.hash='#new';draft='pear ice,ice cream';render()");
 await t.nodes.get('#check').onclick();
 assert.match(t.nodes.get('#parsed').innerHTML,/请检查分隔/);assert.equal(t.nodes.get('#parsed').innerHTML.includes('id="phraseActions"'),false);
 const before=t.state().batches.length,field=t.nodes.get('#words');field.value='pear\nice\nice cream';field.oninput({target:field});await t.nodes.get('#check').onclick();
 assert.equal(t.state().batches.length,before);assert.match(t.nodes.get('#parsed').innerHTML,/共 3 项/);
});
test('Q1 R5：常见分隔与多空格共用解析，完整短语不盲拆且实际查词',async()=>{
 const t=await setup();t.run("active=null;location.hash='#new';draft='bear。ice、ice  cream，well‑known';render()");
 await t.nodes.get('#check').onclick();const html=t.nodes.get('#parsed').innerHTML;
 assert.match(html,/共 4 项/);assert.match(html,/ice cream/);assert.match(html,/well-known/);
 assert.match(html,/4 项已查到/);assert.doesNotMatch(html,/未作词典查证/);assert.equal(t.state().batches.length,1);
});
test('Q1 R5：格式错误须回输入框修正，不能静默忽略或绕过保存',async()=>{
 const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
 const field=t.nodes.get('#words');field.value='bear/ice，pear';field.oninput({target:field});await t.nodes.get('#check').onclick();
 const save=t.nodes.get('#confirmAction').children[0];assert.equal(save.disabled,true);const before=t.state();save.onclick();assert.deepEqual(t.state(),before);
 assert.doesNotMatch(t.nodes.get('#parsed').innerHTML,/id="ignoreInvalid"/);
 field.value='pear';field.oninput({target:field});await t.nodes.get('#check').onclick();
 t.nodes.get('#confirmAction').children[0].onclick();await settle();
 const d=t.state(),batch=d.batches.at(-1);assert.equal(batch.originalInput,'bear/ice，pear');
 assert.deepEqual(batch.wordIds.map(id=>d.words.find(w=>w.id===id).surface),['pear']);
});
test('Q1 R3：主动拆分后保存失败保留原输入，重试成功持久化实际确认结果',async()=>{
 const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
 const field=t.nodes.get('#words'),raw='pear     ice、ice cream。well‑known';field.value=raw;field.oninput({target:field});await t.nodes.get('#check').onclick();
 t.nodes.get('#words').value=t.nodes.get('#words').value.replace(/pear +ice/,'pear\nice');t.nodes.get('#words').oninput({target:t.nodes.get('#words')});await t.nodes.get('#check').onclick();
 assert.deepEqual(core.parse(t.nodes.get('#words').value).words,['pear','ice','ice cream','well-known']);
 const before=t.state(),save=t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容');
 t.run('globalThis.__originalSave=localStorage.setItem;localStorage.setItem=()=>{throw Error("full")}');save.onclick();
 assert.deepEqual(t.state(),before);assert.match(t.nodes.get('#error').textContent,/没有完成/);
 t.run('localStorage.setItem=globalThis.__originalSave');save.onclick();await settle();
 const d=t.state(),batch=d.batches.at(-1);assert.equal(batch.originalInput,raw);
 assert.deepEqual(batch.wordIds.map(id=>d.words.find(w=>w.id===id).surface),['pear','ice','ice cream','well-known']);
 assert.deepEqual(d.batches[0],before.batches[0]);
});
test('Q1 R3：编辑后旧确认失效，重新检查才能保存新输入',async()=>{
 const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
 const initial=t.nodes.get('#words');initial.value='pear';initial.oninput({target:initial});await t.nodes.get('#check').onclick();
 const old=t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容');
 const field=t.nodes.get('#words');field.value='bear、river';field.oninput({target:field});
 const before=t.state();old.onclick();assert.deepEqual(t.state(),before);
 await t.nodes.get('#check').onclick();t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容').onclick();await settle();
 const d=t.state(),batch=d.batches.at(-1);assert.equal(batch.originalInput,'pear');
 assert.deepEqual(batch.wordIds.map(id=>d.words.find(w=>w.id===id).surface),['bear','river']);
});
test('Q1 R3：文件上传与粘贴共用输入规则，并保存上传原文',async()=>{
 const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
 const raw="well‑known。ice  cream、don't";
 await t.nodes.get('#wordfile').onchange({target:{files:[{size:raw.length,name:'TEST ONLY.txt',text:async()=>raw}]}});
 await t.nodes.get('#check').onclick();assert.match(t.nodes.get('#parsed').innerHTML,/共 3 项/);
 t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容').onclick();await settle();
 const d=t.state(),batch=d.batches.at(-1);assert.equal(batch.originalInput,raw);
 assert.deepEqual(batch.wordIds.map(id=>d.words.find(w=>w.id===id).surface),['well-known','ice cream',"don't"]);
});
test('Q1 R3：拆分后手动纠错与失败重试仍保留最初来源，清空后才视为新输入',async()=>{
 const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
 const field=t.nodes.get('#words'),source='pear     ice、bad/word、well‑known';field.value=source;field.oninput({target:field});await t.nodes.get('#check').onclick();
 t.nodes.get('#words').value=t.nodes.get('#words').value.replace(/pear +ice/,'pear\nice');t.nodes.get('#words').oninput({target:t.nodes.get('#words')});await t.nodes.get('#check').onclick();
 field.value=field.value.replace('bad/word','river');field.oninput({target:field});await t.nodes.get('#check').onclick();
 const save=t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容');
 t.run('globalThis.__originalSave=localStorage.setItem;localStorage.setItem=()=>{throw Error("full")}');save.onclick();
 assert.equal(t.state().batches.length,1);t.run('localStorage.setItem=globalThis.__originalSave');save.onclick();await settle();
 const d=t.state(),batch=d.batches.at(-1);assert.equal(batch.originalInput,source);
 assert.deepEqual(batch.wordIds.map(id=>d.words.find(w=>w.id===id).surface),['pear','ice','river','well-known']);
 t.run("active=null;location.hash='#new';render()");const next=t.nodes.get('#words');
 next.value='bear ice';next.oninput({target:next});await t.nodes.get('#check').onclick();
 next.value='bear\nice';next.oninput({target:next});await t.nodes.get('#check').onclick();
 next.value='';next.oninput({target:next});next.value='book';next.oninput({target:next});await t.nodes.get('#check').onclick();
 t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容').onclick();await settle();
 assert.equal(t.state().batches.at(-1).originalInput,'book');
});
test('Q1 R4：上传原文从读取起冻结，检查前后不经拆分的纠错均保留来源及失败重试',async()=>{
 for(const checkFirst of [false,true]){
  const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
  const source='pear/ice、book';
  await t.nodes.get('#wordfile').onchange({target:{files:[{size:source.length,name:'SOURCE.txt',text:async()=>source}]}});
  if(checkFirst)await t.nodes.get('#check').onclick();
  const field=t.nodes.get('#words');field.value='pear、ice、book';field.oninput({target:field});await t.nodes.get('#check').onclick();
  const save=t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容');
  t.run('globalThis.__originalSave=localStorage.setItem;localStorage.setItem=()=>{throw Error("full")}');save.onclick();
  assert.equal(t.state().batches.length,1);t.run('localStorage.setItem=globalThis.__originalSave');save.onclick();await settle();
  const d=t.state(),batch=d.batches.at(-1);assert.equal(batch.originalInput,source);
  assert.deepEqual(batch.wordIds.map(id=>d.words.find(w=>w.id===id).surface),['pear','ice','book']);
 }
});
test('Q1 R4：普通键入在首次检查前跟随编辑，检查后纠错不覆盖来源',async()=>{
 const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
 const field=t.nodes.get('#words');field.value='pear/';field.oninput({target:field});
 const source='pear/ice、book';field.value=source;field.oninput({target:field});await t.nodes.get('#check').onclick();
 field.value='pear、ice、book';field.oninput({target:field});await t.nodes.get('#check').onclick();
 t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容').onclick();await settle();
 assert.equal(t.state().batches.at(-1).originalInput,source);
});
test('Q1 R4：空表单、纯空白和仅分隔符的检查或空文件不冻结来源',async()=>{
 for(const raw of ['', ' \u3000 ', '、。\t,\n'])for(const fromFile of [false,true]){
  const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
  if(fromFile)await t.nodes.get('#wordfile').onchange({target:{files:[{size:raw.length,name:'EMPTY.txt',text:async()=>raw}]}});
  else{const empty=t.nodes.get('#words');empty.value=raw;empty.oninput({target:empty});}
  await t.nodes.get('#check').onclick();
  const field=t.nodes.get('#words');field.value='apple、pear';field.oninput({target:field});await t.nodes.get('#check').onclick();
  t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容').onclick();await settle();
  assert.equal(t.state().batches.at(-1).originalInput,'apple、pear');
 }
});
test('Q1 R4：有内容但全不合规的来源仍保留，只有清空后才更新来源',async()=>{
 const t=await setup({lookup:async()=>({status:'review_required'})});t.run("active=null;location.hash='#new';render()");
 const field=t.nodes.get('#words');field.value='apple/pear';field.oninput({target:field});await t.nodes.get('#check').onclick();
 field.value='apple、pear';field.oninput({target:field});await t.nodes.get('#check').onclick();
 t.nodes.get('#confirmAction').children.find(n=>n.textContent==='保存并生成学习内容').onclick();await settle();
 assert.equal(t.state().batches.at(-1).originalInput,'apple/pear');
});
test('Q3a：全组待补显示明确终态，不允许用先学入口伪造进度',async()=>{
 const t=await setup({allMissing:true,lookup:async()=>({status:'review_required'})});
 assert.match(t.nodes.get('#lesson').innerHTML,/本词内容待补充/);
 const choose=t.nodes.get('#waitingActions').children.find(n=>n.textContent.startsWith('先学本组已就绪词'));
 assert.equal(choose.disabled,true);assert.equal(choose.hidden,true);const before=t.state();choose.onclick();assert.deepEqual(t.state(),before);
 assert.equal(t.state().batches[0].completedAt,null);
});
test('configured address with disabled online permissions explains that no online task is running',async()=>{
 const t=await setup({allMissing:true,lookup:async()=>({status:'review_required'})});
 const html=t.run("contentConfig.automaticQueriesApproved=false;contentConfig.contentRetentionApproved=false;const __prepBox={dataset:{preparation:db.batches[0].id},querySelector:()=>null,insertAdjacentHTML(){},innerHTML:''};document.querySelectorAll=()=>[__prepBox];paintPreparation();__prepBox.innerHTML");
 assert.match(html,/在线内容准备尚未启用/);assert.match(html,/没有任务在后台运行/);
});
test('Q3a：启动核对尚未完成时，等待页不泄露声音、发音和默写的拼写',async()=>{
 for(const phase of ['sound','pronounce','spell','spellRetry']){
  const t=await setup({phase,lessonForm:'apple',auditDelayMs:20,capturePendingAudit:true});
  assert(t.pendingAuditHtml);assert.doesNotMatch(t.pendingAuditHtml,/\bapple\b/i);
  assert.match(t.pendingAuditHtml,/原词表第 1 项/);
 }
});
test('Q6：原音结束只解锁当前自评，保留录音节点与滚动，不整页重绘',async()=>{
 const t=await setup({phase:'pronounce'});t.button('我已自己说出，接着听原音').onclick();
 const panel=t.element(n=>n.className==='recording-panel'),writes=t.rootWrites;t.ctx.window.scrollY=143;
 await t.button('播放词典录音').onclick();t.audios.at(-1).onended();
 assert.equal(t.rootWrites,writes);assert.equal(t.element(n=>n.className==='recording-panel'),panel);
 assert.equal(t.ctx.window.scrollY,143);assert.equal(t.state().sessions[0].listened,true);assert.equal(t.button('✓ 我读对了').disabled,false);
 assert.equal(t.state().events.filter(e=>e.type==='listened').length,1);
});
test('Q6：原音完成保存失败不解锁自评；保存后沿用原自评和重练规则',async()=>{
 const t=await setup({phase:'pronounce'});t.button('我已自己说出，接着听原音').onclick();
 t.run("localStorage.setItem=()=>{throw Error('full')}");await t.button('播放词典录音').onclick();t.audios.at(-1).onended();
 assert.equal(t.state().sessions[0].listened,false);assert(!t.button('✓ 我读对了')||t.button('✓ 我读对了').disabled);
 assert.match(t.nodes.get('#error').textContent,/没有完成/);
});
test('Q6：同词提交保留滚动，下一词使用卡片锚点而非页面顶部',async()=>{
 const t=await setup({phase:'spell'});t.ctx.window.scrollY=143;t.nodes.get('#spelling').value='aple';t.button('提交并揭晓').onclick();
 assert.equal(t.ctx.window.scrollY,143);const calls=t.scrolls.length,anchors=t.anchors.length;
 t.button('下一步').onclick();assert.equal(t.state().sessions[0].index,1);
 assert.equal(t.anchors.length,anchors+1);assert.equal(t.anchors.at(-1),'.study-card');
 assert.equal(t.scrolls.slice(calls).some(([,y])=>y===0),false);
});
test('后台内容更新不重建练习区，不清空未提交默写',async()=>{const t=await setup({phase:'spell',secondMissing:true});const field=t.nodes.get('#spelling');field.value='unsaved spelling';const before=t.rootWrites;await t.preparer.run(t.db.batches[0].id);assert.equal(t.rootWrites,before);assert.equal(t.nodes.get('#spelling').value,'unsaved spelling');assert.equal(t.state().events.length,0);assert.equal(t.state().words[1].content.senseId,'wordb#1')});
test('页面集成：连续重播、退出、切换词后旧音频不写记录',async()=>{const t=await setup();const first=t.audios[0],ended=first.onended;const replay=t.button('播放词典录音');await replay.onclick();assert(first.paused);t.run("go('home');db.sessions[0].index=1;active=db.sessions[0].id;render()");ended();assert.equal(t.state().events.length,0);t.audios.at(-1).onended();assert.equal(t.state().events[0].wordId,t.db.words[1].id)});
test('麦克风权限迟到后已离开页面：释放设备，不记录先说',async()=>{let resolve;let stopped=0;const t=await setup({phase:'pronounce',auditDelayMs:40,mediaDevices:{getUserMedia:()=>new Promise(r=>resolve=r)}});const record=t.button('录音辅助（可选）');const pending=record.onclick();t.run("go('home')");resolve({getTracks:()=>[{stop:()=>stopped++}]});await pending;assert.equal(stopped,1);assert.equal(t.state().events.length,0)});
test('拒绝麦克风不阻塞自行说出与自评入口',async()=>{const t=await setup({phase:'pronounce'});const record=t.button('录音辅助（可选）');await record.onclick();assert.match(t.element(n=>n.id==='recordStatus').textContent,/麦克风不可用/);const said=t.button('我已自己说出，接着听原音');said.onclick();assert.equal(t.state().sessions[0].said,true)});
test('空句不能被保存按钮隐式当成跳过；主动跳过才记录独立造句与未批改状态',async()=>{
 const t=await setup({phase:'sentence'});
 const save=t.button('保存句子');
 t.nodes.get('#sentence').value='   ';save.onclick();
 assert.equal(t.state().events.length,0);assert.equal(t.state().sessions[0].revealed,false);
 assert.match(t.nodes.get('#error').textContent,/明确点击/);
 const skip=t.button('跳过造句');skip.onclick();
 const event=t.state().events.at(-1);assert.equal(event.skipped,true);assert.equal(event.exerciseType,'independent');assert.equal(event.feedback,'not_evaluated');
});

test('讲解页中文默认可见，无显隐按钮，也不伪记主动查看中文事件',async()=>{
 const t=await setup({phase:'teach'});const translation=t.element(n=>n.id==='lessonTranslation');
 assert.equal(translation.hidden,false);assert.equal(translation.textContent,'测试含义');
 assert.equal(t.button('显示中文'),undefined);assert.equal(t.button('隐藏中文'),undefined);
 assert.equal(t.state().events.some(e=>e.type==='chinese'),false);
 assert.equal(t.state().sessions[0].phase,'teach');assert.equal(t.state().sessions[0].index,0);
});
test('讲解中文可见但保存失败仍不推进或写成功历史',async()=>{
 const t=await setup({phase:'teach'});t.run("localStorage.setItem=()=>{throw Error('full')}");
 t.button('下一步').onclick();assert.equal(t.element(n=>n.id==='lessonTranslation').hidden,false);
 assert.equal(t.state().sessions[0].index,0);
 assert.equal(t.state().events.length,0);assert.match(t.nodes.get('#error').textContent,/没有完成/);
});
test('造句保存后移除空输入区，原句事件与继续路径保留',async()=>{
 const t=await setup({phase:'sentence'});t.nodes.get('#sentence').value='My saved sentence.';
 t.button('保存句子').onclick();assert.equal(t.nodes.has('#sentence'),false);
 assert.equal(t.state().events.at(-1).value,'My saved sentence.');assert(t.button('下一步'));
});

test('词典音频结束不会清空尚未提交的默写输入',async()=>{
 const t=await setup({phase:'spell'});t.nodes.get('#spelling').value='unsaved answer';const writes=t.rootWrites;
 await t.button('播放词典录音').onclick();t.audios.at(-1).onended();
 assert.equal(t.nodes.get('#spelling').value,'unsaved answer');assert.equal(t.rootWrites,writes);
 assert.equal(t.state().sessions[0].revealed,false);
});
test('声音提示显隐不重绘，提示事实保存而词典内容不变',async()=>{
 const t=await setup();const before=JSON.stringify(t.state().words[0].content),writes=t.rootWrites;
 t.button('显示中文含义').onclick();assert.equal(t.element(n=>n.id==='soundHint-chinese').hidden,false);
 t.button('隐藏中文含义').onclick();assert.equal(t.element(n=>n.id==='soundHint-chinese').hidden,true);
 assert.equal(t.rootWrites,writes);assert.equal(t.state().events.at(-1).type,'hint');
 assert.equal(JSON.stringify(t.state().words[0].content),before);
});

test('录音结束后回放在同一尝试重绘中保留，自己的回放不冒充标准原声',async()=>{
 let stopped=0;
 const t=await setup({phase:'pronounce',mediaDevices:{getUserMedia:()=>Promise.resolve({getTracks:()=>[{stop:()=>stopped++}]})},mediaRecorder:class{
  constructor(){this.state='inactive';this.mimeType='audio/test'}start(){this.state='recording'}
  stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['TEST RECORDING'])});this.onstop?.()}
 }});
 await t.button('录音辅助（可选）').onclick();t.button('停止录音，接着听原音').onclick();
 assert.equal(stopped,1);assert.equal(t.state().sessions[0].said,true);assert.equal(t.state().sessions[0].listened,false);
 assert.equal(t.button('听我的录音').hidden,false);await t.button('听我的录音').onclick();
 assert.equal(t.ownAudios.length,1);t.ownAudios[0].onended();assert.equal(t.state().sessions[0].listened,false);
 await t.button('播放词典录音').onclick();t.audios.at(-1).onended();assert.equal(t.state().sessions[0].listened,true);
 assert(t.button('✓ 我读对了'));assert(t.button('不确定，稍后再练'));
 t.button('重新录音').onclick();assert.equal(t.state().sessions[0].attempt,1);assert.equal(t.state().sessions[0].said,false);
});
test('发音重练自评后有真实再练与继续入口，不覆盖前次自评',async()=>{
 const t=await setup({phase:'pronounceRetry'});
 t.button('我已自己说出，接着听原音').onclick();await t.button('播放词典录音').onclick();t.audios.at(-1).onended();
 t.button('× 我读错了').onclick();assert.equal(t.state().sessions[0].phase,'pronounceRetry');
 assert.equal(t.state().sessions[0].answer,'wrong');assert(t.button('继续下一词'));
 t.button('这个词再练一次').onclick();assert.equal(t.state().sessions[0].index,0);assert.equal(t.state().sessions[0].said,false);
 assert.equal(t.state().events.filter(e=>e.type==='assess').length,1);
});

const feedbackAnswer=req=>({schema:1,status:'completed',method:'automated_reference',provider:'deepseek',model:'deepseek-flash',requestId:req.requestId,attemptEventId:req.attemptEventId,wordId:req.wordId,senseId:req.senseId,textHash:req.textHash,result:{assessment:'suggestions',targetUsage:'matches_sense',suggestedSentence:'I have worda.',explanationZh:'主语I应使用have。',issues:[{kind:'grammar',original:'has',suggested:'have',explanationZh:'主谓一致。'}]}});
test('可选真实接口路径先保存原句，再独立保存反馈并保留继续入口',{timeout:5000},async()=>{
 const t=await setup({phase:'sentence',feedbackService:async req=>feedbackAnswer(req)});
 t.nodes.get('#sentence').value='I has worda.';t.button('保存并检查（DeepSeek）').onclick();await t.feedbackDone();
 const events=t.state().events;assert.equal(events.find(e=>e.type==='sentence').value,'I has worda.');assert.equal(events.at(-1).status,'completed');assert(t.button('下一步'));assert(t.element(n=>n.textContent==='修改建议'));
});
test('快速重复点击只发起一次检查，不重复调用服务',{timeout:5000},async()=>{
 let calls=0,resolve;const t=await setup({phase:'sentence',feedbackService:req=>{calls++;return calls===1?new Promise(r=>resolve=()=>r(feedbackAnswer(req))):Promise.resolve(feedbackAnswer(req));}});
 t.nodes.get('#sentence').value='I has worda.';t.button('保存句子').onclick();const check=t.button('检查这句（DeepSeek）');check.onclick();check.onclick();await t.feedbackStarted;assert.equal(calls,1);resolve();await t.feedbackDone();assert.equal(calls,1);assert.equal(t.state().events.filter(e=>e.status==='completed').length,1);
});
test('退出后迟到反馈不写入其他阶段，原句仍保留',{timeout:5000},async()=>{
 let resolve;const t=await setup({phase:'sentence',feedbackService:req=>new Promise(r=>resolve=()=>r(feedbackAnswer(req)))});
 t.nodes.get('#sentence').value='I has worda.';t.button('保存并检查（DeepSeek）').onclick();await t.feedbackStarted;t.run("go('home')");resolve();await t.feedbackDone();
 assert.equal(t.state().events.filter(e=>e.status==='completed').length,0);assert.equal(t.state().events.find(e=>e.type==='sentence').value,'I has worda.');
});
test('反馈保存失败可仅重试保存，无需第二次外部调用',{timeout:5000},async()=>{
 let calls=0,resolve;const t=await setup({phase:'sentence',feedbackService:req=>{calls++;return new Promise(r=>resolve=()=>r(feedbackAnswer(req)));}});
 t.nodes.get('#sentence').value='I has worda.';t.button('保存并检查（DeepSeek）').onclick();await t.feedbackStarted;t.run("const restoreStore=localStorage.setItem;localStorage.setItem=()=>{throw Error('full')}");resolve();await t.feedbackDone();
 assert(t.button('重试保存反馈'));assert.equal(t.state().events.filter(e=>e.status==='completed').length,0);t.run('localStorage.setItem=restoreStore');t.button('重试保存反馈').onclick();assert.equal(calls,1);assert.equal(t.state().events.at(-1).status,'completed');
});
test('超过检查长度仍保存原句并保留修改和继续入口，不调用模型',{timeout:5000},async()=>{
 let calls=0;const t=await setup({phase:'sentence',feedbackService:async req=>{calls++;return feedbackAnswer(req)}});
 t.nodes.get('#sentence').value='a'.repeat(501);t.button('保存并检查（DeepSeek）').onclick();await t.feedbackDone();
 assert.equal(calls,0);assert.equal(t.state().events.find(e=>e.type==='sentence').value.length,501);assert(t.button('修改我的句子'));assert(t.button('下一步'));assert(t.element(n=>n.textContent.includes('超过500')));
});
test('服务暂不可用仍能查看已保存反馈，不展示外部检查按钮',{timeout:5000},async()=>{
 const t=await setup({phase:'sentence',feedbackService:async req=>feedbackAnswer(req)});
 t.nodes.get('#sentence').value='I has worda.';t.button('保存并检查（DeepSeek）').onclick();await t.feedbackDone();t.run('feedbackReady=false;render()');
 assert(t.element(n=>n.textContent==='修改建议'));assert.equal(t.button('再次检查这句'),undefined);assert(t.button('下一步'));
});

test('已保存的核对旧内容在空闲时升级，位置、原句和历史不变',async()=>{
 const t=await setup({phase:'spell'});const old=t.state(),c=old.words[0].content;
 const next={...c,reviewId:'new-reviewed-worda',reviewVersion:'2',definition:'A simple meaning.'};
 t.reviews.push({...t.reviews[0],id:next.reviewId,version:'2',digest:await content.contentDigest(next),supersedes:[{id:c.reviewId,version:c.reviewVersion}]});
 t.ctx.reviewedLessons.worda=next;t.run('active=null');await t.run('auditStoredContent()');
 const after=t.state();assert.equal(after.words[0].content.reviewVersion,'2');assert.deepEqual(after.sessions,old.sessions);assert.deepEqual(after.events,old.events);assert.equal(after.words[0].id,old.words[0].id);
});
test('当前卡片升级推迟到离开，绝不重画未提交默写',async()=>{
 const t=await setup({phase:'spell'});const c=t.state().words[0].content,next={...c,reviewId:'new-reviewed-worda',reviewVersion:'2',definition:'A simple meaning.'};
 t.reviews.push({...t.reviews[0],id:next.reviewId,version:'2',digest:await content.contentDigest(next),supersedes:[{id:c.reviewId,version:c.reviewVersion}]});t.ctx.reviewedLessons.worda=next;
 t.nodes.get('#spelling').value='unsaved input';const writes=t.rootWrites;await t.run('auditStoredContent()');
 assert.equal(t.state().words[0].content.reviewVersion,'1');assert.equal(t.rootWrites,writes);assert.equal(t.nodes.get('#spelling').value,'unsaved input');
 t.run("go('home')");assert.equal(t.state().words[0].content.reviewVersion,'2');
});
test('摘要不匹配的既有内容不会被启动准备静默覆盖',async()=>{
 const t=await setup();t.run("db.words[0].content.definition='Unrecognized local edit'");await t.run('auditStoredContent()');assert.equal(t.state().words[0].content.definition,'Unrecognized local edit');
});
test('混合批次准备空内容时也不覆盖另一词的未知本地修改',async()=>{
 const t=await setup({secondMissing:true});t.ctx.reviewedLessons.wordb=t.contents[1];t.run("db.words[0].content.definition='Unrecognized edit';db.words[1].content=null;checkedContent.clear()");await t.run('auditStoredContent()');assert.equal(t.state().words[0].content.definition,'Unrecognized edit');assert.equal(t.state().words[1].content.senseId,'wordb#1');
});

// Actual rendered output only. Browser geometry and screen-reader speech need real UI checks.
const lessonMarkup=t=>t.element(n=>n.className==='lesson-content').innerHTML;
const translations=[['apple','苹果（水果）'],['book','书；书本（装订的纸页）'],['chair','椅子（供一人坐、有靠背）'],['river','河；河流（自然流动的水道）'],['garden','花园；菜园（种植植物的地块）'],['window','窗；窗户（墙上的采光、通风开口）'],['pencil','铅笔（可书写、绘画的工具）'],['basket','篮子；筐（编织的容器）'],['blanket','毯子（保暖的布质覆盖物）'],['ticket','票；入场券；车票（入场或乘车凭证）'],['planet','行星（围绕恒星运行的天体）'],['orange','橙子（柑橘类水果）'],['pear','梨（上窄下宽的水果）']];
test('Q2：十三词声音中文正文仅含词义，来源另可查且原数据不变',async()=>{
 for(const [form,want]of translations){const t=await setup({lessonForm:form});const before=JSON.stringify(t.state().words[0].content);
  const hint=t.element(n=>n.id==='soundHint-chinese');assert.equal(hint.hidden,true);t.button('显示中文含义').onclick();assert.equal(hint.textContent,want);
  t.button('显示英文拼写').onclick();assert.equal(t.element(n=>n.id==='soundHint-spelling').textContent,form);
  assert.equal(t.element(n=>n.className==='chinese-source-note')?.textContent,t.state().words[0].content.chineseSource);
  assert.equal(JSON.stringify(t.state().words[0].content),before);t.button('隐藏中文含义').onclick();assert.equal(hint.hidden,true);
 }
});
test('Q2：十三词教学中文仅含词义，折叠来源保留中文出处',async()=>{
 for(const [form,want]of translations){const t=await setup({phase:'teach',lessonForm:form});assert.equal(t.element(n=>n.id==='lessonTranslation').textContent,want);assert.equal(t.element(n=>n.id==='lessonTranslation').hidden,false);
  const source=lessonMarkup(t).match(/<details class="lesson-sources">([\s\S]*?)<\/details>/)?.[1];assert(source);assert(source.includes('中文：'+t.state().words[0].content.chineseSource));
  assert.equal(t.button('显示中文'),undefined);
 }
});
test('Q5：提交后结果含播报语义与正确/差异文案，重练身份准确，保存失败不揭晓',async()=>{
 for(const [phase,answer,want]of [['spell','worda','首轮默写正确'],['spell','word','首轮默写有差异'],['spellRetry','worda','本次重练正确'],['spellRetry','word','本次重练有差异']]){
  const t=await setup({phase});assert.doesNotMatch(lessonMarkup(t),/class="spelling-result/);
  t.nodes.get('#spelling').value=answer;t.button('提交并揭晓').onclick();const result=lessonMarkup(t).match(/<section class="spelling-result [^"]+"[^>]*>[\s\S]*?<\/section>/)?.[0];assert(result);
  assert.match(result,/<section class="spelling-result [^"]+" role="status" aria-live="polite" aria-atomic="true">/);assert(result.includes(want));assert(result.includes('worda'));
  assert.equal(t.state().events.length,1);assert.equal(t.state().events[0].correct,answer==='worda');assert(t.button('下一步'));
 }
 const t=await setup({phase:'spell'});t.nodes.get('#spelling').value='worda';t.run("localStorage.setItem=()=>{throw Error('full')}");t.button('提交并揭晓').onclick();assert.equal(t.state().sessions[0].revealed,false);assert.equal(t.state().events.length,0);
});
test('Q5第二轮：首轮与重练只对照两份答案，不逐字列出修改指令，保留真实判分',async()=>{
 for(const phase of ['spell','spellRetry'])for(const answer of ['aple','appppppp','axple',' Apple ']){
  const t=await setup({phase,lessonForm:'apple'});t.nodes.get('#spelling').value=answer;t.button('提交并揭晓').onclick();
  const result=lessonMarkup(t).match(/<section class="spelling-result [^"]+"[^>]*>[\s\S]*?<\/section>/)?.[0];assert(result);
  assert(result.includes(`<span lang="en">${answer}</span>`));assert(result.includes('<p class="answer" lang="en">apple</p>'));
  assert.doesNotMatch(result,/<ul\b|漏写|多写|改为|处差异/);
  assert(result.includes(answer===' Apple '?'正确':'有差异'));
  assert.equal(t.state().events.at(-1).correct,answer===' Apple ');assert(t.button('下一步'));
 }
});
test('Q5：答案中的HTML只作为文本，长输入仍能对照正确答案',async()=>{
 const t=await setup({phase:'spell'});t.nodes.get('#spelling').value='<img src=x onerror=alert(1)>';t.button('提交并揭晓').onclick();const result=lessonMarkup(t);assert.doesNotMatch(result,/<(?:img|script)\b/i);assert(result.includes('&lt;img src=x onerror=alert(1)&gt;'));
 const long=await setup({phase:'spell'});long.nodes.get('#spelling').value='x'.repeat(20000);long.button('提交并揭晓').onclick();
 assert.equal(long.state().events.at(-1).correct,false);assert(lessonMarkup(long).includes('<p class="answer" lang="en">worda</p>'));assert.doesNotMatch(lessonMarkup(long),/<ul\b|漏写|多写|改为/);
});
test('R5: editing invalidates a pending check and never changes the entered words',async()=>{
 let release;const t=await setup({inputChecker:raw=>new Promise(resolve=>{release=()=>resolve(inspectInput(raw,new Set(['pear'])));})});
 t.run("active=null;location.hash='#new';render()");const field=t.nodes.get('#words');
 field.value='pear';field.oninput({target:field});const pending=t.nodes.get('#check').onclick();
 field.value='youuu';field.oninput({target:field});release();await pending;
 assert.equal(field.value,'youuu');assert.match(t.nodes.get('#parsed').innerHTML,/输入已修改/);
 assert.equal(t.run('preview'),null);assert.equal(t.state().batches.length,1);
});
test('R5: typing alone does not query, and checking does not mark words as ready or save anything',async()=>{
 let calls=0;const t=await setup({inputChecker:async raw=>{calls++;return inspectInput(raw,new Set(['pear']));}});
 t.run("active=null;location.hash='#new';render()");const before=t.state(),field=t.nodes.get('#words');
 field.value='pear；youuu';field.oninput({target:field});assert.equal(calls,0);
 await t.nodes.get('#check').onclick();assert.equal(calls,1);assert.deepEqual(t.state(),before);
 assert.match(t.nodes.get('#parsed').innerHTML,/1 项需要调整/);assert.equal(field.value,'pear；youuu');
});
test('R5: pending check cannot paint the page after leaving the input form',async()=>{
 let release;const t=await setup({inputChecker:raw=>new Promise(resolve=>{release=()=>resolve(inspectInput(raw,new Set(['pear'])));})});
 t.run("active=null;location.hash='#new';draft='pear';render()");const pending=t.nodes.get('#check').onclick();
 t.run("location.hash='#home';render()");const html=t.nodes.get('#app').innerHTML;release();await pending;
 assert.equal(t.nodes.get('#app').innerHTML,html);assert.equal(t.run('preview'),null);
});
test('R5: leaving and returning before an old result arrives does not revive that result',async()=>{
 let release;const t=await setup({inputChecker:raw=>new Promise(resolve=>{release=()=>resolve(inspectInput(raw,new Set(['pear'])));})});
 t.run("active=null;location.hash='#new';draft='pear';render()");const pending=t.nodes.get('#check').onclick();
 t.run("location.hash='#home';render();location.hash='#new';render()");release();await pending;
 assert.equal(t.run('preview'),null);assert.equal(t.ctx.document.querySelector('#parsed').innerHTML,'');
});
test('R5: file-read failure during a check restores retry and preserves the original draft',async()=>{
 let release;const t=await setup({inputChecker:raw=>new Promise(resolve=>{release=()=>resolve(inspectInput(raw,new Set(['pear'])));})});
 t.run("active=null;location.hash='#new';draft='pear';render()");const before=t.state();
 const pending=t.nodes.get('#check').onclick();assert.equal(t.nodes.get('#check').disabled,true);
 await t.nodes.get('#wordfile').onchange({target:{files:[{size:1,name:'BROKEN.txt',text:async()=>{throw Error('read failed');}}]}});
 release();await pending;
 assert.equal(t.nodes.get('#check').disabled,false);assert.equal(t.nodes.get('#check').textContent,'检查词表 →');
 assert.match(t.nodes.get('#parsed').innerHTML,/重新.*检查词表/);
 assert.equal(t.run('draft'),'pear');assert.equal(t.run('inputOriginal'),'pear');assert.deepEqual(t.state(),before);
});
test('R5: late file-read failure cannot overwrite a newer successful check',async()=>{
 let rejectFile;const t=await setup();t.run("active=null;location.hash='#new';render()");
 const pending=t.nodes.get('#wordfile').onchange({target:{files:[{size:1,name:'OLD.txt',text:()=>new Promise((_,reject)=>{rejectFile=reject;})}]}});
 const field=t.nodes.get('#words');field.value='pear';field.oninput({target:field});await t.nodes.get('#check').onclick();
 const result=t.nodes.get('#parsed').innerHTML,before=t.nodes.get('#error').textContent;
 rejectFile(Error('old read error'));await pending;
 assert.equal(t.nodes.get('#error').textContent,before);assert.equal(t.nodes.get('#parsed').innerHTML,result);
 assert.equal(t.run('draft'),'pear');assert.equal(t.nodes.get('#check').disabled,false);
});

test('on-demand: opening a mixed legacy list, continuing and restarting never generates missing content',async()=>{
 const requested=[];const t=await setup({allMissing:true,backfillFirst:true,lookup:async word=>{requested.push(word.normalized);return {status:'review_required'};}});
 t.run('active=null;render()');const before=t.state(),sessionId=before.sessions[0].id;
 assert.equal(before.batches[0].preparation,undefined);assert.equal(before.words[1].content,null);
 t.click('data-resume',sessionId);await settle();
 assert.match(t.nodes.get('#app').innerHTML,/从上次的位置继续/);assert.deepEqual(requested,[]);assert.deepEqual(t.state(),before);
 t.nodes.get('#resumeActions').children.find(button=>button.textContent==='继续学习 →').onclick();await settle();
 assert.equal(t.run('active'),sessionId);assert.deepEqual(requested,[]);assert.deepEqual(t.state(),before);
 t.run("go('home')");t.click('data-resume',sessionId);t.nodes.get('#resumeActions').children.find(button=>button.textContent==='从头再学').onclick();await settle();
 const after=t.state();assert.deepEqual(requested,[]);assert.equal(after.sessions[0].id,sessionId);assert.equal(after.sessions[0].restarts,1);
 assert.deepEqual(after.words,before.words);assert.deepEqual(after.batches,before.batches);assert.deepEqual(after.events,before.events);
});
test('on-demand: a new full replay and another replay retain first history without generating',async()=>{
 const requested=[];const t=await setup({allMissing:true,backfillFirst:true,lookup:async word=>{requested.push(word.normalized);return {status:'review_required'};}});
 t.run("update(d=>{d.batches[0].completedAt='2026-12-01T00:00:00Z';d.sessions[0].status='completed';d.sessions[0].completedAt='2026-12-01T00:00:00Z';});active=null;render()");
 const before=t.state(),batchId=before.batches[0].id;
 t.click('data-replay',batchId);await settle();assert.deepEqual(requested,[]);assert.equal(t.state().sessions.length,2);assert.equal(t.state().sessions[1].replay,true);
 t.run("go('home')");t.click('data-resume',t.state().sessions[1].id);t.nodes.get('#resumeActions').children.find(button=>button.textContent==='继续学习 →').onclick();await settle();
 t.run("go('home')");t.click('data-replay-new',batchId);await settle();
 const after=t.state();assert.deepEqual(requested,[]);assert.equal(after.sessions.length,3);assert.deepEqual(after.sessions[0],before.sessions[0]);
 assert.deepEqual(after.batches,before.batches);assert.deepEqual(after.words,before.words);assert.deepEqual(after.events,before.events);
});
test('on-demand: checking stays local, then an explicit save-and-generate action reuses ready content',async()=>{
 const requested=[];const t=await setup({lessonForm:'apple',lookup:async word=>{requested.push(word.normalized);return {status:'review_required'};}});
 t.run("active=null;location.hash='#new';draft='apple,raccoon';render()");const before=t.state();
 await t.nodes.get('#check').onclick();assert.deepEqual(requested,[]);assert.deepEqual(t.state(),before);
 const save=t.nodes.get('#confirmAction').children[0];assert.match(save.textContent,/保存并生成学习内容/);
 const visible=t.nodes.get('#parsed').innerHTML.replace(/<details\b[^>]*>[\s\S]*?<\/details>/g,'');
 assert.match(visible,/点击.{0,10}保存并生成学习内容/);assert.match(visible,/已就绪.{0,10}复用/);assert.match(visible,/费用/);
 save.onclick();await settle();
 const after=t.state(),batch=after.batches.at(-1);assert.equal(after.batches.length,before.batches.length+1);assert.equal(batch.originalInput,'apple,raccoon');
 assert.deepEqual(requested,['raccoon']);assert.equal(batch.wordIds[0],before.words[0].id);assert.deepEqual(after.words[0],before.words[0]);
 assert.equal(after.words.find(word=>word.normalized==='raccoon').content,null);assert.deepEqual(after.events,before.events);
});
test('on-demand: the generate control explicitly requests only missing content',async()=>{
 const requested=[];const t=await setup({allMissing:true,backfillFirst:true,lookup:async word=>{requested.push(word.normalized);return {status:'review_required'};}});
 const before=t.state(),box=t.mountPreparation(before.batches[0].id);t.run('paintPreparation()');
 const generate=markupElements(box.innerHTML,node=>node.tagName==='button'&&attribute(node,'data-prepare'))[0];
 assert.match(generate.childNodes.map(node=>node.value||'').join(''),/生成/);assert.match(box.innerHTML,/复用/);
 assert.deepEqual(requested,[]);t.click('data-prepare',before.batches[0].id,box.innerHTML);await settle();
 assert.deepEqual(requested,['wordb']);assert.deepEqual(t.state().words,before.words);assert.equal(t.state().batches[0].preparation.status,'partial');
 assert.match(box.innerHTML,/重新生成未完成内容/);assert.deepEqual(t.state().events,[]);
});
test('on-demand: local readiness reveals an enter-current-practice control without replacing the waiting card',async()=>{
 const requested=[];const t=await setup({allMissing:true,lookup:async word=>{requested.push(word.normalized);return {status:'review_required'};}});
 const before=t.state(),box=t.mountPreparation(before.batches[0].id);t.run('paintPreparation()');
 assert.equal(box.children.length,0);const writes=t.rootWrites;t.ctx.__localLesson=t.contents[0];
 const audit=t.run('reviewedLessons[db.words[0].normalized]=globalThis.__localLesson;auditStoredContent()');await audit;
 assert.equal(t.rootWrites,writes);assert.deepEqual(requested,[]);assert.equal(t.audios.length,0);
 const enter=box.children.find(button=>button.textContent==='内容已就绪，进入当前练习');assert(enter);assert.equal(enter.disabled,false);
 assert.equal(t.nodes.get('#waitingTitle').textContent,'本词内容已就绪');assert.deepEqual(t.state().sessions,before.sessions);assert.deepEqual(t.state().events,before.events);
 enter.onclick();assert.equal(t.audios.length,1);assert.deepEqual(requested,[]);assert.equal(t.run('active'),before.sessions[0].id);assert.deepEqual(t.state().events,before.events);
});
test('imported quote and angle-bracket IDs stay encoded in every action attribute and persist unchanged',async()=>{
 const requested=[];const t=await setup({lookup:async word=>{requested.push(word.normalized);return {status:'review_required'};}});
 const imported=core.fresh(),at='2026-12-01T00:00:00Z';
 const first=core.createBatch(imported,'book','Imported first'),second=core.createBatch(imported,'pear','Imported second');
 first.id='batch " <first> & \' value';second.id='batch " <second> & \' value';
 for(const [index,batch]of [first,second].entries()){batch.completedAt=at;Object.assign(imported.sessions[index],{batchId:batch.id,status:'completed',completedAt:at});}
 const replayA=core.session(first,true),replayB=core.session(first,true);replayA.id='session " <first> & \' value';replayB.id='session " <second> & \' value';imported.sessions.push(replayA,replayB);
 const file=JSON.stringify(imported);await t.nodes.get('#import').onchange({target:{files:[{size:file.length,text:async()=>file}]}});
 const confirm=t.nodes.get('#importPreview').children.find(button=>button.textContent==='确认合并导入');assert(confirm);confirm.onclick();await settle();
 t.run('active=null;render()');const html=t.nodes.get('#app').innerHTML;
 for(const [attr,want]of [['data-resume',replayA.id],['data-resume',replayB.id],['data-replay',second.id],['data-replay-new',first.id],['data-preparation',first.id]]){
  const matches=markupElements(html,node=>attribute(node,attr)===want);assert(matches.length,`${attr} must preserve the complete imported ID`);
  for(const node of matches)assert(node.attrs.every(item=>['class',attr,'aria-label'].includes(item.name)),`unexpected attribute on ${attr}`);
 }
 assert.equal(markupElements(html,node=>attribute(node,'data-resume')===replayB.id).length,2,'home focus and list card both retain the same ID');
 const box=t.mountPreparation(first.id);t.run('paintPreparation()');assert.equal(attribute(markupElements(box.innerHTML,node=>attribute(node,'data-prepare')!==undefined)[0],'data-prepare'),first.id);
 t.click('data-resume',replayA.id);assert.equal(t.run('resumeId'),replayA.id);
 t.nodes.get('#resumeActions').children.find(button=>button.textContent==='从头再学').onclick();assert.equal(t.run('active'),replayA.id);
 const stored=t.stored();assert.deepEqual(stored.batches.filter(batch=>[first.id,second.id].includes(batch.id)),imported.batches);
 assert(stored.sessions.some(session=>session.id===replayA.id&&session.batchId===first.id&&session.restarts===1));assert(stored.sessions.some(session=>session.id===replayB.id&&session.batchId===first.id));
 assert.deepEqual(requested,[]);
});

test('text-only learning hides legacy images without stripping their backed-up provenance',async()=>{
 const t=await setup({phase:'sound',lessonForm:'apple',textOnly:true});
 assert(!t.nodes.get('#lesson').innerHTML.includes('meaningImage'));
 assert(t.state().words[0].content.visual);assert.equal(t.state().words[0].content.visual.senseId,t.state().words[0].content.senseId);
});
