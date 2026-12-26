"""Exercise the actual application functions with IndexedDB and an isolated
Firestore REST fixture. No real Firebase, personal data or login."""
import os,sys,re,http.server,socketserver,threading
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
src,n=re.subn(r'const CFG=window.WRITER_FIREBASE\|\|null;', "const CFG={projectId:'fixture'};",src)
assert n==1
i=src.index('const BAK=BackupV1');end=src.index('</script>',i);pos=src.rfind('\n}',i,end)
assert pos>i
hook=r"""
let fixture={},tick=0,calls=[],lost=false,race=false;
const root='projects/fixture/databases/(default)/documents/users/fixture-user/'+SYNC_COLLECTION;
const cloneF=x=>JSON.parse(JSON.stringify(x)),response=(x,status=200)=>new Response(JSON.stringify(x),{status});
const wire=(name,fields)=>({name,fields,updateTime:new Date(1800000000000+(++tick)*1000).toISOString()});
function fixtureStart(rows){
 fixture=rows?cloneF(rows):{};tick=200;calls=[];lost=false;race=false;
 const user={uid:'fixture-user',getIdToken:async()=>'fixture-token'};
 auth={currentUser:user};fuid=user.uid;authKnown=true;authGeneration++;mode='online';saveErr=null;
 localStorage.setItem('backup-owner-v1-Writer',user.uid);updateOwnerLock();renderAllSide();
 schedulePush=function(){};
 window.fetch=async(url,opt)=>{
  const u=new URL(url),name=decodeURIComponent(u.pathname.slice('/v1/'.length)),method=opt.method||'GET';
  if(opt.headers.Authorization!=='Bearer fixture-token')throw Error('wrong account');
  calls.push({name,method,body:opt.body?JSON.parse(opt.body):null});
  if(method==='GET'){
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
window.T={
 ready:()=>idb&&S&&openedId&&authKnown,
 start:fixtureStart,cloud:()=>cloneF(fixture),calls:()=>cloneF(calls),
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
 catChoose:()=>resolveCats(true)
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
    ev("T.edit('beta')");ev('T.lose()')
    try:ev('T.push()')
    except Exception as e:assert 'response lost' in str(e),e
    else:raise AssertionError('lost response not simulated')
    assert row()['dirty'] and row()['syncPending'] and 'beta' in ev('T.body()')
    ev("T.edit('gamma')");saved=ev('T.cloud()');load();ev('x=>T.start(x)',saved)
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
    signed=ev("T.owner('same')");assert not signed['locked'] and not signed['notice'],signed
    assert not errors,errors
    print('PASS: actual app conditional commit, durable pending/restart, conflict copy, missing parts and auth display')
    c.close();browser.close()
