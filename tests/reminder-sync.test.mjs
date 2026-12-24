import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,validate} from '../netlify/functions/reminders-sync.cjs';

const url='https://myplanner.netlify.app';
const dev='https://development--myplanner.netlify.app';
const email='owner@example.test';
const data={tasks:[{id:'r1',title:'Test reminder',date:'2027-01-02',startDate:'2026-12-30',category:'business',details:'',priority:'normal',done:false}],notes:{'2026-12-30':'Test note'}};
function service({origin=url}={}){
 const buckets={production:new Map(),development:new Map()};let sequence=0;
 const shared={
  env:()=>({GOOGLE_REDIRECT_URI:origin+'/.netlify/functions/auth-callback',ALLOWED_GOOGLE_EMAIL:email}),
  cookie:event=>event.headers.cookie, verify:value=>value?{email:value}:null, key:user=>user,
  store:async()=>({get:async user=>user===email?{refresh:true}:null}),
  json:(statusCode,body)=>({statusCode,body})
 };
 const handler=createHandler(shared,{SITE_NAME:'myplanner',URL:url},async scope=>({
  getWithMetadata:async key=>buckets[scope].get(key)??null,
  set:async (key,value,conditions)=>{
   const prior=buckets[scope].get(key);
   if(conditions.onlyIfNew?!!prior:prior?.etag!==conditions.onlyIfMatch)return {modified:false};
   const etag='"'+(++sequence)+'"';
   buckets[scope].set(key,{etag,data:JSON.parse(value)});return {modified:true,etag};
  }
 }));
 return {buckets,call:(method='GET',input,opts={})=>handler({httpMethod:method,rawUrl:(opts.url||origin)+'/.netlify/functions/reminders-sync',headers:{cookie:opts.cookie===false?'':opts.cookie||email,origin:opts.origin||origin,'content-type':'application/json',...(opts.schema2?{'x-planner-notes-schema':'2'}:{})},body:input===undefined?'':JSON.stringify(input)})};
}

test('desktop, iPad and tablet see the same data; stale writes cannot overwrite',async()=>{
 const store=service();
 const orig=await store.call();
 assert.deepEqual(orig.body,{data:null,version:null});
 const saved=await store.call('PUT',{version:null,data});
 assert.equal(saved.statusCode,200);
 const tablet=await store.call(), iPad=await store.call();
 assert.deepEqual(tablet.body,iPad.body);
 assert.deepEqual(tablet.body.data,data);
 const next={...data,tasks:[{...data.tasks[0],done:true}]};
 assert.equal((await store.call('PUT',{version:tablet.body.version,data:next})).statusCode,200);
 assert.equal((await store.call('PUT',{version:iPad.body.version,data})).statusCode,409);
 assert.deepEqual((await store.call()).body.data,next);
 assert.equal((await store.call('PUT',{version:null,data})).statusCode,409);
});
test('signed-in owner only, no cross-origin write, no cross-deployment access',async()=>{
 const store=service({origin:dev});
 assert.equal((await store.call('GET',undefined,{cookie:false})).statusCode,401);
 assert.equal((await store.call('GET',undefined,{cookie:'another@example.test'})).statusCode,401);
 assert.equal((await store.call('PUT',{version:null,data},{origin:url})).statusCode,403);
 assert.equal((await store.call('PUT',{version:null,data},{url})).statusCode,503);
 assert.equal((await store.call('PUT',{version:null,data})).statusCode,200);
 assert.equal(store.buckets.production.size,0);
 assert.equal(store.buckets.development.size,1);
});
test('validation rejects bad dates and avoids storing non-reminder data',()=>{
 assert.throws(()=>validate({...data,events:[]}));
 assert.throws(()=>validate({...data,tasks:[{...data.tasks[0],startDate:'2027-02-30'}]}));
 assert.throws(()=>validate({...data,notes:JSON.parse('{"__proto__":"wrong"}')}));
 assert.throws(()=>validate({...data,tasks:[data.tasks[0],data.tasks[0]]}));
});

test('schema 2 migrates legacy notes without loss, permits multiple notes per day, blocks all stale clients',async()=>{
 const store=service();
 const saved=await store.call('PUT',{version:null,data});
 assert.equal(saved.statusCode,200);
 const day='2026-12-30';
 const initial=await store.call('GET',undefined,{schema2:true});
 assert.deepEqual(initial.body.data,{schema:2,tasks:data.tasks,notes:{[day]:[{id:'legacy-'+day,text:'Test note'}]}});
 const updated={...initial.body.data,notes:{[day]:[...initial.body.data.notes[day],{id:'another-note',text:'Distinct note'}]}};
 const next=await store.call('PUT',{version:initial.body.version,data:updated},{schema2:true});
 assert.equal(next.statusCode,200);
 assert.deepEqual((await store.call('GET',undefined,{schema2:true})).body.data,updated);
 assert.equal((await store.call()).statusCode,409);
 assert.equal((await store.call('PUT',{version:saved.body.version,data})).statusCode,409);
 assert.equal((await store.call('PUT',{version:next.body.version,data})).statusCode,409);
 assert.deepEqual((await store.call('GET',undefined,{schema2:true})).body.data,updated);
 const cleared=await store.call('PUT',{version:next.body.version,data:{...updated,notes:{}}},{schema2:true});
 assert.equal(cleared.statusCode,200);
 assert.equal((await store.call()).statusCode,409);
});
test('new notes reject duplicate ids and legacy-shaped writes on upgraded clients',async()=>{
 const row={schema:2,tasks:data.tasks,notes:{'2026-12-30':[{id:'a',text:'x'}],'2026-12-31':[{id:'a',text:'y'}]}};
 assert.throws(()=>validate(row));
 const store=service();
 assert.equal((await store.call('PUT',{version:null,data},{schema2:true})).statusCode,400);
});
