import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const js=fs.readFileSync(new URL('../public/handwriting.js',import.meta.url),'utf8');
const wait=()=>new Promise(r=>setImmediate(r));
function ui(shared){
 const el=new Map(),events={};
 function node(id){
  if(!el.has(id))el.set(id,{value:id==='width'?'4':id==='color'?'#17243a':'',checked:false,disabled:false,textContent:'',scrollTop:0,scrollHeight:1400,clientHeight:800,events:{},addEventListener(name,fn){this.events[name]=fn;},setAttribute(){},removeAttribute(key){delete this[key];},scrollIntoView(){},focus(){},replaceChildren(){},toBlob(fn){fn({test:true});},getContext(){return {clearRect(){},fillRect(){},setTransform(){},beginPath(){},moveTo(){},lineTo(){},arc(){},fill(){},stroke(){}};},getBoundingClientRect(){return {left:0,top:0,width:800,height:1120};},setPointerCapture(){}});
  return el.get(id);
 }
 const classes=new Set();const window={scrollY:100,scrollTo(){},addEventListener(name,fn){events[name]=fn;}};
 let images=0;const sandbox={URL:{createObjectURL:()=>`blob:test-${++images}`,revokeObjectURL(){}},navigator:{clipboard:{readText:async()=> 'recognized sample'}},document:{createElement:()=>node('renderImage'),getElementById:node,body:{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}}},window,requestAnimationFrame(fn){setImmediate(fn);return 1;},fetch:async(url,opts={})=>{
  const d=new URL(url,'https://test').searchParams.get('date');
  if(!d)return {ok:true,json:async()=>({dates:[...shared.keys()]})};
  const row=shared.get(d);
  if(opts.method==='PUT'){
   const b=JSON.parse(opts.body);if((row?.version||null)!==b.version)return {ok:false,json:async()=>({error:'Another device has changed this note.'})};
   shared.set(d,{version:String(Number(row?.version||0)+1),data:b.data});
  }
  return {ok:true,json:async()=>JSON.parse(JSON.stringify(shared.get(d)||{version:null,data:{text:'',strokes:[]}}))};
 },Option:function(text,value){this.value=value;},confirm:()=>true,console};
 vm.createContext(sandbox);vm.runInContext(js,sandbox);
 const pointer=(event,x,y,type='touch')=>node('paper').events[event]({pointerId:7,button:0,pointerType:type,clientX:x,clientY:y,preventDefault(){}});
 return {node,pointer,classes};
}
test('touch stylus fallback draws, undo/redo, eraser and desktop reload preserve ink',async()=>{
 const shared=new Map(),ipad=ui(shared);await wait();await wait();assert.equal(ipad.node('save').disabled,true);
 ipad.pointer('pointerdown',40,40);ipad.pointer('pointermove',100,100);ipad.pointer('pointerup',100,100);assert.equal(ipad.node('save').disabled,false);
 ipad.node('undo').onclick();assert.equal(ipad.node('redo').disabled,false);ipad.node('redo').onclick();
 ipad.node('transcript').value='text from Scribble';ipad.node('transcript').oninput();await ipad.node('save').onclick();
 assert.equal(shared.size,1);assert.deepEqual([...shared.values()][0].data.strokes[0].points,[50,50,125,125]);
 const desktop=ui(shared);await wait();await wait();assert.equal(desktop.node('transcript').value,'text from Scribble');
 desktop.node('erase').onclick();desktop.pointer('pointerdown',40,40,'mouse');desktop.pointer('pointerup',40,40,'mouse');await desktop.node('save').onclick();assert.equal([...shared.values()][0].data.strokes.length,0);
 ipad.node('transcript').value='stale text';ipad.node('transcript').oninput();await ipad.node('save').onclick();assert.match(ipad.node('status').textContent,/Another device/);assert.equal(ipad.node('transcript').value,'stale text');
});
test('pen-only option blocks touch but accepts a reported pen',async()=>{
 const shared=new Map(),ipad=ui(shared);await wait();await wait();ipad.node('penOnly').checked=true;
 ipad.pointer('pointerdown',40,40);ipad.pointer('pointerup',40,40);assert.equal(ipad.node('save').disabled,true);
 ipad.pointer('pointerdown',40,40,'pen');ipad.pointer('pointerup',40,40,'pen');await ipad.node('save').onclick();assert.equal([...shared.values()][0].data.strokes.length,1);
});

test('steady writing mode locks layout and suppresses native touch scroll',async()=>{
 const shared=new Map(),ipad=ui(shared);await wait();await wait();
 ipad.node('focusPad').onclick();assert(ipad.classes.has('writing-mode'));assert.equal(ipad.node('focusPad').textContent,'Exit writing mode');
 let blocked=0;for(const ev of ['touchstart','touchmove','touchend','gesturestart','gesturechange'])ipad.node('paper').events[ev]({cancelable:true,preventDefault(){blocked++;}});assert.equal(blocked,5);
 ipad.pointer('pointerdown',40,40);ipad.node('paper').getBoundingClientRect=()=>({left:0,top:200,width:800,height:1120});
 ipad.pointer('pointermove',100,100);ipad.pointer('pointerup',100,100);await ipad.node('save').onclick();
 assert.deepEqual([...shared.values()][0].data.strokes[0].points,[50,50,125,125]);
 ipad.node('focusPad').onclick();assert(!ipad.classes.has('writing-mode'));
});

test('full-width mode moves only by explicit up/down controls and preserves page coordinates',async()=>{
 const box=ui(new Map());await wait();await wait();box.node('focusPad').onclick();assert.equal(box.node('nextSection').disabled,false);
 box.node('nextSection').onclick();assert.equal(box.node('paperWrap').scrollTop,600);assert.equal(box.node('nextSection').disabled,true);
 box.pointer('pointerdown',40,40);box.node('prevSection').onclick();assert.equal(box.node('paperWrap').scrollTop,600);box.pointer('pointerup',40,40);
 box.node('prevSection').onclick();assert.equal(box.node('paperWrap').scrollTop,0);
 box.node('fitPage').onclick();assert(box.classes.has('fit-page'));assert.equal(box.node('nextSection').disabled,true);
 box.node('fitPage').onclick();assert(!box.classes.has('fit-page'));assert.equal(box.node('nextSection').disabled,false);
});

test('recognition image is generated locally and copied text preserves original ink',async()=>{
 const shared=new Map(),box=ui(shared);await wait();await wait();
 box.pointer('pointerdown',40,40);box.pointer('pointermove',100,100);box.pointer('pointerup',100,100);
 box.node('transcript').value='original text';box.node('transcript').oninput();
 box.node('convert').onclick();assert.equal(box.node('recognitionPanel').hidden,false);assert.match(box.node('recognitionImage').src,/^blob:/);
 assert.equal(shared.size,0);await box.node('pasteText').onclick();assert.equal(box.node('transcript').value,'original text\nrecognized sample');
 await box.node('save').onclick();const record=[...shared.values()][0].data;assert.equal(record.text,'original text\nrecognized sample');assert.equal(record.strokes.length,1);
});
