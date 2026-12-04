// Browser login state is separate from vocab-v01 and never stores the password.
export const AUTH_STORAGE_KEY='cijian-generation-login-v1';
const fail=code=>Object.assign(Error(code),{code});
export function createGenerationLogin(config,{fetcher=fetch,local,session,now=Date.now,onChange=()=>{}}={}){
 let active=null,epoch=0,pending=null;
 // Small device/server clock differences must not reject a correct remembered
 // login. The server still enforces the actual session expiry before any spend.
 const valid=row=>row?.schema===1&&row.apiBase===config.apiBase&&typeof row.token==='string'&&/^[A-Za-z0-9_-]{43}$/.test(row.token)&&Number.isSafeInteger(row.expiresAt)&&row.expiresAt>now()&&row.expiresAt<=now()+7*86400000+5*60000;
 function remove(token){for(const store of [local,session])try{
  const text=store?.getItem(AUTH_STORAGE_KEY);if(!text)continue;
  if(token!==undefined){const row=JSON.parse(text);if(row?.token!==token||row.apiBase!==config.apiBase)continue;}
  // Do not let an old tab delete a row replaced while it was reading storage.
  if(store.getItem(AUTH_STORAGE_KEY)===text)store.removeItem(AUTH_STORAGE_KEY);
 }catch{}}
 function forget(){const token=active?.token;active=null;if(token)remove(token);onChange();}
 for(const store of [session,local])try{const text=store?.getItem(AUTH_STORAGE_KEY);if(text&&text.length<=2048){const row=JSON.parse(text);if(valid(row)){active=row;break;}}if(text)store.removeItem(AUTH_STORAGE_KEY);}catch{}
 function getToken(){if(active&&!valid(active))forget();return active?.token||'';}
 function endpoint(path){
  let u;try{u=new URL(config.apiBase);}catch{throw fail('LOGIN_UNAVAILABLE');}
  const loopback=config.localPreview===true&&u.protocol==='http:'&&u.hostname==='127.0.0.1';
  if(!loopback&&u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw fail('LOGIN_UNAVAILABLE');return u.href.replace(/\/$/,'')+path;
 }
 function login(password,remember=false){
  if(pending)return pending;
  const ticket=++epoch;
  const task=(async()=>{
   if(typeof password!=='string'||password.length<8||password.length>128||typeof remember!=='boolean')throw fail('INVALID_LOGIN');
   const response=await fetcher(endpoint('/login'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password,remember}),signal:AbortSignal.timeout(20000)});password='';
   const text=await response.text();if(text.length>4096)throw fail('LOGIN_UNAVAILABLE');let body;try{body=JSON.parse(text);}catch{throw fail('LOGIN_UNAVAILABLE');}
   if(ticket!==epoch)throw fail('CANCELLED');
   if(!response.ok)throw fail(['LOGIN_FAILED','LOGIN_RATE_LIMIT','INVALID_LOGIN'].includes(body?.code)?body.code:'LOGIN_UNAVAILABLE');
   const row={schema:1,apiBase:config.apiBase,token:body?.token,expiresAt:body?.expiresAt};
   if(!valid(row)||Object.keys(body).some(k=>!['token','expiresAt'].includes(k)))throw fail('LOGIN_UNAVAILABLE');
   remove();active=row;let saved=false;
   try{const store=remember?local:session;if(store){store.setItem(AUTH_STORAGE_KEY,JSON.stringify(row));saved=store.getItem(AUTH_STORAGE_KEY)===JSON.stringify(row);}}catch{}
   onChange();return {saved,remembered:remember&&saved};
  })();pending=task;task.finally(()=>{if(pending===task)pending=null;}).catch(()=>{});return task;
 }
 function invalidate(token){if(active?.token===token)forget();}
 async function logout(){
  const token=getToken();epoch++;forget();if(!token)return {revoked:true};
  try{const response=await fetcher(endpoint('/logout'),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:'{}',signal:AbortSignal.timeout(20000)});return {revoked:response.ok};}catch{return {revoked:false};}
 }
 return {getToken,login,logout,invalidate};
}
