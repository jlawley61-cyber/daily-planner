import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const init=script.slice(script.indexOf('function initDesktopDensity()'),script.indexOf('let deviceReminders='));
function setup({desktop=true,touch=false,platform='Win32',stored=null}={}){
 const choice={value:''},root={dataset:{}},writes=[];
 function query(matches){return {matches,listen:null,addEventListener(name,fn){assert.equal(name,'change');this.listen=fn},change(v){this.matches=v;this.listen()}};}
 const desktopQuery=query(desktop),touchQuery=query(touch);
 const ctx=vm.createContext({window:{matchMedia:q=>q.includes('min-width')?desktopQuery:touchQuery},navigator:{platform},document:{documentElement:root},$:id=>{assert.equal(id,'desktopDensity');return choice},localStorage:{getItem:key=>{assert.equal(key,'pgpDesktopDensityV1');return stored},setItem:(key,value)=>{writes.push([key,value])}}});
 vm.runInContext(init,ctx);
 return {choice,root,writes,desktopQuery,touchQuery};
}
test('Desktop defaults to compact layout with a reversible device-local setting',()=>{
 const {choice,root,writes}=setup();
 assert.equal(root.dataset.pgpDesktop,'true');assert.equal(root.dataset.pgpDensity,'compact');assert.equal(choice.value,'compact');
 choice.value='standard';choice.onchange();assert.equal(root.dataset.pgpDensity,'standard');assert.deepEqual(writes,[['pgpDesktopDensityV1','standard']]);
 choice.value='compact';choice.onchange();assert.equal(root.dataset.pgpDensity,'compact');
 assert.equal(setup({stored:'standard'}).root.dataset.pgpDensity,'standard');
});
test('Tablet, phone and tablet with attached mouse retain original density',()=>{
 for(const args of [{desktop:false,touch:true,platform:'MacIntel'},{desktop:true,touch:true,platform:'MacIntel'},{desktop:true,touch:true,platform:'Linux armv8l'},{desktop:false,touch:true,platform:'Linux armv8l',stored:'standard'}]){
  const {root,writes}=setup(args);assert.equal(root.dataset.pgpDesktop,'false');assert.equal(root.dataset.pgpDensity,'standard');assert.deepEqual(writes,[]);
 }
});
test('Windows desktop with a touch screen remains compact; narrow windows restore original density without saving',()=>{
 const {root,desktopQuery,writes}=setup({touch:true});
 assert.equal(root.dataset.pgpDesktop,'true');assert.equal(root.dataset.pgpDensity,'compact');
 desktopQuery.change(false);assert.equal(root.dataset.pgpDensity,'standard');assert.equal(root.dataset.pgpDesktop,'false');
 desktopQuery.change(true);assert.equal(root.dataset.pgpDensity,'compact');assert.equal(root.dataset.pgpDesktop,'true');
 assert.deepEqual(writes,[]);
});
test('Layout changes are gated to desktop compact mode and leave large Scribble unscaled',()=>{
 const block=html.slice(html.indexOf('/* A smaller desktop layout;'),html.indexOf('/* Keep all weeks visible'));
 assert.match(block,/@media screen and \(min-width:851px\) and \(hover:hover\) and \(pointer:fine\)/);
 assert.match(block,/\.shell\{grid-template-columns:205px minmax\(0,1fr\)\}/);
 assert.match(block,/\.day\{min-height:94px;padding:6px\}/);
 const lines=block.split('\n').filter(l=>l.includes('[data-pgp-density="compact"]'));
 assert.ok(lines.length>=20);
 for(const l of lines)assert.match(l,/body:not\(\.scribble-large\)/);
 assert.match(html,/<select id="desktopDensity"/);
 assert.match(html,/#desktopLayoutSettings\{display:none\}/);
});