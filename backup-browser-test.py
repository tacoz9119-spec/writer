"""Isolated Playwright smoke test. Only synthetic data. No production Firebase."""
import tempfile, hashlib, http.server, io, json, os, re, socketserver, sys, threading, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
APP=sys.argv[1].lower()
assert APP in ('tebikae','kousei','hongaki','bunpitu','writer')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=socketserver.TCPServer(('127.0.0.1',0),lambda *a,**k:Quiet(*a,directory=str(ROOT),**k))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}'
# Test hooks are injected only into this server response, not into checked-in app code.
src=(ROOT/'index.html').read_text()
marker='var BAK=BackupV1' if APP in ('tebikae','kousei') else 'const BAK=BackupV1'
i=src.index(marker);start=src.rfind('<script',0,i);end=src.index('</script>',i)
if APP=='writer':
    pos=src.rfind('\n}',start,end)
else:
    pos=src.rfind('})();',start,end)
assert start<pos<end
common="""
window.__testDataFile=x=>new File([typeof x==='string'?x:JSON.stringify(x)],'test.json',{type:'application/json'});
window.__testPick=(id,f)=>{let el=document.getElementById(id),dt=new DataTransfer();dt.items.add(f);el.files=dt.files;el.dispatchEvent(new Event('change'));};
window.__fixturePNG=async(color,w=64,h=32)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,w,h);return await new Promise(r=>c.toBlob(r,'image/png'))};
"""
if APP=='tebikae':
    hook="""
window.__test={ready:()=>IDB.db&&S.mode!=='loading',snapshot:backupCurrent,cats:()=>S.cats,importFile:f=>__testPick('fileIn',f),exportFile:()=>exportBackup(document.createElement('p')),history:()=>BAK.allHistory(verOpen)};
"""
elif APP=='kousei':
    hook="""
window.__test={ready:()=>IDB.db&&S.templates&&Store.authKnown,snapshot:backupWorks,importFile:importBackup,exportFile:exportBackup,schema:defaultTemplate,image:k=>IMGDB.get(k),history:()=>BAK.allHistory(histOpen),
  exportImages:saveImageTransfer,importImages:loadImageTransfer,
  seed:async(color)=>{const w={id:'w-image-fixture',title:'synthetic',kind:'single',schema:defaultTemplate(),basic:{},people:[{id:'p-fixture',name:'synthetic',img:{id:'image-fixture',name:'synthetic'},values:{}}],length:20,plot:{},scenes:[]};S.works[w.id]=w;await IMGDB.open();if(color)await BAK.write(IMGDB.db,['imgs'],t=>{t.objectStore('imgs').add(window.__fixtureBlob,'image-fixture')});persistLocalNow();render();},
};
"""
elif APP=='writer':
    hook="""
window.__test={ready:()=>idb&&S&&openedId,snapshot:()=>S.docs.filter(d=>!d.sample),cats:()=>S.cats,importFile:restoreBackup,exportFile:saveBackup,image:k=>idbGet('imgs',k),history:()=>BAK.allHistory(histOpen),
  exportImages:saveImageTransfer,importImages:loadImageTransfer,
  seed:async(color)=>{const d={...blankDoc(S.cats[0].id,'g'),id:'doc-image-fixture',title:'synthetic',html:figHTML('image-fixture','synthetic'),dirty:false,sample:false};S.docs.push(d);try{await putDoc(d)}catch(e){throw Error('fixture document: '+e.message)}if(color){try{await BAK.write(idb,['imgs'],t=>t.objectStore('imgs').add(window.__fixtureBlob,'image-fixture'))}catch(e){throw Error('fixture image: '+e.message)}}await openDoc(d.id);},
  seedStyle:async({html,historyHtml})=>{const d={...blankDoc(S.cats[0].id,'g'),id:'doc-style-fixture',title:'Style fixture',html,dirty:false,sample:false};S.docs.push(d);await putDoc(d);await htx('readwrite',st=>st.add({doc:d.id,at:Date.now(),why:'synthetic',title:d.title,html:historyHtml,chars:1,h:'synthetic-history'}));},
  addNew:async f=>{ed.focus();const r=document.createRange();r.selectNodeContents(ed);r.collapse(false);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);saved=r.cloneRange();await addImage(f);await doSave();const fig=[...ed.querySelectorAll('figure.im')].at(-1);if(!fig)throw Error('No inserted figure');let b=await idbGet('imgs',fig.dataset.img);return {id:fig.dataset.img,size:b.size,type:b.type}}
};
"""
else:
    hook="""
window.__test={ready:()=>idb&&curId&&recs.size,snapshot:()=>[...recs.values()].filter(r=>!r.sample&&!r.deleted),importFile:f=>__testPick('jsonIn',f),exportFile:()=>$('pBackup').click(),history:()=>BAK.allHistory(histOpen)};
"""
instrumented=src[:pos]+common+hook+src[pos:]
with sync_playwright() as p:
    engine=os.environ.get('TEST_BROWSER','chromium')
    profiles=[]
    browser=None if engine=='webkit' else getattr(p,engine).launch(headless=True, **({"executable_path":os.environ["TEST_EXECUTABLE"]} if os.environ.get("TEST_EXECUTABLE") else {}))
    def fresh():
        # WebKit's ephemeral profiles can abort IDB Blob writes; exercise the
        # real persistent-storage path in a different temporary profile each time.
        if engine=='webkit':
            profile=tempfile.TemporaryDirectory(prefix='isolated-webkit-');profiles.append(profile)
            c=p.webkit.launch_persistent_context(profile.name,headless=True,service_workers='block',accept_downloads=True)
        else:
            c=browser.new_context(service_workers='block',accept_downloads=True)
        # All cross-origin requests AND actual Firebase scripts are blocked.
        c.route('**/*',lambda route:route.continue_() if (route.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',route.request.url)) or route.request.url.startswith('blob:'+base+'/') or route.request.url.startswith('data:') else route.abort())
        page=c.new_page();errors=[];dialogs=[];control={'cancel':False}
        page.on('pageerror',lambda e:errors.append(str(e)))
        def dialog(d):
            dialogs.append(d.message)
            if control['cancel']:control['cancel']=False;d.dismiss()
            else:d.accept()
        page.on('dialog',dialog)
        page.route(base+'/index.html',lambda route:route.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
        page.goto(base+'/index.html',wait_until='domcontentloaded')
        page.wait_for_function('window.__test && __test.ready()',timeout=20000)
        page.wait_for_timeout(800)
        assert not errors,(APP,'startup',errors)
        return c,page,errors,dialogs,control
    def snap(page):return page.evaluate('__test.snapshot()')
    def imp(page,data):
        page.evaluate('async x=>await __test.importFile(__testDataFile(x))',data)
        page.wait_for_timeout(900)
    def binimp(page,raw,images=False):
        page.evaluate('async x=>{const f=new File([Uint8Array.from(x.bytes)],"test.zip",{type:"application/zip"});await __test[x.images?"importImages":"importFile"](f)}',{'bytes':list(raw),'images':images})
        page.wait_for_timeout(900)
    def download(page,fn):
        with page.expect_download(timeout=20000) as dl:page.evaluate(f'__test.{fn}()')
        raw=Path(dl.value.path()).read_bytes()
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            assert z.testzip() is None
            m=json.loads(z.read('manifest.json'))
            for k,v in m['files'].items():
                assert hashlib.sha256(z.read(k)).hexdigest()==v['sha256']
        return raw,m
    if not os.environ.get('WRITER_STYLE_ONLY'):
        c,page,errors,dialogs,control=fresh()
        n=len(snap(page))
        if APP=='tebikae':
            data={'app':'Tebikae','version':'1.59','categories':[{'id':'cat-a','name':'TEST'}],'memos':[{'id':'memo-a','title':'TEST','body':'test','cat':'cat-a','order':0,'items':[{'id':'it1','p':'','t':'item','c':False}]}]}
            changed=json.loads(json.dumps(data));changed['memos'][0]['items'][0]['c']=True
        elif APP=='kousei':
            schema=page.evaluate('__test.schema()')
            w={'id':'w-test','title':'TEST','kind':'single','schema':schema,'basic':{},'people':[],'length':20,'plot':{},'scenes':[],'createdAt':1,'updatedAt':1,**{f'mig{x}':True for x in [2,3,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,28,29,30,31,32]}}
            data={'app':'kyakuhon-kousou','version':'1.91','works':[w]}
            changed=json.loads(json.dumps(data));changed['works'][0]['basic']={'x':'diff'}
        elif APP=='writer':
            data={'app':'Writer','version':'1.35','cats':[{'id':'cat-a','name':'TEST','mode':'g','rules':[],'notation':[]}],'docs':[{'id':'doc-test','cat':'cat-a','mode':'g','title':'TEST','html':'<p>test</p>','memos':[],'comments':{}}]}
            changed=json.loads(json.dumps(data));changed['docs'][0]['memos']=[{'id':'memo-a','t':'different'}]
        else:
            data={'app':APP,'version':1,'docs':[{'id':'m-test','title':'TEST','d':'test','y':'','p':'','n':{}}]}
            if APP=='hongaki':data['docs'][0].update({'m':{},'cv':False})
            changed=json.loads(json.dumps(data));changed['docs'][0]['n']={'memos':['different']}
        # Cancel before writes, then new/dedup/metadata-only duplicate.
        control['cancel']=True;imp(page,data);assert len(snap(page))==n,(APP,'cancel',dialogs)
        imp(page,data);first=snap(page);assert len(first)==n+1,(APP,'new',dialogs,errors,first)
        imp(page,data);assert len(snap(page))==n+1,(APP,'repeat',dialogs,errors)
        imp(page,changed);second=snap(page);assert len(second)==n+2,(APP,'different',dialogs,errors)
        assert all(x['id'] in {y['id'] for y in second} for x in first)
        assert not errors,(APP,'app errors',errors)
        imp(page,{**data,'app':'wrong-app'});assert len(snap(page))==n+2
        raw,manifest=download(page,'exportFile');assert manifest['counts']['documents']==n+2
        page.reload(wait_until='domcontentloaded');page.wait_for_function('window.__test && __test.ready()',timeout=20000);page.wait_for_timeout(600)
        assert len(snap(page))==n+2,(APP,'reload',snap(page))
        other,p2,e2,d2,_=fresh();n2=len(snap(p2));binimp(p2,raw);assert len(snap(p2))==n2+2,(APP,'ZIP round trip',d2,e2,snap(p2))
        assert not e2,e2;other.close();c.close()
        print(APP,'PASS: cancel, legacy add/dedup/related difference, wrong app, ZIP SHA/CRC, reload, fresh environment restore',flush=True)
        if APP in ('kousei','writer'):
            # Same reference simulates the already-synced work/document, without Firebase.
            c,page,errors,dialogs,control=fresh()
            page.evaluate('async()=>{window.__fixtureBlob=await __fixturePNG("red");await __test.seed(true)}')
            page.wait_for_timeout(500)
            raw,man=download(page,'exportImages');assert man['counts']['documents']==0 and man['counts']['images']==1
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                assert json.loads(z.read('data.json'))['docs']==[]
                expected=z.read('assets/image-fixture.bin')
            c.close()
            for conflict in (False,True):
                c,page,errors,dialogs,control=fresh()
                page.evaluate('async c=>{if(c)window.__fixtureBlob=await __fixturePNG("blue");await __test.seed(c)}',conflict)
                page.wait_for_timeout(500)
                old=page.evaluate('async()=>{const b=await __test.image("image-fixture");return b?[...new Uint8Array(await b.arrayBuffer())]:null}')
                doc_ids=[x['id'] for x in snap(page)]
                binimp(page,raw,images=True)
                actual=page.evaluate('async()=>[...new Uint8Array(await (await __test.image("image-fixture")).arrayBuffer())]')
                assert bytes(actual)==(bytes(old) if conflict else expected),(APP,'image byte comparison',dialogs,errors)
                assert doc_ids==[x['id'] for x in snap(page)]
                binimp(page,raw,images=True);assert doc_ids==[x['id'] for x in snap(page)]
                binimp(page,raw,images=False);assert doc_ids==[x['id'] for x in snap(page)]
                assert not errors,(APP,'image test errors',errors)
                c.close()
            print(APP,'PASS: image-only archive exact bytes, conflict preserves existing, repeated import, wrong operation rejected',flush=True)
        if APP=='writer':
            c,page,errors,dialogs,control=fresh()
            r=page.evaluate('''async()=>{
                const src=await __fixturePNG("rgba(20,30,40,0.5)",2400,1800);
                const p=await WriterImageV1.prepare(src).catch(e=>{throw Error("resize large: "+e.message)});
                const small=await __fixturePNG("red",100,50);
                const q=await WriterImageV1.prepare(small).catch(e=>{throw Error("resize small: "+e.message)});
                let b=await __test.addNew(new File([await src.arrayBuffer()],"test.png",{type:"image/png"}));
                return {dims:[p.width,p.height],format:p.blob.type,small:[q.width,q.height,q.blob.size,small.size],inserted:b}
            }''')
            assert r['dims']==[1280,960] and r['format']=='image/png' and r['small']==[100,50,r['small'][3],r['small'][3]],r
            assert r['inserted']['type']=='image/png',r
            assert not errors,errors
            c.close();print('Writer PASS: actual canvas resizing, small image preserved, new image inserted and stored',flush=True)
    if APP=='writer':
        c,page,errors,dialogs,control=fresh()
        html='<p style="margin: 0px; line-height: 1.5; text-align: center"><span style="color: rgb(10, 20, 30); font-family: Arial; font-size: 16px; font-weight: 600; letter-spacing: 1px; white-space: pre-wrap; background-color: rgb(240, 240, 240)">書式付き本文</span></p>'
        history_html='<p style="color: red; position: fixed; background-image: url(https://example.invalid/style-test.png); --bad: red; font-size: var(--bad)">以前の版</p>'
        page.evaluate('async x=>await __test.seedStyle(x)',{'html':html,'historyHtml':history_html})
        raw,man=download(page,'exportFile')
        assert man['counts']['documents']==1 and man['counts']['history']==1,man
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            archived=json.loads(z.read('data.json'))['docs'][0]
            hist=json.loads(z.read('history.json'))[0]
            assert archived['html']==html,(archived['html'],html)
            assert hist['html']==history_html,(hist['html'],history_html)
        assert snap(page)[0]['html']==html
        assert not errors,errors
        c.close()
        c,page,errors,dialogs,control=fresh()
        binimp(page,raw)
        assert len(snap(page))==1,(snap(page),dialogs,errors)
        restored=snap(page)[0]['html']
        hs=page.evaluate('async()=>await __test.history()')
        assert len(hs)==1,hs
        checks=page.evaluate('''x=>{
            const t=document.createElement('template');t.innerHTML=x.restored;
            const p=t.content.querySelector('p').style, span=t.content.querySelector('span').style;
            const h=document.createElement('template');h.innerHTML=x.history;
            const hs=h.content.querySelector('p').style;
            let rejected=false;try{BackupV1.safeHTML('<p onclick="alert(1)">bad</p>')}catch(e){rejected=true}
            const cleaned=BackupV1.safeHTML('<span style="color: blue; background-image: url(https://example.invalid/a); position: fixed; --x: red; font-weight: var(--x)">test</span>');
            const tt=document.createElement('template');tt.innerHTML=cleaned;const css=tt.content.querySelector('span').style;
            return {alignment:p.textAlign,lineHeight:p.lineHeight,fontSize:span.fontSize,fontWeight:span.fontWeight,color:span.color,background:span.backgroundColor,letterSpacing:span.letterSpacing,whiteSpace:span.whiteSpace,history:hs.cssText,rejected,malicious:css.cssText}
        }''',{'restored':restored,'history':hs[0]['html']})
        assert checks['alignment']=='center' and checks['lineHeight']=='1.5' and checks['fontSize']=='16px' and checks['fontWeight']=='600',checks
        assert checks['color']=='rgb(10, 20, 30)' and checks['background']=='rgb(240, 240, 240)' and checks['letterSpacing']=='1px' and checks['whiteSpace']=='pre-wrap',checks
        assert checks['history']=='color: red;' and checks['malicious']=='color: blue;' and checks['rejected'],checks
        assert any('未対応CSS' in d for d in dialogs),dialogs
        before=[d['id'] for d in snap(page)]
        binimp(page,raw);assert [d['id'] for d in snap(page)]==before
        assert len(page.evaluate('async()=>await __test.history()'))==1
        assert not errors,errors
        c.close()
        print('Writer PASS: styled original document and history exported losslessly, safe formatting restored, unsafe CSS removed with notice, event handler rejected, repeated import deduplicated',flush=True)
    if browser:browser.close()
    for profile in profiles:profile.cleanup()
server.shutdown()
