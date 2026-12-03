import {norm} from '../core.mjs';
export function createLessonHandler({origin,service,seal,authorize}){
 const expected=new URL(origin);const loopback=expected.protocol==='http:'&&expected.hostname==='127.0.0.1';
 const send=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 return async request=>{
  const url=new URL(request.url);
  if(request.headers.get('Origin')!==origin)return send({code:'ORIGIN_DENIED'},403);
  if(!loopback||url.origin!==origin){if(typeof authorize!=='function'||!await authorize(request))return send({code:'ACCESS_DENIED'},403);}
  if(request.method!=='POST'||url.pathname!=='/api/lookup')return send({code:'NOT_FOUND'},404);
  let body;try{
   const text=await request.text();if(text.length>2048)throw Error();body=JSON.parse(text);
   if(!body||!['requestId','wordId'].every(k=>typeof body[k]==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(body[k]))||
    typeof body.word!=='string'||body.word.length>100||!/^[a-zA-Z]+(?:[ '’-][a-zA-Z]+)*$/.test(norm(body.word)))throw Error();
  }catch{return send({code:'INVALID_REQUEST'},400);}
  const envelope={schema:1,requestId:body.requestId,wordId:body.wordId,normalizedForm:norm(body.word),provider:'merriam-webster/learners'};
  try{
   const result=await service.lookup(body.word,{signal:request.signal});
   if(result.status==='ready')return send({...envelope,status:'ready',content:await seal(result)});
   return send({...envelope,status:result.status==='not_found'?'not_found':'review_required'});
  }catch(error){const exhausted=['BUDGET_EXHAUSTED','GENERATION_BLOCKED'].includes(error.message);return send({code:exhausted?'QUOTA':'LOOKUP_FAILED'},exhausted?429:503);}
 };
}

