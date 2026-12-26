import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const fitCode=script.slice(script.indexOf('function reminderFitHeight'),script.indexOf('function monthFitHeight'));
function setup({desktop=true,density='compact',hidden=false,scribble=false,viewport=650,top=150,scroll=0}={}){
 const properties={},root={dataset:{pgpDesktop:String(desktop),pgpDensity:density}},section={dataset:{},classList:{contains:c=>hidden&&c==='hidden'}};
 const columns={getBoundingClientRect:()=>({top:top-scroll}),style:{setProperty:(k,v)=>properties[k]=v,removeProperty:k=>delete properties[k]}};
 const ctx=vm.createContext({$:id=>({reminders:section,reminderColumns:columns}[id]),document:{documentElement:root,body:{classList:{contains:c=>scribble&&c==='scribble-large'}}},window:{innerHeight:viewport,scrollY:scroll,addEventListener(name,fn){assert.equal(name,'resize');this.resize=fn;}}});
 vm.runInContext(fitCode,ctx);
 ctx.fitReminderView();
 return {ctx,root,section,properties};
}
test('Compact desktop reminders use the available viewport and reflow on resize',()=>{
 const {ctx,section,properties}=setup();
 assert.equal(section.dataset.reminderFit,'true');
 assert.equal(properties['--reminders-fit-height'],'438px');
 ctx.window.innerHeight=590;ctx.window.resize();
 assert.equal(properties['--reminders-fit-height'],'378px');
 assert.equal(setup({scroll:100}).properties['--reminders-fit-height'],'438px');
 assert.equal(ctx.reminderFitHeight(400,180),295);
});
test('Tablet, original size, hidden reminders, and large Scribble pad do not use the desktop height',()=>{
 for(const args of [{desktop:false},{density:'standard'},{hidden:true},{scribble:true}]){
  const {section,properties}=setup(args);
  assert.equal(section.dataset.reminderFit,'false');assert.equal(properties['--reminders-fit-height'],undefined);
 }
 const {root,section,properties,ctx}=setup();root.dataset.pgpDensity='standard';ctx.fitReminderView();
 assert.equal(section.dataset.reminderFit,'false');assert.equal(properties['--reminders-fit-height'],undefined);
});
test('Notes and tasks keep their actions; legacy ink is retained under Settings only',()=>{
 const reminders=html.slice(html.indexOf('<section id="reminders"'),html.indexOf('<section id="settings"'));
 for(const id of ['taskFilter','taskList','largeScribble','savedNoteDates','noteDate','newDatedNote','noteEditor','saveSyncedNote','discardSyncedNote','deleteDatedNote','refreshReminderSync'])assert.match(reminders,new RegExp('id="'+id+'"'));
 assert.doesNotMatch(reminders,/href="\/handwriting\.html/);
 const settings=html.slice(html.indexOf('<section id="settings"'),html.indexOf('<div class="foot"'));
 assert.match(settings,/href="\/handwriting\.html\?v=304" id="legacyInkLink"/);
 assert.match(html,/notePickerGrid,\.notePickerGrid>div\{display:contents\}/);
 assert.match(html,/#taskList\{flex:1;min-height:0;overflow:auto/);
 assert.match(html,/#noteEditor\{flex:1 1 auto;min-height:80px;resize:none\}/);
 const densityStyles=html.slice(html.indexOf('/* Desktop Reminders:'),html.indexOf('</style></head><body>'));
 for(const line of densityStyles.split('\n').filter(l=>l.includes('[data-pgp-density="compact"]'))){
  assert.match(line,/body:not\(\.scribble-large\)/);
  assert.match(line,/#reminders\[data-reminder-fit="true"\]/);
 }
});
test('Reminders sizing refreshes when the view, sync message or Scribble mode changes',()=>{
 assert.match(script,/renderCalendar\(\);fitReminderView\(\);/);
 const status=script.slice(script.indexOf('function reminderStatus'),script.indexOf('function hasDeviceReminders'));
 assert.match(status,/fitReminderView\(\);/);
 const scribble=script.slice(script.indexOf('function toggleLargeScribble'),script.indexOf("$('largeScribble').onclick"));
 assert.match(scribble,/if\(typeof fitReminderView==='function'\)fitReminderView\(\)/);
});