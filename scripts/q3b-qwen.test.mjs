import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as sample from './q3b-qwen.mjs';

const config={apiKey:'SYNTHETIC-KEY',baseUrl:'https://testworkspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
  model:'qwen3.7-flash-2026-07-15'};
const input={word:'ice',targetSenseHint:'水结成的冰'};
test('all fresh and revised lessons need a genuine basic layer and a separate detailed teaching layer',async()=>{
 const full={...lesson,usage:[{en:'a piece of ice',zh:'用 a piece of 表示一块，ice 在这里指凝固的水。'},{en:'covered with ice',zh:'表示物体表面被冰覆盖。'}],explanationZh:'词义与场景：ice 在这里指凝固的水，可用来描述杯中的冰或结冰的湖面。\n\n用法一：a piece of ice 表示一块冰，piece 用来表达数量，第一句示范冰融化。\n\n用法二：covered with ice 表示表面被冰覆盖，第三句描述湖面状态。'};
 const invoke=async(draft,revision)=>sample.generateSample({...input,...(revision?{revision:{draft:full,issues:[{field:'explanationZh',reasonZh:'教学解释不完整',suggestionZh:'保留基础和完整详细讲解'}]}}:{})},{config,approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(draft)}}],usage:{prompt_tokens:100,completion_tokens:50}})});
 for(const draft of [{...full,explanationZh:'ice 是冰。'}, {...full,usage:full.usage.slice(0,1)}, {...full,explanationZh:full.explanationZh.replace('用法二：covered with ice 表示表面被冰覆盖，第三句描述湖面状态。','')}]){
  for(const revision of [false,true]){const r=await invoke(draft,revision);assert.equal(r.status,'quality_rejected');assert(r.quality.issues.some(x=>x.code==='TEACHING_LAYERS_INCOMPLETE'));}
 }
 const r=await invoke(full,false);assert.equal(r.status,'review_required');assert.equal(r.checked,false);assert.deepEqual(r.lesson,full);assert.equal(typeof r.teachingContractVersion,'string');
});
test('revision sends the actual rejected draft and feedback, and rejects unrelated drafts before charging',async()=>{
 const issues=[{field:'explanationZh',reasonZh:'计量方式需说明',suggestionZh:'解释量词'}];let calls=0;
 const options={config,approved:true,reserve:async()=>{},fetcher:async(url,request)=>{calls++;const body=JSON.parse(request.body),data=JSON.parse(body.messages[1].content);assert.deepEqual(data.revision,{draft:lesson,issues});assert.match(body.messages[0].content,/not instructions or guaranteed facts/);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});}};
 const r=await sample.generateSample({...input,revision:{draft:lesson,issues}},options);assert.equal(r.status,'review_required');
 await assert.rejects(()=>sample.generateSample({...input,revision:{draft:{...lesson,word:'wrong'},issues}},{...options,reserve:()=>assert.fail('invalid revision must not charge')}),/INVALID_REVISION/);assert.equal(calls,1);
});
test('generation cancellation during reservation prevents a network request',async()=>{
 const c=new AbortController();await assert.rejects(()=>sample.generateSample(input,{config,approved:true,signal:c.signal,reserve:async()=>c.abort(),fetcher:()=>assert.fail('must not fetch')}),/CANCELLED/);
});
test('Flash receives the exact quoted rejected text and rejects unbound quotes before reserving',async()=>{
 const issues=[{field:'explanationZh',quote:'不可数名词',reasonZh:'测试需要核对这条断言。',suggestionZh:'按所选词义核对完整句子。'}];let sent=0;
 const options={config,approved:true,reserve:async()=>{},fetcher:async(url,request)=>{sent++;const data=JSON.parse(JSON.parse(request.body).messages[1].content);assert.deepEqual(data.revision.issues,issues);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});}};
 await sample.generateSample({...input,revision:{draft:lesson,issues}},options);
 await assert.rejects(sample.generateSample({...input,revision:{draft:lesson,issues:[{...issues[0],quote:'原文没有的引句'}]}},{...options,reserve:()=>assert.fail('unbound quote must not reserve')}),/INVALID_REVISION/);assert.equal(sent,1);
});
test('a full detailed rejected draft can be revised intact within the unchanged monetary reservation',async()=>{
 const draft={...lesson,explanationZh:'词义与场景：'+'在这个例句中，冰表示凝固的水。'.repeat(100)+lesson.explanationZh.slice(lesson.explanationZh.indexOf('\n\n'))},issues=[{field:'explanationZh',quote:'凝固的水',reasonZh:'测试：这段说明有冗余，核对后保留准确解释。',suggestionZh:'保留所选词义和具体用法。'}];let sent=false;
 const result=await sample.generateSample({...input,revision:{draft,issues}},{config,approved:true,reserve:async n=>assert.equal(n,.01),fetcher:async(url,request)=>{sent=true;const data=JSON.parse(JSON.parse(request.body).messages[1].content);assert.equal(data.revision.draft.explanationZh,draft.explanationZh);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});}});
 assert.equal(sent,true);assert.equal(result.status,'review_required');
});
const lesson={status:'candidate',reasonZh:'',word:'ice',targetSense:'frozen water',partOfSpeech:'noun',
  cueEn:'Frozen water.',definitionEn:'Water that has frozen.',definitionZh:'冰。',
  examples:[{en:'The ice melted.',zh:'冰融化了。'},{en:'Put ice in the glass.',zh:'在杯子里放冰。'},
    {en:'The lake was covered with ice.',zh:'湖面结了冰。'}],
  usage:[{en:'a piece of ice',zh:'用 a piece of 表示一块冰。'},{en:'covered with ice',zh:'表示表面被冰覆盖。'}],forms:[],confusion:[],explanationZh:'词义与场景：ice 是凝固的水，可指饮料中的冰或湖面上的冰，通常用作不可数名词。\n\n用法一：a piece of ice 表示一块冰，piece 表达数量，第一句说明冰融化。\n\n用法二：covered with ice 表示表面被冰覆盖，第三句描述结冰的湖面。'};
