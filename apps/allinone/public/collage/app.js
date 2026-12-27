import {TEMPLATES,RATIOS,clamp,canvasSize,layoutCells,cropImage,drawCollage} from './engine.js';
import {WATERMARK_DEFAULTS,SIZE_LIMITS,normalizeWatermarks,watermarkFontLoadSpec,drawWatermarks,drawWatermarkSelection,watermarkResizeHandle,watermarkHitTest,pointNearHandle,moveWatermark,resizeWatermark} from './watermarks.js';

import {openDraft,writeDraft} from './draft.js';

const $=id=>document.getElementById(id);
const preview=$('preview'),ctx=preview.getContext('2d');
const photos=new Map(),cells=Array.from({length:9},()=>emptyCell());
let template='grid4',ratio='1:1',selected=0,serial=0,generation=0,loading=false,exporting=false,raf=0,drag=null;
let watermarks=[],activeWatermarkId=null,wmDrag=null,wmLayouts=[],fontLoadSeq=0;
const MAX_PHOTOS=24,MAX_PIXELS=32_000_000,MAX_EDGE=2560,downloadUrls=new Set();
const WM_STORE_KEY='collage-watermarks-v1',WM_HIT_TOLERANCE=14;
function emptyCell(){return {photoId:'',zoom:1,focusX:.5,focusY:.5};}
function count(){return TEMPLATES.find(t=>t.id===template).count;}
function status(message,error=false){$('status').textContent=message;$('status').classList.toggle('error',error);}
function options(){return {template,gap:Number($('gap').value)/100,margin:Number($('margin').value)/100,background:$('background').value,cells,photos};}
function requestRender(){if(!raf)raf=requestAnimationFrame(()=>{raf=0;render();});}
function render(){
  const size=canvasSize(ratio,1000);
  if(preview.width!==size.width||preview.height!==size.height){preview.width=size.width;preview.height=size.height;}
  drawCollage(ctx,{...options(),...size});
  wmLayouts=drawWatermarks(ctx,watermarks,preview.width,preview.height);
  const activeLayout=wmLayouts.find(l=>l.mark.id===activeWatermarkId);
  if(activeLayout){
    const cssScale=preview.width/(preview.getBoundingClientRect().width||preview.width);
    drawWatermarkSelection(ctx,activeLayout,watermarkResizeHandle(activeLayout,preview.width,preview.height,cssScale));
  }
  const filled=cells.slice(0,count()).filter(c=>photos.has(c.photoId)).length;
  $('completion').textContent=filled===count()?'照片已就位，可以导出':`还需放入 ${count()-filled} 张照片`;
  $('canvas-info').textContent=`${ratio} · ${TEMPLATES.find(t=>t.id===template).name}`;
  $('export').disabled=filled!==count()||loading||exporting;
  updateSelection();
}
function updateSelection(){
  const outline=$('selection');
  if(activeWatermarkId){outline.hidden=true;return;}
  const r=layoutCells(template,preview.width,preview.height,options().gap,options().margin)[selected];
  if(!r)return;
  const box=preview.getBoundingClientRect(),stage=$('stage').getBoundingClientRect();
  const sx=box.width/preview.width,sy=box.height/preview.height;
  outline.hidden=false;outline.style.left=`${box.left-stage.left+r.x*sx-1}px`;outline.style.top=`${box.top-stage.top+r.y*sy-1}px`;
  outline.style.width=`${r.w*sx}px`;outline.style.height=`${r.h*sy}px`;$('selection-label').textContent=`图片格 ${selected+1}`;
}
function updateCropUI(){
  const c=cells[selected];$('cell-number').textContent=String(selected+1);$('cell-select').value=String(selected);$('photo-select').value=c.photoId;
  for(const [id,key] of [['zoom','zoom'],['focus-x','focusX'],['focus-y','focusY']]){$(id).value=c[key];}
  $('zoom-val').textContent=`${c.zoom.toFixed(2)}×`;$('focus-x-val').textContent=`${Math.round(c.focusX*100)}%`;$('focus-y-val').textContent=`${Math.round(c.focusY*100)}%`;
  const disabled=!photos.has(c.photoId);for(const id of ['zoom','focus-x','focus-y','reset'])$(id).disabled=disabled;
}
function selectCell(i){selected=clamp(i,0,count()-1);if(activeWatermarkId){activeWatermarkId=null;syncWatermarkEditor();}updateCropUI();updateSelection();}
function rebuildCellSelectors(){
  $('cell-select').replaceChildren();$('swap-target').replaceChildren();
  for(let i=0;i<count();i++){for(const id of ['cell-select','swap-target']){const o=document.createElement('option');o.value=String(i);o.textContent=`图片格 ${i+1}`;$(id).append(o);}}
  $('swap-target').value=String((selected+1)%count());$('swap').disabled=count()<2;
}
function assignPhoto(id){cells[selected]={...emptyCell(),photoId:id};updateCropUI();requestRender();}
function renderPhotos(){
  $('photos').replaceChildren();$('photo-select').replaceChildren();
  const empty=document.createElement('option');empty.value='';empty.textContent='暂不放入';$('photo-select').append(empty);
  for(const [id,p] of photos){
    const tile=document.createElement('div');tile.className='photo-tile';
    const button=document.createElement('button');button.className='photo-thumb';button.title=`放入选中图片格：${p.name}`;button.setAttribute('aria-label',button.title);
    const image=document.createElement('img');image.src=p.thumb;image.alt=p.name;button.append(image);button.addEventListener('click',()=>assignPhoto(id));
    const remove=document.createElement('button');remove.className='remove-photo';remove.textContent='×';remove.setAttribute('aria-label',`移除照片 ${p.name}`);remove.addEventListener('click',()=>removePhoto(id));
    const name=document.createElement('small');name.textContent=p.name;tile.append(button,remove,name);$('photos').append(tile);
    const option=document.createElement('option');option.value=id;option.textContent=p.name;$('photo-select').append(option);
  }
  $('photo-count').textContent=`${photos.size} 张`;updateCropUI();requestRender();
}
function removePhoto(id){
  if(cells.some(c=>c.photoId===id)&&!confirm('这张照片已放入拼图，移除后对应图片格将留空。继续吗？'))return;
  photos.get(id)?.image.close?.();photos.delete(id);cells.forEach((c,i)=>{if(c.photoId===id)cells[i]=emptyCell();});renderPhotos();libraryChanged();
}
function usedPixels(){return [...photos.values()].reduce((sum,p)=>sum+p.width*p.height,0);}
function thumbnail(image,w,h){const c=document.createElement('canvas');const scale=Math.min(1,160/Math.max(w,h));c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));const context=c.getContext('2d');context.imageSmoothingQuality='high';context.drawImage(image,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.8);}
async function decode(file){
  let image;
  if(window.createImageBitmap){
    let first;
    try{first=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{}
    if(first){
      const factor=Math.min(1,MAX_EDGE/Math.max(first.width,first.height));
      if(factor<1){try{image=await createImageBitmap(first,{resizeWidth:Math.max(1,Math.round(first.width*factor)),resizeHeight:Math.max(1,Math.round(first.height*factor)),resizeQuality:'high'});}catch{} }
      if(image){first.close();return {image,width:image.width,height:image.height};}
      if(factor===1)return {image:first,width:first.width,height:first.height};
      image=resize(first,first.width,first.height);first.close();return {image,width:image.width,height:image.height};
    }
  }
  const url=URL.createObjectURL(file);
  try{const img=await new Promise((resolve,reject)=>{const el=new Image();el.onload=()=>resolve(el);el.onerror=()=>reject(new Error('图片解码失败'));el.src=url;});image=resize(img,img.naturalWidth,img.naturalHeight);return {image,width:image.width,height:image.height};}finally{URL.revokeObjectURL(url);}
}
function resize(image,w,h){const scale=Math.min(1,MAX_EDGE/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));const context=c.getContext('2d');context.imageSmoothingEnabled=true;context.imageSmoothingQuality='high';context.drawImage(image,0,0,c.width,c.height);return c;}
function addPhoto(p, savedId){
  const id=savedId || `photo-${++serial}`;
  p.thumb=thumbnail(p.image,p.width,p.height);photos.set(id,p);
  if (savedId) return;
  const free=cells.slice(0,count()).findIndex(c=>!c.photoId);
  if(free>=0)cells[free].photoId=id;
}
async function loadFiles(files){
  if(loading){status('照片正在读取，请稍候再添加。',true);return;}
  const version=generation;loading=true;requestRender();let added=0,errors=[];
  try{
    for(const file of files){
      if(version!==generation)break;
      if(photos.size>=MAX_PHOTOS){errors.push('照片库最多容纳 24 张，未读取的照片请分批制作');break;}
      if(!file.type.startsWith('image/')){errors.push(`${file.name} 不是图片`);continue;}
      if(file.size>30*1024*1024){errors.push(`${file.name} 超过 30 MB`);continue;}
      status(`正在读取：${file.name}`);
      try{const p=await decode(file);if(version!==generation){p.image.close?.();break;}if(usedPixels()+p.width*p.height>MAX_PIXELS){p.image.close?.();errors.push(`${file.name} 未加入：照片库已达到内存上限，请移除部分照片后重试`);continue;}addPhoto({...p,name:file.name,file});added++;renderPhotos();}catch{errors.push(`${file.name} 无法读取，请使用 JPG、PNG 或 WebP`);}
    }
    if(version===generation)status(`已加入 ${added} 张照片。${errors.length?errors.join('；'):'未放入画布的照片会保留在照片库，点击缩略图即可选用。'}`,!!errors.length);
  }finally{loading=false;$('files').value='';renderPhotos();if(added && version===generation)libraryChanged();}
}
$('files').addEventListener('change',e=>loadFiles([...e.target.files]));
$('clear').addEventListener('click',()=>{if(photos.size&&!confirm('清空当前照片库与画布？请先导出需要保留的作品。'))return;generation++;photos.forEach(p=>p.image.close?.());photos.clear();cells.forEach((_,i)=>cells[i]=emptyCell());renderPhotos();libraryChanged();status('照片已清空。');});
for(const t of TEMPLATES){
  const button=document.createElement('button');button.className='template-button';button.dataset.template=t.id;button.setAttribute('aria-pressed',String(t.id===template));
  const diagram=document.createElement('span');diagram.className='template-diagram';diagram.setAttribute('aria-hidden','true');
  for(const r of layoutCells(t.id,38,28,.04,0)){const shape=document.createElement('i');Object.assign(shape.style,{left:`${r.x}px`,top:`${r.y}px`,width:`${r.w}px`,height:`${r.h}px`});diagram.append(shape);}
  const label=document.createElement('span');label.textContent=t.name;button.append(diagram,label);button.classList.toggle('active',t.id===template);
  button.addEventListener('click',()=>{template=t.id;selected=Math.min(selected,count()-1);document.querySelectorAll('[data-template]').forEach(b=>{const active=b.dataset.template===template;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});rebuildCellSelectors();updateCropUI();requestRender();});$('templates').append(button);
}
for(const name of Object.keys(RATIOS)){const button=document.createElement('button');button.className='ratio-button';button.textContent=name;button.classList.toggle('active',name===ratio);button.setAttribute('aria-pressed',String(name===ratio));button.addEventListener('click',()=>{ratio=name;$('ratio').value=name;document.querySelectorAll('.ratio-button').forEach(b=>{b.classList.toggle('active',b.textContent===name);b.setAttribute('aria-pressed',String(b.textContent===name));});requestRender();});$('ratios').append(button);}
for(const id of ['gap','margin'])$(id).addEventListener('input',()=>{$(`${id}-val`).textContent=`${Number($(id).value).toFixed(1)}%`;requestRender();});
$('seamless').addEventListener('click',()=>{$('margin').value='0';$('gap').value='0';$('margin-val').textContent='0.0%';$('gap-val').textContent='0.0%';requestRender();status('已切换为无缝拼接：外边距与照片间距均为 0，照片完全贴边。');});
function backgroundChanged(){document.querySelectorAll('[data-color]').forEach(b=>b.classList.toggle('selected',b.dataset.color===$('background').value));requestRender();}
$('background').addEventListener('input',backgroundChanged);document.querySelectorAll('[data-color]').forEach(b=>b.addEventListener('click',()=>{$('background').value=b.dataset.color;backgroundChanged();}));
$('cell-select').addEventListener('change',e=>selectCell(Number(e.target.value)));$('photo-select').addEventListener('change',e=>assignPhoto(e.target.value));
$('swap').addEventListener('click',()=>{const other=Number($('swap-target').value);if(other===selected){status('请选择另一张图片格进行交换。',true);return;}[cells[selected],cells[other]]=[cells[other],cells[selected]];updateCropUI();requestRender();status(`已交换图片格 ${selected+1} 与 ${other+1}。`);});
for(const [id,key] of [['zoom','zoom'],['focus-x','focusX'],['focus-y','focusY']])$(id).addEventListener('input',()=>{cells[selected][key]=Number($(id).value);updateCropUI();requestRender();});
$('reset').addEventListener('click',()=>{cells[selected]={...emptyCell(),photoId:cells[selected].photoId};updateCropUI();requestRender();});
function canvasPoint(e){const r=preview.getBoundingClientRect();return {x:(e.clientX-r.left)*preview.width/r.width,y:(e.clientY-r.top)*preview.height/r.height};}
preview.addEventListener('pointerdown',e=>{
  if(drag||wmDrag||(e.pointerType==='mouse'&&e.button!==0))return;const point=canvasPoint(e);
  const cssScale=preview.width/(preview.getBoundingClientRect().width||preview.width);
  // Watermarks first: the grip resizes size-only, a text hit moves that mark,
  // and a miss clears watermark selection so the photo crop gesture takes over.
  if(activeWatermarkId){
    const layout=wmLayouts.find(l=>l.mark.id===activeWatermarkId);
    if(layout&&pointNearHandle(point,watermarkResizeHandle(layout,preview.width,preview.height,cssScale),1.8)){
      wmDrag={mode:'resize',id:layout.mark.id,pointerId:e.pointerId,startY:e.clientY,startSize:layout.mark.size};
      preview.setPointerCapture(e.pointerId);e.preventDefault();return;
    }
  }
  const hit=watermarkHitTest(wmLayouts,point,WM_HIT_TOLERANCE*cssScale,activeWatermarkId);
  if(hit){
    activeWatermarkId=hit.mark.id;
    wmDrag={mode:'move',id:hit.mark.id,pointerId:e.pointerId,startX:point.x,startY:point.y};
    syncWatermarkEditor();updateSelection();requestRender();
    preview.setPointerCapture(e.pointerId);e.preventDefault();return;
  }
  if(activeWatermarkId){activeWatermarkId=null;syncWatermarkEditor();}
  const rects=layoutCells(template,preview.width,preview.height,options().gap,options().margin),index=rects.findIndex(r=>point.x>=r.x&&point.y>=r.y&&point.x<=r.x+r.w&&point.y<=r.y+r.h);
  if(index<0){updateSelection();requestRender();return;}selectCell(index);const c=cells[index],p=photos.get(c.photoId);if(!p)return;
  const r=rects[index],crop=cropImage(p.width,p.height,r.w,r.h,c.zoom,c.focusX,c.focusY);
  drag={pointer:e.pointerId,index,start:point,fx:c.focusX,fy:c.focusY,r,crop,iw:p.width,ih:p.height};preview.setPointerCapture(e.pointerId);e.preventDefault();
});
preview.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.pointer)return;const p=canvasPoint(e),d=drag,c=cells[d.index];c.focusX=d.iw-d.crop.sw>1?clamp(d.fx-(p.x-d.start.x)*d.crop.sw/d.r.w/(d.iw-d.crop.sw),0,1):.5;c.focusY=d.ih-d.crop.sh>1?clamp(d.fy-(p.y-d.start.y)*d.crop.sh/d.r.h/(d.ih-d.crop.sh),0,1):.5;updateCropUI();requestRender();});
preview.addEventListener('pointermove',e=>{
  if(wmDrag&&e.pointerId===wmDrag.pointerId){
    const mark=watermarks.find(m=>m.id===wmDrag.id);
    if(!mark){wmDrag=null;return;}
    const point=canvasPoint(e);
    if(wmDrag.mode==='resize'){
      // Vertical grip motion changes size only; x/y stay frozen.
      Object.assign(mark,resizeWatermark(mark,wmDrag.startSize,e.clientY-wmDrag.startY));
      mark.size=Math.round(mark.size*10)/10;
    }else{
      Object.assign(mark,moveWatermark(mark,point.x-wmDrag.startX,point.y-wmDrag.startY,preview.width,preview.height));
    }
    syncWatermarkEditor();requestRender();return;
  }
  if(drag||wmDrag)return;
  // Hover affordance: grip, movable text, or the plain crop cursor.
  const point=canvasPoint(e),cssScale=preview.width/(preview.getBoundingClientRect().width||preview.width);
  let cursor='';
  if(activeWatermarkId){
    const layout=wmLayouts.find(l=>l.mark.id===activeWatermarkId);
    if(layout&&pointNearHandle(point,watermarkResizeHandle(layout,preview.width,preview.height,cssScale),1.8))cursor='nwse-resize';
  }
  if(!cursor&&watermarkHitTest(wmLayouts,point,WM_HIT_TOLERANCE*cssScale,activeWatermarkId))cursor='grab';
  if(preview.style.cursor!==cursor)preview.style.cursor=cursor;
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])preview.addEventListener(event,e=>{
  if(wmDrag&&e.pointerId===wmDrag.pointerId){wmDrag=null;saveWatermarks();}
  if(drag&&e.pointerId===drag.pointer)drag=null;
});
preview.addEventListener('keydown',e=>{
  if(activeWatermarkId){
    const mark=watermarks.find(m=>m.id===activeWatermarkId);
    if(mark){
      const step=e.shiftKey?.05:.01;
      let handled=true;
      if(e.key==='ArrowLeft')mark.x=Math.max(0,mark.x-step);
      else if(e.key==='ArrowRight')mark.x=Math.min(1,mark.x+step);
      else if(e.key==='ArrowUp')mark.y=Math.max(0,mark.y-step);
      else if(e.key==='ArrowDown')mark.y=Math.min(1,mark.y+step);
      else if(e.key==='Escape'){activeWatermarkId=null;syncWatermarkEditor();updateSelection();requestRender();}
      else if(e.key==='Delete'||e.key==='Backspace')deleteActiveWatermark();
      else handled=false;
      if(handled){
        if(e.key.startsWith('Arrow')){syncWatermarkEditor();saveWatermarks();}
        e.preventDefault();
      }
      if(handled){requestRender();return;}
    }
  }
  if(e.key==='ArrowRight'||e.key==='ArrowDown'){selectCell((selected+1)%count());e.preventDefault();}else if(e.key==='ArrowLeft'||e.key==='ArrowUp'){selectCell((selected+count()-1)%count());e.preventDefault();}
});
// ── 03 · 文字水印：列表增删复制、单选编辑、画布手势与持久化 ──
function watermarkById(id){return watermarks.find(m=>m.id===id)||null;}
function activeWatermark(){return watermarkById(activeWatermarkId);}
function truncateLabel(text){const t=String(text||'').trim();return t.length>10?`${t.slice(0,10)}…`:t;}
function saveWatermarks(){try{localStorage.setItem(WM_STORE_KEY,JSON.stringify(watermarks));}catch{}}
function loadWatermarks(){try{watermarks=normalizeWatermarks(JSON.parse(localStorage.getItem(WM_STORE_KEY)));}catch{watermarks=[];}}
function uniqueWatermarkId(){let n=watermarks.length+1;while(watermarks.some(m=>m.id===`wm-${n}`))n++;return `wm-${n}`;}
function cascadePosition(index){return {x:Math.round((.5+((index%4)-1.5)*.05)*1000)/1000,y:Math.round((.42+(index%3)*.08)*1000)/1000};}
function selectWatermark(id){activeWatermarkId=id;syncWatermarkEditor();updateSelection();requestRender();}
function addWatermark(){
  const index=watermarks.length,mark={...WATERMARK_DEFAULTS,...cascadePosition(index),id:uniqueWatermarkId(),text:`水印 ${index+1}`};
  watermarks.push(mark);saveWatermarks();rebuildWatermarkList();selectWatermark(mark.id);
  status(`已添加「${mark.text}」，可直接在画布上拖动。`);
}
function duplicateActiveWatermark(){
  const mark=activeWatermark();if(!mark)return;
  const copy={...mark,id:uniqueWatermarkId(),x:Math.min(1,Math.round((mark.x+.06)*1000)/1000),y:Math.min(1,Math.round((mark.y+.06)*1000)/1000)};
  watermarks.push(copy);saveWatermarks();rebuildWatermarkList();selectWatermark(copy.id);
  status(`已复制「${truncateLabel(mark.text)}」，副本位于原位右下方。`);
}
function deleteActiveWatermark(){
  const index=watermarks.findIndex(m=>m.id===activeWatermarkId);if(index<0)return;
  const [gone]=watermarks.splice(index,1);
  activeWatermarkId=(watermarks[Math.min(index,watermarks.length-1)]||{}).id||null;
  saveWatermarks();rebuildWatermarkList();syncWatermarkEditor();updateSelection();requestRender();
  status(`已删除水印「${truncateLabel(gone.text)}」。`);
}
function toggleActiveWatermarkVisible(){
  const mark=activeWatermark();if(!mark)return;
  mark.visible=!mark.visible;saveWatermarks();rebuildWatermarkList();syncWatermarkEditor();refreshWatermarkFonts();requestRender();
}
function rebuildWatermarkList(){
  const list=$('wm-list');list.replaceChildren();
  for(const mark of watermarks){
    const item=document.createElement('li');
    item.className='wm-item'+(mark.visible?'':' muted-mark');
    item.id=`wm-option-${mark.id}`;item.dataset.wmId=mark.id;
    item.setAttribute('role','option');item.setAttribute('aria-selected','false');item.tabIndex=-1;
    const swatch=document.createElement('span');swatch.className='wm-swatch';swatch.style.background=mark.color;swatch.setAttribute('aria-hidden','true');
    const name=document.createElement('span');name.className='wm-name';name.textContent=String(mark.text).trim()||'（空）';
    const badge=document.createElement('span');badge.className='wm-badge';badge.textContent=mark.visible?'':'已隐藏';
    item.append(swatch,name,badge);
    item.title=mark.visible?`选择水印 ${truncateLabel(mark.text)}`:`选择水印 ${truncateLabel(mark.text)}（当前隐藏）`;
    item.addEventListener('click',()=>selectWatermark(mark.id));
    item.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectWatermark(mark.id);}});
    list.append(item);
  }
  $('wm-count').textContent=`${watermarks.length} 条`;
  $('wm-list').hidden=watermarks.length===0;
  $('wm-empty').hidden=watermarks.length>0;
}
function syncWatermarkEditor(){
  const mark=activeWatermark();
  $('wm-editor').hidden=!mark;
  for(const id of ['wm-duplicate','wm-visible','wm-delete'])$(id).disabled=!mark;
  for(const li of document.querySelectorAll('#wm-list .wm-item')){
    const on=li.dataset.wmId===activeWatermarkId;
    li.setAttribute('aria-selected',String(on));li.tabIndex=on?0:-1;
  }
  if(!mark){$('wm-editor-title').textContent='水印';return;}
  $('wm-editor-title').textContent=`编辑 · ${truncateLabel(mark.text)||'（空）'}`;
  if(document.activeElement!==$('wm-text'))$('wm-text').value=mark.text;
  $('wm-font').value=mark.font;
  $('wm-size').value=String(mark.size);
  if(document.activeElement!==$('wm-size-num'))$('wm-size-num').value=String(Math.round(mark.size*10)/10);
  $('wm-size-val').textContent=`${(mark.size/10).toFixed(1)}%`;
  $('wm-color').value=mark.color;
  $('wm-opacity').value=String(Math.round(mark.opacity*100));
  $('wm-opacity-val').textContent=`${Math.round(mark.opacity*100)}%`;
  $('wm-x').value=String(Math.round(mark.x*1000)/10);
  $('wm-x-val').textContent=`${Math.round(mark.x*100)}%`;
  $('wm-y').value=String(Math.round(mark.y*1000)/10);
  $('wm-y-val').textContent=`${Math.round(mark.y*100)}%`;
  $('wm-visible').textContent=mark.visible?'隐藏':'显示';
}
function withActiveMark(mutate,{rebuild=false}={}){
  const mark=activeWatermark();if(!mark)return;
  mutate(mark);saveWatermarks();
  if(rebuild)rebuildWatermarkList();
  syncWatermarkEditor();requestRender();
}
$('wm-add').addEventListener('click',addWatermark);
$('wm-duplicate').addEventListener('click',duplicateActiveWatermark);
$('wm-delete').addEventListener('click',deleteActiveWatermark);
$('wm-visible').addEventListener('click',toggleActiveWatermarkVisible);
$('wm-text').addEventListener('input',()=>withActiveMark(mark=>{mark.text=$('wm-text').value;},{rebuild:true}));
$('wm-font').addEventListener('change',()=>withActiveMark(mark=>{mark.font=$('wm-font').value;},{rebuild:true}));
const syncSizeFromInput=value=>{
  const parsed=Number(value);
  if(value===''||!Number.isFinite(parsed))return;
  withActiveMark(mark=>{mark.size=Math.min(SIZE_LIMITS.max,Math.max(SIZE_LIMITS.min,Math.round(parsed*10)/10));});
};
$('wm-size').addEventListener('input',()=>syncSizeFromInput($('wm-size').value));
$('wm-size-num').addEventListener('input',()=>syncSizeFromInput($('wm-size-num').value));
$('wm-color').addEventListener('input',()=>withActiveMark(mark=>{mark.color=$('wm-color').value;},{rebuild:true}));
$('wm-opacity').addEventListener('input',()=>withActiveMark(mark=>{mark.opacity=Number($('wm-opacity').value)/100;}));
$('wm-x').addEventListener('input',()=>withActiveMark(mark=>{mark.x=Number($('wm-x').value)/100;}));
$('wm-y').addEventListener('input',()=>withActiveMark(mark=>{mark.y=Number($('wm-y').value)/100;}));
// 本地手写字体按需加载；预览在字体就绪后自动重绘，导出前也会等待加载完成。
function ensureWatermarkFonts(){
  if(!document.fonts||typeof document.fonts.load!=='function')return Promise.resolve();
  const groups=new Map();
  for(const mark of watermarks){
    if(mark.visible===false||!String(mark.text).trim())continue;
    const spec=watermarkFontLoadSpec(mark);
    groups.set(spec,(groups.get(spec)||'')+mark.text);
  }
  return Promise.all([...groups].map(([spec,text])=>document.fonts.load(spec,text)));
}
function refreshWatermarkFonts(){
  const seq=++fontLoadSeq;
  ensureWatermarkFonts().then(()=>{if(seq===fontLoadSeq)requestRender();}).catch(()=>{});
}
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>requestRender()).catch(()=>{});
new ResizeObserver(updateSelection).observe(preview);
$('export').addEventListener('click',async()=>{
  if(loading||exporting||cells.slice(0,count()).some(c=>!photos.has(c.photoId))){status('请先给每张图片格放入照片。',true);return;}
  exporting=true;render();$('export').textContent='正在导出…';const canvas=document.createElement('canvas');
  try{
    try{await ensureWatermarkFonts();}catch{throw new Error('水印字体加载失败，请重试');}
    const size=canvasSize(ratio,Number($('resolution').value));canvas.width=size.width;canvas.height=size.height;
    const out=canvas.getContext('2d');
    drawCollage(out,{...options(),...size,placeholder:false});
    // Export ink only: drawWatermarks never emits the selection marker.
    drawWatermarks(out,watermarks,size.width,size.height);const type=$('format').value;const blob=await new Promise(resolve=>canvas.toBlob(resolve,type,Number($('jpeg-quality').value)));if(!blob)throw new Error('浏览器无法生成图片，请尝试 2048 px');const url=URL.createObjectURL(blob);downloadUrls.add(url);const a=document.createElement('a');a.href=url;a.download=`collage-${template}-${Date.now()}.${type==='image/png'?'png':'jpg'}`;a.click();setTimeout(()=>{URL.revokeObjectURL(url);downloadUrls.delete(url);},60000);status(`已导出 ${size.width} × ${size.height} px 图片。`);}catch(e){status(`导出失败：${e.message||'请降低尺寸后重试'}`,true);}finally{canvas.width=canvas.height=1;exporting=false;$('export').textContent='导出图片 ↓';requestRender();}
});
$('demo').addEventListener('click',()=>{
  if(loading){status('请等待照片读取完成。',true);return;}
  if(photos.size+4>MAX_PHOTOS||usedPixels()+4*720*960>MAX_PIXELS){status('照片库空间不足，请先移除部分照片。',true);return;}
  const palettes=[['#d6d7c0','#788b79','#35594e'],['#d8d6cf','#afaca1','#696d69'],['#e7c7a7','#bf8765','#805f4b'],['#c1d3d6','#809b9d','#456569']];
  palettes.forEach((colors,i)=>{const c=document.createElement('canvas');c.width=720;c.height=960;const g=c.getContext('2d'),gradient=g.createLinearGradient(0,0,0,960);gradient.addColorStop(0,colors[0]);gradient.addColorStop(1,colors[1]);g.fillStyle=gradient;g.fillRect(0,0,720,960);g.fillStyle='#fdf6df';g.beginPath();g.arc(490-i*60,210+i*35,75,0,Math.PI*2);g.fill();for(let layer=0;layer<3;layer++){g.fillStyle=layer===2?colors[2]:colors[1];g.globalAlpha=.45+layer*.2;g.beginPath();g.moveTo(0,960);for(let x=0;x<=720;x+=12)g.lineTo(x,510+layer*125+Math.sin(x/150+i+layer)*65+Math.cos(x/70+i)*20);g.lineTo(720,960);g.closePath();g.fill();}g.globalAlpha=1;addPhoto({image:c,width:720,height:960,name:`示例 · 山野 ${i+1}`});});renderPhotos();libraryChanged();status('已添加 4 张示例照片，可自由调整构图；你的原有照片仍保留在照片库。');
});
window.addEventListener('pagehide',e=>{if(e.persisted)return;generation++;photos.forEach(p=>p.image.close?.());downloadUrls.forEach(url=>URL.revokeObjectURL(url));});
loadWatermarks();rebuildWatermarkList();syncWatermarkEditor();refreshWatermarkFonts();
rebuildCellSelectors();renderPhotos();render();

