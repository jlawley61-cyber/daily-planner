import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const source=html.split('<script>')[1].split('</script>')[0];
new vm.Script(source);
const functions=source.slice(source.indexOf('function validPlannerDate'),source.indexOf('function taskRow'))
  +source.slice(source.indexOf('function validateBackup'),source.indexOf("$('importButton').onclick"));
const context=vm.createContext();
vm.runInContext(functions,context);
const {validateBackup,reminderState,reminderStart,remindersOn}=context;
const base={id:'t',title:'Send report',date:'2026-12-20',category:'business',details:'retain this',priority:'high',done:false};
const note={'2026-12-19':'Existing daily note'};
const appointment={id:'a',title:'Meeting',date:'2026-12-19',category:'personal',start:'09:00',end:'10:00',location:'Office',details:''};
test('2.1 backups retain existing notes, appointments and task details',()=>{
 const result=validateBackup({events:[appointment],tasks:[base],notes:note});
 const parsed=JSON.parse(JSON.stringify(result));
 assert.deepEqual(parsed.events,[appointment]);
 assert.deepEqual(parsed.notes,{'2026-12-19':[{id:'legacy-2026-12-19',text:'Existing daily note'}]});
 assert.deepEqual(parsed.tasks,[{...base,startDate:base.date}]);
 assert.equal(reminderStart(base),base.date);
});
test('multi-day reminders span both endpoints and become overdue after the last day',()=>{
 const task={...base,startDate:'2026-12-18'};
 assert.deepEqual(['17','18','19','20','21'].map(d=>reminderState(task,'2026-12-'+d)),['upcoming','active','active','due','overdue']);
 assert.equal(reminderState({...task,done:true},'2026-12-21'),'completed');
 assert.equal(remindersOn([task],'2026-12-18','all').length,1);
 assert.equal(remindersOn([task],'2026-12-20','business').length,1);
 assert.equal(remindersOn([task],'2026-12-21','all').length,0);
 assert.equal(remindersOn([task],'2026-12-19','personal').length,0);
});
test('2.2 backup preserves date ranges and rejects a reversed or invalid range',()=>{
 const task={...base,startDate:'2026-12-18'};
 const saved=validateBackup({events:[appointment],tasks:[task],notes:note,version:2});
 assert.equal(saved.tasks[0].startDate,task.startDate);
 for(const startDate of ['2026-12-21','2026-02-30',''])assert.throws(()=>validateBackup({events:[],tasks:[{...base,startDate}],notes:{}}),/Invalid planner backup/);
});

test('saved-note picker lists the newest nonblank note dates, independent of today',()=>{
 const index=source.slice(source.indexOf('function normalizeNotes'),source.indexOf('function showSavedNoteDays'));
 vm.runInContext(index,context);
 const result=context.savedNoteDays(context.normalizeNotes({'2026-12-01':'First','2026-12-18':'Windows test','2026-02-30':'Invalid'}));
 assert.deepEqual(Array.from(result),['2026-12-18','2026-12-01']);
});

test('multiple note IDs keep separate same-date notes and legacy backup text',()=>{
 const day='2026-12-19';
 const initial=context.normalizeNotes(note);
 const added=context.updatedNotes(initial,day,'second-id','Another note');
 assert.deepEqual(JSON.parse(JSON.stringify(added)),{[day]:[{id:'legacy-'+day,text:'Existing daily note'},{id:'second-id',text:'Another note'}]});
 assert.equal(context.countDatedNotes(added),2);
 const edited=context.updatedNotes(added,day,'second-id','Edited second note');
 assert.equal(context.noteText(edited,day,'legacy-'+day),'Existing daily note');
 assert.equal(context.noteText(edited,day,'second-id'),'Edited second note');
 const restored=validateBackup({events:[appointment],tasks:[base],notes:edited,version:3});
 assert.deepEqual(JSON.parse(JSON.stringify(restored.notes)),JSON.parse(JSON.stringify(edited)));
 const deleted=context.updatedNotes(edited,day,'second-id','');
 assert.equal(context.countDatedNotes(deleted),1);
 assert.equal(context.noteText(deleted,day,'legacy-'+day),'Existing daily note');
});
