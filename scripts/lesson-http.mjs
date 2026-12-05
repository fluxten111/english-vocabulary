import {norm} from '../core.mjs';
import {publicLessonFailure} from '../lesson-failure.mjs';
export function createLessonHandler({origin,service,seal,authorize}){
 const expected=new URL(origin);const loopback=expected.protocol==='http:'&&expected.hostname==='127.0.0.1';
 if(expected.origin!==origin||(!loopback&&expected.protocol!=='https:'))throw Error('INVALID_ORIGIN');
 const cors={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization'};
 const send=(value,status=200,allow=true)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(allow?cors:{})}});
 return async request=>{
  const url=new URL(request.url);
  if(request.headers.get('Origin')!==origin)return send({code:'ORIGIN_DENIED'},403,false);
  if(request.method==='OPTIONS'&&url.pathname==='/api/lookup'){
   const headers=(request.headers.get('Access-Control-Request-Headers')||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
   if(request.headers.get('Access-Control-Request-Method')!=='POST'||headers.some(x=>!['content-type','authorization'].includes(x)))return send({code:'INVALID_REQUEST'},400);
   return new Response(null,{status:204,headers:cors});
  }
  if(!loopback||url.origin!==origin){let approved=false;try{approved=typeof authorize==='function'&&await authorize(request);}catch{}if(!approved)return send({code:'ACCESS_DENIED'},403);}
  if(request.method!=='POST'||url.pathname!=='/api/lookup')return send({code:'NOT_FOUND'},404);
  let body;try{
   const text=await request.text();if(text.length>2048)throw Error();body=JSON.parse(text);
   if(!body||typeof body.requestId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(body.requestId)||
    typeof body.wordId!=='string'||body.wordId.length<1||body.wordId.length>100||
    typeof body.word!=='string'||body.word.length>100||!/^[a-zA-Z]+(?:[ '’-][a-zA-Z]+)*$/.test(norm(body.word)))throw Error();
  }catch{return send({code:'INVALID_REQUEST'},400);}
  const envelope={schema:1,requestId:body.requestId,wordId:body.wordId,normalizedForm:norm(body.word),provider:'merriam-webster/learners'};
  try{
   const result=await service.lookup(body.word,{signal:request.signal});
   if(result.status==='ready')return send({...envelope,status:'ready',content:await seal(result)});
   const failure=publicLessonFailure(result.failure);
   return send({...envelope,status:result.status==='not_found'?'not_found':'review_required',...(failure?{failure}:{})});
  }catch(error){const exhausted=['BUDGET_EXHAUSTED','GENERATION_BLOCKED'].includes(error.message);return send({code:exhausted?'QUOTA':'LOOKUP_FAILED'},exhausted?429:503);}
 };
}

