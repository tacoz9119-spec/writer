const assert=require('node:assert/strict');
const test=require('node:test');
require('./backup-v1.js');
require('./image-transfer-v1.js');
const T=globalThis.ImageTransferV1,B=globalThis.BackupV1;
const a=new Blob([Uint8Array.of(137,80,78,71,1,2)],{type:'image/png'});
const b=new Blob([Uint8Array.of(137,80,78,71,9,8)],{type:'image/png'});
test('image-only archive preserves exact IDs and bytes and contains no documents',async()=>{
 const input=await T.exportImages('Writer','1.36.0',['image-a','image-missing'],id=>id==='image-a'?a:undefined,[]);
 assert.match(input.filename,/^Writer-images-.+\.zip$/);
 assert.equal(input.manifest.app,'Writer-Images');
 assert.equal(input.manifest.counts.documents,0);
 assert.equal(input.manifest.complete,false);
 const r=await T.readImages(input.blob,'Writer','1.36.0');
 assert.deepEqual([...r.listed],['image-a','image-missing']);
 assert.equal(await T.sameBlob(r.assets.get('image-a'),a),true);
 assert.equal(r.assets.size,1);
 await assert.rejects(B.read(input.blob,'Writer',[],'1.36.0'));
 await assert.rejects(T.readImages(input.blob,'Kousei','1.92.0'));
});
test('add exact referenced ID; skip identical, conflict, unreferenced, missing',async()=>{
 const p=await T.exportImages('Kousei','1.92.0',['new','same','conflict','unused','missing'],id=>id==='missing'?null:a,[]);
 const r=await T.readImages(p.blob,'Kousei','1.92.0'),db=new Map([['same',a],['conflict',b]]);
 const plan=await T.plan(r,['new','same','conflict','missing'],id=>db.get(id));
 assert.deepEqual([...plan.add.keys()],['new']);
 assert.deepEqual(plan.same,['same']);assert.deepEqual(plan.conflict,['conflict']);
 assert.deepEqual(plan.unreferenced,['unused']);assert.deepEqual(plan.missing,['missing']);
 assert.equal(await T.sameBlob(db.get('conflict'),b),true);
 db.set('new',plan.add.get('new'));
 const repeat=await T.plan(r,['new','same','conflict','missing'],id=>db.get(id));assert.equal(repeat.add.size,0);assert.deepEqual(repeat.same,['new','same']);
});
test('transient image conflict is not overwritten',async()=>{
 const p=await T.exportImages('Writer','1.36.0',['id'],()=>a);
 const r=await T.readImages(p.blob,'Writer','1.36.0');
 const plan=await T.plan(r,['id'],()=>undefined,()=>b);assert.deepEqual(plan.conflict,['id']);assert.equal(plan.add.size,0);
});
test('full document backup rejected by image reader; malformed reference list rejected',async()=>{
 const full=await B.pack('Writer','1.36.0',{app:'Writer',version:'1.36.0',docs:[{id:'d',html:'<p>PRIVATE TEST</p>'}]},[],{x:a});
 await assert.rejects(T.readImages(full.blob,'Writer','1.36.0'));
 const wrong=await B.pack('Writer-Images','1.36.0',{app:'Writer-Images',version:'1.36.0',kind:'image-transfer-v1',docs:[],imageIds:['x','x']},[],{x:a});
 await assert.rejects(T.readImages(wrong.blob,'Writer','1.36.0'));
 const hidden=await B.pack('Writer-Images','1.36.0',{app:'Writer-Images',version:'1.36.0',kind:'image-transfer-v1',docs:[],imageIds:['x'],body:'should not be here'},[],{x:a});
 await assert.rejects(T.readImages(hidden.blob,'Writer','1.36.0'));
});
test('apply uses add and not put; abort on collision is delegated to IDB transaction',async()=>{
 const captured=[];
 const old=B.write;B.write=async(db,stores,fn)=>{assert.deepEqual(stores,['imgs']);fn({objectStore:()=>({add:(blob,key)=>captured.push([key,blob])})})};
 try{await T.apply({}, {add:new Map([['x',a]])});assert.deepEqual(captured,[['x',a]])}finally{B.write=old}
});
