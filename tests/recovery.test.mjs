import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/index.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0];
new vm.Script(source);
const requestCode=source.slice(source.indexOf('async function request('),source.indexOf('function disconnected('));
test('HTML login page gives a useful error; JSON still works',async()=>{
 const ctx=vm.createContext({AbortController,setTimeout,clearTimeout,fetch:async()=>({status:401,json:async()=>{throw SyntaxError('Unexpected token <')}})});
 vm.runInContext(requestCode,ctx);
 await assert.rejects(ctx.request('/test'),/access has expired.*unsaved note/);
 ctx.fetch=async()=>({status:404,json:async()=>{throw SyntaxError('Unexpected token <')}});
 await assert.rejects(ctx.request('/test'),/HTTP 404/);
 ctx.fetch=async()=>({status:401,json:async()=>({error:'Reconnect your Google Calendar account'})});
 assert.equal((await ctx.request('/test')).d.error,'Reconnect your Google Calendar account');
});
const noteFunctions=source.slice(source.indexOf('function noteEntries'),source.indexOf('function showSavedNoteDays'));
const refreshCode=source.slice(source.indexOf('async function refreshReminders('),source.indexOf('async function writeReminders('));
const date='2026-12-24';
function setup(remote,status=200){
 const fields={noteDate:{value:date},noteEditor:{value:'Draft in progress'},noteStatus:{}};
 const ctx=vm.createContext({syncBusy:false,noteDirty:true,document:{activeElement:fields.noteEditor,querySelector:()=>null},$:id=>fields[id],request:async()=>({r:{status,ok:status===200},d:remote}),reminderEndpoint:'/sync',sharedActive:true,joinedReminders:true,needsSharedRefresh:true,sharedReady:null,sharedVersion:'old',selectedNoteId:'first',draftOriginal:'Old note',db:{tasks:[],notes:{[date]:[{id:'first',text:'Old note'}]}},showNote:()=>{fields.noteEditor.value='OVERWRITTEN'},render(){},reminderStatus(value){ctx.message=value},applyShared(data){ctx.db=data.data;ctx.sharedVersion=data.version;ctx.needsSharedRefresh=false;ctx.applied=true}});
 vm.runInContext(noteFunctions+refreshCode,ctx);return {ctx,fields};
}
test('manual refresh incorporates changes to another note on the same date without losing draft',async()=>{
 const {ctx,fields}=setup({version:'new',data:{schema:2,tasks:[],notes:{[date]:[{id:'first',text:'Old note'},{id:'second',text:'Other device'}]}}});
 await ctx.refreshReminders(true);assert.equal(ctx.sharedVersion,'new');assert.equal(ctx.needsSharedRefresh,false);assert.equal(fields.noteEditor.value,'Draft in progress');assert.match(fields.noteStatus.textContent,/draft is still here/);
});
test('same-note conflict blocks save; draft stays intact',async()=>{
 const {ctx,fields}=setup({version:'new',data:{schema:2,tasks:[],notes:{[date]:[{id:'first',text:'Different text'}]}}});
 await ctx.refreshReminders(true);assert.equal(ctx.applied,undefined);assert.equal(ctx.needsSharedRefresh,true);assert.equal(fields.noteEditor.value,'Draft in progress');assert.match(fields.noteStatus.textContent,/another device/);
});
test('expired Google session clears remote list but not editor draft',async()=>{
 const {ctx,fields}=setup({error:'Reconnect'},401);
 await ctx.refreshReminders(true);assert.equal(ctx.needsSharedRefresh,true);assert.equal(fields.noteEditor.value,'Draft in progress');assert.match(ctx.message,/Connect Google Calendar/);
});
test('automatic refresh does not touch an active draft',async()=>{
 const {ctx,fields}=setup({version:'new',data:{schema:2,tasks:[],notes:{[date]:[{id:'first',text:'Old note'}]}}});
 await ctx.refreshReminders();assert.equal(ctx.applied,undefined);assert.equal(fields.noteEditor.value,'Draft in progress');
});