function layoutPreset(){
  return {template,ratio,gap:$('gap').value,margin:$('margin').value,background:$('background').value};
}
function snapshot(){
  return {...layoutPreset(),cells,watermarks,resolution:$('resolution').value,format:$('format').value,jpeg:$('jpeg-quality').value};
}
function applyLayout(state){
  template=state.template; ratio=state.ratio;
  selected=Math.min(selected,count()-1);
  $('ratio').value=ratio;
  for(const button of document.querySelectorAll('[data-template],.ratio-button')){
    const active=button.dataset.template ? button.dataset.template===template : button.textContent===ratio;
    button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
  }
  for(const id of ['gap','margin']){
    $(id).value=state[id];$(`${id}-val`).textContent=`${Number(state[id]).toFixed(1)}%`;
  }
  $('background').value=state.background;
  backgroundChanged();rebuildCellSelectors();updateCropUI();
}
function restore(state){
  cells.splice(0,cells.length,...state.cells);
  watermarks=state.watermarks;
  if(!activeWatermark())activeWatermarkId=null;
  $('resolution').value=state.resolution;$('format').value=state.format;$('jpeg-quality').value=state.jpeg;
  applyLayout(state);saveWatermarks();rebuildWatermarkList();syncWatermarkEditor();refreshWatermarkFonts();
}
const workspace=document.querySelector('.workspace');
const keep=$('keep-photos');
const draftStatus=message=>{$('draft-status').textContent=message;};
const studio=window.setupStudio({key:'zqggzrm-hzhhict-c2',label:'布局模板',preset:layoutPreset,apply:applyLayout,
  snapshot,restore,notify:status,onEdit:()=>saveDraft(),busy:()=>workspace.inert||loading||drag||wmDrag,
  download:'export',quality:94});
