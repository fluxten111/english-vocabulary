import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,readdir,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runQwenSample} from './run-q3b-qwen.mjs';

const config={apiKey:'SYNTHETIC-KEY',baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'};
test('unconfigured key does not call the provider or create a results/budget directory',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'q3b-runner-'));
  try{
    const file=join(dir,'config.json');await writeFile(file,JSON.stringify({...config,apiKey:''}),{mode:0o600});
    await assert.rejects(()=>runQwenSample({configPath:file,outputDirectory:join(dir,'results'),approvedCny:1,
      fetcher:()=>assert.fail('must not call provider')}),/NOT_CONFIGURED/);
    assert.deepEqual(await readdir(dir),['config.json']);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('sample runner saves five unreviewed results; invoking it again neither charges nor overwrites them',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'q3b-runner-'));let calls=0;
  try{
    const file=join(dir,'config.json'),out=join(dir,'results');
    await writeFile(file,JSON.stringify(config),{mode:0o600});
    const options={configPath:file,outputDirectory:out,approvedCny:1,fetcher:async(url,options)=>{
      calls++;
      const {word}=JSON.parse(JSON.parse(options.body).messages[1].content);
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({status:'candidate',reasonZh:'',
        word,targetSense:'synthetic sense',partOfSpeech:'TEST ONLY',cueEn:'A synthetic hint.',
        definitionEn:'Synthetic definition.',definitionZh:'测试释义',
        examples:[{en:'First test.',zh:'一'},{en:'Second test.',zh:'二'},{en:'Third test.',zh:'三'}],
        usage:[{en:'First test usage.',zh:'测试用法一'},{en:'Second test usage.',zh:'测试用法二'}],forms:[],confusion:[],explanationZh:'词义与场景：测试说明。\n\n用法一：第一条测试搭配。\n\n用法二：第二条测试搭配。'})}}],
      usage:{prompt_tokens:1000,completion_tokens:100}});
    }};
    const first=await runQwenSample(options);assert.equal(calls,5);
    assert.deepEqual(first.map(r=>[r.caseId,r.word]),[['W04','ice'],['W05','you'],['W12','record'],['W21','borrow'],['W16','ice cream']]);
    assert.deepEqual(first.map(r=>r.status),Array(5).fill('review_required'));
    const original=await readFile(join(out,'W04.json'),'utf8');
    const second=await runQwenSample(options);assert.equal(calls,5);
    assert(second.every(r=>r.code==='CASE_ALREADY_ATTEMPTED'));
    assert.equal(await readFile(join(out,'W04.json'),'utf8'),original);
    assert.equal(original.includes('SYNTHETIC-KEY'),false);
    assert.equal(JSON.parse(await readFile(join(out,'budget.json'),'utf8')).reservations.length,5);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('an outside path symlink cannot redirect private output into the actual Git repository',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'q3b-path-'));
  const root=fileURLToPath(new URL('../',import.meta.url)),name=`qa-symlink-${crypto.randomUUID()}`;
  try{
    const file=join(dir,'config.json'),alias=join(dir,'public-link');
    await writeFile(file,JSON.stringify(config),{mode:0o600});await symlink(root,alias);
    await assert.rejects(()=>runQwenSample({configPath:file,outputDirectory:join(alias,name),approvedCny:1,
      fetcher:()=>assert.fail('must not call provider')}),/PRIVATE_PATHS_OUTSIDE_REPOSITORY/);
  }finally{await rm(join(root,name),{recursive:true,force:true});await rm(dir,{recursive:true,force:true});}
});

for(const mode of ['http-failure','missing-usage']){
  test(`${mode}: restarting the sample cannot continue charging the remaining words`,async()=>{
    const dir=await mkdtemp(join(tmpdir(),'q3b-stopped-'));let calls=0;
    try{
      const file=join(dir,'config.json'),out=join(dir,'results');
      await writeFile(file,JSON.stringify(config),{mode:0o600});
      const options={configPath:file,outputDirectory:out,approvedCny:1,fetcher:async()=>{
        calls++;
        if(mode==='http-failure')return new Response('',{status:429});
        return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({status:'uncertain',
          reasonZh:'需要人工检查',word:'ice',targetSense:'',partOfSpeech:'',cueEn:'',definitionEn:'',definitionZh:'',
          examples:[],usage:[],forms:[],confusion:[],explanationZh:''})}}]});
      }};
      await runQwenSample(options);assert.equal(calls,1);
      await assert.rejects(()=>runQwenSample(options),/SAMPLE_RECONCILIATION_REQUIRED/);
      assert.equal(calls,1);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
}

test('an interrupted run and a concurrent run cannot send another request',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'q3b-interrupted-'));let calls=0;
  try{
    const file=join(dir,'config.json'),out=join(dir,'results');
    await writeFile(file,JSON.stringify(config),{mode:0o600});
    let release,started;
    const ready=new Promise(resolve=>{started=resolve;});
    const options={configPath:file,outputDirectory:out,approvedCny:1,fetcher:async()=>{
      calls++;started();await new Promise(resolve=>{release=resolve;});return new Response('',{status:429});
    }};
    const first=runQwenSample(options);await ready;
    try{await assert.rejects(()=>runQwenSample(options),/SAMPLE_LOCKED/);}finally{release();}
    await first;assert.equal(calls,1);
    await writeFile(join(out,'run-state.json'),JSON.stringify({schema:1,task:'v012-20261130',status:'running'}));
    await assert.rejects(()=>runQwenSample(options),/SAMPLE_RECONCILIATION_REQUIRED/);
    assert.equal(calls,1);
  }finally{await rm(dir,{recursive:true,force:true});}
});
