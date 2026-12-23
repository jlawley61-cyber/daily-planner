import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,validate} from '../netlify/functions/ink-notes.cjs';
const owner='owner@example.test',prod='https://planner.netlify.app',dev='https://development--planner.netlify.app',date='2026-12-23';
const data={text:'Scribble test',strokes:[{color:'#17243a',width:4,points:[10,20,20,30]}]};
function service(origin=dev){
 const buckets={production:new Map(),development:new Map()};let seq=0;
 const shared={env:()=>({GOOGLE_REDIRECT_URI:origin+'/auth-callback',ALLOWED_GOOGLE_EMAIL:owner}),cookie:e=>e.headers.cookie,verify:v=>v?{email:v}:null,key:v=>v,store:async()=>({get:async()=>({refresh:true})}),json:(statusCode,body)=>({statusCode,body})};
 const handler=createHandler(shared,{SITE_NAME:'planner',URL:prod},async scope=>({
  list:async({prefix})=>({blobs:[...buckets[scope].keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}),
  getWithMetadata:async key=>buckets[scope].get(key)??null,
  set:async(key,value,condition)=>{const prior=buckets[scope].get(key);if(condition.onlyIfNew?!!prior:prior?.etag!==condition.onlyIfMatch)return {modified:false};const etag='"'+(++seq)+'"';buckets[scope].set(key,{etag,data:JSON.parse(value)});return {modified:true,etag};}
 }));
 return {buckets,call:(method='GET',payload,opts={})=>handler({httpMethod:method,rawUrl:(opts.url||origin)+'/ink-notes'+(opts.date===null?'':'?date='+(opts.date||date)),headers:{cookie:opts.user===null?'':opts.user||owner,origin:opts.origin||origin,'content-type':'application/json'},body:payload?JSON.stringify(payload):''})};
}
test('ink and typed text sync by date, with concurrent-write protection',async()=>{
 const s=service();assert.deepEqual((await s.call()).body,{version:null,data:{text:'',strokes:[]}});
 const r=await s.call('PUT',{version:null,data});assert.equal(r.statusCode,200);
 const second=await s.call();assert.deepEqual(second.body.data,data);
 assert.deepEqual((await s.call('GET',null,{date:null})).body.dates,[date]);
 assert.equal((await s.call('PUT',{version:second.body.version,data:{...data,text:'updated'}})).statusCode,200);
 assert.equal((await s.call('PUT',{version:r.body.version,data})).statusCode,409);
 assert.equal((await s.call('PUT',{version:null,data})).statusCode,409);
 assert.equal((await s.call()).body.data.text,'updated');assert.equal(s.buckets.production.size,0);
});
test('blocks anonymous, wrong user, cross-origin and cross-deployment access',async()=>{
 const s=service();assert.equal((await s.call('GET',null,{user:null})).statusCode,401);assert.equal((await s.call('GET',null,{user:'other@example.test'})).statusCode,401);
 assert.equal((await s.call('PUT',{version:null,data},{origin:prod})).statusCode,403);assert.equal((await s.call('GET',null,{url:prod})).statusCode,503);
 assert.equal((await s.call('PUT',{version:null,data},{date:'2026-02-30'})).statusCode,400);
});
test('rejects invalid or oversized ink',()=>{
 assert.deepEqual(validate(data),data);for(const stroke of [{...data.strokes[0],points:[-1,3]},{...data.strokes[0],color:'<script>'},{...data.strokes[0],points:[5]},{...data.strokes[0],width:40},{...data.strokes[0],points:Array(36002).fill(0)}])assert.throws(()=>validate({...data,strokes:[stroke]}));
});
