// Explicit local invocation only; no API key is available to CI or the static site.
import {readFile,writeFile,mkdir,stat,open,rename,unlink,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute,join,dirname,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {generateSample} from './q3b-qwen.mjs';
import {reserveSampleBudget} from './q3b-budget.mjs';

export async function runQwenSample({configPath,outputDirectory,approvedCny,fetcher=fetch}){
  if(approvedCny!==1)throw Error('EXPLICIT_ONE_YUAN_APPROVAL_REQUIRED');
  const root=await realpath(fileURLToPath(new URL('../',import.meta.url)));
  const external=path=>{const r=relative(root,resolve(path));return r==='..'||r.startsWith('..'+(process.platform==='win32'?'\\':'/'))||isAbsolute(r);};
  if(!configPath||!outputDirectory||!external(configPath)||!external(outputDirectory))throw Error('USE_PRIVATE_PATHS_OUTSIDE_REPOSITORY');
  const privateLocation=async path=>{
    let ancestor=resolve(path);const missing=[];
    while(true){
      try{const location=resolve(await realpath(ancestor),...missing.reverse());
        if(!external(location))throw Error('USE_PRIVATE_PATHS_OUTSIDE_REPOSITORY');
        return location;
      }catch(error){
        if(error.code!=='ENOENT'||dirname(ancestor)===ancestor)throw error;
        missing.push(basename(ancestor));ancestor=dirname(ancestor);
      }
    }
  };
  configPath=await privateLocation(configPath);outputDirectory=await privateLocation(outputDirectory);
  const info=await stat(configPath);
  if(process.platform!=='win32'&&(info.mode&0o077)!==0)throw Error('CONFIG_REQUIRES_MODE_600');
  const config=JSON.parse(await readFile(configPath,'utf8'));
  // Fail before creating or reserving any budget if the user has not supplied a key.
  if(typeof config.apiKey!=='string'||!config.apiKey.trim()||typeof config.baseUrl!=='string'||!config.baseUrl.trim())
    throw Error('QWEN_CONNECTION_NOT_CONFIGURED');
  await mkdir(outputDirectory,{recursive:true,mode:0o700});
  outputDirectory=await privateLocation(outputDirectory);
  const lockPath=join(outputDirectory,'run.lock'),statePath=join(outputDirectory,'run-state.json');
  let lock;
  try{lock=await open(lockPath,'wx',0o600);}catch{throw Error('SAMPLE_LOCKED');}
  const saveState=async state=>{
    const temporary=statePath+'.tmp',handle=await open(temporary,'w',0o600);
    try{await handle.writeFile(JSON.stringify(state,null,2)+'\n');await handle.sync();}finally{await handle.close();}
    await rename(temporary,statePath);
    const directory=await open(outputDirectory,'r');
    try{await directory.sync();}finally{await directory.close();}
  };
  try{
    let previous;
    try{previous=JSON.parse(await readFile(statePath,'utf8'));}
    catch(error){if(error.code!=='ENOENT')throw Error('SAMPLE_RECONCILIATION_REQUIRED');}
    if(previous){
      if(previous.schema!==1||previous.task!=='v012-20261130'||previous.status!=='complete'||
        !Array.isArray(previous.results)||previous.results.length!==5)
        throw Error('SAMPLE_RECONCILIATION_REQUIRED');
      return previous.results.map(r=>({...r,code:'CASE_ALREADY_ATTEMPTED'}));
    }
    // An older/incomplete ledger without a run state may already include billed calls.
    if(await stat(join(outputDirectory,'budget.json')).catch(error=>{
      if(error.code!=='ENOENT')throw error;return null;
    }))throw Error('SAMPLE_RECONCILIATION_REQUIRED');
    await saveState({schema:1,task:'v012-20261130',status:'running'});
  const cases=[['W04','ice','水结成的冰'],['W05','you','指代听话者'],['W12','record','记录（动词）：保存信息'],
    ['W21','borrow','从别人那里暂时借入'],['W16','ice cream','冰淇淋']];
  const results=[];
  for(const [caseId,word,targetSenseHint] of cases){
    let result;
    try{
      result=await generateSample({word,targetSenseHint},{config,approved:true,fetcher,
        reserve:amount=>reserveSampleBudget(outputDirectory,caseId,amount)});
    }catch(error){
      // Error bodies/credentials are never copied into saved results or CLI output.
      const known=/^(?:CASE_ALREADY_ATTEMPTED|BUDGET_[A-Z_]+|INVALID_[A-Z_]+|QWEN_[A-Z_0-9]+|UNAPPROVED_MODEL|SAMPLE_TOO_LARGE|USAGE_EXCEEDS_RESERVATION)$/;
      result={status:'failed',code:known.test(error.message)?error.message:'SAMPLE_FAILED'};
    }
    results.push({caseId,word,status:result.status,code:result.code??null,usage:result.usage??null});
    if(result.code==='CASE_ALREADY_ATTEMPTED')continue; // Preserve the first output; never silently retry.
    await writeFile(join(outputDirectory,`${caseId}.json`),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
    if(result.status==='failed'||!result.usage)break; // Unknown charges require inspection, not more requests.
  }
    const complete=results.length===5&&results.every(r=>r.status!=='failed'&&r.usage);
    await saveState({schema:1,task:'v012-20261130',status:complete?'complete':'blocked',results});
    return results;
  }finally{await lock.close();await unlink(lockPath);}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const args=process.argv.slice(2),get=name=>{const i=args.indexOf(name);return i>=0?args[i+1]:undefined;};
  runQwenSample({configPath:get('--config'),outputDirectory:get('--output'),approvedCny:Number(get('--approved-cny'))})
    .then(results=>{
      console.log(JSON.stringify({results,note:'结构检查不是内容验收；costCny为usage估算，账单另核对。'},null,2));
      if(results.length!==5||results.some(r=>!['review_required','uncertain'].includes(r.status)||!r.usage))
        process.exitCode=1;
    })
    .catch(()=>{console.error('样本未运行完成：请检查私有配置、1元授权参数和结果目录；不要把密钥发到聊天。');process.exitCode=1;});
}
