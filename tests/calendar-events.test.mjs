import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../netlify/functions/calendar-events.cjs',import.meta.url),'utf8');
const entry=readFileSync(new URL('../netlify/functions/calendar-events.js',import.meta.url),'utf8');

const primary='primary@example.test';
const work='work@example.test';
const holiday='en.usa#holiday@group.v.calendar.google.com';
const official='en.usa.official#holiday@group.v.calendar.google.com';
const unchecked='unselected@example.test';
const absent='not-selected@example.test';
const hidden='hidden@example.test';
const deleted='deleted@example.test';

const calendars=[
 {id:primary,primary:true,selected:true,accessRole:'owner'},
 {id:work,selected:true,accessRole:'owner'},
 {id:holiday,selected:true,accessRole:'reader'},
 {id:official,selected:true,accessRole:'reader'},
 {id:unchecked,selected:false,accessRole:'reader'},
 {id:absent,accessRole:'reader'},
 {id:hidden,selected:true,hidden:true,accessRole:'reader'},
 {id:deleted,selected:true,deleted:true,accessRole:'reader'}
];
const allDay=(id,title,start='2026-12-25',end='2026-12-26')=>({id,summary:title,start:{date:start},end:{date:end}});
const timed=(id,title)=>({id,summary:title,etag:'abc',organizer:{self:true},start:{dateTime:'2026-12-25T15:00:00-06:00'},end:{dateTime:'2026-12-25T16:00:00-06:00'}});
const events={
 [primary]:[timed('meeting-a','Meeting'),timed('meeting-b','Meeting'),allDay('personal','Christmas Day'),allDay('personal2','Christmas Day')],
 [work]:[timed('work-meeting','Meeting'),allDay('office','Christmas Day')],
 [holiday]:[allDay('christmas','Christmas Day'),allDay('newyear','New Year’s Day','2027-01-01','2027-01-02')],
 [official]:[allDay('christmas-copy',' christmas  day '),allDay('different-end','Christmas Day','2026-12-25','2026-12-27'),allDay('different-date','Christmas Day','2027-12-25','2027-12-26')],
};
async function launch({authenticated=true,method='GET'}={}){
 const requests=[];
 const access=async()=>authenticated?{token:'mock-token'}:null;
 const stub={access,json:(statusCode,body,headers={})=>({statusCode,headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)})};
 async function fetch(url,options){
  const target=new URL(url);
  assert.equal(options.headers.Authorization,'Bearer mock-token');
  if(target.pathname.endsWith('/calendarList')){
   return {ok:true,json:async()=>({items:target.searchParams.get('pageToken')?calendars.slice(4):calendars.slice(0,4),nextPageToken:target.searchParams.get('pageToken')?undefined:'calendar-page-2'})};
  }
  const calendarId=decodeURIComponent(target.pathname.split('/')[4]);
  requests.push(calendarId);
  assert.ok(Object.hasOwn(events,calendarId),'Unselected/hidden/deleted calendar should not be requested: '+calendarId);
  let data={items:events[calendarId]};
  if(calendarId===primary){
   data=target.searchParams.get('pageToken')?{items:[events[primary][0]]}:{...data,nextPageToken:'event-page-2'};
  }
  return {ok:true,json:async()=>data};
 }
 const backend={exports:{}};
 vm.runInNewContext(source,{require:()=>stub,module:backend,exports:backend.exports,URL,Intl,Date,fetch,console});
 const wrapper={exports:{}};
 vm.runInNewContext(entry,{require:()=>backend.exports,module:wrapper,exports:wrapper.exports,URL,Response,Object});
 const result=await wrapper.exports.default(new Request('https://planner.example.test/.netlify/functions/calendar-events',{method}));
 return {status:result.status,body:await result.json(),requests};
}
test('calendar endpoint imports only selected visible calendars and honors pagination',async()=>{
 const {status,body,requests}=await launch();
 assert.equal(status,200);
 assert.equal(body.calendarCount,4);
 assert.deepEqual(requests,[primary,primary,work,holiday,official]);
 assert.equal(body.events.filter(e=>e.googleEventId==='meeting-a').length,1,'same source ID across pages is not duplicated');
});
test('identical holiday subscriptions display one event but unrelated calendar entries remain',async()=>{
 const {body}=await launch();
 const items=body.events;
 assert.equal(items.filter(e=>e.googleEventId==='christmas').length,1);
 assert.equal(items.filter(e=>e.googleEventId==='christmas-copy').length,0);
 assert.equal(items.filter(e=>['personal','personal2','office'].includes(e.googleEventId)).length,3);
 assert.equal(items.filter(e=>e.title==='Meeting').length,3);
 assert.equal(items.find(e=>e.googleEventId==='meeting-a').editable,true);
 assert.equal(items.find(e=>e.googleEventId==='christmas').editable,false);
 assert.ok(items.some(e=>e.googleEventId==='different-end'));
 assert.ok(items.some(e=>e.googleEventId==='different-date'));
 assert.ok(items.some(e=>e.googleEventId==='newyear'));
});
test('calendar access and HTTP method guards remain active',async()=>{
 const denied=await launch({authenticated:false});
 assert.equal(denied.status,401);
 assert.equal(denied.requests.length,0);
 const wrong=await launch({method:'POST'});
 assert.equal(wrong.status,405);
 assert.equal(wrong.requests.length,0);
});
