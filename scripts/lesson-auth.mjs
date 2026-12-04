// Server-only password verification and revocable sessions; never exposes API/owner keys.
const encoder=new TextEncoder(),hex=bytes=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
const digest=async text=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
const fail=(code,status=503)=>Object.assign(Error(code),{code,status});
export const sessionBearer=request=>/^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization')||'')?.[1]||'';
export function validatePasswordConfig(env){
 if(env.LESSON_PASSWORD_LOGIN_ENABLED!=='true'||!/^[a-f0-9]{32}$/.test(env.LESSON_LOGIN_SALT||'')||!/^[a-f0-9]{64}$/.test(env.LESSON_LOGIN_HASH||''))throw fail('LOGIN_UNAVAILABLE');
}
export async function derivePasswordHash(password,salt){
 if(typeof password!=='string'||password.length<8||password.length>128||!/^[a-f0-9]{32}$/.test(salt||''))throw fail('INVALID_LOGIN',400);
 const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:Uint8Array.from(salt.match(/../g),x=>parseInt(x,16)),iterations:100000,hash:'SHA-256'},key,256));
}
function sessions(value){
 if(value===undefined)return {};
 if(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).length>64||Object.entries(value).some(([key,row])=>!/^[a-f0-9]{64}$/.test(key)||!row||!/^[a-f0-9]{64}$/.test(row.verifier)||!Number.isSafeInteger(row.createdAt)||!Number.isSafeInteger(row.expiresAt)||row.expiresAt<=row.createdAt||row.expiresAt-row.createdAt>7*86400000))throw fail('LOGIN_UNAVAILABLE');
 return value;
}
export function createLessonAuthentication(storage,env,{now=Date.now}={}){
 const fingerprint=async()=>{validatePasswordConfig(env);return digest(env.LESSON_LOGIN_SALT+':'+env.LESSON_LOGIN_HASH);};
 async function reserveAttempt(request){
  const time=now(),window=Math.floor(time/900000),ip=await digest((request.headers.get('CF-Connecting-IP')||'unknown').slice(0,128));
  await storage.transaction(async tx=>{
   let row=await tx.get('auth:attempts');
   if(row!==undefined&&(!row||!Number.isSafeInteger(row.window)||row.window>window||!Number.isInteger(row.total)||row.total<0||row.total>30||!row.byIp||Array.isArray(row.byIp)||typeof row.byIp!=='object'||Object.keys(row.byIp).length>30||Object.entries(row.byIp).some(([key,n])=>!/^[a-f0-9]{64}$/.test(key)||!Number.isInteger(n)||n<0||n>5)))throw fail('LOGIN_UNAVAILABLE');
   if(!row||row.window<window)row={window,total:0,byIp:{}};
   if(row.total>=30||(row.byIp[ip]||0)>=5)throw fail('LOGIN_RATE_LIMIT',429);
   row.total++;row.byIp[ip]=(row.byIp[ip]||0)+1;await tx.put('auth:attempts',row);
  });
 }
 async function login(request){
  validatePasswordConfig(env);let body;
  try{if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))throw Error();const text=await request.text();if(encoder.encode(text).length>2048)throw Error();body=JSON.parse(text);
   if(!body||Array.isArray(body)||typeof body.password!=='string'||body.password.length<8||body.password.length>128||Object.keys(body).some(k=>!['password','remember'].includes(k))||body.remember!==undefined&&typeof body.remember!=='boolean')throw Error();
  }catch{throw fail('INVALID_LOGIN',400);}
  await reserveAttempt(request);
  const actual=await derivePasswordHash(body.password,env.LESSON_LOGIN_SALT),expected=env.LESSON_LOGIN_HASH;body.password='';let mismatch=0;
  for(let i=0;i<64;i++)mismatch|=actual.charCodeAt(i)^expected.charCodeAt(i);
  if(mismatch)throw fail('LOGIN_FAILED',401);
  const token=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  const createdAt=now(),expiresAt=createdAt+(body.remember===true?7*86400000:12*3600000),key=await digest(token),verifier=await fingerprint();
  await storage.transaction(async tx=>{
   const rows=sessions(await tx.get('auth:sessions'));
   for(const [id,row]of Object.entries(rows))if(row.expiresAt<=createdAt||row.verifier!==verifier)delete rows[id];
   if(Object.keys(rows).length>=64)throw fail('LOGIN_UNAVAILABLE');
   rows[key]={createdAt,expiresAt,verifier};await tx.put('auth:sessions',rows);
  });return {token,expiresAt};
 }
 async function authorized(request){
  const token=sessionBearer(request);if(!token)return false;
  const verifier=await fingerprint(),row=sessions(await storage.get('auth:sessions'))[await digest(token)],time=now();
  return !!row&&row.verifier===verifier&&row.createdAt<=time&&row.expiresAt>time;
 }
 async function logout(request){
  validatePasswordConfig(env);const token=sessionBearer(request);if(!token)return {loggedOut:true};
  const key=await digest(token);await storage.transaction(async tx=>{const rows=sessions(await tx.get('auth:sessions'));if(!Object.hasOwn(rows,key))return;delete rows[key];await tx.put('auth:sessions',rows);});return {loggedOut:true};
 }
 return {login,logout,authorized};
}
