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


const json=x=>JSON.parse(JSON.stringify(x));
function managementFixture(){
 const S={cats:[{id:'cat-default',name:'未分類',rules:[]},{id:'a',name:'A',rules:[{id:'ra',t:'check'}],notation:[],docOrder:['old','new']},{id:'b',name:'B',rules:[],notation:[{id:'rb',ng:'NG',ok:'OK'}]},{id:'t',name:'tag only',kind:'tag',rules:[]},{id:'r',name:'set only',kind:'rules',rules:[]}]};
 const docs=[{id:'old',cat:'a',mode:'g',updatedAt:10},{id:'new',cat:'b',mode:'n',updatedAt:20},{id:'empty',cat:'writer-unclassified-v1',mode:'g',updatedAt:30}];
 let locked=false,renders=0,created=null;
 const ctx=vm.createContext({S,DEF_CAT:'cat-default',live:()=>docs.filter(d=>!d.deleted),byNew:(a,b)=>b.updatedAt-a.updatedAt,ownerLocked:()=>locked,touchCats(){},save(){},renderCards(){renders++},md:()=>'',esc:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),catalogName:(kind,r,done)=>{created={kind,r,done}}});
 const code=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
 vm.runInContext(code("const UNCLASSIFIED=","const catOf=")+code("function cleanDocOrder(","function renderCards(){"),ctx);
 vm.runInContext(code('function filterMenuItems(){','function listMenu(')+code('function assignDocTag(','function manageCatalog(')+code('function card(d,ti,sn){',"$('#cards').addEventListener('click'"),ctx);
 return {ctx,S,docs,ids:()=>json(ctx.filteredDocs().map(d=>d.id)),run:s=>vm.runInContext(s,ctx),lock:v=>{locked=v},renders:()=>renders,created:()=>created};
}
test('legacy classification derives independent identities without modifying data; new empty document has no tag or set',()=>{
 const f=managementFixture(),old=json(f.S.cats);
 assert.deepEqual(json(f.ctx.docTags(f.docs[0])),['a']);assert.equal(f.ctx.docRuleSet(f.docs[0]).id,'a');
 assert.deepEqual(json(f.ctx.docTags(f.docs[2])),[]);assert.equal(f.ctx.docRuleSet(f.docs[2]),null);
 assert.deepEqual(json(f.S.cats),old);assert.deepEqual(f.ids(),['empty','new','old']);
 assert.deepEqual(json(f.S.cats[1].docOrder),['old','new']);
});
test('explicit links, intersection, fixed mode and independent rule set deletion',()=>{
 const f=managementFixture();f.ctx.setLink(f.docs[0],{tags:['a','t'],ruleSet:'r'});
 assert.deepEqual(json(f.ctx.docTags(f.docs[0])),['a','t']);assert.equal(f.ctx.docRuleSet(f.docs[0]).id,'r');
 f.run("filterTags.add('a');filterTags.add('t')");assert.deepEqual(f.ids(),['old']);
 f.run("filterMode='n'");assert.deepEqual(f.ids(),[]);
 f.S.cats.find(c=>c.id==='t').tagDeleted=true;f.S.cats.find(c=>c.id==='r').setDeleted=true;
 assert.deepEqual(json(f.ctx.docTags(f.docs[0])),['a']);assert.equal(f.ctx.docRuleSet(f.docs[0]),null);
 assert.equal(f.docs.length,3);assert.equal(f.docs[0].updatedAt,10);
 f.ctx.setLink(f.docs[0],{tags:[],ruleSet:''});assert.deepEqual(json(f.ctx.docTags(f.docs[0])),[]);assert.equal(f.ctx.docRuleSet(f.docs[0]),null);
});
test('metadata carrier survives older document-only changes, and retains a single link per manuscript',()=>{
 const f=managementFixture();f.ctx.setLink(f.docs[0],{tags:['t'],ruleSet:'b'});f.ctx.setLink(f.docs[0],{tags:['a','t'],ruleSet:'r'});
 assert.equal(f.S.cats.find(c=>c.kind==='links').links.length,1);
 f.docs[0]={...f.docs[0],cat:'b',mode:'n',updatedAt:99};
 assert.deepEqual(json(f.ctx.rawLink(f.docs[0])),{tags:['a','t'],ruleSet:'r'});
 assert.equal(f.ctx.docRuleSet(f.docs[0]).id,'r');assert.deepEqual(f.ids(),['old','empty','new']);
});

