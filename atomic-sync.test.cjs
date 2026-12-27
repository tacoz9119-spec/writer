'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const i=html.indexOf('g.BackupV1='),a=html.lastIndexOf('(function(g){',i),b=html.indexOf('})(globalThis);',i);
const m=html.indexOf('g.AtomicSyncV1='),ma=html.lastIndexOf('(function(g){',m),mb=html.indexOf('})(globalThis);',m);
const src=html.slice(a,b+'})(globalThis);'.length)+'\n'+html.slice(ma,mb+'})(globalThis);'.length);
const coll=process.env.SYNC_COLLECTION||'docs';
function fixture(){
 let seq=0,active=true,cloud=new Map(),calls=[],race=null,lost=false;
 const name='projects/fixture/databases/(default)/documents/users/fixture/'+coll+'/item',stamp=()=>new Date(1800000000000+(++seq)*1000).toISOString();
 const wire=(name,fields)=>({name,fields,updateTime:stamp()});
 const sv=s=>({stringValue:s});
 const response=(x,status=200)=>new Response(JSON.stringify(x),{status});
 const fetch=async(url,opt)=>{
  const u=new URL(url),resource=decodeURIComponent(u.pathname.slice('/v1/'.length));calls.push({url,method:opt.method,body:opt.body&&JSON.parse(opt.body)});
  assert.equal(opt.headers.Authorization,'Bearer mock');
  if(opt.method==='GET'){
   if(resource.endsWith('/parts')||resource.endsWith('/eps'))return response({documents:[...cloud.values()].filter(x=>x.name.startsWith(resource+'/'))});
   return cloud.has(resource)?response(cloud.get(resource)):response({},404);
  }
  assert.equal(opt.method,'POST');assert.equal(resource,'projects/fixture/databases/(default)/documents:commit');
  if(race){race();race=null}
  const w=JSON.parse(opt.body).writes;
  for(const x of w){const id=x.update?.name||x.delete,p=x.currentDocument,actual=cloud.get(id);assert.ok(id.startsWith(name));assert.ok(p);if(p.exists===false?!!actual:actual?.updateTime!==p.updateTime)return response({error:{status:'FAILED_PRECONDITION'}},400)}
  for(const x of w){if(x.delete)cloud.delete(x.delete);else cloud.set(x.update.name,wire(x.update.name,x.update.fields))}
  if(lost){lost=false;throw Error('response lost')}
  return response({});
 };
 const ctx=vm.createContext({workspaceName:name=>name,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,crypto:webcrypto,URL,Response,AbortController,setTimeout,clearTimeout,fetch});
 vm.runInContext(src,ctx);const AS=ctx.AtomicSyncV1,s={project:'fixture',collection:coll,user:{uid:'fixture',getIdToken:async()=>'mock'},valid:()=>active};
 const seed=(content='old')=>{cloud.set(name,wire(name,{title:sv('fixture'),parts:{integerValue:'1'},updatedAt:{integerValue:'1'}}));cloud.set(name+'/parts/0',wire(name+'/parts/0',{text:sv(content)}))};
 return {AS,s,cloud,calls,name,seed,race:cb=>race=cb,lost:()=>lost=true,logout:()=>active=false}
}
test('new, changed, shortened and unchanged split data use one conditional commit',async()=>{
 const f=fixture(),{AS,s,calls}=f;let t=await AS.target({parts:2,updatedAt:1},AS.parts('abcdef',3));
 assert.equal(await AS.read(s,'item','parts'),null);assert.equal(await AS.commit(s,'item','parts',null,t),true);
 let r=await AS.read(s,'item','parts');assert.equal(r.fp,t.fp);assert.equal(AS.readParts(r),'abcdef');
 t=await AS.target({parts:2,updatedAt:2},AS.parts('abcxyz',3));assert.ok(await AS.commit(s,'item','parts',r,t));
 let w=calls.filter(x=>x.method==='POST').at(-1).body.writes;assert.equal(w.length,2);assert.ok(w[0].update.name.endsWith('/parts/1'));
 r=await AS.read(s,'item','parts');t=await AS.target({parts:1,updatedAt:3},AS.parts('abc',3));assert.ok(await AS.commit(s,'item','parts',r,t));w=calls.filter(x=>x.method==='POST').at(-1).body.writes;assert.equal(w.length,2);assert.ok(w[0].delete.endsWith('/parts/1'));assert.equal(AS.readParts(await AS.read(s,'item','parts')),'abc');
});
test('a concurrent parent update rejects the whole commit, no child is modified',async()=>{
 const f=fixture(),{AS,s,cloud,name}=f;f.seed();const r=await AS.read(s,'item','parts'),t=await AS.target({parts:1,updatedAt:2},AS.parts('new',10));
 f.race(()=>{const old=cloud.get(name);cloud.set(name,{...old,updateTime:'other'})});assert.equal(await AS.commit(s,'item','parts',r,t),false);assert.equal(cloud.get(name+'/parts/0').fields.text.stringValue,'old');
});
test('lost response is reconciled by operation ID and exact fingerprint; same revision is not enough',async()=>{
 const f=fixture(),{AS,s}=f;f.seed();const before=await AS.read(s,'item','parts'),t=await AS.target({parts:1,updatedAt:1},AS.parts('new',10));
 f.lost();await assert.rejects(AS.commit(s,'item','parts',before,t),/response lost/);const r=await AS.read(s,'item','parts');
 assert.ok(AS.confirmed(r,{syncPending:{op:t.parent.syncOp,fp:t.fp}}));assert.equal(AS.baseMatches(r,{remoteAt:1,syncFP:before.fp}),false);assert.equal(AS.baseMatches(r,{remoteAt:1}),false);
});
test('invalid/incomplete child data cannot be used as a successful version',async()=>{
 const f=fixture(),{AS,s,cloud,name}=f;const t=await AS.target({parts:1,updatedAt:1},AS.parts('first',8));await AS.commit(s,'item','parts',null,t);
 cloud.delete(name+'/parts/0');await assert.rejects(AS.read(s,'item','parts'),/一致/);
});
test('a session change before commit prevents all writes',async()=>{
 const f=fixture(),{AS,s,calls}=f;f.seed();const before=await AS.read(s,'item','parts'),t=await AS.target({parts:1,updatedAt:2},AS.parts('after',10));f.logout();await assert.rejects(AS.commit(s,'item','parts',before,t),/アカウント/);assert.equal(calls.filter(x=>x.method==='POST').length,0);
});

