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
test('ZIP roundtrip manifest/contents/hash, image exact bytes, history and UTF8',async()=>{
  const data={app:'Writer',version:'1.35',cats:[],docs:[{id:'a',html:'<p>日本語</p>'}]},history=[{doc:'a',at:1,html:'以前の版'}],img=new Blob([Uint8Array.of(137,80,78,71,1,2,3)],{type:'image/png'});
  const {blob,manifest}=await B.pack('Writer','1.36.0',data,history,{image1:img},[],{history:'local'});
  const r=await B.read(blob,'Writer',[],'1.36.0');
  assert.deepEqual(r.data,data);assert.deepEqual(r.history,history);assert.deepEqual(await r.assets.get('image1').arrayBuffer(),await img.arrayBuffer());assert.equal(manifest.complete,true);
  if(process.env.ZIP_OUTPUT)fs.writeFileSync(process.env.ZIP_OUTPUT,Buffer.from(await blob.arrayBuffer()));
  await assert.rejects(B.read(blob,'Tebikae',[],'9.0.0'));
  const a=new Uint8Array(await blob.arrayBuffer());a[50]^=1;await assert.rejects(B.read(new Blob([a]),'Writer',[],'1.36.0'));
  const files=B.unzip(new Uint8Array(await blob.arrayBuffer()));files.set('data.json',new TextEncoder().encode(JSON.stringify({...data,docs:[]})));await assert.rejects(B.read(B.zip(files),'Writer',[],'1.36.0'),/照合/);
});
test('invalid ZIP names, JSON dangerous keys, wrong app/version/duplicate IDs',async()=>{
  assert.throws(()=>B.zip(new Map([['../bad','x']])));
  await assert.rejects(B.read('{"app":"Writer","docs":[],"__proto__":{}}','Writer',[],'1.36.0'));
  await assert.rejects(B.read('{"app":"Writer","version":"99.0","docs":[]}','Writer',[],'1.36.0'));
  await assert.rejects(B.read('{"app":"bunpitu","docs":[]}','Writer',[],'1.36.0'));
  assert.throws(()=>B.unique([{id:'d'},{id:'d'}],'docs'));
  assert.throws(()=>B.id('a"onclick'));
});
test('legacy formats and Writer artifact without app',async()=>{
  let f=await B.read('{"app":"genko-script","version":1,"docs":[]}','hongaki',['genko-script'],'1.92.0');assert.equal(f.legacy,true);
  f=await B.read('{"state":{"docs":[{"title":"test","html":"<p>x</p>"}]}}','Writer',[],'1.36.0');assert.equal(f.data.app,'Writer');
  await assert.rejects(B.read('{"state":{"docs":[{"title":"test","d":"x"}]}}','Writer',[],'1.36.0'));
});
test('image collision, missing image never binds existing unrelated bytes',async()=>{
  const old=new Blob(['old'],{type:'image/png'}),fresh=new Blob(['new'],{type:'image/png'});
  const db=new Map([['image1',old]]);
  const w=[];const p=await B.assetPlan('Writer',['image1'],new Map([['image1',fresh]]),k=>db.get(k),w);
  assert.notEqual(p.map.get('image1'),'image1');assert.equal(p.add.size,1);assert.equal(await db.get('image1').text(),'old');
  for(const [k,b] of p.add)db.set(k,b);
  const repeat=await B.assetPlan('Writer',['image1'],new Map([['image1',fresh]]),k=>db.get(k),[]);assert.equal(repeat.add.size,0);
  const missing=await B.assetPlan('Writer',['image1'],new Map(),k=>db.get(k),w);assert.equal(missing.missing,1);assert.notEqual(missing.map.get('image1'),'image1');assert.equal(missing.add.size,0);
});
test('owner association explicit and no different account sync',()=>{
  assert.equal(B.claimOwner('test','a','a@example.invalid',true),true);
  assert.equal(B.claimOwner('test','b','b@example.invalid',true),false);
  globalThis.confirm=()=>false;assert.equal(B.claimOwner('test2','a','a@example.invalid',true),false);
  globalThis.confirm=()=>true;
});
