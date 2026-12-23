'use strict';
const $=id=>document.getElementById(id),canvas=$('paper'),ctx=canvas.getContext('2d');
const empty=()=>({text:'',strokes:[]}),clone=v=>JSON.parse(JSON.stringify(v));
let data=empty(),date='',version=null,loaded=false,busy=false,dirty=false,mode='pen',active=null,history=[],future=[],frame=0,focusMode=false,fitPage=false,priorScroll=0,imageUrl=null,imageDate=null,recognitionGeneration=0;
function localDay(){let d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function status(s){$('status').textContent=s;$('focusStatus').textContent=s;$('focusStatus').title=s;}
function update(){
 $('save').disabled=!loaded||busy||!dirty||!!active;$('convert').disabled=!loaded||busy||!!active||!data.strokes.length;$('undo').disabled=!loaded||busy||!history.length||!!active;$('redo').disabled=!loaded||busy||!future.length||!!active;
 $('focusPad').disabled=busy||!!active;$('date').disabled=busy||!!active;$('saved').disabled=busy||!!active;$('refresh').disabled=busy||!!active;$('download').disabled=busy||(!loaded&&!dirty);$('clear').disabled=!loaded||busy||!data.strokes.length||!!active;
 $('transcript').disabled=!loaded||busy;$('dirty').textContent=dirty?'Unsaved changes':'';updateSection();
}
function paintStrokes(context,strokes){
 context.lineCap='round';context.lineJoin='round';
 for(const s of strokes){
  context.strokeStyle=s.color;context.fillStyle=s.color;context.lineWidth=s.width;const p=s.points;context.beginPath();
  if(p.length===2){context.arc(p[0],p[1],s.width/2,0,Math.PI*2);context.fill();continue;}
  context.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2)context.lineTo(p[i],p[i+1]);context.stroke();
 }
}
function draw(){frame=0;ctx.clearRect(0,0,1000,1400);paintStrokes(ctx,data.strokes);}
function recognitionBounds(strokes){
 let left=1000,top=1400,right=0,bottom=0;
 for(const s of strokes)for(let i=0;i<s.points.length;i+=2){
 const [x,y]=[s.points[i],s.points[i+1]];left=Math.min(left,x-s.width);right=Math.max(right,x+s.width);top=Math.min(top,y-s.width);bottom=Math.max(bottom,y+s.width);
 }
 const margin=24;return {left:Math.floor(left-margin),top:Math.floor(top-margin),width:Math.max(1,Math.ceil(right-left+2*margin)),height:Math.max(1,Math.ceil(bottom-top+2*margin))};
}
function closeRecognition(){
 recognitionGeneration++;if(imageUrl)URL.revokeObjectURL(imageUrl);imageUrl=null;imageDate=null;$('recognitionPanel').hidden=true;$('recognitionImage').removeAttribute('src');$('openImage').removeAttribute('href');$('saveImage').removeAttribute('href');$('recognitionStatus').textContent='';
}
function showRecognition(){
 if(!loaded||busy||active||!data.strokes.length)return;
 closeRecognition();if(focusMode)$('focusPad').onclick();
 const bounds=recognitionBounds(data.strokes),scale=2,preview=document.createElement('canvas');preview.width=bounds.width*scale;preview.height=bounds.height*scale;
 const c=preview.getContext('2d');c.fillStyle='white';c.fillRect(0,0,preview.width,preview.height);
 c.setTransform(scale,0,0,scale,-bounds.left*scale,-bounds.top*scale);paintStrokes(c,data.strokes);
 const selectedDate=date,generation=recognitionGeneration;preview.toBlob(blob=>{
 if(!blob||date!==selectedDate||generation!==recognitionGeneration)return;
 if(imageUrl)URL.revokeObjectURL(imageUrl);imageUrl=URL.createObjectURL(blob);imageDate=selectedDate;
 $('recognitionImage').src=imageUrl;$('openImage').href=imageUrl;$('saveImage').href=imageUrl;$('saveImage').download='handwriting-'+date+'.png';
 $('recognitionPanel').hidden=false;$('recognitionStatus').textContent='Touch and hold the image to select recognized words.';
 $('recognitionPanel').scrollIntoView({block:'start',behavior:'auto'});
 },'image/png');
}
$('convert').onclick=showRecognition;$('closeImage').onclick=closeRecognition;
$('pasteText').onclick=async()=>{
 if(!imageUrl||imageDate!==date||busy)return;
 const selectedDate=date;
 try{
 const copied=await navigator.clipboard.readText();
 if(date!==selectedDate||imageDate!==date)return;
 if(!copied.trim())throw Error('Clipboard empty');
 const combined=data.text?data.text+'\n'+copied:copied;
 if(combined.length>16000){$('recognitionStatus').textContent='Text is too long. Paste a smaller selection.';return;}
 data.text=combined;$('transcript').value=combined;changed();$('recognitionStatus').textContent='Text added below. Review it and save your note.';$('transcript').focus();$('transcript').scrollIntoView({block:'center',behavior:'auto'});
 }catch{$('recognitionStatus').textContent='Tap and hold in the typed notes field and choose Paste.';$('transcript').focus();}
};
function redraw(){if(!frame)frame=requestAnimationFrame(draw);}
function changed(){dirty=true;redraw();update();}
function checkpoint(){if(imageUrl)closeRecognition();history.push(clone(data.strokes));if(history.length>40)history.shift();future=[];}
function point(e){const r=active?.rect||canvas.getBoundingClientRect();return [Math.max(0,Math.min(1000,Math.round((e.clientX-r.left)*1000/r.width))),Math.max(0,Math.min(1400,Math.round((e.clientY-r.top)*1400/r.height)))];}
function nearSegment(px,py,ax,ay,bx,by,r){
 const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/l)):0;return Math.hypot(px-ax-t*dx,py-ay-t*dy)<=r;
}
function eraseAt(x,y){
 data.strokes=data.strokes.filter(s=>{const p=s.points,r=16+s.width/2;if(p.length===2)return Math.hypot(x-p[0],y-p[1])>r;for(let i=2;i<p.length;i+=2)if(nearSegment(x,y,p[i-2],p[i-1],p[i],p[i+1],r))return false;return true;});
}
function totalPoints(){return data.strokes.reduce((n,s)=>n+s.points.length/2,0);}
canvas.addEventListener('pointerdown',e=>{
 if(!loaded||busy||active||e.button!==0||($('penOnly').checked&&e.pointerType==='touch'))return;e.preventDefault();
 if(mode==='pen'&&(data.strokes.length>=500||totalPoints()>=18000)){status('This page is full. Save the note or download a backup.');return;}
 checkpoint();const p=point(e);active={id:e.pointerId,mode,last:p,count:totalPoints(),rect:canvas.getBoundingClientRect()};
 try{canvas.setPointerCapture(e.pointerId)}catch{}
 if(mode==='pen'){const s={color:$('color').value,width:Number($('width').value),points:p};data.strokes.push(s);active.stroke=s;active.count++;}
 else eraseAt(...p);changed();
});
canvas.addEventListener('pointermove',e=>{
 if(!active||active.id!==e.pointerId)return;e.preventDefault();
 const events=typeof e.getCoalescedEvents==='function'?e.getCoalescedEvents():[];for(const ev of events.length?events:[e]){
 const p=point(ev);if(Math.hypot(p[0]-active.last[0],p[1]-active.last[1])<1.5)continue;
 if(active.mode==='pen'){if(active.count>=18000){status('Page full. Save your note.');break;}active.stroke.points.push(...p);active.count++;}
 else {const dx=p[0]-active.last[0],dy=p[1]-active.last[1],n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/8));for(let i=1;i<=n;i++)eraseAt(active.last[0]+dx*i/n,active.last[1]+dy*i/n);}
 active.last=p;
 }redraw();
});
function end(e){if(active&&active.id===e.pointerId){active=null;update();}}
for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,end);
canvas.addEventListener('contextmenu',e=>e.preventDefault());
// Older iPad/Safari touch scrolling may occur despite pointer events. Suppress
// native pan/zoom inside this one drawing surface, leaving the rest scrollable.
for(const type of ['touchstart','touchmove','touchend','touchcancel','gesturestart','gesturechange','gestureend']){
 canvas.addEventListener(type,e=>{if(e.cancelable)e.preventDefault();},{passive:false});
}
function updateSection(){
 const box=$('paperWrap');const max=Math.max(0,(box.scrollHeight||0)-(box.clientHeight||0));
 $('prevSection').disabled=!focusMode||fitPage||busy||!!active||box.scrollTop<=1||!max;
 $('nextSection').disabled=!focusMode||fitPage||busy||!!active||box.scrollTop>=max-1||!max;
 $('fitPage').disabled=busy||!!active;
 $('sectionInfo').textContent=fitPage||!max?'Whole page':Math.min(100,Math.round((box.scrollTop||0)/max*100))+'% down';
}
function pageSection(direction){
 if(!focusMode||fitPage||active||busy)return;const box=$('paperWrap');
 const max=Math.max(0,box.scrollHeight-box.clientHeight);box.scrollTop=Math.max(0,Math.min(max,box.scrollTop+direction*Math.max(1,Math.round(box.clientHeight*.8))));updateSection();
}
$('prevSection').onclick=()=>pageSection(-1);$('nextSection').onclick=()=>pageSection(1);
$('fitPage').onclick=()=>{
 if(!focusMode||active||busy)return;fitPage=!fitPage;
 if(fitPage)document.body.classList.add('fit-page');else document.body.classList.remove('fit-page');
 $('fitPage').setAttribute('aria-pressed',String(fitPage));$('fitPage').textContent=fitPage?'Wider writing pad':'Fit whole page';
 $('paperWrap').scrollTop=0;updateSection();
};
$('focusPad').onclick=()=>{
 if(active||busy)return;
 focusMode=!focusMode;
 if(focusMode){priorScroll=window.scrollY;document.body.classList.add('writing-mode');$('focusPad').textContent='Exit writing mode';$('paperWrap').scrollTop=0;}
 else{document.body.classList.remove('writing-mode');document.body.classList.remove('fit-page');fitPage=false;$('fitPage').setAttribute('aria-pressed','false');$('fitPage').textContent='Fit whole page';$('paperWrap').scrollTop=0;$('focusPad').textContent='Open steady writing mode';window.scrollTo(0,priorScroll);}
 redraw();update();
};
window.addEventListener('resize',()=>{if(!active)updateSection();});
function setMode(m){mode=m;$('pen').setAttribute('aria-pressed',String(m==='pen'));$('erase').setAttribute('aria-pressed',String(m==='erase'));}
$('pen').onclick=()=>setMode('pen');$('erase').onclick=()=>setMode('erase');
$('undo').onclick=()=>{if(!history.length)return;if(imageUrl)closeRecognition();future.push(clone(data.strokes));data.strokes=history.pop();changed();};
$('redo').onclick=()=>{if(!future.length)return;if(imageUrl)closeRecognition();history.push(clone(data.strokes));data.strokes=future.pop();changed();};
$('clear').onclick=()=>{if(confirm('Clear all handwritten ink on this page? You can undo before saving.')){checkpoint();data.strokes=[];changed();}};
$('transcript').oninput=()=>{data.text=$('transcript').value;changed();};
const endpoint='/.netlify/functions/ink-notes';
async function call(path='',opts={}){
 const response=await fetch(endpoint+path,{cache:'no-store',credentials:'same-origin',...opts});
 const body=await response.json();if(!response.ok)throw Error(body.error||'Unable to reach handwriting sync.');return body;
}
async function dates(){try{const out=await call();$('saved').replaceChildren(new Option('Choose a date...',''),...out.dates.map(d=>new Option(d,d)));$('saved').value=out.dates.includes(date)?date:'';}catch(e){status(e.message+' The selected page is not changed.');}}
async function loadDate(next,force=false){
 if(busy||active)return;
 if(dirty&&!confirm('Discard unsaved changes to this note? Download a backup first if you want to keep them.')){$('date').value=date;$('saved').value=date;return;}
 busy=true;update();status('Loading handwritten note...');
 try{const out=await call('?date='+encodeURIComponent(next));version=out.version;data=out.data;date=next;closeRecognition();loaded=true;dirty=false;history=[];future=[];$('date').value=date;$('transcript').value=data.text;$('paperWrap').scrollTop=0;redraw();status(version?'Saved handwritten note loaded.':'No handwritten note yet. Write on the page and save.');await dates();}
 catch(e){status(e.message);$('date').value=date||next;$('saved').value=date;}
 finally{busy=false;update();}
}
$('date').onchange=()=>{if($('date').value)void loadDate($('date').value);else $('date').value=date;};
$('saved').onchange=()=>{if($('saved').value)void loadDate($('saved').value);};
$('refresh').onclick=()=>void loadDate(date||$('date').value);
$('save').onclick=async()=>{
 if(!loaded||!dirty||busy||active)return;
 busy=true;update();status('Saving handwriting...');
 try{const out=await call('?date='+encodeURIComponent(date),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version,data})});version=out.version;data=out.data;dirty=false;history=[];future=[];status('Handwritten note synced.');await dates();}
 catch(e){status(e.message+' Your draft is still here.');}
 finally{busy=false;update();}
};
$('download').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({date,...data,version:1},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='handwritten-note-'+(date||localDay())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('back').onclick=e=>{if(dirty&&!confirm('Leave without saving this handwritten note?'))e.preventDefault();};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
$('date').value=localDay();update();void loadDate($('date').value);