// Exercise the actual receiving queue and status functions with isolated inputs.
// Browser regression below covers real IndexedDB and applyRemoteInner.
function receiveFixture(){
 const between=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i);return html.slice(i,j)};
 const calls=[],timers=new Map(),rows=new Map([['absent',{id:'absent',remoteAt:1}],['unsent',{id:'unsent',dirty:true}]]),bad=new Set(['first']);
 let timer=0;const el={dataset:{},setAttribute(){}},mark={dataset:{},setAttribute(){}};
 const storage=new Map();let clock=1800000000000;
 const user={uid:'fixture'},catsMeta={dirty:false,remoteAt:0},context=vm.createContext({workspaceName:name=>name,
  console,Date:{now:()=>++clock},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},paintSyncDetails(){},schedulePush(){},ownerBinding:{matches:()=>true},CFG:{projectId:'fixture'},SYNC_COLLECTION:coll,fuid:user.uid,auth:{currentUser:user},mode:'online',now:()=>Date.now(),S:{get docs(){return [...rows.values()]}},catsMeta,
  localPending:false,savingLocal:0,saveErr:null,pushing:false,lastSync:0,syncWait:false,
  unsubRemote:null,pushT:0,AS:{valid:s=>{if(!s.valid())throw Error('invalid session')},read:async(s,id)=>{calls.push(id);if(bad.has(id))throw Error('receive failed');return id==='absent'?null:{id}}},
  V:{busy:false,lock:fn=>fn()},BAK:{runLocked:{busy:false}},applyRemoteInner:async(id,r)=>{if(r)rows.set(id,{id,remoteAt:1});else rows.delete(id)},
  applyCats:async r=>{if(r)catsMeta.remoteAt=1},document:{getElementById:()=>el},
  setTimeout:fn=>{timers.set(++timer,fn);return timer},clearTimeout:id=>timers.delete(id)
 });
 vm.runInContext(between('let authGeneration=0,','function checkSession')+between('function dirtyAny(){','async function pushAll(')+between('async function syncRemote(','async function pushCats(')+between('let remoteQueue=Promise.resolve();','function startSync(')+between('function stopSync(){','/* 起動時やアプリに戻ったとき')+between('function updateSave(){','/* ---------- 以前の版')+'authKnown=true;',context);
 const run=code=>vm.runInContext(code,context);
 const snap=(ids,changes=ids,metadata={})=>({docs:ids.map(id=>({id,metadata:{}})),metadata,docChanges:()=>changes.map(id=>({doc:{id}}))});
 const notify=(...args)=>{context.snapshot=snap(...args);return run('onRemote(snapshot)')};
 return {context,run,notify,calls,rows,bad,timers,el,catsMeta,retry:async()=>{for(const [key,fn] of [...timers]){timers.delete(key);fn()}await run('remoteQueue')}};
}
test('receive failure keeps later changes, retries failed ID without another snapshot, and checks missing remote IDs only',async()=>{
 const f=receiveFixture();f.rows.delete('unsent');
 await f.notify([],[],{fromCache:true});assert.deepEqual(f.calls,[]);assert.equal(f.el.title,'最新の版を確認中…');
 const pending=f.notify(['first','later']);assert.equal(f.el.title,'同期中…');await pending;
 assert.deepEqual(f.calls,['first','later','absent']);assert.ok(f.rows.has('later'));assert.ok(!f.rows.has('absent'));
 assert.equal(f.el.title,'同期に失敗（再試行します）');assert.equal(f.context.lastSync,0);
 f.bad.clear();await f.retry();assert.equal(f.calls.at(-1),'first');assert.ok(f.rows.has('first'));assert.equal(f.el.title,'同期済み');assert.ok(f.context.lastSync>0);
});
test('pending or cached snapshots force authoritative replay and never remove an unsent local record',async()=>{
 const f=receiveFixture();f.bad.clear();await f.notify(['later']);assert.ok(f.rows.has('unsent'));assert.equal(f.el.title,'端末に保存済み・同期待ち');
 await f.notify(['later','new'],['new'],{hasPendingWrites:true});assert.ok(!f.rows.has('new'));assert.equal(f.el.title,'最新の版を確認中…');
 await f.notify(['later','new'],[]);assert.ok(f.rows.has('new'));assert.ok(f.rows.has('unsent'));
});
test('receiving and queued work prevent a false synced status, canceled session cannot apply its snapshot',async()=>{
 const f=receiveFixture();f.rows.delete('unsent');f.bad.clear();await f.notify(['later']);
 f.run('remoteWorking=true;updateSave()');assert.equal(f.el.title,'同期中…');
 f.run('remoteWorking=false;updateSave()');assert.equal(f.el.title,'同期済み');
 const old=f.notify(['later','old'],['old']);assert.equal(f.el.title,'同期中…');
 f.run('stopSync();updateSave()');await old;assert.ok(!f.rows.has('old'));assert.equal(f.el.title,'最新の版を確認中…');
 await f.notify(['later','new'],[]);assert.ok(f.rows.has('new'));assert.equal(f.el.title,'同期済み');
});

