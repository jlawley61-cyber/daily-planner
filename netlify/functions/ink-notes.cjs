const s=require('./_shared.cjs');
const maxBytes=300*1024;
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='0001-01-01'&&Number.isFinite(Date.parse(v+'T00:00Z'))&&new Date(v+'T00:00Z').toISOString().slice(0,10)===v;
const tag=v=>typeof v==='string'&&v.length>0&&v.length<=256&&/^[!-~]+$/.test(v);
const colors=['#17243a','#204ca0','#9b302b','#27684a'];
function validate(v){
 if(!obj(v)||typeof v.text!=='string'||v.text.length>16000||!Array.isArray(v.strokes)||v.strokes.length>500)throw Error('Invalid handwriting note.');
 let points=0;
 const strokes=v.strokes.map(st=>{
  if(!obj(st)||!colors.includes(st.color)||![2,4,7].includes(st.width)||!Array.isArray(st.points)||!st.points.length||st.points.length%2!==0)throw Error('Invalid ink.');
  points+=st.points.length/2;
  if(points>18000||!st.points.every((p,i)=>Number.isInteger(p)&&p>=0&&p<=(i%2?1400:1000)))throw Error('Invalid or too much ink.');
  return {color:st.color,width:st.width,points:st.points};
 });
 return {text:v.text,strokes};
}
function deploymentScope(config,env,url){
 const origin=new URL(env.GOOGLE_REDIRECT_URI).origin;
 if(url.origin!==origin)return null;
 if(config.NETLIFY_DEV==='true'&&/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin))return 'local';
 const site=config.SITE_NAME;
 if(typeof site!=='string'||!/^[-a-z0-9]+$/.test(site))return null;
 if(origin==='https://development--'+site+'.netlify.app')return 'development';
 if(config.URL&&origin===new URL(config.URL).origin)return 'production';
 return null;
}
async function openInkStore(scope){
 const {getStore}=await import('netlify-blobs-reminders');
 return getStore({name:'planner-ink-v1-'+scope,consistency:'strong'});
}
function createHandler(shared=s,config=process.env,openStore=openInkStore){
 return async event=>{
  const method=event.httpMethod;
  if(!['GET','PUT'].includes(method))return shared.json(405,{error:'Method not allowed.'},{Allow:'GET, PUT'});
  try{
   const env=shared.env(),url=new URL(event.rawUrl),scope=deploymentScope(config,env,url);
   if(!scope)return shared.json(503,{error:'Handwriting sync is unavailable here.'});
   const session=shared.verify(shared.cookie(event,shared.COOKIE));
   if(!session||typeof session.email!=='string'||session.email.toLowerCase()!==env.ALLOWED_GOOGLE_EMAIL.toLowerCase())return shared.json(401,{error:'Connect Google Calendar in Planner Settings first.'});
   const key=shared.key(session.email),prefix=key+'/';
   const saved=await(await shared.store()).get(key,{type:'json',consistency:'strong'});
   if(!saved?.refresh)return shared.json(401,{error:'Reconnect Google Calendar first.'});
   const store=await openStore(scope),date=url.searchParams.get('date');
   if(method==='GET'&&date===null){
    const {blobs}=await store.list({prefix});
    return shared.json(200,{dates:blobs.map(b=>b.key.slice(prefix.length)).filter(day).sort().reverse()});
   }
   if(!day(date))return shared.json(400,{error:'Choose a valid date.'});
   const recordKey=prefix+date;
   if(method==='GET'){
    const row=await store.getWithMetadata(recordKey,{type:'json',consistency:'strong'});
    if(!row)return shared.json(200,{version:null,data:{text:'',strokes:[]}});
    if(!tag(row.etag))return shared.json(503,{error:'Unable to confirm note version.'});
    return shared.json(200,{version:row.etag,data:validate(row.data)});
   }
   const headers=Object.fromEntries(Object.entries(event.headers??{}).map(([k,v])=>[k.toLowerCase(),v]));
   if(headers.origin!==url.origin||headers['sec-fetch-site']==='cross-site')return shared.json(403,{error:'Open the planner directly to save.'});
   if(headers['content-type']?.split(';')[0]!=='application/json')return shared.json(415,{error:'JSON required.'});
   if(event.isBase64Encoded||typeof event.body!=='string'||Buffer.byteLength(event.body)>maxBytes)return shared.json(413,{error:'This page is too large. Download a backup first.'});
   let data,version;
   try{const body=JSON.parse(event.body);version=body.version;if(version!==null&&!tag(version))throw Error();data=validate(body.data);}
   catch{return shared.json(400,{error:'This note is invalid or too large.'});}
   const result=await store.set(recordKey,JSON.stringify(data),version===null?{onlyIfNew:true}:{onlyIfMatch:version});
   if(result.modified===false)return shared.json(409,{error:'Another device has changed this note. Download your draft before reloading.'});
   if(result.modified!==true||!tag(result.etag))return shared.json(503,{error:'Save could not be confirmed. Download your draft.'});
   return shared.json(200,{version:result.etag,data});
  }catch{return shared.json(503,{error:'Handwriting sync temporarily unavailable.'});}
 };
}
exports.handler=createHandler();
exports.createHandler=createHandler;
exports.validate=validate;