test('manuscript sorting: four menu choices sort filtered results without changing stored data',()=>{
 const f=managementFixture();
 Object.assign(f.docs[0],{title:'い'});
 Object.assign(f.docs[1],{title:'う'});
 Object.assign(f.docs[2],{title:'あ'});
 f.docs.push({id:'same',cat:'a',mode:'g',updatedAt:25,title:'い'});
 const before=json({cats:f.S.cats,docs:f.docs});
 const labels=['更新日時（新しい順）','更新日時（古い順）','タイトル（昇順）','タイトル（降順）'];
 const expected=[['empty','same','new','old'],['old','new','same','empty'],['empty','same','old','new'],['new','same','old','empty']];
 assert.deepEqual(f.ids(),expected[0]);
 assert.equal(f.ctx.sortMenuItems()[2].sep,1);
 for(let i=0;i<labels.length;i++){
  const choices=f.ctx.sortMenuItems().filter(x=>!x.sep);
  assert.deepEqual(json(choices.map(x=>x.t)),labels);
  f.run('showAll=true');
  choices[i].on();
  assert.equal(f.run('showAll'),false);
  assert.deepEqual(json(f.ctx.sortMenuItems().filter(x=>x.chk).map(x=>x.t)),[labels[i]]);
  assert.deepEqual(f.ids(),expected[i]);
 }
 f.run("filterMode='g';filterTags.add('a')");
 f.ctx.sortMenuItems()[1].on();
 assert.deepEqual(f.ids(),['old','same']);
 assert.equal(f.run('filterMode'),'g');assert.equal(f.run("filterTags.has('a')"),true);
 assert.deepEqual(json({cats:f.S.cats,docs:f.docs}),before);
});

test('tag assignment menu immediately attaches and removes only the target tag, preserving rules and manuscripts',()=>{
 const f=managementFixture(),d=f.docs[0],before=json(f.docs);
 f.S.cur=d.id;
 const items=()=>f.ctx.tagMenuItems(d.id).filter(x=>!x.sep);
 assert.deepEqual(json(items().map(x=>[x.t,!!x.chk])),[['A',true],['B',false],['tag only',false],['＋新しいタグ',false]]);
 items().find(x=>x.t==='tag only').on();
 assert.deepEqual(json(f.ctx.docTags(d)),['a','t']);
 assert.equal(f.ctx.docRuleSet(d).id,'a');
 assert.equal(items().find(x=>x.t==='tag only').chk,true);
 items().find(x=>x.t==='A').on();
 assert.deepEqual(json(f.ctx.docTags(d)),['t']);
 assert.equal(f.ctx.docRuleSet(d).id,'a');
 items().find(x=>x.t==='＋新しいタグ').on();
 assert.equal(f.created().kind,'tag');assert.equal(f.created().r,null);
 f.S.cur='new';f.S.cats.push({id:'fresh',kind:'tag',name:'取材'});
 f.created().done('fresh');
 assert.deepEqual(json(f.ctx.docTags(d)),['t','fresh']);assert.deepEqual(json(f.ctx.docTags(f.docs[1])),['b']);
 assert.equal(f.renders(),3);assert.deepEqual(json(f.docs),before);
 f.lock(true);
 assert.equal(f.ctx.assignDocTag(d.id,'b'),false);assert.equal(f.ctx.tagMenuItems(d.id).length,0);
 f.lock(false);assert.equal(f.ctx.assignDocTag(d.id,'unknown'),false);
 assert.equal(f.ctx.assignDocTag('missing','t'),false);
 assert.equal(f.ctx.assignDocTag(d.id,'fresh',true),false);
 d.deleted=true;assert.equal(f.ctx.assignDocTag(d.id,'t'),false);
});
test('tag display wraps all labels, only the selected manuscript has an add control, and tag filters are independent of sorting',()=>{
 const f=managementFixture();f.S.cur='old';
 f.S.cats.push({id:'x',kind:'tag',name:'<取材>&'});
 f.ctx.setLink(f.docs[0],{tags:['a','t','x'],ruleSet:'a'});
 const selected=f.ctx.card(f.docs[0],'原稿','本文'),other=f.ctx.card(f.docs[1],'別の原稿','本文');
 assert.match(selected,/^<div class="card cur"/);assert.equal((selected.match(/class="doc-tag"/g)||[]).length,4);
 assert.match(selected,/gdoc/);assert.match(selected,/&lt;取材&gt;&amp;/);
 assert.match(selected,/<\/button><div class="tagline">/);assert.match(selected,/class="tag-add"/);
 assert.match(other,/class="doc-tag">note<\/span>/);assert.doesNotMatch(other,/class="tag-add"/);
 const menu=f.ctx.filterMenuItems();
 assert(!menu.some(x=>x.t==='並び順'));assert(menu.some(x=>x.t==='タグを管理'));
 assert.equal(f.ctx.sortMenuItems().filter(x=>!x.sep).length,4);
 assert.match(html,/id="sortBtn"/);assert.doesNotMatch(html,/id="editTags"/);
 const counts=f.ctx.tagCounts();
 assert.equal(counts.get('mode:gdoc'),2);assert.equal(counts.get('mode:note'),1);
 assert.equal(counts.get('tag:a'),1);assert.equal(counts.get('tag:t'),1);
 f.docs[0].deleted=true;
 assert.equal(f.ctx.tagCounts().get('mode:gdoc'),1);
 assert.equal(f.ctx.tagCounts().get('tag:a'),undefined);
});

