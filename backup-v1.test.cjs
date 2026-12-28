const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
require('./backup-v1.js');
const B=globalThis.BackupV1;
const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)};
globalThis.confirm=()=>true;
const cmp=x=>B.strip(x,['id','updatedAt']);
const suffix=x=>{x.title+='（バックアップ）'};
test('new/identical/changed same source id, independent ids, repeated conflict',async()=>{
  const x={id:'a',title:'原稿',body:'文',notes:{a:1}}, y={...x,notes:{a:2}};
  const p=await B.plan('Test','document',[x],[],cmp,suffix);
  assert.equal(p.add.length,1);assert.notEqual(p.add[0].id,x.id);
  let existing=[...p.add];
  const again=await B.plan('Test','document',[x],existing,cmp,suffix);
  assert.equal(again.skip.length,1);
  const changed=await B.plan('Test','document',[y],existing,cmp,suffix);
  assert.equal(changed.copies.length,1);assert.match(changed.add[0].title,/バックアップ/);
  existing.push(...changed.add);
  assert.equal((await B.plan('Test','document',[y],existing,cmp,suffix)).skip.length,1);
  assert.equal((await B.plan('Test','document',[{...x,id:'different'}],existing,cmp,suffix)).add.length,1);
  assert.deepEqual(existing[0].notes,{a:1});
});
test('same original ID full equality and differing attached data',async()=>{
  let x={id:'orig',title:'A',body:'文',meta:{rule:'a'}};
  assert.equal((await B.plan('Test','document',[x],[x],cmp,suffix)).skip.length,1);
  let p=await B.plan('Test','document',[{...x,meta:{rule:'b'}}],[x],cmp,suffix);
  assert.equal(p.copies.length,1);assert.deepEqual(x.meta,{rule:'a'});
});
test('category mapping conflict, work prefix, deleted ID safety',async()=>{
  const p=await B.plan('Kousei','work',[{id:'w-x',title:'作品'}],[{id:'w-x',deleted:true}],cmp,suffix);
  assert.match(p.add[0].id,/^w-/);assert.equal(p.mapping.get('w-x'),p.add[0].id);
  const c=await B.plan('Writer','category',[{id:'cat-a',name:'B'}],[{id:'cat-a',name:'A'}],x=>B.strip(x,['id']),x=>x.name+='（バックアップ）');
  assert.equal(c.add.length,1);assert.notEqual(c.mapping.get('cat-a'),'cat-a');
});
test('JSON roundtrip with history, trash, reference metadata and integrity; reject other formats and assets',async()=>{
  const data={app:'Writer',version:'1.35',cats:[],docs:[{id:'a',html:'<figure data-img="image1">日本語</figure>'}],trash:[{id:'deleted'}]},history=[{doc:'a',at:1,html:'以前の版'}];
  const {blob,manifest}=await B.pack('Writer','1.36.0',data,history,{},[],{history:'local',images:'references-only'});
  assert.equal(blob.type,'application/json');assert.match(B.filename('Writer'),/\.json$/);
  const raw=JSON.parse(await blob.text());assert.equal(raw.formatVersion,2);assert.deepEqual(raw.data,data);assert.deepEqual(raw.history,history);assert.equal(raw.assets,undefined);
  const r=await B.read(blob,'Writer',[],'1.36.0');assert.deepEqual(r.data,data);assert.deepEqual(r.history,history);assert.equal(r.assets.size,0);assert.equal(manifest.complete,true);
  await assert.rejects(B.read(blob,'Tebikae',[],'9.0.0'));
  await assert.rejects(B.read(new Blob([Uint8Array.of(80,75,3,4)]),'Writer',[],'1.36.0'));
  raw.data.docs=[];await assert.rejects(B.read(JSON.stringify(raw),'Writer',[],'1.36.0'),/照合/);
  await assert.rejects(B.pack('Writer','1.36.0',data,history,{image1:new Blob(['binary'])}));
});
test('JSON dangerous keys, wrong app/version/duplicate IDs',async()=>{
  await assert.rejects(B.read('{"app":"Writer","docs":[],"__proto__":{}}','Writer',[],'1.36.0'));
  await assert.rejects(B.read('{"app":"Writer","version":"99.0","docs":[]}','Writer',[],'1.36.0'));
  await assert.rejects(B.read('{"app":"bunpitu","docs":[]}','Writer',[],'1.36.0'));
  assert.throws(()=>B.unique([{id:'d'},{id:'d'}],'docs'));
  assert.throws(()=>B.id('a"onclick'));
});
test('current emergency plain JSON can be read; image references never bind unrelated existing data',async()=>{
 const f=await B.read('{"app":"Writer","version":"1.35","emergency":true,"docs":[]}','Writer',[],'1.36.0');assert.equal(f.legacy,true);
 const old=new Blob(['old'],{type:'image/png'}),db=new Map([['image1',old]]),warnings=[];
 const p=await B.assetPlan('Writer',['image1'],new Map(),k=>db.get(k),warnings);
 assert.equal(p.missing,1);assert.notEqual(p.map.get('image1'),'image1');assert.equal(p.add.size,0);assert.equal(db.get('image1'),old);
 await assert.rejects(B.assetPlan('Writer',['image1'],new Map([['image1',old]]),k=>db.get(k),[]));
 assert.equal(await B.sameBlob(old,new Blob(['old'],{type:'image/png'})),true);
 assert.equal(await B.sameBlob(old,new Blob(['new'],{type:'image/png'})),false);
});
test('owner association explicit and no different account sync',()=>{
  assert.equal(B.claimOwner('test','a','a@example.invalid',true),true);
  assert.equal(B.claimOwner('test','b','b@example.invalid',true),false);
  globalThis.confirm=()=>false;assert.equal(B.claimOwner('test2','a','a@example.invalid',true),false);
  globalThis.confirm=()=>true;
});
