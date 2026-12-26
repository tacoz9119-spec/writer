/* HistoryV2: local history and trash. Existing version-1 snapshots are retained.
   A trash record and its final snapshot commit together before the primary
   record may be hidden/deleted. If the second DB commit fails or the process
   exits, the original remains and the protected copy can be recovered. */
(function(g){
'use strict';
const DAY=864e5;
function make(o){
 const B=g.BackupV1;let busy=false,ui=null,undoEl=null,clockStart=Date.now(),mono=performance.now(),clock={seen:clockStart,suspect:false};
 const owner=()=>{try{return localStorage.getItem('backup-owner-v1-'+o.app)||'local'}catch(e){return 'local'}};
 const visible=x=>!x.owner||x.owner==='local'||x.owner===owner();
 const clockKey='history-v2-clock-'+o.app;
 function writeClock(suspect){try{clock={seen:suspect?clock.seen:Date.now(),suspect:!!suspect};localStorage.setItem(clockKey,JSON.stringify(clock))}catch(e){clock.suspect=true}}
 try{let c=JSON.parse(localStorage.getItem(clockKey)||'null'),n=Date.now();if(c&&c.seen){clock=c;writeClock(c.suspect||n<c.seen-300000||n-c.seen>7*DAY)}else writeClock(false)}catch(e){clock.suspect=true}
 function clockOK(){try{const c=JSON.parse(localStorage.getItem(clockKey)||'null');return c&&!c.suspect&&!clock.suspect&&Math.abs(Date.now()-clockStart-(performance.now()-mono))<300000}catch(e){return false}}
 const sort=(a,b)=>b.at-a.at||b.k-a.k;
 const day=t=>{const d=new Date(t);return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate()};
 function retained(list,now){let n=0;const days=new Set(),keep=new Set();for(const x of list.slice().sort(sort)){if(x.fixed||x.at>now){keep.add(x.k);continue}if(n++<5){keep.add(x.k);continue}if(now-x.at<=30*DAY&&!days.has(day(x.at))){days.add(day(x.at));keep.add(x.k)}}return keep}
 const fields=x=>B.strip(x,['k','doc','at','why','dev','owner','h','chars','fixed','name','updatedAt','createdAt','created','c']);
 async function rows(id){const db=await o.open(),a=await B.idbAll(db,'snaps');return a.filter(x=>visible(x)&&(id==null||x.doc===id)).sort(sort)}
 async function trash(){return (await B.idbAll(await o.open(),'trash')).filter(visible).sort((a,b)=>b.deletedAt-a.deletedAt)}
 async function hasData(){try{return (await rows()).length>0||(await trash()).length>0}catch(e){return true}}
 async function lock(fn,{allowSync=false}={}){
  if(busy||B.runLocked.busy||(!allowSync&&o.blocked&&o.blocked()))throw Error('同期・保存処理中です。少し待ってもう一度お試しください。');
  busy=true;const prev=document.body.inert;document.body.inert=true;
  try{return await fn()}finally{document.body.inert=prev;busy=false;if(o.onUnlock)o.onUnlock()}
 }
 function newrow(row,name){const r={...B.clone(row),owner:owner()};delete r.k;if(name){r.fixed=true;r.name=name}return r}
 async function save(row,{required=false,name=null}={}){
  if(!row||!row.doc){if(required)throw Error('保存する文書がありません。');return false}
  const db=await o.open(),r=newrow(row,name);let result=false;
  await B.write(db,['snaps','trash'],tx=>{
   const st=tx.objectStore('snaps'),q=st.index('doc').getAll(r.doc),t=tx.objectStore('trash').index('doc').getAll(r.doc);
   let count=0;function done(){if(++count!==2)return;
    const list=(q.result||[]).filter(visible).sort(sort),latest=list.find(x=>!x.fixed);
    if(!name&&latest&&B.canonical(fields(latest))===B.canonical(fields(r))){result=true;return}
    const add=st.add(r);add.onsuccess=()=>{result=true;
      if(required||name||busy||!clockOK()||(t.result||[]).length||!o.active(r.doc))return;
      const keep=retained([{...r,k:add.result},...list],Date.now());for(const x of list)if(!keep.has(x.k))st.delete(x.k)
    }
   }q.onsuccess=done;t.onsuccess=done;
  });return result
 }
 async function stageDelete(row,body,cloud){
  const db=await o.open(),r=newrow(row),entry={key:'tr-'+B.random(),doc:row.doc,owner:owner(),deletedAt:Date.now(),cloud:!!cloud,body:B.clone(body)};
  await B.write(db,['snaps','trash'],tx=>{tx.objectStore('snaps').add(r);tx.objectStore('trash').add(entry)});
  return entry
 }
 function expired(t){return Math.max(t.deletedAt+30*DAY,t.protectUntil||0)}
 function eligible(t){return visible(t)&&!o.active(t.doc)&&!o.pending(t.doc)&&clockOK()&&Date.now()>=expired(t)&&(!t.cloud||o.synced())}
 async function erase(t,restored=false){
  const db=await o.open();
  await B.write(db,['snaps','trash'],tx=>{
   const ts=tx.objectStore('trash'),st=tx.objectStore('snaps'),q=ts.index('doc').getAll(t.doc);
   q.onsuccess=()=>{const all=q.result||[];if(!all.some(x=>x.key===t.key&&visible(x))){tx.abort();return;}
    ts.delete(t.key);if(!o.active(t.doc)&&(!o.pending(t.doc)||restored)&&!all.some(x=>x.key!==t.key)){
      const h=st.index('doc').getAll(t.doc);h.onsuccess=()=>{for(const x of h.result||[])if(visible(x))st.delete(x.k)}
    }
   }
  })
 }
 async function copyHistory(id,target){
  if(id===target)return async()=>{};
  const db=await o.open(),list=await rows(id),keys=[];
  await B.write(db,['snaps'],tx=>{const st=tx.objectStore('snaps');for(const row of list){let r={...row,doc:target,owner:owner()};delete r.k;if(o.retargetRow)r=o.retargetRow(r,target);const q=st.add(r);q.onsuccess=()=>keys.push(q.result)}});
  return ()=>B.write(db,['snaps'],tx=>{const st=tx.objectStore('snaps');keys.forEach(k=>st.delete(k))})
 }
 async function restore(key){
  let id,cleanup=false;
  await lock(async()=>{
   const t=(await trash()).find(x=>x.key===key);if(!t)throw Error('ゴミ箱のデータがありません。');
   const old=t.doc;id=!t.cloud&&owner()==='local'&&!o.active(old)&&!o.pending(old)?old:o.newId();
   const undo=await copyHistory(old,id);
   try{await o.restore(t.body,id)}catch(e){await undo().catch(()=>{});throw e}
   try{await erase(t,true)}catch(e){cleanup=true;}
  });
  close();o.notice(cleanup?'復元しました。ゴミ箱のコピーは安全のため残っています。':'ゴミ箱から復元しました。');return id
 }
 async function purge(key,auto=false){
  await lock(async()=>{const t=(await trash()).find(x=>x.key===key);if(!t)return;if(auto&&!eligible(t))return;if(o.pending(t.doc))throw Error('この文書は削除の同期待ちです。');await erase(t)});
  if(!auto){o.notice('ゴミ箱から完全削除しました。');await showTrash()}
 }
 async function cleanup(){
  if(busy||B.runLocked.busy||o.blocked&&o.blocked())return;
  try{if(!clockOK()){writeClock(true);return}writeClock(false);for(const t of await trash())if(eligible(t))await purge(t.key,true)}catch(e){}
 }
 async function mutate(row,action,name){
  await lock(async()=>{const db=await o.open();await B.write(db,['snaps'],tx=>{const st=tx.objectStore('snaps'),q=st.get(row.k);q.onsuccess=()=>{let r=q.result;if(!r||r.doc!==row.doc||!visible(r)){tx.abort();return}if(action==='delete'){if(!r.fixed){tx.abort();return}st.delete(r.k);return}if(action==='pin'){r.fixed=true;r.name=name;r.owner=owner()}else{delete r.fixed;delete r.name}st.put(r)}})})
 }
 function err(e){o.notice('操作できませんでした：'+(e&&e.message||'保存エラー'))}
 function el(tag,text){const x=document.createElement(tag);if(text!=null)x.textContent=text;return x}
 function button(label,fn){const b=el('button',label);b.type='button';b.addEventListener('click',async()=>{if(b.disabled)return;b.disabled=true;try{await fn()}catch(e){err(e)}finally{b.disabled=false}});return b}
 function close(){if(ui){try{ui.close()}catch(e){}ui.remove();ui=null}}
 function dialog(title){close();const d=el('dialog');d.className='history-v2-dialog';const head=el('header'),h=el('h2',title),x=button('閉じる',close);head.append(h,x);d.append(head);d.addEventListener('cancel',close);document.body.append(d);d.showModal();ui=d;return d}
 function section(d,head,detail){const s=el('section');s.append(el('h3',head));if(detail)s.append(el('p',detail));d.append(s);return s}
 function promptName(value=''){const n=prompt('固定版の名前',value);if(n===null)return null;const x=n.trim();if(!x||x.length>100)throw Error('1〜100文字の名前を指定してください。');return x}
 async function showHistory(id){
  const list=id?await rows(id):[],d=dialog('以前の版');d.append(el('p','この端末に保存されます。固定版は通常の自動整理の対象外です。'));
  const bar=el('div');bar.className='history-v2-actions';if(id&&o.active(id))bar.append(button('この版を保存',async()=>{const name=promptName();if(!name)return;await lock(()=>o.pinCurrent(id,name));await showHistory(id)}));bar.append(button('ゴミ箱',()=>showTrash()));d.append(bar);
  if(!list.length)d.append(el('p','まだ以前の版はありません。'));
  for(const r of list){
   const group=section(d,(r.fixed?'固定版：'+r.name+'　':'')+new Date(r.at).toLocaleString('ja-JP'),(r.title||'無題')+'　'+(r.chars||0).toLocaleString('ja-JP')+'字');
   const detail=el('details');detail.append(el('summary','内容を確認'));const pv=el('p',o.preview(r)||'（内容なし）');pv.className='history-v2-preview';detail.append(pv);
   const acts=el('div');acts.className='history-v2-actions';
   acts.append(button('この版に戻す',async()=>{await lock(()=>o.restoreVersion(r));close()}));
   if(o.compare&&o.active(id))acts.append(button('今の原稿と比べる',()=>{close();o.compare(r.k)}));
   acts.append(button(r.fixed?'名前を変更':'この版を固定',async()=>{const n=promptName(r.name||'');if(n){await mutate(r,'pin',n);await showHistory(id)}}));
   if(r.fixed){acts.append(button('固定を解除',async()=>{if(confirm('通常履歴の保持ルールに戻しますか？')){await mutate(r,'unpin');await showHistory(id)}}),button('固定版を削除',async()=>{if(confirm('固定版を完全削除しますか？')){await mutate(r,'delete');await showHistory(id)}}))}
   detail.append(acts);group.append(detail)
  }
 }
 async function showTrash(unknown=false){
  const ts=await trash(),all=await rows(),d=dialog('ゴミ箱');d.append(el('p','この端末のゴミ箱です。削除から30日間保護します。完全削除時には、参照先がなくなる固定版と通常履歴も削除対象になります。'));
  if(!clockOK()){d.append(el('p','端末時刻に不確実な変化があるため、期限による自動整理を停止しています。'),button('端末の時刻を確認する',async()=>{if(confirm('端末時刻：'+new Date().toLocaleString()+'\n正しい時刻であることを確認しますか？')){clockStart=Date.now();mono=performance.now();writeClock(false);await showTrash()}}))}
  if(!ts.length)d.append(el('p','ゴミ箱は空です。'));
  for(const t of ts){let rem=Math.max(0,Math.ceil((expired(t)-Date.now())/DAY)),group=section(d,o.label(t.body)||'無題',new Date(t.deletedAt).toLocaleString('ja-JP')+'・残り'+rem+'日'+(o.active(t.doc)?'（現行の文書もあります）':'')+(o.pending(t.doc)?'（同期待ち）':''));
   const acts=el('div');acts.className='history-v2-actions';acts.append(button('復元',()=>restore(t.key)),button('完全削除',async()=>{if(confirm('完全削除しますか？ 関連する固定版・通常履歴も削除対象になります。'))await purge(t.key)}));group.append(acts)
  }
  const dead=new Map();for(const r of all)if(!o.active(r.doc)&&!ts.some(t=>t.doc===r.doc)&&!o.pending(r.doc)&&!dead.has(r.doc))dead.set(r.doc,r);
  const old=[...dead.values()];if(old.length){const g=section(d,'旧方式の削除履歴','削除日時と最新状態は確認できません。別文書としてのみ作り直します。');if(old.some(r=>!r.owner&&owner()!=='local')&&!unknown)g.append(button('所有者未確認の旧履歴を確認',()=>{if(confirm('ご自身の旧履歴である場合のみ表示してください。'))return showTrash(true)}));for(const r of old.filter(x=>unknown||x.owner||owner()==='local'))g.append(button((r.title||'無題')+'　'+new Date(r.at).toLocaleDateString('ja-JP'),async()=>{if(confirm('旧履歴から別の文書を作り直しますか？')){await lock(()=>o.restoreVersion(r,true));close()}}))}
 }
 function undoToast(t){if(undoEl)undoEl.remove();const x=el('div');x.className='history-v2-toast';x.append(el('span','ゴミ箱に移しました。'),button('元に戻す',async()=>{await restore(t.key);x.remove()}));document.body.append(x);undoEl=x;setTimeout(()=>x.remove(),10000)}
 async function backup(){const [h,t]=await Promise.all([rows(),trash()]);return {history:h.map(x=>B.strip(x,['owner'])),trash:t.map(x=>B.strip(x,['owner']))}}
 function checkedTrash(raw){if(!B.obj(raw)||!Number.isFinite(raw.deletedAt)||raw.deletedAt<=0||!B.obj(raw.body))B.fail('ゴミ箱データが不正です。');B.id(raw.key);B.id(raw.doc);return raw}
 function incomingTrash(data){if(data.historySchema!=null&&data.historySchema!==2)B.fail('未対応の履歴・ゴミ箱形式です。');const a=B.arr(data.trash||[],'ゴミ箱'),keys=new Set();for(const x of a){checkedTrash(x);if(keys.has(x.key))B.fail('ゴミ箱のIDが重複しています。');keys.add(x.key)}return a}
 async function importPlan(incoming,history,mapping,validateTrash,validateHistory,warnings){
  const ts=await trash(),existing=await rows(),add=[],map=new Map(mapping),tm=new Map(),hi=[];
  for(const raw of incoming){
   const body=validateTrash(B.clone(raw.body),raw.doc),fp=B.canonical([raw.deletedAt,body]),key=await B.alias(o.app,'trash',raw.key,fp);
   let prior=ts.find(t=>(t.key===key||t.key===raw.key)&&t.deletedAt===raw.deletedAt&&B.canonical(t.body)===B.canonical(body)),doc=prior?prior.doc:await B.alias(o.app,o.app==='Kousei'?'work':'trash-doc','trash:'+raw.doc,key);
   if(!prior){while(o.active(doc)||o.pending(doc)||ts.some(t=>t.doc===doc)||add.some(t=>t.doc===doc)||[...map.values()].includes(doc))doc=o.newId();add.push({key,doc,body,owner:owner(),cloud:true,deletedAt:raw.deletedAt,protectUntil:Date.now()+DAY});if(raw.deletedAt+30*DAY<Date.now())warnings.push('期限経過済みのゴミ箱データを、読み込み後少なくとも1日保護します。')}
   if(!tm.has(raw.doc))tm.set(raw.doc,[]);tm.get(raw.doc).push(doc)
  }
  for(const r of history){if(r.fixed&&(!r.name||typeof r.name!=='string'||r.name.length>100))B.fail('固定版の名称が不正です。');const targets=tm.get(r.doc)||[];if(map.has(r.doc)||!targets.length)hi.push(r);for(const doc of targets){hi.push({...r,doc});map.set(doc,doc)}}
  if(o.app==='Kousei')for(const r of hi)if(!map.has(r.doc))map.set(r.doc,await B.alias(o.app,'work','legacy:'+r.doc,'deleted'));
  const hp=await B.historyPlan(o.open,hi,map,(h,doc)=>{const r=validateHistory(h,doc);r.owner=owner();if(!r.fixed){delete r.fixed;delete r.name}return r},warnings,o.app);
  return {db:await o.open(),history:hp.add,trash:add}
 }
 async function stageImport(p){
  const keys=[],trashKeys=[];await B.write(p.db,['snaps','trash'],tx=>{const st=tx.objectStore('snaps'),ts=tx.objectStore('trash');for(const r of p.history){const q=st.add(r);q.onsuccess=()=>keys.push(q.result)}for(const t of p.trash){ts.add(t);trashKeys.push(t.key)}});
  return ()=>B.write(p.db,['snaps','trash'],tx=>{const st=tx.objectStore('snaps'),ts=tx.objectStore('trash');keys.forEach(k=>st.delete(k));trashKeys.forEach(k=>ts.delete(k))})
 }
 return {get busy(){return busy},owner,visible,rows,trash,hasData,lock,save,stageDelete,restore,purge,cleanup,showHistory,showTrash,undoToast,backup,incomingTrash,importPlan,stageImport,retained,clockOK,err}
}
function upgrade(db){if(!db.objectStoreNames.contains('snaps')){const s=db.createObjectStore('snaps',{keyPath:'k',autoIncrement:true});s.createIndex('doc','doc')}if(!db.objectStoreNames.contains('trash')){const t=db.createObjectStore('trash',{keyPath:'key'});t.createIndex('doc','doc')}}
function unpack(v){if(!v||typeof v!=='object')return null;if('stringValue'in v)return v.stringValue;if('integerValue'in v)return Number(v.integerValue);if('doubleValue'in v)return v.doubleValue;if('booleanValue'in v)return v.booleanValue;if('nullValue'in v)return null;if(v.arrayValue)return (v.arrayValue.values||[]).map(unpack);if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,val])=>[k,unpack(val)]));return null}
function fields(d){return Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,unpack(v)]))}
function value(v){if(v===null)return{nullValue:null};if(typeof v==='string')return{stringValue:v};if(typeof v==='boolean')return{booleanValue:v};if(Number.isInteger(v))return{integerValue:String(v)};if(typeof v==='number')return{doubleValue:v};if(Array.isArray(v))return{arrayValue:{values:v.map(value)}};return{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,value(x)]))}}}
/* Authenticated REST commit, atomic parent and child update-time preconditions.
   Never delete cloud data if the known revision/body cannot be verified. */
