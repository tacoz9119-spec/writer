"""Exercise the actual application functions with IndexedDB and an isolated
Firestore REST fixture. No real Firebase, personal data or login."""
import os,sys,re,json,http.server,socketserver,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
APP=sys.argv[1]
COLL='writer'
ROOT=Path(__file__).resolve().parent
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=socketserver.TCPServer(('127.0.0.1',0),lambda *a,**k:Quiet(*a,directory=str(ROOT),**k))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}'
src=(ROOT/'index.html').read_text()
# Read the canonical app version; do not hard-code a release number in this regression.
version_matches=re.findall(r"\b(?:VERSION|BAK_VER)\s*=\s*['\"](\d+\.\d+\.\d+)['\"]",src)
assert len(version_matches)==1,version_matches
version_label='Version '+version_matches[0]
src,n=re.subn(r'const CFG=window.WRITER_FIREBASE\|\|null;', "const CFG={projectId:'fixture'};",src)
assert n==1
# Accelerate only the isolated retry timer.
assert 'const RECEIVE_RETRY=20000;' in src
src=src.replace('const RECEIVE_RETRY=20000;', 'const RECEIVE_RETRY=300;')
i=src.index('const BAK=BackupV1');end=src.index('</script>',i);pos=src.rfind('\n}',i,end)
assert pos>i
hook=r"""
let fixture={},tick=0,calls=[],lost=false,race=false,badRead=new Set(),gate=null,listener=null,listenCount=0;
const root='projects/fixture/databases/(default)/documents/users/fixture-user/'+SYNC_COLLECTION;
const cloneF=x=>JSON.parse(JSON.stringify(x)),response=(x,status=200)=>new Response(JSON.stringify(x),{status});
const wire=(name,fields)=>({name,fields,updateTime:new Date(1800000000000+(++tick)*1000).toISOString()});
async function fixtureStart(rows){
 fixture=rows?cloneF(rows):{};tick=200;calls=[];lost=false;race=false;
 const user={uid:'fixture-user',getIdToken:async()=>'fixture-token'};
 auth={currentUser:user};fuid=user.uid;authKnown=true;authGeneration++;mode='online';saveErr=null;
 if(!await ownerBinding.claim(user.uid,'fixture@example.invalid',false,()=>true))throw Error('fixture owner binding failed');updateOwnerLock();renderAllSide();
 schedulePush=function(){};
 window.FB={collection:()=>({}),onSnapshot:(ref,opt,cb,err)=>{listener=cb;listenCount++;return ()=>{listener=null}}};
 window.fetch=async(url,opt)=>{
  const u=new URL(url),name=decodeURIComponent(u.pathname.slice('/v1/'.length)),method=opt.method||'GET';
  if(opt.headers.Authorization!=='Bearer fixture-token')throw Error('wrong account');
  calls.push({name,method,body:opt.body?JSON.parse(opt.body):null});
  if(method==='GET'){
   if(badRead.has(name))return response({error:{status:'UNAVAILABLE'}},503);
   if(gate&&gate.name===name)await gate.promise;
   if(!name.startsWith(root+'/'))throw Error('wrong collection');
   if(name.endsWith('/parts'))return response({documents:Object.values(fixture).filter(v=>v.name.startsWith(name+'/'))});
   return fixture[name]?response(fixture[name]):response({},404)
  }
  if(method!=='POST')throw Error('unexpected method');
  const writes=JSON.parse(opt.body).writes;
  if(race){race=false;const p=root+'/item';fixture[p]={...fixture[p],updateTime:'2026-12-26T00:00:00.123456Z',fields:{...fixture[p].fields,title:{stringValue:'Remote title'}}}}
  for(const w of writes){const id=w.update?.name||w.delete,pre=w.currentDocument,c=fixture[id];if(!id.startsWith(root+'/'))throw Error('wrong write collection');if(pre.exists===false?!!c:c?.updateTime!==pre.updateTime)return response({error:{status:'FAILED_PRECONDITION'}},400)}
  for(const w of writes){if(w.delete)delete fixture[w.delete];else fixture[w.update.name]=wire(w.update.name,w.update.fields)}
  if(lost){lost=false;throw Error('response lost')}
  return response({});
 };
}
function snapshot(ids,changes=ids,meta={}){
 const d=id=>({id,metadata:{hasPendingWrites:false}});
 return {docs:ids.map(d),metadata:meta,docChanges:()=>changes.map(id=>({doc:d(id)}))};
}
window.T={
  reorderFixture:scope=>{doc().memos=[{id:'a',t:'first'},{id:'b',t:'second\nlong'},{id:'c',t:'third'}];S.prefs.tab='board';renderAllSide();},
  reorderValues:scope=>doc().memos.map(it=>it.t),
 confirmFixture:()=>delDlg(),
 ready:()=>idb&&S&&authKnown,
 flush:()=>requireSaved(),
 start:fixtureStart,ownerState:()=>({kind:ownerBinding.kind,reason:ownerBinding.reason,uid:ownerBinding.owner(),locked:ownerLocked(),authKnown}),
 marker:()=>tx("kv","readonly",s=>s.get(OWNER_KEY)),mirror:()=>localStorage.getItem(OWNER_MIRROR),
 dropMirror:()=>localStorage.removeItem(OWNER_MIRROR),setMirror:v=>localStorage.setItem(OWNER_MIRROR,v),
 dropMarker:()=>tx("kv","readwrite",s=>s.delete(OWNER_KEY)),
 tryClaim:id=>ownerBinding.claim(id,"fixture@example.invalid",false,()=>true),
 repairMirror:([uid,p,approved,active])=>ownerBinding.repairMirror(uid,p,()=>active,()=>approved),
 raceClaim:async()=>{const a=ownerBindingFactory(),b=ownerBindingFactory();await Promise.all([a.load(async()=>false),b.load(async()=>false)]);return Promise.all([a.claim("account-A","A",false,()=>true),b.claim("account-B","B",false,()=>true)])},cloud:()=>cloneF(fixture),calls:()=>cloneF(calls),
 rows:()=>S.docs,
 seed:()=>vaultRestore({id:'item',title:'fixture',cat:S.cats[0].id,mode:'n',html:'<p>alpha <span class="cm" data-c="c1">commented</span></p>',memos:[{id:'m1',t:'memo'}],comments:{c1:{t:'comment'}},created:now()},'item'),
 edit:async body=>{await requireSaved();const d={...S.docs[recIdx('item')],html:'<p>'+body+' <span class="cm" data-c="c1">commented</span></p>',dirty:true,updatedAt:now()};await putLocal(d);openedId=null;showDoc(d.id);await requireSaved()},
 push:()=>pushOne(S.docs[recIdx('item')]),sync:()=>syncRemote('item'),lose:()=>lost=true,race:()=>race=true,
 removePart:()=>{delete fixture[root+'/item/parts/0']},
 owner:(state)=>{if(state==='checking'){fuid=null;authKnown=false}else if(state==='wrong'){fuid='other';authKnown=true}else{fuid='fixture-user';authKnown=true}updateOwnerLock();return {locked:ownerLocked(),notice:!$('#syncOwnerLock').hidden,message:$('#syncOwnerMessage').textContent,login:!$('#syncOwnerLogin').hidden}},
 body:()=>fixture[root+'/item/parts/0']?.fields.text.stringValue,
 catEdit:async name=>{S.cats[0].name=name;touchCats();await requireSaved()},
 catPush:()=>pushCats(),catState:()=>({list:S.cats,meta:catsMeta}),
 catRace:()=>{const p=root+'/_cats',r=fixture[p];const a=JSON.parse(r.fields.cats.stringValue);a[0].name='remote category';fixture[p]=wire(p,{...r.fields,cats:{stringValue:JSON.stringify(a)},updatedAt:{integerValue:String(now()+1000)}});delete fixture[p].fields.syncOp;},
 catChoose:()=>resolveCats(true),
 cloudSeed:async(id,body)=>{const s=session(),old=await AS.read(s,id,'parts');
  const html='<p>'+body+'</p>',parts=AS.parts(html,PART),r={title:id,cat:S.cats[0].id,mode:'g',created:old?.parent.created||now(),memos:[],comments:{}};
  const t=await AS.target(parentOf(r,parts,Math.max(now(),(old?.parent.updatedAt||0)+1)),parts);
  if(!await AS.commit(s,id,'parts',old,t))throw Error('fixture commit failed');
 },
 cloudCats:async name=>{const s=session(),old=await AS.read(s,'_cats',null),list=normalizeCats(S.cats);
  list[0]={...list[0],name,rules:[{id:'rule-one',t:'rule text'}],notation:[{id:'notation-one',ng:'NG',ok:'OK'}]};
  const t=await AS.target({cats:JSON.stringify(list),updatedAt:Math.max(now(),(old?.parent.updatedAt||0)+1),device:'fixture'});
  if(!await AS.commit(s,'_cats',null,old,t))throw Error('fixture category commit failed');
 },
 cloudDelete:id=>{for(const k of Object.keys(fixture))if(k===root+'/'+id||k.startsWith(root+'/'+id+'/'))delete fixture[k]},
 readFail:(id,on)=>{const n=root+'/'+id;if(on)badRead.add(n);else badRead.delete(n)},
 hold:id=>{let release;const promise=new Promise(r=>release=r);gate={name:root+'/'+id,promise,release}},
 release:()=>{if(gate){gate.release();gate=null}},
 notify:(ids,changes,meta)=>listener?listener(snapshot(ids,changes,meta)):onRemote(snapshot(ids,changes,meta)),
 begin:(ids,changes,meta)=>{onRemote(snapshot(ids,changes,meta));return T.status()},
 resetReceive:()=>{stopSync();updateSave()},
 status:()=>{updateSave();return {text:$('#saveMark').title,ready:remoteReady,pending:remotePending,working:remoteWorking,errors:[...remoteErrors.keys()],last:lastSyncConfirmed(),unsent:pendingSyncCount()}},
 detailFixture:(n,err)=>{const p=pendingSyncCount,e=remoteListenError;try{pendingSyncCount=()=>n;remoteListenError=err?Error("fixture"):null;updateSave();return Object.fromEntries(["pending","receive"].map(k=>[k,!document.getElementById("settings-"+k).parentElement.hidden]))}finally{pendingSyncCount=p;remoteListenError=e;updateSave()}},
 openSettings:()=>syncDlg(),manual:()=>syncNow(),listenCount:()=>listenCount,
 reloadStamp:()=>{lastSyncRecord=null;lastSync=0;return lastSyncConfirmed()},noOpPush:()=>pushAll(),
 offline:state=>Object.defineProperty(navigator,"onLine",{configurable:true,value:!state}),
 trash:()=>V.trash(),
 toolbarCats:(add)=>{if(add){window.__toolbarCats=S.cats;S.cats=[...S.cats,{id:'toolbar-test-cat',name:'表示テスト用の長いカテゴリ名を見切れずに表示するための確認項目',mode:'g',rules:[]}]}else{S.cats=window.__toolbarCats;delete window.__toolbarCats}},
 menu:()=>{$('#bDoc').click();const items=[...document.querySelectorAll('#menus .mlb')].map(x=>x.textContent);closeMenus();return items},
 editId:async(id,body)=>{await requireSaved();const d={...S.docs[recIdx(id)],html:'<p>'+body+'</p>',dirty:true,updatedAt:now()};await putLocal(d);if(S.cur===id){openedId=null;showDoc(id);await requireSaved()}},

 failRescue:async()=>{
  await requireSaved();
  const other={...doc(),title:'another tab'};await tx('docs','readwrite',s=>s.put(other));
  titleEd.textContent='未保存の題名';ed.innerHTML='<p>未保存の本文 <span class="cm" data-c="c1">コメント</span></p>'+figHTML('image-fixture','写真');
  doc().memos=[{id:'m1',t:'未保存メモ'}];doc().comments={c1:{t:'未保存コメント'}};
  S.cats[0].notation=[{id:'notation-one',ng:'NG',ok:'OK'}];touchCats();save();
  await doSave();
  titleEd.textContent='最新版の題名';ed.querySelector('p').firstChild.textContent='最新版の本文 ';
  return {pending:localPending,error:saveErr};
 },
 rawDocs:()=>tx('docs','readonly',s=>s.getAll()),
 rescue:()=>rescueLocal(),importRescue:raw=>restoreBackup(raw),
 imageCount:()=>tx('imgs','readonly',s=>s.count()),

};
"""
# idbAll() seeds the CAS map; use only after operation ends, not for concurrency injection.
instrumented=src[:pos]+hook+src[pos:]
with sync_playwright() as p:
    browser=getattr(p,os.environ.get('TEST_BROWSER','chromium')).launch(headless=True)
    c=browser.new_context(service_workers='block',accept_downloads=True)
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',r.request.url) else r.abort())
    page=c.new_page(); errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
    def ev(expr,arg=None):return page.evaluate(expr,arg)
    def load():
        page.goto(base+'/index.html',wait_until='domcontentloaded')
        page.wait_for_function('window.T && T.ready()',timeout=20000)
    def row(id='item'):return next(x for x in ev('T.rows()') if x['id']==id)
    load();ev('T.start(null)');ev('T.seed()');ev('T.push()')
    assert 'alpha' in ev('T.body()') and not row()['dirty'] and row()['syncFP']
    assert row()['memos'][0]['t']=='memo' and row()['comments']['c1']['t']=='comment'
    # The production fixture renders an actual comment, not a mock DOM card.
    for sel,expected in [('#cmts .cmc textarea',['14px','300']),('#cmts .cmc .h',['14px','300']),('#cmts .head b',['14px','400']),('#cmts .head span',['14px','300'])]:
        actual=page.locator(sel).first.evaluate("e=>{const c=getComputedStyle(e);return [c.fontSize,c.fontWeight,c.fontFamily]}")
        assert actual[:2]==expected and 'Writing Hiragino Sans' in actual[2],(sel,actual)
    # Verify the actual pane geometry at device examples and breakpoint edges.
    view=page.viewport_size
    for w,left,right in [(1470,245,245),(1200,245,245),(1199,245,220),(1133,245,220),(901,245,220),(900,0,0),(744,0,0)]:
        page.set_viewport_size({'width':w,'height':844})
        widths=ev("()=>['#side','#cmts'].map(s=>Math.round(document.querySelector(s).getBoundingClientRect().width))")
        assert widths==[left,right],(w,widths)
    page.set_viewport_size(view)
    print('PASS: responsive comment pane widths and unchanged sidebar',flush=True)
    ev("T.edit('beta')");ev('T.lose()')
    try:ev('T.push()')
    except Exception as e:assert 'response lost' in str(e),e
    else:raise AssertionError('lost response not simulated')
    assert row()['dirty'] and row()['syncPending'] and 'beta' in ev('T.body()')
    ev("T.edit('gamma')");saved=ev('T.cloud()')
    marker=ev('T.marker()');assert marker['uid']=='fixture-user' and marker['project']=='fixture'
    ev('T.dropMirror()');assert ev('T.mirror()') is None and ev('T.ownerState().uid')=='fixture-user'
    load();assert ev('T.marker()')==marker and ev('T.mirror()')=='fixture-user' and ev('T.ownerState().locked')
    assert ev("T.tryClaim('other')") is False
    ev('x=>T.start(x)',saved)
    ev('T.push()');assert row()['dirty'] and 'beta' in ev('T.body()') and 'syncPending' not in row()
    ev('T.push()');assert 'gamma' in ev('T.body()') and not row()['dirty']
    ev("T.edit('local edit')");ev('T.race()')
    try:ev('T.push()')
    except Exception as e:assert '再確認' in str(e),e
    else:raise AssertionError('expected write conflict')
    ev('T.push()');assert row()['title']=='Remote title' and 'gamma' in row()['html']
    assert sum('local edit' in x['html'] and '競合版' in x['title'] and x['comments']['c1']['t']=='comment' for x in ev('T.rows()'))==1
    ev("T.catEdit('original')");ev('T.catPush()');assert not ev('T.catState()')['meta']['dirty']
    ev("T.catEdit('local category')");ev('T.catRace()');ev('T.catPush()')
    assert ev('T.catState()')['meta']['conflict']['remote'][0]['name']=='remote category'
    ev('T.catChoose()');assert ev('T.catState()')['list'][0]['name']=='local category'
    assert any('競合記録' in x['title'] and 'remote category' in x['html'] for x in ev('T.rows()'))
    ev('T.catPush()');assert not ev('T.catState()')['meta']['dirty']
    ev('T.removePart()')
    try:ev('T.sync()')
    except Exception as e:assert '一致' in str(e),e
    else:raise AssertionError('missing part accepted')
    assert 'gamma' in row()['html']
    checking=ev("T.owner('checking')");assert checking=={'locked':True,'notice':True,'message':'読み込み中…','login':False},checking
    wrong=ev("T.owner('wrong')");assert wrong['locked'] and wrong['login'],wrong
    assert page.locator('#syncOwnerLogin').is_visible()
    assert page.locator('#syncOwnerLogin').evaluate("e=>getComputedStyle(e).borderTopWidth")=='0px'
    signed=ev("T.owner('same')");assert not signed['locked'] and not signed['notice'],signed
    # Reuse the signed-in fixture to inspect the common confirmation; never delete data.
    ev('T.confirmFixture()')
    confirm_ui=page.locator('.wu-delete-confirm')
    assert confirm_ui.is_visible()
    saved_viewport=page.viewport_size
    for width in [1024,375]:
        page.set_viewport_size({'width':width,'height':768})
        bounds=confirm_ui.bounding_box()
        assert abs(bounds['width']-min(360,width-32))<=1,(width,bounds)
        assert confirm_ui.evaluate("e=>getComputedStyle(e).padding")=='20px'
        close=confirm_ui.get_by_role('button',name='閉じる',exact=True)
        assert close.is_visible() and close.evaluate("e=>getComputedStyle(e).borderTopWidth")=='0px'
        assert confirm_ui.get_by_role('button',name='削除する',exact=True).evaluate("e=>getComputedStyle(e).borderTopWidth")=='0px'
    close.click()
    assert not confirm_ui.is_visible()
    page.set_viewport_size(saved_viewport)
    print('PASS: common delete confirmation and owner gate presentation',flush=True)
    assert not errors,errors
    print('PASS: actual app conditional commit, durable pending/restart, conflict copy, missing parts and auth display')
    c.close()
    c=browser.new_context(service_workers='block',accept_downloads=True)
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',r.request.url) else r.abort())
    page=c.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
    load();ev('T.start(null)');ev('T.flush()')
    initial_status=ev('T.status()');assert initial_status['text']=='最新の版を確認中…',initial_status
    menu=ev('T.menu()');assert '以前の版' in menu and all(x not in menu for x in ['バックアップを保存','バックアップから読み込む','画像データを読み込む','ゴミ箱','端末データを緊急退避']),menu
    ev("T.cloudSeed('first','first body')");ev("T.cloudSeed('second','second body')");ev("T.cloudCats('remote rules')")
    ev("T.readFail('_cats',true)");ev("T.readFail('first',true)");ev("T.hold('second')")
    ev("T.notify([],[],{fromCache:true})")
    assert not ev("T.status().ready") and not ev("T.status().last")
    initial=ev("T.begin(['_cats','first','second'],['_cats','first','second'],{})")
    assert initial['pending']==1 and initial['text']=='同期中…',initial
    page.wait_for_function("T.status().working && T.status().errors.includes('first')")
    assert ev("T.status().text")!='同期済み'
    ev("T.release()")
    page.wait_for_function("T.status().pending===0 && !T.status().working")
    assert 'second body' in row('second')['html']
    assert not any(x['id']=='first' for x in ev('T.rows()'))
    assert set(ev("T.status().errors"))=={'_cats','first'} and not ev('T.status().last')
    ev("T.readFail('first',false)");ev("T.readFail('_cats',false)")
    # No further snapshot: both failed IDs must be retried automatically.
    page.wait_for_function("T.status().text==='同期済み'",timeout=10000)
    assert 'first body' in row('first')['html'] and ev('T.status().last')>0
    stamp=ev('T.status().last');assert stamp>0 and ev('T.reloadStamp()')==stamp
    # No dirty records: a timer-driven push must not move the timestamp or use the network.
    calls=ev('T.calls()');ev('T.noOpPush()');assert ev('T.calls()')==calls and ev('T.status().last')==stamp
    assert page.locator('#bFocus,#bFocusOff').count()==0
    assert not ev("document.documentElement.classList.contains('focus')")
    assert page.get_by_role('button',name='原稿',exact=True).locator('svg').count()==1
    assert page.get_by_role('button',name='書式',exact=True).locator('svg').count()==1
    assert page.get_by_role('button',name='設定',exact=True).locator('svg').count()==1
    page.get_by_role('button',name='書式',exact=True).click()
    page.get_by_role('menuitem',name='書体',exact=True).wait_for(state='visible')
    assert not page.get_by_role('menuitem',name='配色',exact=True).is_visible()
    # All toolbar dropdowns share a width, including every available submenu;
    # narrow displays must permit returning without selecting an option.
    page.get_by_role('button',name='書式',exact=True).click()
    original_view=page.viewport_size
    ev('T.toolbarCats(true)')
    def assert_toolbar_width(loc,vw,vh):
        loc.wait_for(state='visible')
        b=loc.bounding_box()
        assert abs(b['width']-min(276,vw-16))<=1 and b['x']>=0 and b['x']+b['width']<=vw+1 and b['y']>=0 and b['y']+b['height']<=vh+1,b
        assert abs(loc.evaluate("e=>{const r=document.documentElement,h=r.classList.contains('touch');r.classList.add('touch');try{return e.getBoundingClientRect().width}finally{if(!h)r.classList.remove('touch')}}")-min(276,vw-16))<=1
        # Standard items must fit without truncation or horizontal overflow.
        assert loc.locator('.mlb').evaluate_all("es=>es.every(e=>e.scrollWidth<=e.clientWidth+1)")
        assert loc.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert loc.locator('.mlb').evaluate_all("es=>es.filter(e=>e.textContent.length<=20).every(e=>{const r=document.createRange();r.selectNodeContents(e);const a=[...r.getClientRects()];return a.length>0&&Math.max(...a.map(x=>x.top))-Math.min(...a.map(x=>x.top))<1})")
    for vw,vh in [(1280,720),(1024,768),(768,1024),(375,667)]:
        page.set_viewport_size({'width':vw,'height':vh})
        page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        for title in ['原稿','書式']:
            btn=page.get_by_role('button',name=title,exact=True)
            btn.click()
            root=page.locator('#menus .toolbar-menu:not(.sub)')
            names=[] if title=='原稿' else ['文字の大きさ','書体']
            assert_toolbar_width(root,vw,vh)
            anchor=btn.bounding_box(); bounds=root.bounding_box()
            assert abs(bounds['y']-(anchor['y']+anchor['height']+4))<=1,(title,vw,vh,anchor,bounds)
            assert abs(bounds['x']-max(8,min(anchor['x'],vw-bounds['width']-8)))<=1,(title,vw,vh,anchor,bounds)
            for name in names:
                root.get_by_role('menuitem',name=name,exact=True).click()
                sub=page.locator('#menus .toolbar-menu.sub')
                assert_toolbar_width(sub,vw,vh)
                if not root.is_visible():
                    sub.get_by_role('menuitem',name='戻る',exact=False).click()
                    assert root.is_visible() and not sub.is_visible()
                else:
                    btn.click()
                    root.wait_for(state='hidden')
                    btn.click()
                    assert_toolbar_width(root,vw,vh)
            btn.click()
            root.wait_for(state='hidden')
    page.set_viewport_size(original_view)
    man=page.get_by_role('button',name='原稿',exact=True)
    man.click()
    root=page.locator('#menus .toolbar-menu:not(.sub)')
    root.wait_for(state='visible')
    assert not root.get_by_text('本文をコピー',exact=True).count()
    assert not root.get_by_text('Markdown',exact=True).count()
    assert not root.get_by_text('テキストでコピー',exact=True).count()
    with page.expect_download() as download:
        root.get_by_role('menuitem',name='テキストで書き出す',exact=True).click()
    assert download.value.suggested_filename.endswith('.txt')
    assert Path(download.value.path()).read_text(encoding='utf-8').strip()
    root.wait_for(state='hidden')
    look=page.get_by_role('button',name='書式',exact=True)
    look.focus();page.keyboard.press('Enter');root.wait_for(state='visible')
    page.keyboard.press('End');assert root.locator('button:not(:disabled)').last.evaluate('e=>e===document.activeElement')
    page.keyboard.press('Home');assert root.locator('button:not(:disabled)').first.evaluate('e=>e===document.activeElement')
    page.keyboard.press('Escape');root.wait_for(state='hidden')
    ev('T.toolbarCats(false)')
    page.get_by_role('button',name='書式',exact=True).click()
    page.get_by_role('menuitem',name='書体',exact=True).wait_for(state='visible')
    # Actual toolbar and nested menu, using the production click path.
    for label in ['原稿','書式','設定']: assert page.get_by_role('button',name=label,exact=True).locator('svg').evaluate("e=>getComputedStyle(e).width")=='16px'
    # Pane boundaries match Tebikae; the toolbar keeps its original color.
    colors=ev("()=>{const r=document.documentElement,old=r.getAttribute('data-theme');try{return ['light','dark'].map(theme=>{r.setAttribute('data-theme',theme);const hair=getComputedStyle(r).getPropertyValue('--hair').trim();const pane=['#side','#cmts'].map((sel)=>{const e=document.querySelector(sel);const p=sel==='#cmts'?'::before':'::after';const c=getComputedStyle(e,p);return p?c.backgroundColor:c.borderRightColor});const toolbar='.bar .sp';return {hair,pane,toolbar:toolbar?getComputedStyle(document.querySelector(toolbar)).backgroundColor:null}})}finally{if(old===null)r.removeAttribute('data-theme');else r.setAttribute('data-theme',old)}}")
    assert colors==[{'hair': '#E1E1E1', 'pane': ['rgb(225, 225, 225)', 'rgb(225, 225, 225)'], 'toolbar': 'rgb(213, 213, 213)'}, {'hair': '#2C3335', 'pane': ['rgb(44, 51, 53)', 'rgb(44, 51, 53)'], 'toolbar': 'rgb(52, 60, 62)'}],colors
    # Actual rule entry and section spacing: no duplicate margins.
    spacing=ev("""()=>{const p=document.querySelector('#pLint').cloneNode(true);p.hidden=false;p.style.cssText='position:absolute;left:-1000px;top:0;width:240px;height:600px;visibility:hidden';document.querySelector('#side').append(p);p.querySelector('#lints').replaceChildren();const b=p.querySelector('.bsec');b.innerHTML='<div class="bform panel-entry panel-entry-notation"><input><input></div>';try{const r=e=>e.getBoundingClientRect(),a=b.querySelectorAll('input'),prev=p.querySelector('.proof-summary');return [r(a[1]).top-r(a[0]).bottom,r(b).top-r(prev).bottom]}finally{p.remove()}}""")
    assert abs(spacing[0]-4)<1 and abs(spacing[1]-8)<1,spacing
    # Verify populated panel rows, form gaps, empty states and comment padding.
    panel_spacing=ev("""()=>{const p=document.querySelector('#side').cloneNode(true);p.style.cssText='position:fixed;left:-2000px;top:0;height:800px;visibility:hidden';document.body.append(p);
        const q=s=>p.querySelector(s),r=e=>e.getBoundingClientRect(),gap=(a,b)=>r(b).top-r(a).bottom,style=e=>getComputedStyle(e),show=s=>p.querySelectorAll('.pane').forEach(e=>e.hidden=e.id!==s);
        const row=(sel,html)=>{const e=q(sel);e.innerHTML=html+html;const a=e.firstElementChild;return [style(a).paddingTop,style(a).paddingBottom,gap(a,e.lastElementChild),r(a).height]};
        const marker=e=>{const c=style(e),b=getComputedStyle(e,"::before");return [b.top,b.bottom,b.left,b.width,b.position,b.pointerEvents,c.borderLeftWidth,c.borderLeftColor,b.backgroundColor,b.content,parseFloat(b.height),r(e).height]};
        try{
          show('pDocs');const result={docs:row('#cards','<div class="card"><span class="t">a</span></div>')};
          show('pToc');result.toc=row('#toc','<button class="ol">a</button>');q('#toc').innerHTML='<div class="empty">a</div>';result.empty=[style(q('#toc .empty')).paddingTop,style(q('#toc .empty')).paddingBottom];
          show('pBoard');q('#bsMemos').innerHTML='<div class="hrow panel-entry-head">a</div><div class="mscroll"></div>';
          result.memo=row('#bsMemos .mscroll','<div class="bit"><span class="c">a</span></div>');result.memoMarker=marker(q('#bsMemos .bit'));
          const m=q('#bsMemos .mscroll');m.insertAdjacentHTML('afterbegin','<div class="bform panel-entry"><textarea></textarea></div>');result.form=gap(m.children[0],m.children[1]);
          show('pLint');result.lint=row('#lints','<button class="lint proof-item"><span class="k">a</span><span class="s">b</span></button>');
          q('#bsRules').innerHTML='<div class="hrow panel-entry-head">a</div><div class="blist"></div>';result.rules=row('#bsRules .blist','<div class="bit fl"><span class="c">a</span></div>');result.rulesMarker=getComputedStyle(q('#bsRules .bit'),'::before').content;
          result.lintBoundary=gap(q('#lints'),q('#bsRules'));
          show('pFind');result.find=row('#finds','<button class="lint"><span class="s">a</span></button>');result.search=[r(q('#fq').parentElement).height,gap(q('#fq').parentElement,q('#fr').parentElement)];
          const cm=document.querySelector('#cmts').cloneNode(false);cm.style.cssText='position:fixed;left:-2000px;top:0;width:240px;height:800px;display:block;visibility:hidden';cm.innerHTML='<div class="cmc"><div class="h">a</div><textarea></textarea></div>';document.body.append(cm);try{const c=cm.firstElementChild;result.comment=[style(c).paddingTop,style(c).paddingBottom,style(c.querySelector('textarea')).marginTop];result.commentMarker=marker(c);c.classList.add('on');result.activeCommentMarker=marker(c)}finally{cm.remove()}
          return result;
        }finally{p.remove()}}""")
    for name in ('docs','toc','memo','lint','rules','find'):
        metrics=panel_spacing[name]
        assert metrics[:2]==['6px','6px'] and abs(metrics[2])<1 and metrics[3]>=31.9,(name,panel_spacing)
    for name in ('memoMarker', 'commentMarker', 'activeCommentMarker'):
        m=panel_spacing[name]
        assert m[:8]==['6px','6px','-2px','2px','absolute','none','2px','rgba(0, 0, 0, 0)'],(name,m)
        assert m[8]!='rgba(0, 0, 0, 0)' and m[9]!='none' and abs(m[10]-(m[11]-12))<1,(name,m)
    assert panel_spacing['rulesMarker']=='none' and panel_spacing['commentMarker'][8]!=panel_spacing['activeCommentMarker'][8],panel_spacing
    assert panel_spacing['empty']==['0px','0px'] and abs(panel_spacing['form']-6)<1,panel_spacing
    assert abs(panel_spacing['lintBoundary']-8)<1 and all(abs(a-b)<1 for a,b in zip(panel_spacing['search'],[34,8])),panel_spacing
    assert panel_spacing['comment']==['6px','6px','4px'],panel_spacing
    # UI typography changes must not affect manuscript font, text formatting or editor width.
    def typography(sel):
        return page.locator(sel).first.evaluate("e=>{const c=getComputedStyle(e);return [c.fontSize,c.fontWeight,c.fontFamily]}")
    for sel,expected in [('.bar .tab.on',['14px','400']),('.bar .stats',['14px','300']),('#side .ptabs .tab.on',['14px','400']),('#side .ptabs .tab:not(.on)',['14px','300']),('#side',['14px','300']),('#side #q',['14px','300']),('#cards .card .t b',['14px','400']),('#ruleSetBtn',['14px','400']),('#cmts .head b',['14px','400'])]:
        actual=typography(sel)
        assert actual[:2]==expected and 'Writing Hiragino Sans' in actual[2],(sel,actual)
    same=ev("""()=>{const sheet=document.getElementById('editor-ui-typography').sheet;
      const snapshot=()=>['#page','#titleEd','#ed','#ed p','#ed h2','#ed b'].map(s=>{const e=document.querySelector(s);if(!e)return null;const c=getComputedStyle(e);return [c.fontFamily,c.fontSize,c.fontWeight,c.lineHeight,c.letterSpacing,c.width,c.padding,c.margin]});
      const after=snapshot();sheet.disabled=true;const before=snapshot();sheet.disabled=false;
      return {after,before};
    }""")
    assert same['after']==same['before'],same
    # Exercise the actual manuscript CSS without editing or syncing fixture data.
    fonts_page=c.new_page()
    style_text=ev("()=>[...document.querySelectorAll('style')].map(s=>s.outerHTML).join('')")
    fonts_page.set_content('<html lang="ja"><head>'+style_text+'</head><body><article id="page"><div id="titleEd">原稿タイトル</div><div id="ed" contenteditable="true"><p>通常の本文 <b>太字</b></p><h1>見出し1</h1><h2>見出し2</h2><h3>見出し3</h3><h4>見出し4</h4><table><tr><th>項目</th><td>値</td></tr></table></div></article></body></html>')
    selectors=['#page','#titleEd','#ed p','#ed b','#ed h1','#ed h2','#ed h3','#ed h4','#ed th','#ed td']
    def manuscript_styles():
        return fonts_page.evaluate("""sels=>sels.map(s=>{const c=getComputedStyle(document.querySelector(s));return [c.fontFamily,c.fontWeight,c.fontSize,c.lineHeight,c.letterSpacing,c.padding,c.margin]})""",selectors)
    faces=fonts_page.evaluate("""()=>[...document.getElementById('writer-manuscript-font').sheet.cssRules].filter(r=>r.type===CSSRule.FONT_FACE_RULE).map(r=>[r.style.getPropertyValue('font-family').replaceAll('"',''),r.style.getPropertyValue('font-weight'),r.style.getPropertyValue('src')])""")
    assert faces==[['Writer Manuscript Sans','400','local("HiraginoSans-W3")'],['Writer Manuscript Sans','700','local("HiraginoSans-W5")'],['Writer Manuscript Heading Sans','400','local("HiraginoSans-W3")'],['Writer Manuscript Heading Sans','700','local("HiraginoSans-W4")']],faces
    for sz in ['fs-s','','fs-l']:
        fonts_page.evaluate("v=>document.documentElement.className=v",sz)
        current=manuscript_styles()
        fonts_page.evaluate("()=>document.getElementById('writer-manuscript-font').sheet.disabled=true")
        former=manuscript_styles()
        fonts_page.evaluate("()=>document.getElementById('writer-manuscript-font').sheet.disabled=false")
        assert [r[1:] for r in current]==[r[1:] for r in former],(sz,current,former)
        assert all('Writer Manuscript Heading Sans' in current[i][0] for i in [1,4,5,6,7,8]),current
        assert all('Writer Manuscript Sans' in current[i][0] for i in [0,2,3,9]),current
    fonts_page.evaluate("()=>document.documentElement.className='serif'")
    serif=manuscript_styles()
    fonts_page.evaluate("()=>document.getElementById('writer-manuscript-font').sheet.disabled=true")
    assert serif==manuscript_styles() and 'Hiragino Mincho ProN' in serif[0][0],serif
    fonts_page.evaluate("()=>{document.documentElement.className='';document.getElementById('writer-manuscript-font').sheet.disabled=false;document.documentElement.style.setProperty('--pff','serif');document.documentElement.style.setProperty('--pfs','11pt')}")
    fonts_page.emulate_media(media='print')
    printed=manuscript_styles()
    fonts_page.evaluate("()=>document.getElementById('writer-manuscript-font').sheet.disabled=true")
    assert printed==manuscript_styles(),printed
    fonts_page.emulate_media(media='screen')
    fonts_page.evaluate("()=>document.getElementById('writer-manuscript-font').sheet.disabled=false")
    # Native bold command must still add and remove semantic bold, not rewrite
    # the document to a font-weight:500 span which exporters do not recognize.
    bold_result=fonts_page.evaluate("""()=>{const ed=document.getElementById('ed');ed.innerHTML='<p>太字テスト</p>';ed.focus();
      const select=()=>{const r=document.createRange();r.selectNodeContents(ed.querySelector('p'));getSelection().removeAllRanges();getSelection().addRange(r)};
      select();const before=document.queryCommandState('bold');document.execCommand('bold',false,null);
      const on=document.queryCommandState('bold'),html=ed.innerHTML,has=!!ed.querySelector('b,strong,[style*="font-weight: bold"],[style*="font-weight: 700"]');
      select();document.execCommand('bold',false,null);const off=document.queryCommandState('bold');
      return {before,on,has,off,html,final:ed.innerHTML,text:ed.textContent};
    }""")
    assert not bold_result['before'] and bold_result['on'] and bold_result['has'] and not bold_result['off'] and bold_result['text']=='太字テスト',bold_result
    heading_result=fonts_page.evaluate("""()=>{const ed=document.getElementById('ed');ed.innerHTML='<p>見出し変換</p>';ed.focus();
      const select=()=>{const r=document.createRange();r.selectNodeContents(ed.firstElementChild);getSelection().removeAllRanges();getSelection().addRange(r)};
      select();document.execCommand('formatBlock',false,'<h2>');const heading=ed.firstElementChild.tagName;
      select();document.execCommand('formatBlock',false,'<p>');return {heading,paragraph:ed.firstElementChild.tagName,html:ed.innerHTML,text:ed.textContent};
    }""")
    assert heading_result['heading']=='H2' and heading_result['paragraph']=='P' and heading_result['text']=='見出し変換' and 'Writer Manuscript' not in heading_result['html'],heading_result
    fonts_page.close()
    print('PASS: screen W3/W4/W5 face mapping, untouched serif/print/sizes and semantic bold toggling',flush=True)
    assert ev("()=>{const r=document.documentElement,old=r.getAttribute('data-theme');r.setAttribute('data-theme','light');const a=getComputedStyle(document.querySelector('.bar')).backgroundColor;if(old===null)r.removeAttribute('data-theme');else r.setAttribute('data-theme',old);return a}")=='rgb(248, 248, 248)'
    gear=page.get_by_role('button',name='設定',exact=True)
    assert gear.locator('svg').evaluate("e=>getComputedStyle(e).width")=='16px'
    gear.click()
    menu=page.get_by_role('menu',name='設定',exact=True)
    menu.wait_for(state='visible')
    assert not page.locator('.common-settings:visible').count()
    assert round(menu.bounding_box()['width'])==276,menu.bounding_box()
    assert abs(menu.bounding_box()['y']-(gear.bounding_box()['y']+gear.bounding_box()['height']+4))<=1
    assert menu.locator('.wsm-label').all_text_contents()==['配色', 'バックアップ', 'データ管理', '同期', 'ヘルプ']
    assert menu.locator('.wsm-separator:visible').count()>0
    assert menu.locator('.wsm-separator:visible').evaluate_all("""es=>{const p=document.createElement('span');p.style.color='var(--wu-hair)';document.body.append(p);const color=getComputedStyle(p).color;p.remove();return es.every(e=>{const c=getComputedStyle(e);return c.height==='1px'&&c.backgroundColor===color})}""")
    assert typography('.wsm-label')[:2]==['14px','300']
    assert typography('.wsm-version')[:2]==['14px','300']
    assert menu.locator('.wsm-version').inner_text()==version_label
    assert menu.locator('.wsm-version').evaluate("e=>e===e.parentElement.lastElementChild&&!e.matches('button,[tabindex]')")
    # Pointer-opened settings never draws a focus rectangle; keyboard navigation still does.
    assert menu.locator('.wsm-item').first.evaluate("e=>getComputedStyle(e).outlineStyle")=='none'
    assert menu.get_attribute('data-keyboard') is None
    page.keyboard.press('ArrowDown')
    assert menu.locator('.wsm-item:focus').evaluate("e=>[getComputedStyle(e).outlineStyle,getComputedStyle(e).outlineWidth]")==['solid','2px']
    menu.get_by_role('menuitem',name='バックアップ',exact=True).hover()
    assert menu.get_attribute('data-keyboard') is None
    assert menu.locator('.wsm-item:focus').evaluate("e=>getComputedStyle(e).outlineStyle")=='none'
    menu.get_by_role('menuitem',name='配色',exact=True).click()
    sub=page.get_by_role('menu',name='配色',exact=True)
    assert round(sub.bounding_box()['width'])==round(menu.bounding_box()['width'])==276,sub.bounding_box()
    assert sub.locator('.wsm-label').evaluate_all("es=>es.every(e=>{const r=document.createRange();r.selectNodeContents(e);const a=[...r.getClientRects()];return a.length>0&&Math.max(...a.map(x=>x.top))-Math.min(...a.map(x=>x.top))<1&&e.scrollWidth<=e.clientWidth+1})")
    assert sub.get_by_role('menuitemradio',name='端末に合わせる',exact=True).is_visible()
    assert sub.get_by_role('menuitemradio',name='端末に合わせる',exact=True).get_attribute('aria-checked')=='true'
    page.keyboard.press('Escape')
    assert not sub.is_visible() and menu.is_visible()
    menu.get_by_role('menuitem',name='バックアップ',exact=True).click()
    sub=page.get_by_role('menu',name='バックアップ',exact=True)
    assert sub.get_by_role('menuitem',name='バックアップを保存',exact=True).is_visible()
    assert sub.get_by_role('menuitem',name='バックアップから読み込む',exact=True).is_visible()
    assert round(sub.bounding_box()['width'])==276,sub.bounding_box()
    label=sub.get_by_role('menuitem',name='バックアップから読み込む',exact=True).locator('.wsm-label')
    assert label.evaluate("e=>{const r=document.createRange();r.selectNodeContents(e);const a=[...r.getClientRects()];return a.length>0&&Math.max(...a.map(x=>x.top))-Math.min(...a.map(x=>x.top))<1&&e.scrollWidth<=e.clientWidth+1}")
    assert sub.get_attribute('data-keyboard') is None
    page.keyboard.press('Escape')
    menu.get_by_role('menuitem',name='データ管理',exact=True).click()
    sub=page.get_by_role('menu',name='データ管理',exact=True)
    assert round(sub.bounding_box()['width'])==round(menu.bounding_box()['width'])==276,sub.bounding_box()
    assert sub.locator('.wsm-label').evaluate_all("es=>es.every(e=>{const r=document.createRange();r.selectNodeContents(e);const a=[...r.getClientRects()];return a.length>0&&Math.max(...a.map(x=>x.top))-Math.min(...a.map(x=>x.top))<1&&e.scrollWidth<=e.clientWidth+1})")
    assert sub.get_by_role('menuitem',name='ゴミ箱',exact=True).is_visible()
    assert sub.get_by_role('menuitem',name='端末データを緊急退避',exact=True).is_visible()
    assert sub.get_by_role('menuitem',name='画像データを書き出す',exact=True).count()==0
    assert sub.get_by_role('menuitem',name='画像データを読み込む',exact=True).count()==0
    page.keyboard.press('Escape')
    menu.get_by_role('menuitem',name='ヘルプ',exact=True).click()
    help_table=page.locator('.common-help-table')
    help_table.wait_for(state='visible')
    assert '設定の「バックアップ」からJSON形式' in help_table.inner_text()
    assert re.search(r'Version \d+\.\d+\.\d+',help_table.locator('..').inner_text()) is None
    help_style=help_table.evaluate("t=>{const p=t.parentElement,a=getComputedStyle(p),h=getComputedStyle(p.querySelector('h2')),first=getComputedStyle(t.querySelector('th')),last=getComputedStyle(t.querySelector('tr:last-child td'));return {width:Math.round(p.getBoundingClientRect().width),padding:a.padding,gap:a.gap,title:h.fontSize,weight:h.fontWeight,line:first.borderBottomWidth,color:first.borderBottomColor,last:last.borderBottomWidth,cellPadding:first.paddingTop}}")
    assert help_style=={'width':960,'padding':'20px','gap':'12px','title':'18px','weight':'400','line':'1px','color':help_style['color'],'last':'0px','cellPadding':'9px'} and help_style['color'] in ('rgb(225, 225, 225)','rgb(44, 51, 53)'),help_style
    assert typography('.common-help-table td')[:2]==['16px','300'] and 'Writing Hiragino Sans' in typography('.common-help-table td')[2],typography('.common-help-table td')
    assert not menu.is_visible()
    size=page.viewport_size
    # Tablet landscape, tablet portrait, and phone: adapt to available width,
    # keep the label column compact, and ensure the last row can be reached.
    for vw,vh,expected in [(1024,768,960),(768,1024,736),(375,667,343)]:
        page.set_viewport_size({'width':vw,'height':vh})
        result=help_table.evaluate("t=>{const p=t.parentElement,b=p.getBoundingClientRect(),th=t.querySelector('th'),td=t.querySelector('td');p.scrollTop=p.scrollHeight;const lr=t.querySelector('tr:last-child').getBoundingClientRect();const result={width:Math.round(b.width),left:b.left,right:b.right,top:b.top,bottom:b.bottom,th:th.getBoundingClientRect().width,td:td.getBoundingClientRect().width,tableFits:t.scrollWidth<=t.clientWidth+1,reachable:lr.bottom<=Math.min(b.bottom,innerHeight)+1&&lr.top>=b.top-1};p.scrollTop=0;return result}")
        assert abs(result['width']-expected)<=1 and result['left']>=0 and result['right']<=vw+1 and result['top']>=0 and result['bottom']<=vh+1 and 75<result['th']<=193 and result['td']>140 and result['tableFits'] and result['reachable'],result
    page.get_by_role('button',name='閉じる',exact=True).click()
    assert menu.is_visible() and not help_table.is_visible()
    # On a phone the same-width submenu replaces the root and can return.
    assert round(menu.bounding_box()['width'])==276,menu.bounding_box()
    for name in ['配色','バックアップ','データ管理']:
        menu.get_by_role('menuitem',name=name,exact=True).click()
        sub=page.get_by_role('menu',name=name,exact=True)
        assert sub.is_visible() and not menu.is_visible()
        b=sub.bounding_box()
        assert round(b['width'])==276 and b['x']>=0 and b['x']+b['width']<=375 and b['y']>=0 and b['y']+b['height']<=667,b
        sub.get_by_role('menuitem',name='戻る',exact=True).click()
        assert menu.is_visible() and not sub.is_visible()
    page.set_viewport_size(size)
    menu.wait_for(state="hidden")
    # Selecting backup import opens the native file chooser immediately; cancel without importing.
    gear.click()
    menu.get_by_role('menuitem',name='バックアップ',exact=True).click()
    backup_menu=page.get_by_role('menu',name='バックアップ',exact=True)
    with page.expect_file_chooser() as chooser_info:
        backup_menu.get_by_role('menuitem',name='バックアップから読み込む',exact=True).click()
    chooser=chooser_info.value
    assert chooser.element.get_attribute('id')=='fileBk'
    assert chooser.element.get_attribute('accept')=='.json,application/json'
    chooser.set_files([])
    assert not page.locator('#bkIn,#bkFile,#bkGo').count()
    menu.wait_for(state="hidden")
    gear.click()
    assert menu.is_visible()
    menu.get_by_role('menuitem',name='同期',exact=True).click()
    panel=page.locator('.common-settings:visible')
    panel.wait_for(state='visible')
    assert page.get_by_role('heading',name='同期',exact=True).is_visible()
    assert not menu.is_visible()
    assert not page.get_by_role('heading',name='バックアップ',exact=True).is_visible()
    assert round(panel.bounding_box()['width'])==420,panel.bounding_box()
    page.set_viewport_size({'width':375,'height':800})
    bounds=panel.bounding_box()
    assert bounds and bounds['x']>=0 and bounds['x']+bounds['width']<=375 and 300<bounds['width']<420,bounds
    page.set_viewport_size(size)
    page.get_by_role('button',name='閉じる',exact=True).click()
    assert menu.is_visible() and not panel.is_visible()
    menu.get_by_role('menuitem',name='同期',exact=True).click()
    panel.wait_for(state='visible')
    box=panel.locator('.cm-box:visible').first
    assert box.evaluate("e=>getComputedStyle(e).borderLeftWidth")=='0px'
    assert box.evaluate("e=>getComputedStyle(e).borderRightWidth")=='0px'
    assert page.locator('#settings-last').is_visible() and re.match(r'\d{4}/\d{2}/\d{2} \d{2}:\d{2}',page.locator('#settings-last').inner_text())
    assert not page.locator('#settings-pending').is_visible() and not page.locator('#settings-receive').is_visible()
    assert ev('T.detailFixture(1,false)')=={'pending':True,'receive':False}
    assert ev('T.detailFixture(0,true)')=={'pending':False,'receive':True}
    assert ev('T.detailFixture(0,false)')=={'pending':False,'receive':False}
    scope_text=page.locator('#settings-scope').inner_text()
    assert '同期対象：原稿・タグ・ルールセット・画像の参照情報' in scope_text and '端末のみ：画像ファイル・履歴・ゴミ箱' in scope_text
    n=ev('T.listenCount()');posts=sum(x['method']=='POST' for x in ev('T.calls()'))
    page.locator('#settings-now').click();page.wait_for_function(f'T.listenCount()>{n}')
    assert not ev('T.status().ready') and ev('T.status().last')==stamp
    ev('T.manual()');assert ev('T.listenCount()')==n+1
    ev("T.notify([],[],{fromCache:true})");assert ev('T.status().last')==stamp
    ev("T.notify(['_cats','first','second'],[],{})")
    assert ev('T.status().text')=='同期済み' and ev('T.status().last')>stamp
    assert sum(x['method']=='POST' for x in ev('T.calls()'))==posts
    stamp=ev('T.status().last')
    ev('T.offline(true)');ev('T.manual()');assert ev('T.listenCount()')==n+1 and ev('T.status().last')==stamp;ev('T.offline(false)')
    page.locator('#scrim .x').click()
    ev("T.owner('wrong')");ev('T.manual()');assert ev('T.status().last')==0 and ev('T.listenCount()')==n+1
    ev("T.owner('same')");assert ev('T.status().last')==stamp
    ev("T.editId('second','manual local edit')");assert ev('T.status().last')==stamp and ev('T.status().unsent')==1
    ev('T.noOpPush()');assert ev('T.status().text')=='同期済み' and ev('T.status().last')>stamp and ev('T.status().unsent')==0
    state=ev('T.catState()');assert state['list'][0]['name']=='remote rules' and state['list'][0]['rules'][0]['t']=='rule text' and state['list'][0]['notation'][0]['ok']=='OK'
    # A missing previously confirmed _cats never erases rules or reports synced.
    ev("T.cloudDelete('_cats')");ev("T.resetReceive()");ev("T.notify(['first','second'],[],{})")
    assert '_cats' in ev('T.status().errors') and ev('T.status().text')!='同期済み'
    assert ev('T.catState()')['list']==state['list']
    ev("T.cloudCats('remote rules')")
    page.wait_for_function("T.status().text==='同期済み'",timeout=10000)
    # Only authoritative snapshots trigger deletion; local history is preserved.
    ev("T.cloudDelete('first')");ev("T.resetReceive()");ev("T.notify(['_cats','second'],[],{fromCache:true})")
    assert 'first body' in row('first')['html']
    ev("T.notify(['_cats','second'],[],{hasPendingWrites:true})")
    assert 'first body' in row('first')['html']
    ev("T.notify(['_cats','second'],[],{})")
    assert not any(x['id']=='first' for x in ev('T.rows()'))
    assert any(x['doc']=='first' and 'first body' in x['body']['html'] for x in ev('T.trash()'))
    # A stale absent ID is read from server again, not blindly removed.
    ev("T.cloudSeed('first','recreated')");ev("T.notify(['_cats','first','second'],['first'],{})")
    ev("T.resetReceive()");ev("T.notify(['_cats','second'],[],{})")
    assert 'recreated' in row('first')['html']
    ev("T.editId('first','unsent edit')");ev("T.cloudDelete('first')");ev("T.resetReceive()");ev("T.notify(['_cats','second'],[],{})")
    assert any('unsent edit' in x['html'] and '競合版' in x['title'] for x in ev('T.rows()'))
    assert not any(x['id']=='first' for x in ev('T.rows()'))
    # Cache-only changes force authoritative replay, even with empty docChanges.
    ev("T.cloudSeed('third','offline update')");ev("T.notify(['_cats','second','third'],['third'],{fromCache:true})")
    assert not any(x['id']=='third' for x in ev('T.rows()'))
    ev("T.notify(['_cats','second','third'],[],{})")
    assert 'offline update' in row('third')['html']
    assert not errors,errors
    print('PASS: receive queue, independent retries for categories and documents, missing category preservation, authoritative deletion, conflicts, cache/pending isolation and menu order')
    c.close()
    c=browser.new_context(service_workers='block',accept_downloads=True)
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',r.request.url) else r.abort())
    page=c.new_page();errors=[];dialogs=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
    page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
    load();ev('T.start(null)');ev('T.seed()')
    assert not page.locator('#rescueNotice').is_visible()
    assert ev('T.failRescue()')=={'pending':True,'error':'local'}
    assert page.locator('#rescueNotice').is_visible()
    old=ev('T.rows()');durable=ev('T.rawDocs()');calls=ev('T.calls()');cats=ev('T.catState()')
    ev("T.owner('wrong')");ev('T.rescue()')
    assert not dialogs and not page.locator('#rescueNotice').is_visible()
    ev("T.owner('same')")
    with page.expect_download(timeout=15000) as dl:page.locator('#rescueNow').click()
    assert dl.value.suggested_filename.startswith('Writer-編集中データ退避-') and dl.value.suggested_filename.endswith('.json')
    raw=Path(dl.value.path()).read_text();data=json.loads(raw)
    assert data['app']=='Writer' and data['emergency'] is True
    rescued=next(x for x in data['docs'] if x['id']=='item')
    assert rescued['title']=='最新版の題名' and '最新版の本文' in rescued['html'] and 'image-fixture' in rescued['html'],rescued
    assert rescued['memos']==[{'id':'m1','t':'未保存メモ'}] and rescued['comments']['c1']['t']=='未保存コメント'
    assert data['cats'][0]['notation'][0]['ok']=='OK' and '画像ファイル（参照情報のみ保持）' in dialogs[-1]
    assert ev('T.rows()')==old and ev('T.rawDocs()')==durable and ev('T.calls()')==calls and ev('T.catState()')==cats
    assert ev('T.status().text')=='端末に保存できません' and not errors,errors
    c.close()
    c=browser.new_context(service_workers='block',accept_downloads=True)
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',r.request.url) else r.abort())
    page=c.new_page();errors=[];dialogs=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:(dialogs.append(d.message),d.accept()))
    page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
    load();ev('T.start(null)');ev('T.seed()')
    ev('raw=>T.importRescue(raw)',raw)
    page.wait_for_function("T.rows().some(d=>d.title.includes('最新版の題名'))")
    assert 'alpha' in row()['html']
    restored=next(x for x in ev('T.rows()') if x['id']!='item' and '最新版の題名' in x['title'])
    assert '最新版の本文' in restored['html'] and '写真' in restored['html'] and 'data-img="image-fixture"' not in restored['html']
    assert restored['memos']==rescued['memos'] and restored['comments']==rescued['comments'] and ev('T.imageCount()')==0
    assert any(c['id']==restored['cat'] and c['notation'][0]['ok']=='OK' for c in ev('T.catState().list'))
    assert not errors,errors
    print('PASS: emergency JSON from latest DOM after CAS failure, categories, notes/comments, safe missing image remap, additive recovery and owner lock')
    c.close()
    # Legacy migration from the old mirror preserves existing cloud-linked records.
    c=browser.new_context(service_workers='block',accept_downloads=True)
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',r.request.url) else r.abort())
    page=c.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
    load();ev('T.start(null)');ev('T.seed()');ev('T.push()')
    saved=ev('T.cloud()');ev('T.dropMarker()');assert ev('T.mirror()')=='fixture-user'
    load();assert ev('T.marker()')['uid']=='fixture-user' and ev('T.ownerState().locked')
    ev('x=>T.start(x)',saved);assert not ev('T.ownerState().locked')
    # A conflicting mirror cannot replace the durable owner or unlock records.
    ev("T.setMirror('other')");load()
    state=ev('T.ownerState()');assert state['kind']=='error' and state['reason']=='conflict' and state['locked'],state
    assert ev('T.marker()')['uid']=='fixture-user'
    assert not page.locator('#syncOwnerLogin').is_visible()
    assert ev("T.tryClaim('other')") is False
    assert '所有者情報が一致しません' in page.locator('#syncOwnerMessage').inner_text()
    marker=ev('T.marker()')
    assert ev('x=>T.repairMirror(x)',['other','fixture',True,True]) is False
    assert ev('x=>T.repairMirror(x)',['fixture-user','wrong-project',True,True]) is False
    assert ev('x=>T.repairMirror(x)',['fixture-user','fixture',True,False]) is False
    assert ev('x=>T.repairMirror(x)',['fixture-user','fixture',False,True]) is None
    assert ev('T.marker()')==marker and ev('T.mirror()')=='other'
    assert ev('x=>T.repairMirror(x)',['fixture-user','fixture',True,True]) is True
    assert ev('T.marker()')==marker and ev('T.mirror()')=='fixture-user'
    assert ev('T.ownerState().locked')
    load();assert ev('T.marker()')==marker and ev('T.ownerState().locked')
    ev('x=>T.start(x)',saved);assert not ev('T.ownerState().locked')
    # If both old and new ownership records are lost but cloud-linked docs remain, do not guess.
    ev('T.dropMarker()');ev('T.dropMirror()');load()
    state=ev('T.ownerState()');assert state['kind']=='error' and state['reason']=='missing' and state['locked'],state
    assert ev("T.tryClaim('other')") is False and ev('T.marker()') is None
    assert '所有者情報が見つかりません' in page.locator('#syncOwnerMessage').inner_text()
    assert ev('x=>T.repairMirror(x)',['fixture-user','fixture',True,True]) is False
    assert ev('T.marker()') is None and ev('T.mirror()') is None
    assert any(r['id']=='item' for r in ev('T.rows()'))
    assert not errors,errors
    c.close()
    c=browser.new_context(service_workers='block',accept_downloads=True)
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',r.request.url) else r.abort())
    page=c.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
    load();result=ev('T.raceClaim()');assert result.count(True)==1 and result.count(False)==1,result
    assert ev('T.marker()')['uid'] in ('account-A','account-B')
    assert not errors,errors
    print('PASS: durable owner marker, loss of mirror, legacy migration, mismatch and missing-owner lock, atomic first association')
    c.close()
    # Separate fixture for actual rendered rows, no personal data and no production service.
    c=browser.new_context(service_workers='block',accept_downloads=True)
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',r.request.url) else r.abort())
    page=c.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
    load();ev('T.start(null)');ev('T.seed()')
    for scope,sel in [('memo', '#bsMemos .bit[data-s="m"]')]:
        ev('s=>T.reorderFixture(s)',scope)
        page.locator(sel).first.wait_for(state='visible')
        result=ev('''async sel=>{
          const rs=[...document.querySelectorAll(sel)],a=rs[0],c=rs[2];
          const pos=e=>{const r=e.getBoundingClientRect();return {identifier:1,clientX:r.left+10,clientY:r.top+r.height/2}};
          const start=pos(a),end=pos(c),finish={...end,clientY:end.clientY+8};
          const fire=(type,t)=>{const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperties(e,{touches:{value:type==='touchend'||type==='touchcancel'?[]:[t]},changedTouches:{value:[t]}});a.dispatchEvent(e);return e.defaultPrevented};
          fire('touchstart',start);fire('touchmove',finish);fire('touchend',finish);
          const fast=[...document.querySelectorAll(sel)].map(e=>e.textContent);
          fire('touchstart',start);await new Promise(r=>setTimeout(r,450));
          fire('touchmove',finish);fire('touchcancel',finish);
          const cancelled=[...document.querySelectorAll(sel)].map(e=>e.textContent);
          fire('touchstart',start);await new Promise(r=>setTimeout(r,450));
          const active=a.classList.contains('list-dragging'),prevented=fire('touchmove',finish);
          fire('touchend',finish);
          return {active,prevented,fast,cancelled};
        }''',sel)
        assert result['active'] and result['prevented'] and result['fast']==result['cancelled'],(scope,result)
        assert ev('s=>T.reorderValues(s)',scope)==['second\nlong','third','first'],(scope,result)
        # New tap still opens the editor after a completed drag.
        page.locator(sel).first.click()
        assert page.locator('#bsMemos .bedit textarea').is_visible()
        page.keyboard.press('Escape')
        native=ev('''sel=>{
          const rs=[...document.querySelectorAll(sel)],a=rs[2],b=rs[0],data={text:'',dropEffect:'',setData(k,v){if(k==='text/plain')this.text=v}};
          const fire=(el,type)=>{const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperty(e,'dataTransfer',{value:data});el.dispatchEvent(e);return e.defaultPrevented};
          fire(a,'dragstart');const over=fire(b,'dragover'),drop=fire(b,'drop');return {text:data.text,over,drop};
        }''',sel)
        assert native=={'text':'first','over':True,'drop':True},native
        assert ev('s=>T.reorderValues(s)',scope)==['first','second\nlong','third']
    assert not errors,errors
    print('PASS: rendered memo/person rows: quick scroll, hold cancellation, held-drag reorder and next tap')
    c.close();browser.close()

