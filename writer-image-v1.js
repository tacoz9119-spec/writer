/* Writer new static image preparation. Only newly inserted images go through
   this; full backups, manual recovery and image transfer keep the stored bytes. */
(function(g){
'use strict';
const MAX_WIDTH=1280,MAX_EDGE=1920,TARGET=500*1024,INPUT_MAX=64*1024*1024, MAX_PIXELS=48*1000*1000;
const fail=m=>{throw new Error(m)};
function dimensions(w,h){
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1)fail('画像の寸法が不正です。');
  const k=Math.min(1,MAX_WIDTH/w,MAX_EDGE/Math.max(w,h));
  return {width:Math.max(1,Math.min(MAX_WIDTH,Math.round(w*k))),height:Math.max(1,Math.min(MAX_EDGE,Math.round(h*k))),scaled:k<1}
}
// Avoid silently flattening animation. GIF is kept intact only if already small.
// APNG/WebP animation is rejected for resizing (small APNG is kept as PNG).
function formatInfo(a){
  const png=a.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>a[i]===v);
  const webp=a.length>=12&&String.fromCharCode(...a.subarray(0,4))==='RIFF'&&String.fromCharCode(...a.subarray(8,12))==='WEBP';
  const gif=a.length>=6&&/^GIF8[79]a$/.test(String.fromCharCode(...a.subarray(0,6)));
  const jpeg=a.length>=3&&a[0]===255&&a[1]===216&&a[2]===255;
  let animated=gif, malformed=false,sourceWidth=0,sourceHeight=0;
  const d=new DataView(a.buffer,a.byteOffset,a.byteLength);
  if(png){
    let p=8,ended=false;
    while(p+12<=a.length){
      const n=d.getUint32(p),tag=String.fromCharCode(...a.subarray(p+4,p+8));
      if(n>a.length-p-12){malformed=true;break}
      if(tag==='IHDR'&&n>=8){sourceWidth=d.getUint32(p+8);sourceHeight=d.getUint32(p+12)}
      if(tag==='acTL')animated=true;
      p+=12+n;if(tag==='IEND'){ended=true;break}
    }if(!ended)malformed=true
  }
  if(webp){
    let p=12;
    while(p+8<=a.length){
      const tag=String.fromCharCode(...a.subarray(p,p+4)),n=d.getUint32(p+4,true);
      if(n>a.length-p-8){malformed=true;break}
      if(tag==='ANIM'||tag==='ANMF'||(tag==='VP8X'&&n>=1&&(a[p+8]&2)))animated=true;
      p+=8+n+(n&1)
    }
  }
  if(gif&&a.length>=10){sourceWidth=d.getUint16(6,true);sourceHeight=d.getUint16(8,true)}
  return {png,webp,gif,jpeg,animated,malformed,sourceWidth,sourceHeight};
}
function imageFromURL(url,revoke=false){
  return new Promise((resolve,reject)=>{
    const img=new Image();
    const stop=()=>{if(revoke)URL.revokeObjectURL(url);img.onload=null;img.onerror=null};
    img.onload=()=>{stop();resolve(img)};
    img.onerror=()=>{stop();reject(new Error('画像の読み込みに失敗しました。'))};
    img.src=url
  })
}
async function loadImage(file){
  // WebKit may reject object URLs for canvas-generated or recently selected
  // files. Keep the fallback local and bounded; never fetch external media.
  try{return await imageFromURL(URL.createObjectURL(file),true)}catch(e){}
  if(file.size<=16*1024*1024){
    try{
      const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(file)});
      if(typeof data==='string'&&data.startsWith('data:image/'))return await imageFromURL(data)
    }catch(e){}
  }
  fail('この端末で画像を読み込めません。JPEGまたはPNGの軽量版を選んでください。')
}
function encode(canvas,type,quality){
  return new Promise((resolve,reject)=>{
    try{canvas.toBlob(b=>{if(b&&b.type===type)resolve(b);else reject(new Error('画像を変換できませんでした。'))},type,quality)}
    catch(e){reject(e)}
  })
}
function hasAlpha(ctx,w,h){
  const data=ctx.getImageData(0,0,w,h).data;for(let i=3;i<data.length;i+=4)if(data[i]!==255)return true;return false
}
async function prepare(file){
  if(!(file instanceof Blob)||!file.size||file.size>INPUT_MAX||!/^image\//.test(file.type||''))fail('画像ファイルを選んでください（入力上限64 MiB）。');
  // Vector and executable/unknown media are not supported as new images.
  if(!/^image\/(jpeg|jpg|png|gif|webp|avif|heic|heif|bmp|tiff|x-tiff|x-icon)$/i.test(file.type))fail('未対応の画像形式です。JPEG・PNG等を選んでください。');
  const raw=new Uint8Array(await file.arrayBuffer()),info=formatInfo(raw);
  if(info.malformed)fail('画像のファイル構造が不正です。');
  if(info.sourceWidth*info.sourceHeight>MAX_PIXELS)fail('画像が大きすぎます。先に縮小した画像を選んでください。');
  const img=await loadImage(file),w=img.naturalWidth,h=img.naturalHeight;
  if(w*h>MAX_PIXELS)fail('画像が大きすぎます。先に縮小した画像を選んでください。');
  const size=dimensions(w,h);
  if(info.animated){
    if((info.gif||info.png)&&!size.scaled&&file.size<=TARGET){
      const type=info.gif?'image/gif':'image/png';
      return {...size,blob:file.type===type?file:new Blob([file],{type}),notice:'アニメーションを維持するため再圧縮していません。'}
    }
    fail('アニメーションを失わないため自動変換しません。軽量なGIF・PNGまたは静止画を選んでください。');
  }
  // Already lightweight compatible still image: avoid degrading it by recompression.
  if(!size.scaled&&file.size<=TARGET&&(info.jpeg||info.png)){
    const type=info.png?'image/png':'image/jpeg';
    return {...size,blob:file.type===type?file:new Blob([file],{type}),notice:''}
  }
  const c=document.createElement('canvas');c.width=size.width;c.height=size.height;
  const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)fail('画像の軽量化に失敗しました。');
  try{
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,size.width,size.height);
    const type=info.png||hasAlpha(ctx,size.width,size.height)?'image/png':'image/jpeg';
    let blob=await encode(c,type,0.85);
    if(type==='image/jpeg'&&blob.size>TARGET){const lower=await encode(c,type,0.80);if(lower.size<blob.size)blob=lower}
    // Preserve already appropriately sized source when reencoding would increase size.
    const sourceType=info.png?'image/png':info.jpeg?'image/jpeg':null;
    if(!size.scaled&&sourceType===type&&file.size<=blob.size)blob=file.type===type?file:new Blob([file],{type});
    return {...size,blob,notice:blob.size>TARGET?'画質を優先したため容量目安500KBを超えています。':''}
  }finally{c.width=1;c.height=1}
}
g.WriterImageV1={prepare,dimensions,formatInfo,MAX_WIDTH,MAX_EDGE,TARGET};
})(globalThis);