async function conditionalDelete({project,user,collection,id,revision,revField,sub,expected,marker,stillValid,selectChild}){
 if(!project||!user||!user.uid||!id||!stillValid())throw Error('同期アカウントを確認できません。');
 const B=g.BackupV1,db='projects/'+project+'/databases/(default)',root='https://firestore.googleapis.com/v1/'+db+'/documents',path=['users',user.uid,collection,id].map(encodeURIComponent).join('/'),url=root+'/'+path;
 const token=await user.getIdToken(),headers={Authorization:'Bearer '+token},c=new AbortController(),timer=setTimeout(()=>c.abort(),25000);
 async function get(u){const r=await fetch(u,{headers,cache:'no-store',signal:c.signal});if(r.status===404)return null;if(!r.ok)throw Error('同期先の確認に失敗しました（'+r.status+'）');return r.json()}
 try{
  const parent=await get(url);if(!parent)return 'absent';
  const p=fields(parent);if(p.deleted)return 'absent';
  if(!revision||Number(p[revField])!==revision||!parent.updateTime)return 'conflict';
  let children=[];if(sub){let page='';do{const a=await get(url+'/'+encodeURIComponent(sub)+'?pageSize=300'+(page?'&pageToken='+encodeURIComponent(page):''));if(!a)return 'conflict';children.push(...(a.documents||[]));if(children.length>450)return 'conflict';page=a.nextPageToken||''}while(page)}
  const actual=children.map(d=>[decodeURIComponent(d.name.split('/').pop()),selectChild(fields(d))]).sort((a,b)=>a[0].localeCompare(b[0]));
  if(expected==null||await B.hash(B.canonical(actual))!==expected)return 'conflict';
  if(!stillValid())throw Error('同期状態が変更されました。');
  const writes=children.map(d=>({delete:d.name,currentDocument:{updateTime:d.updateTime}}));
  const pre={updateTime:parent.updateTime};writes.push(marker?{update:{name:parent.name,fields:Object.fromEntries(Object.entries(marker).map(([k,v])=>[k,value(v)]))},currentDocument:pre}:{delete:parent.name,currentDocument:pre});
  const r=await fetch(root+':commit',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({writes}),signal:c.signal});
  if(r.ok)return 'deleted';const e=await r.json().catch(()=>({}));if(['FAILED_PRECONDITION','ABORTED','NOT_FOUND'].includes(e.error?.status)||r.status===409||r.status===412)return 'conflict';throw Error('同期先の削除に失敗しました（'+r.status+'）')
 }finally{clearTimeout(timer)}
}
async function expectedPairs(pairs){return g.BackupV1.hash(g.BackupV1.canonical(pairs.slice().sort((a,b)=>a[0].localeCompare(b[0]))))}
function recordStore(getDB){
 const B=g.BackupV1,known=new Map();let tail=Promise.resolve();
 const remember=r=>known.set(r.id,B.clone(r));
 function seed(list){for(const r of list||[])remember(r);return list||[]}
 function op(id,record){
  const copy=record?B.clone(record):null;
  const p=tail.catch(()=>{}).then(async()=>{
   const db=getDB();if(!db)throw Error('端末保存領域を開けません。');
   const expected=known.get(id);
   await B.write(db,['docs'],tx=>{const st=tx.objectStore('docs'),q=st.get(id);q.onsuccess=()=>{if(B.canonical(q.result)!==B.canonical(expected)){tx.abort();return}if(copy)st.put(copy);else st.delete(id)}});
   if(copy)remember(copy);else known.delete(id)
  });tail=p;return p
 }
 return {seed,remember,put:r=>op(r.id,r),del:id=>op(id,null)}
}
g.HistoryV2={make,upgrade,conditionalDelete,expectedPairs,recordStore}
})(globalThis);
