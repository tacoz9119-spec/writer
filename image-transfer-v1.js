/* Kousei / Writer image-only transfer, using the fixed backup-v1 ZIP codec.
   Deliberately distinct app id: these archives must never load as document backups. */
(function(g){
'use strict';
const B=BackupV1, KIND='image-transfer-v1';
function appId(app){if(app!=='Kousei'&&app!=='Writer')B.fail('対応していないアプリです。');return app+'-Images'}
function ids(list){const a=B.arr(list,'画像ID一覧'),set=new Set();for(const x of a){B.id(x);if(set.has(x))B.fail('画像IDが重複しています。');set.add(x)}return set}
function uniqueIds(list){return [...new Set(list)].map(B.id)}
async function exportImages(app,version,referenced,get,warnings=[]){
  const name=appId(app), imageIds=uniqueIds(referenced);
  if(!imageIds.length)B.fail('書き出す画像の参照がありません。');
  const assets=await B.collectAssets(imageIds,get,warnings);
  const pack=await B.pack(name,version,{app:name,version,kind:KIND,docs:[],imageIds},[],assets,warnings,{imageTransfer:true,images:'端末のみ'});
  return {...pack,filename:B.filename(app+'-images').replace('-backup-','-')}
}
async function readImages(file,app,version){
  const name=appId(app),input=await B.read(file,name,[],version);
  if(input.legacy||input.data.kind!==KIND||input.history.length||!Array.isArray(input.data.docs)||input.data.docs.length||Object.keys(input.data).some(k=>!['app','version','kind','docs','imageIds'].includes(k)))B.fail('画像引き継ぎ用のZIPではありません。');
  const listed=ids(input.data.imageIds);for(const key of input.assets.keys())if(!listed.has(key))B.fail('画像管理情報が不正です。');
  return {...input,listed};
}
async function sameBlob(a,b){
  if(!(a instanceof Blob)||!(b instanceof Blob)||a.size!==b.size||a.type!==b.type)return false;
  return await B.hash(new Uint8Array(await a.arrayBuffer()))===await B.hash(new Uint8Array(await b.arrayBuffer()))
}
// No remapping: this is a transfer into an already-synced reference, not import of a document.
async function plan(input,referenced,get,transient=()=>undefined){
  const wanted=new Set(uniqueIds(referenced)),add=new Map(),same=[],conflict=[],unreferenced=[],missing=[];
  for(const key of input.listed){
    if(!wanted.has(key)){unreferenced.push(key);continue}
    const b=input.assets.get(key);if(!b){missing.push(key);continue}
    const old=await get(key);
    if(old!==undefined&&old!==null){if(await sameBlob(old,b))same.push(key);else conflict.push(key);continue}
    const tmp=await transient(key);
    if(tmp&&!(await sameBlob(tmp,b))){conflict.push(key);continue}
    add.set(key,b)
  }
  return {add,same,conflict,unreferenced,missing}
}
function preview(p,warnings){
  return ['画像データを読み込む','不足画像の追加：'+p.add.size+'件','同じ画像：'+p.same.length+'件','競合（既存の画像を維持）：'+p.conflict.length+'件','参照なし（文書同期後に再読み込み可能）：'+p.unreferenced.length+'件','ZIPに実体がない画像：'+p.missing.length+'件',...(warnings.length?['注意：'+warnings.length+'項目',...warnings.slice(0,5)]:[]),'原稿・作品・既存画像は変更しません。読み込みますか？'].join('\n')
}
function result(p){return '画像'+p.add.size+'件を追加（同じ画像'+p.same.length+'件、競合'+p.conflict.length+'件、参照なし'+p.unreferenced.length+'件、不足'+p.missing.length+'件）'}
async function apply(db,p){
  if(!p.add.size)return;
  // add(), not put(): an image written concurrently causes a transaction abort,
  // and therefore the existing image is never replaced.
  await B.write(db,['imgs'],t=>{const st=t.objectStore('imgs');for(const [key,blob] of p.add)st.add(blob,key)})
}
g.ImageTransferV1={exportImages,readImages,plan,preview,result,apply,sameBlob,uniqueIds};
})(globalThis);