test('Writer category receive failure does not block other documents and category conflict prevents synced status',async()=>{
 const f=receiveFixture();f.rows.delete('unsent');f.bad.clear();f.bad.add('_cats');
 await f.notify(['_cats','later']);assert.ok(f.rows.has('later'));assert.equal(f.el.title,'同期に失敗（再試行します）');assert.equal(f.context.lastSync,0);
 f.bad.clear();await f.retry();assert.equal(f.calls.at(-1),'_cats');assert.equal(f.catsMeta.remoteAt,1);assert.equal(f.el.title,'同期済み');
 f.catsMeta.conflict={remote:[]};f.run('updateSave()');assert.equal(f.el.title,'カテゴリ・表記ルールの競合を確認してください');assert.equal(f.run('syncComplete()'),false);
 delete f.catsMeta.conflict;f.run('stopSync();updateSave()');await f.notify(['later'],[]);
 assert.equal(f.calls.at(-1),'_cats'); // missing previously synced category ID is explicitly rechecked
});

test('last confirmed time is owner/project-scoped and advances only on successful authoritative reconciliation',async()=>{
 const f=receiveFixture(),stamp=()=>f.run('lastSyncConfirmed()');
 assert.equal(stamp(),0);assert.equal(f.run('pendingSyncCount()'),1);
 f.rows.delete('unsent');await f.notify([],[],{fromCache:true});assert.equal(stamp(),0);
 await f.notify(['first','later']);assert.equal(stamp(),0);assert.equal(f.run('syncReceiveText()'),'1件');
 f.bad.clear();await f.retry();const first=stamp();assert.ok(first>0);assert.equal(f.run('pendingSyncCount()'),0);
 f.run('lastSyncRecord=null;lastSync=0');assert.equal(stamp(),first);
 f.run("fuid='other'");assert.equal(stamp(),0);assert.equal(f.run('syncPendingText()'),'—');f.run("fuid='fixture'");
 f.run("CFG.projectId='other'");assert.equal(stamp(),0);f.run("CFG.projectId='fixture'");assert.equal(stamp(),first);
 f.run('confirmSync()');assert.equal(stamp(),first);
 f.rows.get('first').dirty=true;await f.notify(['first','later'],[]);assert.equal(stamp(),first);delete f.rows.get('first').dirty;
 f.run('saveErr="local"');await f.notify(['first','later'],[]);assert.equal(stamp(),first);f.run('saveErr=null');
 await f.notify(['first','later'],[],{hasPendingWrites:true});assert.equal(stamp(),first);
 await f.notify(['first','later'],[]);assert.ok(stamp()>first);
});
