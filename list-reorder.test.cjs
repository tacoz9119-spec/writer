'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const start=html.indexOf('function installHoldDrag(');
assert(start>=0);const end=html.indexOf('\n}',start)+2;
const helper=html.slice(start,end);
function events(){
 let now=0,next=0,timers=new Map();
 const listeners=()=>{const map={};return {addEventListener(k,f,opt){(map[k]??=[]).push({f,opt})},removeEventListener(k,f){map[k]=(map[k]||[]).filter(x=>x.f!==f)},fire(k,attrs={}){const e={type:k,cancelable:true,detail:1,preventDefault(){this.defaultPrevented=true},stopPropagation(){this.stopped=true},stopImmediatePropagation(){this.stopped=true},...attrs};for(const {f} of map[k]||[]){if(e.stopped)break;f(e)}return e},listeners:map,contains:x=>x?.isConnected===true}};
 const doc=listeners(),win=listeners(),root=listeners();
 const tick=ms=>{now+=ms;for(const [k,v] of [...timers])if(v.at<=now&&timers.delete(k))v.f()};
 const ctx=vm.createContext({document:doc,window:win,setTimeout(f,ms){timers.set(++next,{f,at:now+ms});return next},clearTimeout:k=>timers.delete(k)});
 vm.runInContext(helper,ctx);
 const t=(x,y,id=1)=>({identifier:id,clientX:x,clientY:y});
 const touch=(kind,target,x=10,y=10,other={})=>{const p=t(x,y);return root.fire(kind,{target,touches:kind==='touchend'||kind==='touchcancel'?[]:[p],changedTouches:[p],...other})};
 const mouse=(kind,target,x=10,y=10,other={})=>(kind==='pointerdown'?root:doc).fire(kind,{target,pointerType:'mouse',pointerId:1,button:0,clientX:x,clientY:y,...other});
 return {doc,win,root,tick,ctx,touch,mouse};
}

const at=html.indexOf('function installListReorder(');
assert(at>=0);const adapter=html.slice(at,html.indexOf('\n}',at)+2);
function setup(){
 const f=events(),{ctx,root}=f,applied=[],rlist=[];
 function create(y){const cl=new Set(),r={isConnected:true,parentElement:root,style:{},offsetHeight:40,offsetTop:y,
  getBoundingClientRect:()=>({top:y,bottom:y+40,height:40}),matches:s=>s==='.entry',
  closest:s=>s==='.entry'?r:null,contains:t=>t===r,focus(){r.focused=true},
  classList:{add:(...args)=>args.forEach(v=>cl.add(v)),remove:(...args)=>args.forEach(v=>cl.delete(v)),contains:x=>cl.has(x)}};return r}
 const rs=[create(0),create(40),create(80),create(120)];
 Object.assign(root,{children:rs,classList:{add(){},remove(){}},offsetHeight:160});
 Object.assign(ctx,{getComputedStyle:()=>({overflowY:'visible'}),allowed:true});
 vm.runInContext(adapter,ctx);
 ctx.installListReorder(root,'.entry',()=>ctx.allowed,(a,b,rows)=>{applied.push([a,b]);assert.equal(rows.length,4)});
 return {...f,rs,applied};
}
test('row reorder: mouse from text or whole row, forward/backward, no click after drop',()=>{
 const f=setup(),[a,b,c,d]=f.rs;
 const child={closest:s=>s==='.entry'?a:null};f.mouse('pointerdown',child,10,20);f.mouse('pointermove',child,10,145);
 assert.equal(a.style.transform,'translateY(125px)');assert.equal(b.style.transform,'translateY(-40px)');
 f.mouse('pointerup',child,10,145);assert.deepEqual(f.applied,[[0,3]]);assert.equal(a.style.transform,'');assert(f.root.fire('click',{target:child}).defaultPrevented);
 f.mouse('pointerdown',d,10,140);f.mouse('pointermove',d,10,15);f.mouse('pointerup',d,10,15);assert.deepEqual(f.applied,[[0,3],[3,0]]);
});
test('row reorder: tap, scroll, hold without movement and cancellation do not commit; held touch moves row',()=>{
 const f=setup(),[a,b]=f.rs;
 f.touch('touchstart',a,10,20);f.touch('touchend',a,10,20);assert(!f.root.fire('click',{target:a}).defaultPrevented);
 f.touch('touchstart',a,10,20);f.touch('touchmove',a,10,55);f.tick(500);f.touch('touchend',a,10,55);assert.equal(f.applied.length,0);
 f.touch('touchstart',a,10,20);f.tick(400);f.touch('touchend',a,10,20);assert.equal(f.applied.length,0);
 f.touch('touchstart',a,10,20);f.tick(400);f.touch('touchmove',a,10,100);f.touch('touchcancel',a);assert.equal(f.applied.length,0);
 f.touch('touchstart',b,10,60);f.tick(400);assert(f.touch('touchmove',b,10,145).defaultPrevented);f.touch('touchend',b,10,145);assert.deepEqual(f.applied,[[1,3]]);
});
test('row reorder: keyboard, locked state, and replaced or changed rows',()=>{
 const f=setup(),[a,b,c,d]=f.rs;
 f.root.fire('keydown',{target:b,key:'ArrowDown'});assert.deepEqual(f.applied,[[1,2]]);assert(c.focused);
 f.ctx.allowed=false;f.mouse('pointerdown',a,10,20);f.mouse('pointermove',a,10,140);f.mouse('pointerup',a,10,140);assert.equal(f.applied.length,1);
 f.ctx.allowed=true;f.mouse('pointerdown',a,10,20);f.mouse('pointermove',a,10,140);f.root.children=[a,c,b,d];f.mouse('pointerup',a,10,140);assert.equal(f.applied.length,1);
});

const a=html.indexOf('function cleanDocOrder('),b=html.indexOf('let showAll=false;',a);
const json=x=>JSON.parse(JSON.stringify(x));
function docFixture(){
 const docs=[{id:'a',created:1,updatedAt:10,cat:'c'},{id:'b',created:2,updatedAt:20,cat:'c'},{id:'c',created:3,updatedAt:30,cat:'c'},{id:'other',created:4,updatedAt:40,cat:'other'}],cat={id:'c'},cat2={id:'other'},S={cats:[cat,cat2]},calls=[];
 const ctx=vm.createContext({S,byNew:(a,b)=>b.updatedAt-a.updatedAt,live:()=>docs.filter(d=>!d.deleted),catOf:d=>d.cat,cat:()=>cat,ownerLocked:()=>ctx.locked,locked:false,touchCats:()=>calls.push('cats'),save:()=>calls.push('save'),renderCards:()=>calls.push('render')});
 vm.runInContext(html.slice(a,b),ctx);
 const ids=()=>json(ctx.categoryDocs('c').map(d=>d.id)),move=(from,to,visible)=>ctx.moveDocOrder(from,to,visible.map(id=>({dataset:{id}})));
 return {ctx,docs,cat,cat2,calls,ids,move};
}
test('Writer: first manual move saves only category, subsequent edits do not reorder, new docs at top',()=>{
 const f=docFixture(),before=json(f.docs);assert.deepEqual(f.ids(),['c','b','a']);
 assert(f.move(0,2,f.ids()));assert.deepEqual(f.ids(),['b','a','c']);assert.deepEqual(json(f.docs),before);
 assert.deepEqual(f.calls,['cats','save','render']);assert.equal(f.cat2.docOrder,undefined);
 f.docs[2].updatedAt=500;assert.deepEqual(f.ids(),['b','a','c']);
 f.docs.push({id:'d',cat:'c',created:7,updatedAt:60},{id:'e',cat:'c',created:6,updatedAt:700});
 assert.deepEqual(f.ids(),['d','e','b','a','c']);assert(f.move(4,0,f.ids()));assert.deepEqual(f.ids(),['c','d','e','b','a']);
});
test('Writer: filter/limited list moves only visible slots; unknown/deleted IDs do not break order, owner lock prevents changes',()=>{
 const f=docFixture();f.cat.docOrder=['a','missing','b','c'];
 assert.deepEqual(f.ids(),['a','b','c']);assert(f.move(0,1,['a','c']));assert.deepEqual(json(f.cat.docOrder),['c','missing','b','a']);
 f.docs[1].deleted=true;assert.deepEqual(f.ids(),['c','a']);f.docs[1].deleted=false;assert.deepEqual(f.ids(),['c','b','a']);
 assert.equal(f.move(0,1,['a','c']),false);f.ctx.locked=true;assert.equal(f.move(0,1,['c','b']),false);
 assert.deepEqual(f.calls,['cats','save','render']);
});
test('Writer: category serialization and receive preserve the ordered IDs, older payloads are valid',()=>{
 const f=docFixture(),i=html.indexOf('function backupCat('),j=html.indexOf('\nfunction backupDoc(',i);
 const k=html.indexOf('function catList('),l=html.indexOf('\nasync function publishCats(',k);
 Object.assign(f.ctx,{BAK:{id(){},str(){},unique:x=>x,clone:json,parse:JSON.parse},AS:{fail:m=>{throw Error(m)}}});
 vm.runInContext(html.slice(i,j)+'\n'+html.slice(k,l),f.ctx);
 const c={id:'c',name:'test',docOrder:['b','a','b',null,'c']},copy=f.ctx.backupCat(c);
 assert.deepEqual(json(copy.docOrder),['b','a','c']);
 const remote={parent:{updatedAt:20,cats:JSON.stringify([copy])}};
 assert.deepEqual(json(f.ctx.catList(remote)[0].docOrder),['b','a','c']);
 assert.equal(f.ctx.backupCat({id:'old',name:'old'}).docOrder,undefined);
 assert.deepEqual(json(f.ctx.normalizeCats([copy])[0].docOrder),['b','a','c']);
 assert(html.includes('target=await AS.target({cats:JSON.stringify(S.cats),updatedAt:ver'));
});
test('Writer: actual category push/apply path transfers order between two isolated devices without writing documents',async()=>{
 const cloud={current:null};
 const code=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));
 const catCode=code('function catList(','async function resolveCats('),pushCode=code('async function pushCats(','async function pushOne(');
 const backupCode=code('function backupCat(','\nfunction backupDoc(');
 function device(dirty,order){
  const S={cats:[{id:'c',name:'test',rules:[],notation:[],mode:'g',...(order?{docOrder:order}:{})}],curCat:'c'};
  let saved=null,updates=0;const catMeta={dirty,updatedAt:10,remoteAt:0};
  const ctx=vm.createContext({S,catsMeta:catMeta,now:()=>20,DEVICE:()=>dirty?'A':'B',session:()=>({}),checkSession(){},requireSaved:async()=>{},
   V:{lock:fn=>fn()},BAK:{id(){},str(){},unique:x=>x,clone:json,parse:JSON.parse},toast(){},
   writeCats:async(list,meta)=>{saved=json({list,meta})},renderAllSide:()=>{updates++},
   AS:{valid(){},fail:m=>{throw Error(m)},equal:(a,b)=>JSON.stringify(a)===JSON.stringify(b),confirmed:(r,m)=>m.syncPending?.fp===r.fp,
    baseMatches:(r,m)=>!r||r.fp===m.syncFP,read:async()=>cloud.current,target:async(parent)=>({parent:{...parent,syncOp:'op'},fp:'fp'}),
    commit:async(s,id,part,before,target)=>{assert.equal(id,'_cats');assert.equal(part,null);assert.strictEqual(before,cloud.current);cloud.current=target;return true}}
  });
  vm.runInContext(html.slice(a,b)+'\n'+backupCode+'\n'+catCode+'\n'+pushCode,ctx);
  return {ctx,S,saved:()=>saved,updates:()=>updates};
 }
 const A=device(true,['b','a','c']),B=device(false,null);
 await A.ctx.pushCats();assert.equal(A.ctx.catsMeta.dirty,false);assert.deepEqual(A.saved().list[0].docOrder,['b','a','c']);
 await B.ctx.applyCats(cloud.current,{});assert.deepEqual(B.saved().list[0].docOrder,['b','a','c']);assert.equal(B.ctx.catsMeta.dirty,false);assert(B.updates()>0);
 const local=[{id:'a',updatedAt:999},{id:'b',updatedAt:1},{id:'c',updatedAt:10}];
 assert.deepEqual(json(B.ctx.orderedDocs(B.S.cats[0],local).map(d=>d.id)),['b','a','c']);
});
