import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGenerationLogin,AUTH_STORAGE_KEY} from './generation-login.mjs';
const config={apiBase:'https://service.example/api'},password='TEST-ONLY-password',token='A'.repeat(43);
const memory=()=>{const rows=new Map([['vocab-v01','TEST original learning data']]);return {rows,getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)};};
test('simple password exchanges for a session; refresh restores without sending the password again',async()=>{
 const local=memory(),session=memory(),calls=[];let time=100000;
 const fetcher=async(url,options)=>{calls.push({url,options});return Response.json({token,expiresAt:time+12*3600000});};
 const a=createGenerationLogin(config,{local,session,fetcher,now:()=>time});await a.login(password,false);
 assert.equal(a.getToken(),token);assert.equal(calls.length,1);assert.equal(calls[0].url,config.apiBase+'/login');assert.equal(JSON.parse(calls[0].options.body).password,password);
 assert(!JSON.stringify([...local.rows,...session.rows]).includes(password));assert.equal(local.getItem(AUTH_STORAGE_KEY),null);assert(session.getItem(AUTH_STORAGE_KEY));
 const restored=createGenerationLogin(config,{local,session,fetcher,now:()=>time});assert.equal(restored.getToken(),token);assert.equal(calls.length,1);
 time+=12*3600000;assert.equal(restored.getToken(),'');assert.equal(session.getItem(AUTH_STORAGE_KEY),null);assert.equal(session.getItem('vocab-v01'),'TEST original learning data');
});
test('remembering is opt-in and saves only a bounded session, never a password or learning-record changes',async()=>{
 const local=memory(),session=memory(),now=()=>100000;const fetcher=async()=>Response.json({token,expiresAt:now()+7*86400000});
 const a=createGenerationLogin(config,{local,session,fetcher,now});await a.login(password,true);
 assert(local.getItem(AUTH_STORAGE_KEY));assert.equal(session.getItem(AUTH_STORAGE_KEY),null);assert.equal(createGenerationLogin(config,{local,session:memory(),fetcher,now}).getToken(),token);
 await a.logout();assert.equal(a.getToken(),'');assert.equal(local.getItem(AUTH_STORAGE_KEY),null);assert.equal(local.getItem('vocab-v01'),'TEST original learning data');
});
test('wrong password, untrusted endpoint and malformed login response cannot create a usable login',async()=>{
 for(const response of [()=>Response.json({code:'LOGIN_FAILED'},{status:401}),()=>Response.json({code:'LOGIN_RATE_LIMIT'},{status:429}),()=>Response.json({token:'short',expiresAt:200000})]){
  const local=memory(),session=memory(),a=createGenerationLogin(config,{local,session,fetcher:async()=>response(),now:()=>100000});await assert.rejects(()=>a.login(password,false));assert.equal(a.getToken(),'');assert.equal(local.getItem(AUTH_STORAGE_KEY),null);assert.equal(session.getItem(AUTH_STORAGE_KEY),null);
 }
 const a=createGenerationLogin({apiBase:'http://unsafe.example/api'},{local:memory(),session:memory(),fetcher:()=>assert.fail('unsafe password destination')});await assert.rejects(()=>a.login(password,false));
});
test('a stale denied request cannot sign out a newer login; logout cannot be undone by a late login response',async()=>{
 const local=memory(),session=memory();let number=0,resolve;
 const a=createGenerationLogin(config,{local,session,now:()=>100000,fetcher:async()=>Response.json({token:(++number===1?'A':'B').repeat(43),expiresAt:200000})});
 await a.login(password,false);await a.login(password,false);a.invalidate(token);assert.equal(a.getToken(),'B'.repeat(43));a.invalidate('B'.repeat(43));assert.equal(a.getToken(),'');
 const b=createGenerationLogin(config,{local,session,now:()=>100000,fetcher:()=>new Promise(r=>{resolve=r;})});const pending=b.login(password,false);await b.logout();resolve(Response.json({token,expiresAt:200000}));await assert.rejects(()=>pending);assert.equal(b.getToken(),'');assert.equal(session.getItem(AUTH_STORAGE_KEY),null);
});
test('stale denial, expiry and logout in one tab preserve another tab newer remembered login',async()=>{
 for(const action of ['denial','expiry','logout']){
  const local=memory();let time=100000;
  const make=(letter,ttl)=>createGenerationLogin(config,{local,session:memory(),now:()=>time,fetcher:async url=>Response.json(url.endsWith('/logout')?{loggedOut:true}:{token:letter.repeat(43),expiresAt:time+ttl})});
  const old=make('A',100000);await old.login(password,true);const newer=make('B',200000);await newer.login(password,true);const saved=local.getItem(AUTH_STORAGE_KEY);
  if(action==='denial')old.invalidate('A'.repeat(43));else if(action==='expiry'){time+=100000;assert.equal(old.getToken(),'');}else await old.logout();
  assert.equal(local.getItem(AUTH_STORAGE_KEY),saved,action);assert.equal(make('C',200000).getToken(),'B'.repeat(43),action);assert.equal(local.getItem('vocab-v01'),'TEST original learning data');
 }
});
test('remembered login tolerates a bounded server clock lead but still rejects an excessive expiry',async()=>{
 const time=1000000;
 for(const skew of [-60000,60000]){const local=memory(),session=memory();
  const a=createGenerationLogin(config,{local,session,now:()=>time,fetcher:async()=>Response.json({token,expiresAt:time+skew+7*86400000})});
  await a.login(password,true);assert.equal(a.getToken(),token);assert.equal(createGenerationLogin(config,{local,session:memory(),now:()=>time}).getToken(),token);
 }
 const bad=createGenerationLogin(config,{local:memory(),session:memory(),now:()=>time,fetcher:async()=>Response.json({token,expiresAt:time+7*86400000+6*60000})});await assert.rejects(()=>bad.login(password,true));assert.equal(bad.getToken(),'');
});
