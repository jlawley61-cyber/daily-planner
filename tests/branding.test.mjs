import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const ink=readFileSync(new URL('../public/handwriting.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
test('PGP wordmark and icon are local, accessible assets',()=>{
 assert.match(html,/<title>PGP<\/title>/);
 assert.match(html,/<img[^>]+src="\/pgp-logo.svg"[^>]+alt="PGP"/);
 assert.match(html,/<link rel="icon"[^>]+href="\/pgp-icon.svg"/);
 assert.match(readFileSync(new URL('../public/pgp-logo.svg',import.meta.url),'utf8'),/>PGP<\/text>/);
 assert.match(readFileSync(new URL('../public/pgp-icon.svg',import.meta.url),'utf8'),/>PGP<\/text>/);
 assert.match(ink,/<title>Handwritten notes · PGP<\/title>/);
 assert.doesNotMatch(html,/My Daily Planner/);
});
test('Work is the visible category while the stored business value remains compatible',()=>{
 for(const id of ['eventCategory','calFilter','taskCategory','taskFilter']){
  const select=html.match(new RegExp('<select id="'+id+'"[^>]*>(.*?)<\\/select>','s'))?.[1];
  assert.ok(select,id);
  assert.match(select,/<option value="business">Work<\/option>/);
  assert.match(select,/<option value="personal">Personal<\/option>/);
 }
 const eventRow=script.slice(script.indexOf('function eventRow('),script.indexOf('function validPlannerDate'));
 const ctx=vm.createContext({safeCalendarUrl:()=>null,isPastEvent:()=>false,esc:v=>String(v),formatTime:v=>v});
 vm.runInContext(eventRow,ctx);
 const base={title:'Example',category:'business',date:'2026-12-24'};
 assert.match(ctx.eventRow(base),/class="tag business">Work<\/span>/);
 assert.match(ctx.eventRow({...base,category:'personal'}),/class="tag personal">Personal<\/span>/);
 assert.match(script,/category:\$\('eventCategory'\)\.value/);
});
