/* 共通バックアップ v1 — original, dependency-free stored ZIP (no compression).
   Supports only the ZIP subset emitted here: UTF-8 names, stored data, no extras,
   no encryption, no multi-disk or ZIP64. Do not extract into a filesystem. */
(function(g){
'use strict';
const MAX=128*1024*1024, MAX_ENTRIES=5000, MAX_RECORDS=20000, te=new TextEncoder(), td=new TextDecoder('utf-8',{fatal:true});
const fail=m=>{throw new Error(m)};
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const arr=(x,label)=>{if(!Array.isArray(x)||x.length>MAX_RECORDS)fail(label+'が不正、または件数上限を超えています。');return x};
const id=x=>{if(typeof x!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(x)||['__proto__','prototype','constructor','_meta','_cats','templates'].includes(x))fail('無効なIDがあります。');return x};
const str=(x,label,def='')=>{if(x==null)return def;if(typeof x!=='string')fail(label+'が不正です。');return x};
const clone=x=>JSON.parse(JSON.stringify(x));
function checked(x,d=0){
  if(d>64)fail('データの階層が深すぎます。');
  if(x&&typeof x==='object'){
    if(Array.isArray(x)&&x.length>MAX_RECORDS)fail('データ件数の上限を超えています。');
    for(const k of Object.keys(x)){if(['__proto__','constructor','prototype'].includes(k))fail('禁止された項目があります。');checked(x[k],d+1)}
  }
  return x;
}
function parse(s){try{return checked(JSON.parse(s))}catch(e){fail('JSONデータを検証できません：'+e.message)}}
function canonical(x){if(x===undefined)return 'null';if(x===null||typeof x!=='object')return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';return '{'+Object.keys(x).sort().filter(k=>x[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}'}
function strip(x,keys){let a=clone(x);keys.forEach(k=>delete a[k]);return a}
function nestedIds(x){if(x&&typeof x==='object'){if(!Array.isArray(x)&&Object.hasOwn(x,'id'))id(x.id);for(const v of Object.values(x))nestedIds(v)}return x}
function unique(xs,label){const seen=new Set();arr(xs,label).forEach(x=>{if(!obj(x))fail(label+'の項目が不正です。');id(x.id);if(seen.has(x.id))fail(label+'に重複したIDがあります。');seen.add(x.id)});return xs}
const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a instanceof Uint8Array?a:te.encode(a)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x=>x.toString(16).padStart(2,'0')).join('');
function namespace(app){const k='backup-v1-instance-'+app;try{let s=localStorage.getItem(k);if(!/^[a-f0-9]{32}$/.test(s||'')){s=random();localStorage.setItem(k,s)}return s}catch(e){return random()}}
async function prefix(app,type,source){return (type==='work'?'w-b':'b')+(await hash(canonical([namespace(app),app,type,source]))).slice(0,24)+'-'}
async function alias(app,type,source,fingerprint){return (await prefix(app,type,source))+(await hash(fingerprint)).slice(0,24)}
function claimOwner(app,uid,email,hasDocuments){
  const k='backup-owner-v1-'+app;
  try{const old=localStorage.getItem(k);if(old&&old!==uid)return false;if(!old){
    if(hasDocuments&&!confirm('端末内の既存データをこのアカウント（'+(email||'ログイン中')+'）に関連付けて同期しますか？ 以前のアカウントと異なる場合はキャンセルしてください。'))return false;
    localStorage.setItem(k,uid);
  }return localStorage.getItem(k)===uid}catch(e){return false}
}
function version(x,current){if(x==null)return;if(!/^[0-9]+(?:\.[0-9]+){0,2}$/.test(String(x)))fail('未対応のバージョンです。');const a=String(x).split('.').map(Number),b=String(current).split('.').map(Number);for(let i=0;i<3;i++){if((a[i]||0)>(b[i]||0))fail('新しいバージョンのバックアップです。アプリを更新してください。');if((a[i]||0)<(b[i]||0))break}}
/* Plan only. New records use installation-scoped content IDs to avoid writing
   an unknown original ID on an offline device. Mapping preserves references. */
async function plan(app,type,incoming,existing,comparable,rename){
  unique(incoming,type);const by=new Map(existing.map(x=>[x.id,x])),mapping=new Map(),add=[],skip=[],copies=[];
  for(let x of incoming){
    const original=x.id, fp=canonical(comparable(x)), same=y=>y&&!y.deleted&&canonical(comparable(y))===fp;
    let ex=by.get(original);
    if(same(ex)){mapping.set(original,original);skip.push(original);continue}
    let key=await alias(app,type,original,fp), prior=by.get(key), sourcePrefix=await prefix(app,type,original), cp=!!ex||[...by.keys()].some(k=>typeof k==='string'&&k.startsWith(sourcePrefix));
    const make=(key,copy)=>{let y=clone(x);y.id=key;if(copy&&rename)rename(y);return y};
    let v=make(key,cp);
    if(prior&&!prior.deleted&&(canonical(comparable(prior))===canonical(comparable(make(key,false)))||canonical(comparable(prior))===canonical(comparable(make(key,true))))){mapping.set(original,key);skip.push(original);continue}
    while(by.has(key)){key=sourcePrefix+random()}
    v=make(key,cp);mapping.set(original,key);by.set(key,v);add.push(v);if(cp)copies.push(key)
  }
  return {add,skip,copies,mapping}
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c});
function crc(a){let c=0xffffffff;for(const v of a)c=crcTable[(c^v)&255]^(c>>>8);return(c^0xffffffff)>>>0}
const bytes=x=>x instanceof Uint8Array?x:te.encode(x);
const pathOK=p=>/^(manifest\.json|data\.json|history\.json|assets\/[A-Za-z0-9_-]{1,128}\.bin)$/.test(p);
function zip(files){
  if(files.size>MAX_ENTRIES)fail('ファイル数が上限を超えています。');
  let parts=[],cent=[],off=0,cs=0;
  for(const [name,content] of files){
    if(!pathOK(name))fail('バックアップのファイル名が不正です。');
    const n=bytes(name),a=bytes(content),c=crc(a),h=new Uint8Array(30+n.length),d=new DataView(h.buffer),z=new Uint8Array(46+n.length),v=new DataView(z.buffer);
    d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint16(12,33,true);d.setUint32(14,c,true);d.setUint32(18,a.length,true);d.setUint32(22,a.length,true);d.setUint16(26,n.length,true);h.set(n,30);
    v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(14,33,true);v.setUint32(16,c,true);v.setUint32(20,a.length,true);v.setUint32(24,a.length,true);v.setUint16(28,n.length,true);v.setUint32(42,off,true);z.set(n,46);
    parts.push(h,a);cent.push(z);off+=h.length+a.length;cs+=z.length;if(off+cs+22>MAX)fail('バックアップが128 MiBを超えています。')
  }
  const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.size,true);v.setUint16(10,files.size,true);v.setUint32(12,cs,true);v.setUint32(16,off,true);
  return new Blob([...parts,...cent,end],{type:'application/zip'})
}
function unzip(a){
  if(a.length<22||a.length>MAX)fail('ZIPのサイズが不正です。');
  const d=new DataView(a.buffer,a.byteOffset,a.byteLength),u16=p=>d.getUint16(p,true),u32=p=>d.getUint32(p,true);
  let e=a.length-22;if(u32(e)!==0x06054b50||u16(e+4)||u16(e+6)||u16(e+20)||u16(e+8)!==u16(e+10))fail('未対応または破損したZIPです。');
  const n=u16(e+10),start=u32(e+16);if(!n||n>MAX_ENTRIES||start+u32(e+12)!==e)fail('ZIPの管理情報が不正です。');
  let p=start,prev=0,m=new Map();
  for(let i=0;i<n;i++){
    if(p+46>e||u32(p)!==0x02014b50||u16(p+8)!==0x800||u16(p+10)||u16(p+30)||u16(p+32)||u16(p+34))fail('未対応または破損したZIPです。');
    const nl=u16(p+28),len=u32(p+20),o=u32(p+42),c=u32(p+16);
    if(p+46+nl>e||o!==prev||o+30+nl+len>start||len!==u32(p+24))fail('ZIPの範囲が不正です。');
    const name=td.decode(a.subarray(p+46,p+46+nl));
    if(!pathOK(name)||m.has(name)||u32(o)!==0x04034b50||u16(o+6)!==0x800||u16(o+8)||u16(o+26)!==nl||u16(o+28)||u32(o+14)!==c||u32(o+18)!==len||u32(o+22)!==len||name!==td.decode(a.subarray(o+30,o+30+nl)))fail('ZIPのファイル情報が不正です。');
    const body=a.subarray(o+30+nl,o+30+nl+len);if(crc(body)!==c)fail('ZIPの照合に失敗しました。');
    prev=o+30+nl+len;m.set(name,body);p+=46+nl;
  }
  if(prev!==start||p!==e)fail('ZIPに余分なデータがあります。');return m
}
const imgTypes=new Set(['image/jpeg','image/png','image/webp','image/gif','image/avif','image/bmp','image/heic','image/heif','image/tiff','image/x-tiff','image/jpg','image/x-icon']);
async function pack(app,appVersion,data,history,assets={},missing=[],scope={}){
  const files=new Map([['data.json',bytes(JSON.stringify(data))],['history.json',bytes(JSON.stringify(history))]]);
  let total=[...files.values()].reduce((n,b)=>n+b.length,0);const assetMeta={};for(const [key,b] of Object.entries(assets)){id(key);if(!(b instanceof Blob)||!imgTypes.has(b.type)){missing.push('画像 '+key+'（未対応形式）');continue}total+=b.size;if(total>MAX)fail('バックアップが128 MiBを超えています。');const p='assets/'+key+'.bin';files.set(p,new Uint8Array(await b.arrayBuffer()));assetMeta[key]={path:p,type:b.type}}
  const entries={};for(const [p,b] of files)entries[p]={bytes:b.length,sha256:await hash(b)};
  const m={app,formatVersion:1,appVersion,exportedAt:new Date().toISOString(),scope,counts:{documents:(data.docs||data.memos||data.works||[]).length,history:history.length,images:Object.keys(assetMeta).length},complete:missing.length===0,missing,assets:assetMeta,files:entries};
  files.set('manifest.json',bytes(JSON.stringify(m,null,2)));return {blob:zip(files),manifest:m}
}
async function read(input,app,aliases,current){
  let data,history=[],assets=new Map(),warnings=[],legacy=true;
  if(typeof input==='string'){if(bytes(input).length>MAX)fail('ファイルサイズが上限を超えています。');data=parse(input)}
  else {
    if(!input||input.size>MAX)fail('ファイルサイズが上限を超えています。');
    const a=new Uint8Array(await input.arrayBuffer());
    if(a[0]===80&&a[1]===75){
      const f=unzip(a);if(!f.has('manifest.json')||!f.has('data.json')||!f.has('history.json'))fail('必要なファイルがありません。');
      const m=parse(td.decode(f.get('manifest.json')));if(!obj(m)||m.app!==app||m.formatVersion!==1||!obj(m.files)||!obj(m.assets))fail('他のアプリ、または未対応形式のバックアップです。');
      version(m.appVersion,current);const keys=Object.keys(m.files);if(keys.length!==f.size-1||keys.includes('manifest.json'))fail('ZIPのファイル一覧が一致しません。');
      for(const p of keys){const b=f.get(p),meta=m.files[p];if(!b||!obj(meta)||meta.bytes!==b.length||meta.sha256!==await hash(b))fail('バックアップの照合に失敗しました。')}
      data=parse(td.decode(f.get('data.json')));history=arr(parse(td.decode(f.get('history.json'))),'履歴');if(!obj(m.counts)||m.counts.documents!==(data.docs||data.memos||data.works||[]).length||m.counts.history!==history.length||m.counts.images!==Object.keys(m.assets).length)fail('バックアップの件数が一致しません。');
      const paths=new Set(['data.json','history.json']);
      for(const [key,x] of Object.entries(m.assets)){id(key);if(!obj(x)||x.path!=='assets/'+key+'.bin'||!f.has(x.path)||!imgTypes.has(x.type))fail('画像の管理情報が不正です。');paths.add(x.path);assets.set(key,new Blob([f.get(x.path)],{type:x.type}))}
      if(paths.size!==keys.length)fail('不明な添付ファイルがあります。');
      warnings=arr(m.missing||[],'不足情報').map(x=>str(x,'不足情報'));if(!m.complete&&!warnings.length)warnings.push('取得範囲に不足があります。');legacy=false
    }else data=parse(td.decode(a))
  }
  if(!obj(data))fail('バックアップのデータが不正です。');
  if(legacy&&app==='Writer'&&obj(data.state)){
    if(data.app&&data.app!=='Writer')fail('他のアプリのバックアップです。');data=data.state
  }
  // Older Writer artifact files had no app field. Require actual Writer structure.
  if(legacy&&app==='Writer'&&!data.app&&Array.isArray(data.docs)&&data.docs.length&&data.docs.every(x=>obj(x)&&typeof x.html==='string'&&('id' in x||'title' in x)))data={...data,app:'Writer'};
  if(!(data.app===app||aliases.includes(data.app)))fail('このアプリのバックアップではありません。');
  version(data.version,current);if(legacy)warnings.push('旧JSON形式：画像実体・端末履歴・一部の設定は含まれていません。');
  return {data,history,assets,warnings,legacy}
}
function filename(app){const d=new Date(),pad=n=>String(n).padStart(2,'0');return app+'-backup-'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+'.zip'}
function download(name,blob){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function preview(p,warnings,extra=[]){return ['新規追加：'+(p.add.length-p.copies.length)+'件','内容の異なる複製：'+p.copies.length+'件','重複のため省略：'+p.skip.length+'件',...extra,...(warnings.length?['不足・注意：'+warnings.length+'項目',...warnings.slice(0,8),...(warnings.length>8?['ほか'+(warnings.length-8)+'項目']:[])]:[]),'現在のデータは削除・上書きしません。','読み込みますか？'].join('\n')}
function exportNotice(m){return ['この端末で取得できたデータをZIPに保存します。未公開原稿・画像を含むため、安全な場所に保管してください。',...(m.missing.length?['不足があります：'+m.missing.length+'項目',...m.missing.slice(0,8)]:[])].join('\n')}
async function stateCAS(db,store,key,expected,next){
  if(!db)fail('端末保存領域を開けません。');
  return write(db,[store],t=>{const st=t.objectStore(store),r=st.get(key);r.onsuccess=()=>{if(r.result!==expected){t.abort();return}st.put(next,key)}});
}
async function runLocked(fn){if(runLocked.busy)fail('別のバックアップ操作が進行中です。');runLocked.busy=true;const prev=document.body.inert;document.body.inert=true;try{return await fn()}finally{document.body.inert=prev;runLocked.busy=false}}
async function allHistory(open){try{return await idbAll(await open(),'snaps')}catch(e){return null}}
function idbAll(db,store){return new Promise((res,rej)=>{if(!db)return rej(new Error('端末保存領域を開けません。'));let t=db.transaction(store,'readonly'),q=t.objectStore(store).getAll();t.oncomplete=()=>res(q.result);t.onabort=t.onerror=()=>rej(t.error)})}
function write(db,stores,fn){return new Promise((res,rej)=>{if(!db)return rej(new Error('端末保存領域を開けません。'));const t=db.transaction(stores,'readwrite');let out; t.oncomplete=()=>res(out);t.onabort=t.onerror=()=>rej(t.error||new Error('端末への保存に失敗しました。'));try{out=fn(t)}catch(e){try{t.abort()}catch(_){}rej(e)}})}
async function historyPlan(open,incoming,mapping,validate,warnings,orphanApp){
  if(!incoming.length)return {db:null,add:[]};const db=await open(),all=await idbAll(db,'snaps'),seen=new Set(all.map(x=>canonical(strip(x,['k','dev'])))),add=[];let orphans=0;
  for(let raw of incoming){if(!obj(raw))fail('履歴が不正です。');id(raw.doc);if(!Number.isFinite(raw.at)||raw.at<0)fail('履歴日時が不正です。');let x=strip(raw,['k','dev']);let target=mapping.get(x.doc);if(!target&&orphanApp)target=await alias(orphanApp,'deleted-history',x.doc,'deleted');if(!target){orphans++;continue}x=validate(x,target);x.doc=target;const key=canonical(strip(x,['k','dev']));if(!seen.has(key)){seen.add(key);add.push(x)}}
  if(orphans)warnings.push('現在の文書に対応しない履歴 '+orphans+'件はZIP内に保持されますが、この追加読み込みでは取り込みません。');
  return {db,add}
}
// Separate history DB: stage additions before document commit, rollback only our keys
// on reported failure. If interrupted by power loss, only unreferenced history can remain.
async function stageHistory(h){if(!h.add.length)return async()=>{};const keys=[];await write(h.db,['snaps'],t=>{const st=t.objectStore('snaps');for(const x of h.add){const r=st.add(x);r.onsuccess=()=>keys.push(r.result)}});return ()=>write(h.db,['snaps'],t=>keys.forEach(k=>t.objectStore('snaps').delete(k)))}
async function assetPlan(app,ids,input,get,warnings){
  const map=new Map(),add=new Map();let missing=0;
  for(const key of [...new Set(ids)]){id(key);const b=input.get(key);let current=await get(key);
    if(!b){missing++;let nid=await alias(app,'missing-image',key,'missing');while(await get(nid))nid='b'+random();map.set(key,nid);continue}
    const h=await hash(new Uint8Array(await b.arrayBuffer()));
    const equal=async x=>x instanceof Blob&&x.type===b.type&&await hash(new Uint8Array(await x.arrayBuffer()))===h;
    if(await equal(current)){map.set(key,key);continue}
    let nid=await alias(app,'image',key,h);let ex=await get(nid);while(ex&&!(await equal(ex))){nid='b'+random();ex=await get(nid)}
    if(!ex)add.set(nid,b);map.set(key,nid)
  }
  if(missing)warnings.push('画像実体がない参照 '+missing+'件（他の画像へ結び付けません）。');
  return {map,add,missing}
}
async function collectAssets(ids,get,warnings){const out={};let missing=0;for(const key of [...new Set(ids)]){id(key);const blob=await get(key);if(blob instanceof Blob)out[key]=blob;else missing++}if(missing)warnings.push('端末に画像がない参照 '+missing+'件。');return out}
/* Writer HTML uses inline formatting created by contenteditable (especially Safari).
   ZIP export keeps the original style string as inert JSON. Restore reconstructs only
   the allowed formatting declarations using the detached element's CSSOM. Never apply
   an arbitrary imported style string or allow URL/variable-dependent CSS. */
const INLINE_STYLE_PROPS=new Set(('font font-family font-size font-weight font-style font-variant font-variant-caps font-variant-ligatures font-variant-numeric font-variant-east-asian font-stretch font-kerning font-optical-sizing font-feature-settings font-variation-settings color background-color line-height letter-spacing word-spacing text-align text-align-last text-decoration text-decoration-line text-decoration-style text-decoration-color text-decoration-thickness text-underline-offset text-indent text-transform white-space white-space-collapse white-space-trim text-wrap text-wrap-mode text-wrap-style overflow-wrap word-wrap word-break vertical-align direction list-style-type list-style-position orphans widows margin margin-top margin-bottom margin-left margin-right margin-block margin-block-start margin-block-end margin-inline margin-inline-start margin-inline-end padding padding-top padding-bottom padding-left padding-right padding-block padding-block-start padding-block-end padding-inline padding-inline-start padding-inline-end border border-width border-style border-color border-top border-top-width border-top-style border-top-color border-right border-right-width border-right-style border-right-color border-bottom border-bottom-width border-bottom-style border-bottom-color border-left border-left-width border-left-style border-left-color border-collapse border-spacing -webkit-text-fill-color -webkit-text-stroke-color -webkit-text-stroke-width -webkit-text-size-adjust -webkit-font-smoothing').split(' '));
const INLINE_STYLE_FUNCTIONS=new Set('rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix calc min max clamp round mod rem light-dark'.split(' '));
function safeInlineStyle(el,report){
  const original=el.getAttribute('style')||'', css=el.style, output=document.createElement('span').style;
  let omitted=false;
  if(original.trim()&&!css.length)omitted=true;
  for(const match of original.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/(?:^|;)\s*([-a-zA-Z0-9_]+)\s*:/g)){
    if(!css.getPropertyValue(match[1].toLowerCase()))omitted=true;
  }
  for(let i=0;i<css.length;i++){
    const name=css.item(i), value=css.getPropertyValue(name);
    const calls=[...value.matchAll(/([a-zA-Z_-][a-zA-Z0-9_-]*)\s*\(/g)].map(m=>m[1].toLowerCase());
    if(!INLINE_STYLE_PROPS.has(name)||/[\\\u0000-\u001f\u007f]/.test(value)||calls.some(n=>!INLINE_STYLE_FUNCTIONS.has(n))){omitted=true;continue}
    output.setProperty(name,value,css.getPropertyPriority(name));
    if(!output.getPropertyValue(name))omitted=true;
  }
  // WebKit and Chromium enumerate different white-space longhands. Reapply the
  // parsed shorthand when it is a plain CSS keyword sequence (never a function).
  const ws=css.getPropertyValue('white-space');
  if(ws&&/^[a-z-]+(?:\s+[a-z-]+)*$/i.test(ws))output.setProperty('white-space',ws,css.getPropertyPriority('white-space'));
  if(omitted&&report)report.count=(report.count||0)+1;
  return output.cssText;
}
function safeHTML(s,assetMap,ids,options={}){
  const t=document.createElement('template');t.innerHTML=str(s,'HTML');
  const tags=new Set('P H1 H2 H3 H4 H5 H6 UL OL LI B STRONG I EM S STRIKE DEL U BLOCKQUOTE HR A TABLE THEAD TBODY TFOOT TR TD TH BR SPAN DIV FIGURE SUB SUP CODE PRE'.split(' '));
  for(const el of t.content.querySelectorAll('*')){
    if(!tags.has(el.tagName))fail('原稿に未対応または安全でないHTML要素があります：'+el.tagName);
    for(const a of [...el.attributes]){
      const n=a.name,v=a.value;
      if(n==='href'&&el.tagName==='A'&&/^(https?:\/\/|mailto:|#)/i.test(v.trim())&&!/[\u0000-\u001f\u007f]/.test(v))continue;
      if(n==='target'&&el.tagName==='A'&&v==='_blank'){el.setAttribute('rel','noopener noreferrer');continue}
      if(n==='rel'&&el.tagName==='A')continue;
      if(n==='class'&&/^[A-Za-z0-9 _-]*$/.test(v))continue;
      if(n==='contenteditable'&&el.tagName==='FIGURE'&&v==='false')continue;
      if(n==='data-img'&&el.tagName==='FIGURE'){id(v);if(ids)ids.push(v);if(assetMap){if(!assetMap.has(v))fail('画像参照が不正です。');el.setAttribute(n,assetMap.get(v))}continue}
      if(n==='data-name'&&el.tagName==='FIGURE')continue;
      if(n==='data-c'&&el.tagName==='SPAN'){id(v);continue}
      if(['colspan','rowspan','start'].includes(n)&&/^[0-9]{1,3}$/.test(v))continue;
      if(n==='style'){
        if(options.preserveStyle)continue; // ZIP data is inert; do not discard original CSS during backup.
        const css=safeInlineStyle(el,options.styleReport);
        if(css)el.setAttribute('style',css);else el.removeAttribute('style');
        continue
      }
      fail('原稿に未対応または安全でないHTML属性があります：'+n)
    }
    if(el.tagName==='FIGURE'&&(!el.classList.contains('im')||!el.hasAttribute('data-img')||el.childNodes.length))fail('画像参照の形式が不正です。');
  }
  return t.innerHTML
}
g.BackupV1={MAX,fail,obj,arr,id,str,clone,checked,parse,canonical,strip,unique,nestedIds,hash,random,alias,claimOwner,version,plan,pack,read,filename,download,preview,exportNotice,allHistory,idbAll,write,historyPlan,stageHistory,assetPlan,stateCAS,runLocked,collectAssets,safeHTML,zip,unzip};
})(globalThis);