test('gdoc fixed label everywhere, existing reserved-name tags remain separate without rewriting legacy data',()=>{
 const f=managementFixture();
 const legacy={id:'old-g',name:'G_Doc',rules:[]},custom={id:'custom-g',kind:'tag',name:'gdoc'},modern={id:'old-custom-label',kind:'tag',name:'G_Doc'};
 f.S.cats.push(legacy,custom,modern);
 const before=json(f.S.cats);
 assert.equal(f.run("tagName(S.cats.find(c=>c.id==='old-g'))"),'gdoc（旧カテゴリ）');
 assert.equal(f.run("tagName(S.cats.find(c=>c.id==='custom-g'))"),'gdoc（任意タグ）');
 assert.equal(f.run("tagName(S.cats.find(c=>c.id==='old-custom-label'))"),'gdoc（任意タグ）');
 assert.equal(f.run("isReservedTagName('gdoc')"),true);
 assert.equal(f.run("isReservedTagName('G_Doc')"),true);
 assert.equal(f.run("isReservedTagName('note')"),true);
 assert.equal(f.run("isReservedTagName('取材')"),false);
 const menu=f.ctx.filterMenuItems();
 assert.equal(menu.filter(x=>x.t==='gdoc').length,1);assert(!menu.some(x=>x.t==='G_Doc'));
 menu.find(x=>x.t==='gdoc').on();
 assert.equal(f.ctx.filterCaption(),'gdoc');assert.deepEqual(f.ids(),['empty','old']);
 assert.deepEqual(json(f.S.cats),before);
 assert.match(html,/<button[^>]*id="mG"[^>]*>gdoc<\/button>/);
 assert.equal((html.match(/G_Doc/g)||[]).length,1);
});

test('automatic links preserve text, punctuation, existing manual links and editing caret',()=>{
 const src=html.slice(html.indexOf('let pendingURLNode=null;'),html.indexOf("ed.addEventListener('blur',()=>{if(finishPendingURL())"));
 const escape=html.match(/const esc=s=>[^\n]+/)[0];
 const frag=()=>({children:[],appendChild(x){this.children.push(x)}});
 const el=()=>({...frag(),setAttribute(k,v){this[k]=v}});
 const sel={setBaseAndExtent(a,ao,f,fo){Object.assign(this,{anchorNode:a,anchorOffset:ao,focusNode:f,focusOffset:fo})}};
 const ctx=vm.createContext({URL,document:{createDocumentFragment:frag,createElement:el,createTextNode:v=>({nodeType:3,nodeValue:v})},getSelection:()=>sel,ed:{contains:()=>true}});
 vm.runInContext(escape+'\n'+src,ctx);
 const urls=t=>Array.from(ctx.plainURLParts(t),p=>p.url);
 assert.deepEqual(urls('参照：https://example.com/a(b)。 https://example.org?q=1&b=2, javascript:alert(1)'),['https://example.com/a(b)','https://example.org?q=1&b=2']);
 assert.deepEqual(urls('(https://example.com/a). http://'),['https://example.com/a']);
 assert.equal(ctx.linkPastedText('<x> https://example.com/?a=1&b=2'),'&lt;x&gt; <a href="https://example.com/?a=1&amp;b=2">https://example.com/?a=1&amp;b=2</a>\u200b');
 const node=(s,blocked=false)=>({nodeType:3,nodeValue:s,parentElement:{closest:()=>blocked?{}:null},replaceWith(f){this.replacement=f}});
 let n=node('https://example.com ');Object.assign(sel,{anchorNode:n,focusNode:n,anchorOffset:n.nodeValue.length,focusOffset:n.nodeValue.length});
 assert(ctx.linkPlainNode(n,true));assert.equal(n.replacement.children[0].href,'https://example.com');assert.equal(sel.anchorNode.nodeValue,' ');assert.equal(sel.anchorOffset,1);
 n=node('https://example.com');assert.equal(ctx.linkPlainNode(n,true),false);Object.assign(sel,{anchorNode:n,focusNode:n,anchorOffset:n.nodeValue.length,focusOffset:n.nodeValue.length});
 assert(ctx.linkPlainNode(n));assert.equal(sel.anchorNode.nodeValue,'\u200b');
 assert.equal(ctx.linkPlainNode(node('https://example.com',true)),false);
});

test('saved images show only the image; missing images retain their name and restore action',async()=>{
 const start=html.indexOf('async function renderFig('),end=html.indexOf('\nfunction hydrate(',start);
 const ctx=vm.createContext({loadImg:async()=> 'blob:fixture',esc:s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),ICON_IMG:'<svg></svg>'});
 vm.runInContext(html.slice(start,end),ctx);
 const fig={dataset:{img:'image-fixture',name:'資料<&"'},setAttribute(){}};
 await ctx.renderFig(fig);
 assert.equal(fig.innerHTML,'<img src="blob:fixture" alt="資料&lt;&amp;&quot;">');
 ctx.loadImg=async()=>null;await ctx.renderFig(fig);
 assert.match(fig.innerHTML,/class="immiss"/);assert.match(fig.innerHTML,/資料&lt;&amp;&quot;/);assert.match(fig.innerHTML,/この端末にはありません/);
 assert.ok(!html.includes('.imname'));assert.match(html,/t:'画像名を変更'/);
});