let needsPhotos=false;
async function saveDraft(library=false){
  needsPhotos ||= library;
  try{
    const state={...snapshot(),keep:keep.checked,serial};
    if(!state.keep)state.cells=cells.map(cell=>({...cell,photoId:''}));
    let records;
    if(state.keep && needsPhotos){
      records=[...photos].map(([id,p])=>({id,name:p.name,file:p.file,
        demo:p.file ? null : p.image.getContext('2d').getImageData(0,0,p.width,p.height)}));
    }
    await writeDraft(state,records);
    needsPhotos=false;
    draftStatus(state.keep?'已在本机保存编辑与原图（含拍摄信息），取消勾选即可移除原图。':'已在本机保存编辑，不含照片。');
  }catch{
    draftStatus('保存失败，旧草稿可能仍在本机。请检查浏览器存储或清除草稿。');
  }
}
function libraryChanged(){studio.reset();saveDraft(true);}
keep.onchange=()=>saveDraft(true);
$('forget').onclick=async()=>{
  if(!confirm('清除本机草稿、保存的照片和水印记录？当前画布保留，继续编辑会重新保存参数。'))return;
  keep.checked=false;
  try{
    await writeDraft(null);
    localStorage.removeItem(WM_STORE_KEY);
    draftStatus('已清除草稿，继续编辑时仅保存参数。');
  }catch{draftStatus('清除失败，请检查浏览器存储并重试。');}
};
async function resume(){
  workspace.inert=true;
  keep.checked=false;
  try{
    const draft=await openDraft();
    if(!draft.state)return;
    const state=draft.state;
    keep.checked=state.keep;
    serial=state.serial;
    if(state.keep){
      draftStatus('正在恢复本机照片…');
      for(const {id,name,file,demo} of draft.photos || []){
        if(file)addPhoto({...await decode(file),name,file},id);
        else{
          const image=document.createElement('canvas');image.width=demo.width;image.height=demo.height;
          image.getContext('2d').putImageData(demo,0,0);
          addPhoto({name,image,width:demo.width,height:demo.height},id);
        }
      }
    }
    for(const cell of state.cells)if(!photos.has(cell.photoId))cell.photoId='';
    state.watermarks=normalizeWatermarks(state.watermarks);
    restore(state);renderPhotos();
    draftStatus(state.keep?'已恢复上次编辑与本机照片。取消勾选即可移除保存的原图。':'已恢复上次编辑，按原顺序添加照片可沿用裁切。');
  }catch{draftStatus('未能恢复草稿，请检查浏览器存储或清除草稿。');}
  finally{workspace.inert=false;studio.reset();}
}
resume();
