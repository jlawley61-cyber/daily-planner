const s = require('./_shared.cjs');
const maxBytes=512*1024;
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='0001-01-01'&&Number.isFinite(Date.parse(v+'T00:00Z'))&&new Date(v+'T00:00Z').toISOString().slice(0,10)===v;
const short=(x,max)=>typeof x==='string'&&x.length<=max;
function validate(input){
 const version2=input?.schema===2;
 if(!obj(input)||Object.keys(input).sort().join(',')!==(version2?'notes,schema,tasks':'notes,tasks')||!Array.isArray(input.tasks)||!obj(input.notes)||input.tasks.length>3000||Object.keys(input.notes).length>3000)throw Error('Invalid reminders.');
 const ids=new Set();
 const tasks=input.tasks.map(t=>{
  if(!obj(t)||!short(t.id,100)||!t.id||ids.has(t.id)||!short(t.title,150)||!t.title.trim()||!day(t.date)||!day(t.startDate)||t.startDate>t.date||
   !['business','personal'].includes(t.category)||!['normal','high','low'].includes(t.priority)||!short(t.details,16000)||typeof t.done!=='boolean')throw Error('A reminder has invalid fields.');
  ids.add(t.id);
  const {id,title,date,startDate,category,priority,details,done}=t;return {id,title,date,startDate,category,priority,details,done};
 });
 const notes={},noteIds=new Set();let noteCount=0;
 for(const [k,v] of Object.entries(input.notes)){
  if(!day(k))throw Error('A dated note is invalid.');
  if(!version2){
   if(!short(v,16000))throw Error('A dated note is invalid or too long.');
   if(v)notes[k]=v;
   continue;
  }
  if(!Array.isArray(v))throw Error('Invalid note entries.');
  const entries=v.map(n=>{
   if(++noteCount>3000||!obj(n)||Object.keys(n).sort().join(',')!=='id,text'||!short(n.id,100)||!/^[-a-zA-Z0-9]+$/.test(n.id)||noteIds.has(n.id)||!short(n.text,16000)||!n.text)throw Error('Invalid note entry.');
   noteIds.add(n.id);return {id:n.id,text:n.text};
  });
  if(entries.length)notes[k]=entries;
 }
 return version2?{schema:2,tasks,notes}:{tasks,notes};
}
function upgrade(data){
 const checked=validate(data);
 if(checked.schema===2)return checked;
 return validate({schema:2,tasks:checked.tasks,notes:Object.fromEntries(Object.entries(checked.notes).map(([day,text])=>[day,[{id:'legacy-'+day,text}]]))});
}
function deploymentScope(config,env,rawUrl){
 const origin=new URL(env.GOOGLE_REDIRECT_URI).origin;
 if(new URL(rawUrl).origin!==origin)return null;
 if(config.NETLIFY_DEV==='true'&&/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin))return 'local';
 const site=config.SITE_NAME;
 if(typeof site!=='string'||!/^[-a-z0-9]+$/.test(site))return null;
 if(origin==='https://development--'+site+'.netlify.app')return 'development';
 if(config.URL&&origin===new URL(config.URL).origin)return 'production';
 return null;
}
async function getRemindersStore(scope){
 const {getStore}=await import('netlify-blobs-reminders');
 return getStore({name:'planner-reminders-v1-'+scope,consistency:'strong'});
}
const tag=x=>typeof x==='string'&&x.length>0&&x.length<=256&&/^[!-~]+$/.test(x);
function createHandler(shared=s,config=process.env,openStore=getRemindersStore){
 return async event=>{
  const method=event.httpMethod;
  if(method!=='GET'&&method!=='PUT')return shared.json(405,{error:'Method not allowed.'},{Allow:'GET, PUT'});
  try{
   const env=shared.env(), scope=deploymentScope(config,env,event.rawUrl);
   if(!scope)return shared.json(503,{error:'Reminder sync is not enabled for this deployment.'});
   const session=shared.verify(shared.cookie(event,shared.COOKIE));
   if(!session||typeof session.email!=='string'||session.email.toLowerCase()!==env.ALLOWED_GOOGLE_EMAIL.toLowerCase())return shared.json(401,{error:'Connect your Google Calendar account in Settings to use reminder sync.'});
   const key=shared.key(session.email);
   const saved=await (await shared.store()).get(key,{type:'json',consistency:'strong'});
   if(!saved?.refresh)return shared.json(401,{error:'Reconnect your Google Calendar account to use reminder sync.'});
   const store=await openStore(scope);
   const headers=Object.fromEntries(Object.entries(event.headers??{}).map(([k,v])=>[k.toLowerCase(),v]));
   const version2=headers['x-planner-notes-schema']==='2';
   const oldClient=()=>shared.json(409,{error:'A newer planner has saved multiple-note data. Reopen the latest planner before editing reminders.'});
   if(method==='GET'){
    const row=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
    if(row?.data&&!tag(row.etag))return shared.json(503,{error:'Could not confirm the reminder sync version.'});
    if(!version2&&row?.data?.schema===2)return oldClient();
    return row?.data?shared.json(200,{version:row.etag,data:version2?upgrade(row.data):validate(row.data)}):shared.json(200,{version:null,data:null});
   }
   if(headers.origin!==new URL(env.GOOGLE_REDIRECT_URI).origin||headers['sec-fetch-site']==='cross-site')
    return shared.json(403,{error:'Open the planner directly to save reminders.'});
   if(headers['content-type']?.split(';')[0]!=='application/json')return shared.json(415,{error:'JSON required.'});
   if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>maxBytes)return shared.json(413,{error:'Reminders are too large to sync.'});
   let data, version;
   try{
    const payload=JSON.parse(event.body);version=payload.version;
    if(version!==null&&!tag(version))throw Error('The sync version is invalid.');
    data=validate(payload.data);
    if((data.schema===2)!==version2)throw Error('Invalid note schema.');
   }catch(error){return shared.json(400,{error:'Check the reminder details and try again.'});}
   // A legacy tab cannot write over an upgraded row, even if it knows the latest ETag.
   // The conditional set also prevents a race between this check and a concurrent upgrade.
   if(!version2){
    const current=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
    if(current?.data?.schema===2)return oldClient();
   }
   const result=await store.set(key,JSON.stringify(data),version===null?{onlyIfNew:true}:{onlyIfMatch:version});
   if(result.modified===false)return shared.json(409,{error:'Another device saved changes first. Refresh before trying again.'});
   if(result.modified!==true||!tag(result.etag))return shared.json(503,{error:'Save could not be confirmed. Refresh before trying again.'});
   return shared.json(200,{version:result.etag,data});
  }catch{return shared.json(503,{error:'Reminder sync is temporarily unavailable.'});}
 };
}
exports.handler=createHandler();
exports.createHandler=createHandler;
exports.validate=validate;
