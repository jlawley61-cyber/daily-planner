import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const code=script.slice(script.indexOf('function monthFitHeight'),script.indexOf("$('prev').onclick"));
const key=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
function setup({month=4,desktop=true,density='compact',mode='month',hidden=false,viewport=650,top=140,scroll=0}={}){
 const added=new Set(),props={},section={dataset:{},classList:{contains:x=>hidden&&x==='hidden'}};
 const day=key(new Date(2026,month,1));
 const body={innerHTML:'',querySelector(sel){
  if(!this.innerHTML.includes('class="calendar"'))return null;
  return {dataset:{weeks:this.innerHTML.match(/data-weeks="(\d+)"/)[1]},classList:{toggle:(c,on)=>on?added.add(c):added.delete(c)},style:{setProperty:(k,v)=>props[k]=v,removeProperty:k=>delete props[k]},getBoundingClientRect:()=>({top:top-scroll})};
 }};
 const fields={calendar:section,calBody:body,calMode:{value:mode},calFilter:{value:'all'},calTitle:{}};
 const root={dataset:{pgpDesktop:String(desktop),pgpDensity:density}};
 const events=Array.from({length:5},(_,i)=>({id:'e'+i,title:'Appointment '+i,date:day,start:'09:00',category:'personal'}));
 const ctx=vm.createContext({$:id=>fields[id],document:{documentElement:root},window:{innerHeight:viewport,scrollY:scroll,addEventListener(type,fn){assert.equal(type,'resize');this.resize=fn;}},cursor:new Date(2026,month,1,12),allEvents:()=>events,dayKey:key,today:()=>day,remindersOn:(_t,d)=>d===day?[{id:'r'}]:[],db:{tasks:[]},monthReminders:()=>'',esc:String,isPastEvent:()=>false,formatTime:String,dateFmt:String,dayReminders:()=>'',eventRow:e=>e.title});
 vm.runInContext(code,ctx);ctx.renderCalendar();return {ctx,body,added,props,section,fields,root};
}
test('All four, five and six calendar weeks fit the available desktop space',()=>{
 for(const [month,weeks] of [[1,4],[11,5],[4,6]]){
  const {body,added,props,section}=setup({month});
  assert.equal((body.innerHTML.match(/<div class="day /g)||[]).length,weeks*7);
  assert.match(body.innerHTML,new RegExp('data-weeks="'+weeks+'"'));
  assert.equal(added.has('month-fitted'),true);assert.equal(section.dataset.monthFit,'true');
  assert.ok(parseInt(props['--month-fit-height'])<=650-140-70);
  assert.ok(parseInt(props['--month-fit-height'])>=20+weeks*37);
 }
});
test('A shorter window reflows the grid, and current scroll does not affect fit',()=>{
 const normal=setup({viewport:650,top:140,scroll:0});
 const scrolled=setup({viewport:650,top:140,scroll:120});
 assert.equal(normal.props['--month-fit-height'],scrolled.props['--month-fit-height']);
 normal.ctx.window.innerHeight=550;normal.ctx.window.resize();
 assert.ok(parseInt(normal.props['--month-fit-height'])<parseInt(scrolled.props['--month-fit-height']));
 assert.equal(normal.ctx.monthFitHeight(300,150,6),20+6*37); // preserves a usable cell in very short windows
 assert.equal(normal.ctx.monthFitHeight(1200,140,6),20+6*87); // never stretches beyond compact maximum
});
test('Tablet, original layout, hidden calendar and week view never use desktop fitting',()=>{
 for(const opts of [{desktop:false},{density:'standard'},{hidden:true},{mode:'week'}]){
  const {added,section,props}=setup(opts);
  assert.equal(added.has('month-fitted'),false);assert.equal(section.dataset.monthFit,'false');
  assert.equal(props['--month-fit-height'],undefined);
 }
});
test('Every compact date opens the full day, with busy-day item counts and scrolling',()=>{
 const {body}=setup({month:4});
 assert.equal((body.innerHTML.match(/class="month-more month-day-open"/g)||[]).length,42);
 assert.match(body.innerHTML,/aria-label="Open day 2026-05-01, 6 items"/);
 assert.match(body.innerHTML,/class="month-day-total">6 items/);
 assert.match(body.innerHTML,/\+2 more/);
 assert.match(script,/closest\('\.month-more'\)/);
 assert.match(html,/\.month-day-open\{display:none\}/);
 assert.match(html,/\.month-day-entries\{display:contents\}/);
 assert.match(html,/\.month-fitted \.month-day-entries\{display:block;min-height:0;flex:1;overflow-y:auto/);
});