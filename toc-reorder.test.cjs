'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const treeCode=extract('function tocLevel(','let tocViewHeads=');
const actionCode=extract('function canReorderToc(', "installHoldDrag($('#toc'),target=>");
function element(tag,id,children=[]){
 const el={nodeType:1,tagName:tag.toUpperCase(),id,childNodes:[],attributes:[],parentNode:null,
  get firstChild(){return this.childNodes[0]||null},get children(){return this.childNodes.filter(n=>n.nodeType===1)},
  get textContent(){return this.childNodes.map(n=>n.textContent).join('')||id||''},
  setAttribute(name,value){const a=this.attributes.find(x=>x.name===name);if(a)a.value=value;else this.attributes.push({name,value});if(name==='id')this.id=value},
  remove(){const p=this.parentNode;if(p){p.childNodes.splice(p.childNodes.indexOf(this),1);this.parentNode=null}},
  appendChild(n){if(n.nodeType===11){for(const c of [...n.childNodes])this.appendChild(c);return n}n.remove();this.childNodes.push(n);n.parentNode=this;return n},
  insertBefore(n,ref){if(n.nodeType===11){for(const c of [...n.childNodes])this.insertBefore(c,ref);return n}n.remove();const i=ref?this.childNodes.indexOf(ref):this.childNodes.length;assert(i>=0,'reference must be attached');this.childNodes.splice(i,0,n);n.parentNode=this;return n},
  querySelectorAll(){const hs=[];const walk=n=>{for(const c of n.children||[]){if(/^H[1-4]$/.test(c.tagName))hs.push(c);walk(c)}};walk(this);return hs}
 };
 if(id)el.setAttribute('id',id);children.forEach(c=>el.appendChild(c));return el;
}
function fixture(mode='g',nodes=null){
 const pre=element('p','lead'),A=element('h1','A',[element('span','inline')]),a=element('h2','a'),a1=element('h3','a1'),
  b=element('h2','b'),B=element('h1','B'),c=element('h2','c'),picture=element('figure','picture',[element('img','img')]),
  table=element('table','table',[element('h3','nested')]),p=element('p','body',[element('span','comment')]);
 const ed=element('div','ed',nodes||[pre,A,p,a,picture,a1,table,b,element('p','bbody'),B,element('p','Bbody'),c,element('p','cbody')]);ed.isContentEditable=true;
 const d={id:'doc',mode,comments:{comment:{t:'comment'}}},S={cur:'doc'},calls=[];
 const toc={children:[]};let ctx;
 const render=()=>{ctx.tocViewHeads=ed.querySelectorAll();toc.children=ctx.tocViewHeads.map((h,i)=>({dataset:{i:String(i)},focus(){calls.push(['focus',h.id])}}))};
 ctx=vm.createContext({ed,S,doc:()=>d,openedId:'doc',editVersion:1,ownerLocked:()=>ctx.locked,locked:false,insertingImage:false,saved:null,
   $:()=>toc,document:{createElement:t=>element(t),createDocumentFragment:()=>({...element('fragment'),nodeType:11})},
   tocDrag:null,innerWidth:1000,pushUndo:()=>calls.push(['undo',ed.childNodes.map(n=>n.id)]),
   changed:()=>{calls.push(['changed']);ctx.editVersion++},renderToc:render,tocViewHeads:[]});
 vm.runInContext(treeCode+'\n'+actionCode,ctx);render();
 const snap=()=>ctx.tocSnapshot();
 const plan=(s,from,to,pos)=>ctx.tocMovePlan(s.tree,s.tree.find(x=>x.node.id===from),s.tree.find(x=>x.node.id===to),pos,s.min,s.max);
 const move=(from,to,pos)=>{const s=snap();return ctx.applyTocMove(s,plan(s,from,to,pos))};
 const order=()=>ed.childNodes.map(n=>n.id),heads=()=>ed.querySelectorAll().filter(n=>n.parentNode===ed).map(n=>[n.id,n.tagName]);
 return {ctx,d,ed,calls,pre,A,a,a1,b,B,c,picture,table,p,snap,plan,move,order,heads};
}
test('parent moves as one section: all child headings, paragraphs, figure, table, nested heading and comment nodes are retained',()=>{
 const f=fixture(),original=f.order(),m=f.d.comments,body=f.p.firstChild;
 assert(f.move('A','B','after'));
 assert.deepEqual(f.order(),['lead','B','Bbody','c','cbody','A','body','a','picture','a1','table','b','bbody']);
 assert.equal(f.ed.children.find(x=>x.id==='A'),f.A);assert.equal(f.ed.children.find(x=>x.id==='picture'),f.picture);
 assert.equal(f.ed.children.find(x=>x.id==='table'),f.table);assert.equal(f.p.firstChild,body);assert.equal(f.d.comments,m);
 assert.deepEqual(f.calls.slice(0,2),[['undo',original],['changed']]);
});
test('child moves independently but brings any children of its own; can move to another parent',()=>{
 const f=fixture();
 assert(f.move('a','b','after'));
 assert.deepEqual(f.order(),['lead','A','body','b','bbody','a','picture','a1','table','B','Bbody','c','cbody']);
 assert(f.move('a','B','child'));
 assert.deepEqual(f.order(),['lead','A','body','b','bbody','B','Bbody','a','picture','a1','table','c','cbody']);
 assert.deepEqual(f.heads(),[['A','H1'],['b','H2'],['B','H1'],['a','H2'],['a1','H3'],['c','H2']]);
});
test('explicit nesting/promoting shifts the whole subtree level, without losing heading attributes or inline contents',()=>{
 const f=fixture(),inline=element('span','format');f.B.appendChild(inline);
 f.B.setAttribute('style','text-align:center');f.c.setAttribute('data-test','kept');
 assert(f.move('B','A','child'));
 assert.deepEqual(f.heads(),[['A','H1'],['B','H2'],['c','H3'],['a','H2'],['a1','H3'],['b','H2']]);
 const bh=f.ed.children.find(n=>n.id==='B'),ch=f.ed.children.find(n=>n.id==='c');
 assert.equal(bh.firstChild,inline);assert(bh.attributes.some(x=>x.name==='style'&&x.value==='text-align:center'));
 assert(ch.attributes.some(x=>x.name==='data-test'&&x.value==='kept'));
 assert(f.move('B','A','after'));assert.deepEqual(f.heads(),[['A','H1'],['a','H2'],['a1','H3'],['b','H2'],['B','H1'],['c','H2']]);
});
test('invalid drops, direct self/descendant targets, unsupported nested headings, level overflow and no-ops leave body untouched',()=>{
 const f=fixture(),before=f.order(),s=f.snap();
 assert.equal(f.plan(s,'A','a','child'),null);assert.equal(f.plan(s,'A','A','before'),null);
 assert.equal(f.plan(s,'a','nested','before'),null);assert.equal(f.plan(s,'a','b','before'),null);
 // a (H2 plus H3) cannot fit as a child of a different H3.
 const f2=fixture('g',[element('h1','P'),element('h2','child'),element('h3','sub'),element('h2','Q'),element('h3','target')]);
 assert.equal(f2.plan(f2.snap(),'child','target','child'),null);
 assert.deepEqual(f.order(),before);assert.equal(f.calls.length,0);
});
test('note permits only large and small headings, rejects third level, and supports moving a small heading to another large heading',()=>{
 const f=fixture('n',[element('h2','P'),element('p','p'),element('h3','s'),element('h2','Q'),element('h3','t')]);
 assert.equal(f.plan(f.snap(),'P','t','child'),null);assert.equal(f.plan(f.snap(),'s','t','child'),null);
 assert(f.move('s','Q','child'));assert.deepEqual(f.heads(),[['P','H2'],['Q','H2'],['s','H3'],['t','H3']]);
 assert(f.move('s','Q','before'));assert.deepEqual(f.heads(),[['P','H2'],['s','H2'],['Q','H2'],['t','H3']]);
});
test('stale snapshot (editing, switching document, replacing a block or owner lock) cannot move or create an undo entry',()=>{
 for(const reason of ['edit','switch','replace','lock','mode']){
  const f=fixture(),s=f.snap(),p=f.plan(s,'A','B','after');
  if(reason==='edit')f.ctx.editVersion++;
  if(reason==='switch')f.ctx.S.cur='other';
  if(reason==='replace'){const n=f.ed.childNodes[0];n.remove();f.ed.insertBefore(element('p','new'),f.ed.childNodes[0])}
  if(reason==='lock')f.ctx.locked=true;
  if(reason==='mode')f.d.mode='n';
  const order=f.order();assert.equal(f.ctx.applyTocMove(s,p),false,reason);assert.deepEqual(f.order(),order);assert.equal(f.calls.length,0);
 }
});
test('drop position identifies before/after subtree or explicit child indentation, not source descendants',()=>{
 const f=fixture(),d=f.snap(),heads=d.heads;
 const rows=heads.map((h,i)=>({dataset:{i:String(i)},isConnected:true,getBoundingClientRect:()=>({top:i*30,bottom:i*30+30,height:30,left:0,right:300}),querySelector:()=>({getBoundingClientRect:()=>({left:6+(+h.tagName[1]-1)*16})})}));
 const source=d.tree.find(x=>x.node===f.a);
 Object.assign(d,{source,row:rows[1],rows,pane:{getBoundingClientRect:()=>({top:0,bottom:600,left:0,right:300})},x0:40,x:40,y:0,line:{hidden:true,style:{}},label:{style:{},offsetWidth:90},title:'a'});
 d.group=f.ctx.tocGroupRows(d,source);f.ctx.tocDrag=d;
 const targetB=rows[heads.indexOf(f.B)],r=targetB.getBoundingClientRect();
 d.y=r.top+3;f.ctx.tocDragPosition();assert.equal(d.plan.position,'before');assert.equal(d.plan.level,1);assert(d.label.textContent.startsWith('H1'));
 d.y=r.bottom-3;f.ctx.tocDragPosition();assert.equal(d.plan.position,'after');assert.equal(d.plan.level,1);
 d.x=90;f.ctx.tocDragPosition();assert.equal(d.plan.position,'child');assert.equal(d.plan.level,2);
 d.y=rows[heads.indexOf(f.a1)].getBoundingClientRect().top+10;f.ctx.tocDragPosition();assert.equal(d.plan,null);assert.equal(d.line.hidden,true);
});
test('actual structure drag adapter commits only a valid completed movement; stationary hold and canceled drop preserve original order',()=>{
 const adapter=extract("installHoldDrag($('#toc'),target=>", "// Arrow keys reorder");
 for(const mode of ['drop','hold','cancel']){
  const f=fixture(),original=f.order(),heads=f.ctx.tocViewHeads;
  const root={children:[]},pane={getBoundingClientRect:()=>({top:0,bottom:600,left:0,right:300}),scrollTop:0};
  root.children=heads.map((h,i)=>{
   const cls=new Set(),movable=h.parentNode===f.ed;
   const r={dataset:{i:String(i)},isConnected:true,parentNode:root,
    closest:s=>s==='.ol[data-move]'&&movable?r:null,
    classList:{add:c=>cls.add(c),remove:c=>cls.delete(c),contains:c=>cls.has(c)},
    getBoundingClientRect:()=>({top:i*30,bottom:i*30+30,height:30,left:0,right:300}),
    querySelector:()=>({textContent:h.id,getBoundingClientRect:()=>({left:6+(+h.tagName[1]-1)*16})}),focus(){}};
   return r;
  });
  const overlays=[];let pick,lift,move,drop;
  f.ctx.$=id=>id==='#pToc'?pane:root;
  const create=f.ctx.document.createElement;
  f.ctx.document.createElement=t=>t==='div'?{style:{},hidden:false,offsetWidth:80,setAttribute(){},remove(){this.removed=true}}:create(t);
  f.ctx.document.body={append:(...nodes)=>overlays.push(...nodes)};
  f.ctx.requestAnimationFrame=()=>1;f.ctx.cancelAnimationFrame=()=>{};
  f.ctx.installHoldDrag=(r,p,l,m,d)=>{assert.equal(r,root);pick=p;lift=l;move=m;drop=d};
  vm.runInContext(adapter,f.ctx);
  const a=root.children[heads.indexOf(f.a)],b=root.children[heads.indexOf(f.B)];
  assert.equal(pick(a),a);assert.equal(pick(root.children[heads.indexOf(f.table.firstChild)]),null);
  const r=a.getBoundingClientRect();assert.equal(lift(a,40,r.top+5),true);
  assert(a.classList.contains('toc-source'));
  assert(root.children[heads.indexOf(f.a1)].classList.contains('toc-source'));
  move(90,b.getBoundingClientRect().bottom-3);assert.equal(f.ctx.tocDrag.plan.position,'child');
  drop(mode!=='cancel',{moved:mode!=='hold'});assert(overlays.every(o=>o.removed));assert(!a.classList.contains('toc-source'));
  if(mode==='drop'){assert.deepEqual(f.heads(),[['A','H1'],['b','H2'],['B','H1'],['a','H2'],['a1','H3'],['c','H2']]);assert.equal(f.calls.filter(x=>x[0]==='undo').length,1)}
  else{assert.deepEqual(f.order(),original);assert.equal(f.calls.length,0)}
 }
});