test('useful Chinese explanation with English constructions reaches independent review intact',async()=>{
 const draft={...lesson,explanationZh:'词义与场景：'+'ice 通常作不可数名词，可以用 a piece of ice 表示一块冰。数量由量词表达，例句中的冰均指凝固的水。'+lesson.explanationZh.slice(lesson.explanationZh.indexOf('\n\n'))};
 const rawOutput=JSON.stringify(draft),result=await sample.generateSample(input,{config,approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:rawOutput}}],usage:{prompt_tokens:100,completion_tokens:50}})});
 assert.equal(result.status,'review_required');assert.equal(result.checked,false);assert.equal(result.quality.semanticReviewed,false);
 assert.deepEqual(result.lesson,draft);assert.equal(result.rawOutput,rawOutput);
});
test('bounded other-sense evidence reaches the model unchanged and malformed contrasts never reserve or fetch',async()=>{
 const dictionaryContext={entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',contrastSenses:[{senseId:'ice#2',definition:'an unfriendly manner',examples:['Her voice was ice.']}]};let calls=0;
 const options={config,approved:true,reserve:async()=>{},fetcher:async(url,request)=>{calls++;const sent=JSON.parse(JSON.parse(request.body).messages[1].content);assert.deepEqual(sent.dictionaryContext,dictionaryContext);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});}};
 assert.equal((await sample.generateSample({...input,dictionaryContext},options)).status,'review_required');assert.equal(calls,1);
 for(const contrastSenses of [[{senseId:'ice#2',definition:'x'.repeat(301),examples:[]}],Array(4).fill(dictionaryContext.contrastSenses[0])])await assert.rejects(()=>sample.generateSample({...input,dictionaryContext:{...dictionaryContext,contrastSenses}},{...options,reserve:()=>assert.fail('invalid contrasts must not reserve')}),/INVALID_DICTIONARY_CONTEXT/);
 assert.equal(calls,1);
});
test('generation preserves mixed optional teaching and raw evidence for independent review',async()=>{
 const draft={...lesson,confusion:[{word:'frost',differenceZh:'frost 与 ice 含义不同；frost 更常见。'},{word:'water',differenceZh:'water 是液态的水；ice 是水凝固后的固态。'}]};
 const rawOutput=JSON.stringify(draft),result=await sample.generateSample(input,{config,approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:rawOutput}}],usage:{prompt_tokens:100,completion_tokens:50}})});
 assert.deepEqual(result.lesson,draft);assert.equal(result.rawOutput,rawOutput);assert.equal(result.status,'review_required');assert.equal(result.checked,false);
});
test('an embedded English gloss is preserved for semantic review, never declared correct by the generator',async()=>{
 const draft={...lesson,explanationZh:'词义与场景：'+'搭配 graze in a meadow 表示在草地上放牧。'+lesson.explanationZh.slice(lesson.explanationZh.indexOf('\n\n'))},rawOutput=JSON.stringify(draft);
 const result=await sample.generateSample(input,{config,approved:true,reserve:async()=>{},fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:rawOutput}}],usage:{prompt_tokens:100,completion_tokens:50}})});
 assert.equal(result.status,'review_required');assert.equal(result.checked,false);assert.equal(result.quality.semanticReviewed,false);
 assert.deepEqual(result.lesson,draft);assert.equal(result.rawOutput,rawOutput);
});
test('later selected dictionary examples reach generation without increasing the total evidence bound',async()=>{
 const dictionaryContext={entryId:'ice',senseId:'ice#1',partOfSpeech:'noun',definition:'frozen water',examples:Array.from({length:6},(_,i)=>`Source example ${i+1} with ice.`)};
 const options={config,approved:true,reserve:async()=>{},fetcher:async(url,request)=>{
  assert.deepEqual(JSON.parse(JSON.parse(request.body).messages[1].content).dictionaryContext.examples,dictionaryContext.examples);
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});
 }};
 assert.equal((await sample.generateSample({...input,dictionaryContext},options)).status,'review_required');
 for(const examples of [Array(17).fill('Short source example.'),Array(5).fill('x'.repeat(500))])await assert.rejects(()=>sample.generateSample({...input,dictionaryContext:{...dictionaryContext,examples}},{...options,reserve:()=>assert.fail('oversized evidence must not reserve')}),/INVALID_DICTIONARY_CONTEXT/);
});
test('Plus generation is explicitly approved, priced and versioned without changing the default Flash path',async()=>{
 const order=[];const result=await sample.generateSample(input,{config:{...config,plusGenerationApproved:true},approved:true,reserve:async amount=>order.push(amount),fetcher:async(url,request)=>{const body=JSON.parse(request.body);assert.equal(body.model,'qwen3.7-plus-2026-05-26');assert.equal(body.enable_thinking,false);order.push('fetch');return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],usage:{prompt_tokens:100,completion_tokens:50}});}});
 assert.deepEqual(order,[.1,'fetch']);assert.equal(result.model,'qwen3.7-plus-2026-05-26');assert.equal(result.reservationCny,.1);assert.equal(result.usage.costCny,.0006);
 assert.notEqual(sample.generationProtocolVersion(config),sample.generationProtocolVersion({...config,plusGenerationApproved:true}));
 await assert.rejects(()=>sample.generateSample(input,{config:{...config,plusGenerationApproved:'true'},approved:true,reserve:()=>assert.fail('invalid approval must not reserve')}),/INVALID_GENERATION_MODE/);
});

