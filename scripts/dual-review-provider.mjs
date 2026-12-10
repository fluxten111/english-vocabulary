import {dualRequestDigest,modelForRole,DUAL_REVIEW_PROMPT} from './dual-review.mjs';
export async function reviewDualSample(role,data,{config,reserve,fetcher=fetch,signal}={}){
 const model=modelForRole(role),primary=role==='primary';
 const key=primary?config?.qwen?.apiKey:config?.glm?.apiKey;
 if(typeof key!=='string'||!key.trim()||key.length>512||/\s/.test(key)||typeof reserve!=='function'||!data?.draft)throw Error('INVALID_DUAL_PROVIDER_CONFIG');
 let url='https://open.bigmodel.cn/api/paas/v4/chat/completions';
 if(primary){
  if(config.qwen.plusReviewApproved!==true)throw Error('PLUS_REVIEW_NOT_APPROVED');
  let base;try{base=new URL(config.qwen.baseUrl);}catch{throw Error('INVALID_DUAL_PROVIDER_CONFIG');}
  if(base.protocol!=='https:'||base.username||base.password||base.port||base.search||base.hash||!/^[a-zA-Z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com$/.test(base.hostname)||!/^\/compatible-mode\/v1\/?$/.test(base.pathname))throw Error('INVALID_DUAL_PROVIDER_CONFIG');
  url=base.href.replace(/\/$/,'')+'/chat/completions';
 }
 const body={model,messages:[{role:'system',content:DUAL_REVIEW_PROMPT},{role:'user',content:JSON.stringify(data)}],...(primary?{temperature:0,enable_thinking:true,thinking_budget:512,max_completion_tokens:4096}:{temperature:1,top_p:.95,thinking:{type:'enabled'},reasoning_effort:'high',max_tokens:4096}),response_format:{type:'json_object'}};
 const bytes=new TextEncoder().encode(JSON.stringify(body.messages)).length,rates=primary?[2,8]:[.8,2.8],reservation=primary?.1:.04;
 if(bytes>25000||((bytes+1024)*rates[0]+4106*rates[1])/1e6>reservation)throw Error('SAMPLE_TOO_LARGE');
 if(signal?.aborted)throw Error('CANCELLED');await reserve(reservation);if(signal?.aborted)throw Error('CANCELLED');
 // A sent request settles independently of page cancellation so its billable
 // receipt is saved. The caller's signal still prevents subsequent stages.
 let response;try{response=await fetcher(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(90000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});}catch{throw Error('DUAL_REVIEW_NETWORK_OR_TIMEOUT');}
 if(!response.ok)throw Error('DUAL_REVIEW_HTTP_'+response.status);
 const text=await response.text();if(text.length>200000)throw Error('INVALID_DUAL_REVIEW_OUTPUT');
 let raw,result;try{raw=JSON.parse(text);if(raw.model!==model||raw.choices?.[0]?.finish_reason!=='stop')throw Error();result=JSON.parse(raw.choices[0].message.content);}catch{throw Error('INVALID_DUAL_REVIEW_OUTPUT');}
 const u=raw.usage;
 if(!Number.isSafeInteger(u?.prompt_tokens)||u.prompt_tokens<0||!Number.isSafeInteger(u?.completion_tokens)||u.completion_tokens<0)throw Error('UNKNOWN_REVIEW_USAGE');
 const costCny=(u.prompt_tokens*rates[0]+u.completion_tokens*rates[1])/1e6;
 if(u.prompt_tokens>bytes+1024||u.completion_tokens>4106||costCny>reservation)throw Error('USAGE_EXCEEDS_RESERVATION');
 return {model,inputDigest:await dualRequestDigest(role,data),result,responseId:raw.id,reviewedAt:new Date().toISOString(),usage:{inputTokens:u.prompt_tokens,outputTokens:u.completion_tokens,costCny}};
}
