import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

for(const mode of ['success','http-failure','unknown-usage']){
  test(`real CLI process reports ${mode} with the correct exit code and persistent state`,async()=>{
    const dir=await mkdtemp(join(tmpdir(),'q3b-cli-'));
    try{
      const file=join(dir,'config.json'),out=join(dir,'results');
      await writeFile(file,JSON.stringify({apiKey:'SYNTHETIC-KEY',
        baseUrl:'https://test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',model:'qwen3.7-flash-2026-07-15'}),{mode:0o600});
      // Replace only the child process's network boundary, never the actual CLI/ledger.
      const bootstrap=`globalThis.fetch=async(_url,options)=>{
        if(${JSON.stringify(mode)}==='http-failure')return new Response('',{status:429});
        const {word}=JSON.parse(JSON.parse(options.body).messages[1].content);
        return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({
          status:'uncertain',reasonZh:'TEST ONLY',word,targetSense:'',partOfSpeech:'',cueEn:'',definitionEn:'',
          definitionZh:'',examples:[],usage:[],forms:[],confusion:[],explanationZh:''})}}],
          ...(${JSON.stringify(mode)}==='unknown-usage'?{}:{usage:{prompt_tokens:1000,completion_tokens:100}})});
      };`;
      const result=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(bootstrap),
        fileURLToPath(new URL('./run-q3b-qwen.mjs',import.meta.url)),'--config',file,'--output',out,'--approved-cny','1'],
      {encoding:'utf8',timeout:10000});
      assert.ifError(result.error);assert.equal(result.signal,null);
      assert.equal(result.status,mode==='success'?0:1);
      assert.equal(result.stdout.includes('SYNTHETIC-KEY'),false);
      const state=JSON.parse(await readFile(join(out,'run-state.json'),'utf8'));
      assert.equal(state.status,mode==='success'?'complete':'blocked');
    }finally{await rm(dir,{recursive:true,force:true});}
  });
}