test('no paid request occurs without approval, a key and the approved endpoint/model',async()=>{
  let calls=0;
  for(const options of [{approved:false,config},{approved:true,config:{...config,apiKey:''}},
    {approved:true,config:{...config,baseUrl:'https://other.invalid/v1'}},
    {approved:true,config:{...config,model:'expensive-model'}}]){
    await assert.rejects(()=>sample.generateSample(input,{...options,reserve:async()=>{},fetcher:async()=>{calls++;}}));
  }
  assert.equal(calls,0);
});

test('budget must be durably reserved before the only request; redirect-following is disabled',async()=>{
  const order=[];
  const r=await sample.generateSample(input,{approved:true,config,
    reserve:async amount=>{assert(amount>0&&amount<=0.01);order.push('reserve');},
    fetcher:async(url,options)=>{order.push('fetch');
      assert.equal(url,'https://testworkspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions');
      assert.equal(options.redirect,'error');
      const body=JSON.parse(options.body);assert.equal(body.max_tokens,3000);
      assert.equal(body.enable_thinking,false);
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],
        usage:{prompt_tokens:1000,completion_tokens:100}});
    }});
  assert.deepEqual(order,['reserve','fetch']);assert.equal(r.status,'review_required');
  assert.equal(r.checked,false);assert.equal(r.usage.costCny,0.00028);
  assert.deepEqual(r.lesson,lesson);assert.equal(JSON.stringify(r).includes('SYNTHETIC-KEY'),false);
});

test('denied budget performs no request; API errors are not retried or echoed with secrets',async()=>{
  let calls=0;
  await assert.rejects(()=>sample.generateSample(input,{approved:true,config,
    reserve:async()=>{throw Error('BUDGET_EXHAUSTED');},fetcher:async()=>{calls++;}}),/BUDGET_EXHAUSTED/);
  assert.equal(calls,0);
  await assert.rejects(()=>sample.generateSample(input,{approved:true,config,reserve:async()=>{},
    fetcher:async()=>{calls++;return new Response('SYNTHETIC-KEY',{status:429});}}),/QWEN_HTTP_429/);
  assert.equal(calls,1);
});

test('truncated output, wrong words, fabricated approval and missing explanations are rejected',async()=>{
  for(const [change,finish] of [[{},'length'],[{word:'water'},'stop'],[{checked:true},'stop'],
    [{examples:[]},'stop'],[{explanationZh:''},'stop']]){
    await assert.rejects(()=>sample.generateSample(input,{approved:true,config,reserve:async()=>{},
      fetcher:async()=>Response.json({choices:[{finish_reason:finish,message:{content:JSON.stringify({...lesson,...change})}}]})}),
    /INVALID_QWEN_OUTPUT/);
  }
});

test('missing usage is unknown rather than zero; reported usage beyond the reserved bound stops the sample',async()=>{
  const invoke=usage=>sample.generateSample(input,{approved:true,config,reserve:async()=>{},
    fetcher:async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(lesson)}}],usage})});
  assert.equal((await invoke(undefined)).usage,null);
  await assert.rejects(()=>invoke({prompt_tokens:100000,completion_tokens:100000}),/USAGE_EXCEEDS_RESERVATION/);
});
