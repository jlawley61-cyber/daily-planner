import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('large Scribble mode keeps existing note date, text and textarea',()=>{
 assert.equal([...source.matchAll(/<textarea\b[^>]*id="noteEditor"/g)].length,1);
 const code=source.slice(source.indexOf('function toggleLargeScribble(force)'),source.indexOf("$('largeScribble').onclick"));assert(code.includes('classList.toggle'));
 const classes=new Set(),fields={noteDate:{value:'2026-12-23'},noteEditor:{value:'Original draft'},noteStatus:{},largeScribble:{setAttribute(){},textContent:''},scribbleLabel:{}};
 const context={document:{body:{classList:{contains:v=>classes.has(v),toggle:(v,on)=>on?classes.add(v):classes.delete(v)}}},$:id=>fields[id],validPlannerDate:v=>v==='2026-12-23',dateFmt:v=>v};
 vm.createContext(context);vm.runInContext(code+'\ntoggleLargeScribble();',context);
 assert(classes.has('scribble-large'));assert.equal(fields.noteEditor.value,'Original draft');assert.equal(fields.noteDate.value,'2026-12-23');assert.equal(fields.largeScribble.textContent,'Exit large Scribble pad');
 vm.runInContext('toggleLargeScribble(false)',context);assert(!classes.has('scribble-large'));assert.equal(fields.noteEditor.value,'Original draft');assert.equal(fields.noteDate.value,'2026-12-23');
 fields.noteDate.value='';vm.runInContext('toggleLargeScribble()',context);assert(!classes.has('scribble-large'));
});
test('native text field keeps existing note input and save handlers; prevents automatic refresh during editing',()=>{
 assert.match(source,/<textarea[^>]*id="noteEditor"[^>]*maxlength="16000"/);
 assert.match(source,/\$\('noteEditor'\)\.oninput=/);
 assert.match(source,/\$\('saveSyncedNote'\)\.onclick=async/);
 assert.match(source,/if\(syncBusy\|\|\(!manual&&\(noteDirty\|\|document\.activeElement===\$\('noteEditor'\)/);
 assert.match(source,/if\(document\.querySelector\('dialog\[open\]'\)\|\|\(!manual&&\(noteDirty\|\|document\.activeElement===\$\('noteEditor'\)/);
});
