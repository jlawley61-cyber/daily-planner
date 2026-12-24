import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const notes=script.slice(script.indexOf('function noteEntries'),script.indexOf('function showSavedNoteDays'));
const commit=script.slice(script.indexOf('async function commitReminders('),script.indexOf("$('enableReminderSync').onclick"));
const handler=script.slice(script.indexOf("$('deleteDatedNote').onclick=async"),script.indexOf('// The editor'));
const day='2026-12-24',otherDay='2026-12-25';
function setup({shared=true,confirmed=true,fail=false,dirty=false,busy=false,stale=false,single=false}={}){
 const fields=Object.fromEntries(['noteEditor','noteDate','savedNoteDates','newDatedNote','saveSyncedNote','discardSyncedNote','deleteDatedNote','noteStatus'].map(id=>[id,{disabled:false}]));
 fields.noteDate.value=day;
 const db={tasks:[{id:'task-1'}],notes:{[day]:[{id:'keep',text:'Keep me'},{id:'delete',text:'Delete me'}],[otherDay]:[{id:'other',text:'Other date'}]}};
 if(single)db.notes[day]=[db.notes[day][1]];
 const ctx=vm.createContext({$:id=>fields[id],db,sharedActive:shared,sharedVersion:'etag-1',selectedNoteId:'delete',newNoteMode:false,deviceReminders:{tasks:db.tasks,notes:db.notes},needsSharedRefresh:stale,noteDirty:dirty,syncBusy:busy,deletingNote:false,validPlannerDate:()=>true,confirm(message){assert.match(message,/Other notes on this date will remain/);ctx.confirmCalls++;return confirmed;},confirmCalls:0,writes:0,localSaves:0,save(){ctx.localSaves++},render(){},reminderStatus(){},showNote(){for(const field of ['noteEditor','noteDate','savedNoteDates','newDatedNote','deleteDatedNote'])fields[field].disabled=false;},async writeReminders(next,version){ctx.writes++;assert.equal(version,'etag-1');assert.equal(fields.noteDate.disabled,true);assert.equal(fields.savedNoteDates.disabled,true);assert.equal(fields.noteEditor.disabled,true);if(fail)throw Error('Another device saved changes first.');return {version:'etag-2',data:next};},applyShared(payload){ctx.db=payload.data;ctx.sharedVersion=payload.version;ctx.needsSharedRefresh=false;}});
 vm.runInContext(notes+commit+handler,ctx);
 return {ctx,fields};
}
test('Delete note is an explicit, selection-aware action',()=>{
 assert.match(html,/<button[^>]+id="deleteDatedNote"[^>]*>Delete note<\/button>/);
 assert.match(script,/deleteDatedNote'\)\.disabled=noteDirty\|\|deletingNote\|\|!hasSelectedNote/);
});
test('Confirmed note deletion syncs precisely the selected ID',async()=>{
 const {ctx,fields}=setup();
 await fields.deleteDatedNote.onclick();
 assert.equal(ctx.writes,1);assert.equal(ctx.db.notes[day].length,1);assert.equal(ctx.db.notes[day][0].id,'keep');assert.equal(ctx.db.notes[otherDay][0].id,'other');assert.equal(ctx.db.tasks.length,1);assert.equal(ctx.sharedVersion,'etag-2');assert.equal(fields.noteDate.disabled,false);assert.equal(fields.noteStatus.textContent,'Note deleted and synced.');
});
test('Deleting the last note removes only its empty date',async()=>{
 const {ctx,fields}=setup({single:true});await fields.deleteDatedNote.onclick();
 assert.equal(Object.hasOwn(ctx.db.notes,day),false);assert.equal(ctx.db.notes[otherDay][0].id,'other');
});
test('Device-only note deletion persists the local reminder list',async()=>{
 const {ctx,fields}=setup({shared:false});await fields.deleteDatedNote.onclick();
 assert.equal(ctx.localSaves,1);assert.equal(ctx.writes,0);assert.equal(ctx.db.notes[day][0].id,'keep');assert.equal(ctx.deviceReminders.notes[day][0].id,'keep');assert.equal(fields.noteStatus.textContent,'Note deleted.');
});
test('Cancellation, unsaved drafts, busy sync and stale sync do not write',async()=>{
 for(const opts of [{confirmed:false},{dirty:true},{busy:true},{stale:true}]){
  const {ctx,fields}=setup(opts);await fields.deleteDatedNote.onclick();
  assert.equal(ctx.writes,0);assert.equal(ctx.db.notes[day].length,2);
  if(opts.stale)assert.match(fields.noteStatus.textContent,/Refresh reminders/);
 }
});
test('A concurrent change keeps current notes intact until refresh',async()=>{
 const {ctx,fields}=setup({fail:true});await fields.deleteDatedNote.onclick();
 assert.equal(ctx.db.notes[day].length,2);assert.equal(ctx.selectedNoteId,'delete');assert.equal(ctx.needsSharedRefresh,true);assert.equal(ctx.deletingNote,false);assert.match(fields.noteStatus.textContent,/Deletion could not be confirmed/);
});