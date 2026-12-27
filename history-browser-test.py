"""History/trash regression, with entirely synthetic data and Firebase blocked."""
import os,sys,re,io,json,zipfile,http.server,socketserver,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
APP=sys.argv[1].lower()
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=socketserver.TCPServer(('127.0.0.1',0),lambda *a,**k:Quiet(*a,directory=str(ROOT),**k))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}'
src=(ROOT/'index.html').read_text()
i=src.index('var BAK=BackupV1' if APP=='kousei' else 'const BAK=BackupV1')
start=src.rfind('<script',0,i); end=src.index('</script>',i)
pos=src.rfind('\n}',start,end) if APP=='writer' else src.rfind('})();',start,end)
assert start<pos<end
common="""
window.T={
 openTrash:()=>V.showTrash(),
 trash:()=>V.trash(),rows:id=>V.rows(id),restore:k=>V.restore(k),purge:k=>V.purge(k),show:id=>V.showHistory(id),
 pin:async id=>V.lock(async()=>{await vaultFlush();await V.save(T.row(id,'fixed'),{required:true,name:'固定テスト'})}),
 fail:async id=>{const old=V.stageDelete;V.stageDelete=async()=>{throw Error('injected failure')};try{await T.remove(id)}catch(e){}finally{V.stageDelete=old}},
 version:async id=>{const r=(await V.rows(id)).find(x=>x.fixed);await V.lock(()=>vaultVersion(r))},
 makeFile:x=>new File([Uint8Array.from(x)],'fixture.zip',{type:'application/zip'}),
 pick:(id,f)=>{const e=document.getElementById(id),dt=new DataTransfer();dt.items.add(f);e.files=dt.files;e.dispatchEvent(new Event('change'))},
 conditional:async conflict=>{
  const old=window.fetch,calls=[],stamp='2026-12-26T00:00:00.123456Z',name='projects/fixture/databases/(default)/documents/users/test/docs/doc';
  const expected=await HistoryV2.expectedPairs([['0','body']]);
  window.fetch=async(url,opt)=>{
   calls.push({url,method:opt.method||'GET',body:opt.body});
   if(opt.method==='POST')return new Response(JSON.stringify(conflict==='time'?{error:{status:'FAILED_PRECONDITION'}}:{}),{status:conflict==='time'?400:200});
   const v=url.includes('/parts?')?{documents:[{name:name+'/parts/0',fields:{text:{stringValue:conflict==='child'?'other':'body'}},updateTime:stamp}]}:{name,fields:{updatedAt:{integerValue:conflict==='rev'?'11':'10'}},updateTime:stamp};
   return new Response(JSON.stringify(v),{status:200})
  };
  try{return {result:await HistoryV2.conditionalDelete({project:'fixture',user:{uid:'test',getIdToken:async()=>'mock'},collection:'docs',id:'doc',revision:10,revField:'updatedAt',sub:'parts',expected,marker:{deleted:true,updatedAt:12,title:'test',parts:0},stillValid:()=>true,selectChild:x=>x.text}),calls}}finally{window.fetch=old}
 }
};
"""
if APP in ('hongaki','bunpitu'):
    hook="""
Object.assign(T,{
 ready:()=>idb&&curId&&recs.size,
 seed:async(id,title='fixture')=>vaultRestore({id,title,d:'initial',y:'',p:'',n:{synopsis:'memo'},m:{},cv:false},id),
 edit:async(id)=>{await vaultFlush();const r={...recs.get(id),d:'LATEST',updatedAt:Date.now(),dirty:true};await idbPut(r);recs.set(id,r);loadRec(r);render()},
 row:(id,why)=>histRow(recs.get(id),why),get:id=>recs.get(id)&&backupDoc(recs.get(id)),active:id=>!!recs.get(id)&&!recs.get(id).deleted,
 remove:async id=>{if(curId!==id)await openDoc(id);return deleteCurrent()},
 export:()=>$('pBackup').click(),import:raw=>T.pick('jsonIn',T.makeFile(raw)),
 remote:async id=>V.lock(()=>applyRemoteInner(id,{parent:{deleted:true,updatedAt:Date.now()+1000},children:{},fp:'fixture-deletion'},null)),
 content:x=>x.d
});
"""
elif APP=='writer':
    hook="""
Object.assign(T,{
 ready:()=>idb&&S&&openedId,
 seed:async(id,title='fixture')=>vaultRestore({id,title,cat:S.cats[0].id,mode:'n',html:'<p><span class="cm" data-c="comment1">initial</span></p>',comments:{comment1:{t:'note'}},memos:[{id:'memo1',t:'memo'}]},id),
 edit:async(id)=>{await vaultFlush();const r={...S.docs.find(d=>d.id===id),html:'<p><span class="cm" data-c="comment1">LATEST</span></p>',updatedAt:now(),dirty:true};await putDoc(r);setRec(r);openedId=null;showDoc(r.id)},
 row:(id,why)=>histRow(S.docs.find(d=>d.id===id),why),get:id=>S.docs.some(d=>d.id===id)?vaultBody(S.docs.find(d=>d.id===id)):null,active:id=>S.docs.some(d=>d.id===id&&!d.deleted),
 remove:delDoc,export:saveBackup,import:raw=>restoreBackup(T.makeFile(raw)),
 remote:async id=>V.lock(()=>applyRemoteInner(id,{parent:{deleted:true,updatedAt:Date.now()+1000},children:{},fp:'fixture-deletion'},null)),
 proofingScope:()=>{
   const h=document.querySelector('.history-v2-dialog h2'),b=ed.querySelector('p');
   const scoped=[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules]}catch(e){return []}}).filter(r=>r.selectorText&&/::highlight\\(lint(?:sel)?\\)/.test(r.selectorText)).every(r=>r.selectorText.split(',').every(x=>x.trim().startsWith('#ed')));
   if(!HL)return {supported:false,scoped,heading:!h.spellcheck&&!h.isContentEditable};
   const prev=lintHits,sel=lintSel;
   try{lintHits=[[h,0,h.textContent.length,'stale UI'],[b,0,1,'editor']];lintSel=-1;paintLint();const hits=[...(CSS.highlights.get('lint')||[])];return {supported:true,scoped,heading:!h.spellcheck&&!h.isContentEditable,editorOnly:hits.length===1&&hits.every(r=>ed.contains(r.startContainer)&&ed.contains(r.endContainer))}}finally{lintHits=prev;lintSel=sel;paintLint()}
 },
 content:x=>x.html
});
"""
else:
    hook="""
Object.assign(T,{
 ready:()=>IDB.db&&Store.authKnown&&S.templates,
 seed:async(id,title='fixture')=>{const w={id,title,kind:'serial',schema:defaultTemplate(),basic:{x:'initial'},people:[],length:20,plot:{},scenes:[],epOrder:['ep-1']};return vaultRestore({w,e:{'ep-1':{id:'ep-1',title:'one',plot:{x:'episode data'},scenes:[]}}},id)},
 edit:async id=>{await vaultFlush();S.works[id].basic.x='LATEST';await vaultFlush()},
 row:(id,why)=>histRow(snapOf(id),why),get:id=>snapOf(id),active:id=>!!S.works[id],
 remove:id=>deleteWorkEverywhere(id),export:exportBackup,import:raw=>importBackup(T.makeFile(raw)),
 remote:async id=>handleRemote('removed',{id}),
 content:x=>x.w.basic.x
});
"""
instrumented=src[:pos]+common+hook+src[pos:]
with sync_playwright() as p:
    browser=getattr(p,os.environ.get('TEST_BROWSER','chromium')).launch(headless=True)
    def fresh():
        c=browser.new_context(service_workers='block',accept_downloads=True)
        c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and not re.search(r'firebase(?:-config)?\.js',r.request.url) else r.abort())
        page=c.new_page();errors=[];dialogs=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('dialog',lambda d:(dialogs.append(d.message),d.accept('固定テスト') if d.type=='prompt' else d.accept()))
        page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
        page.goto(base+'/index.html',wait_until='domcontentloaded');page.wait_for_function('window.T && T.ready()',timeout=20000);page.wait_for_timeout(500)
        assert not errors,errors
        return c,page,errors,dialogs
    def js(page,expr,arg=None):return page.evaluate(expr,arg)
    def export(page):
        with page.expect_download(timeout=20000) as d:page.evaluate('T.export()')
        raw=Path(d.value.path()).read_bytes()
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            assert z.testzip() is None
            data=json.loads(z.read('data.json'))
            assert data['historySchema']==2
        return raw,data
    c,a,err,dialogs=fresh()
    id='w-fixture' if APP=='kousei' else 'fixture'
    js(a,'id=>T.seed(id)',id);js(a,'id=>T.pin(id)',id);js(a,'id=>T.edit(id)',id)
    js(a,'id=>T.fail(id)',id)
    assert js(a,'id=>T.active(id)',id) and not js(a,'T.trash()')
    js(a,'id=>T.remove(id)',id)
    assert not js(a,'id=>T.active(id)',id)
    ts=js(a,'T.trash()'); assert len(ts)==1 and 'LATEST' in json.dumps(ts),ts
    # Actual trash rendering is independent of historic storage format.
    js(a,'T.openTrash()')
    trash_ui=a.locator('.history-v2-dialog')
    trash_ui.wait_for(state='visible')
    assert trash_ui.get_by_role('heading',name='ゴミ箱',exact=True).is_visible()
    x=trash_ui.get_by_role('button',name='閉じる',exact=True)
    assert x.locator('svg').count()==1 and x.evaluate("e=>getComputedStyle(e).borderTopWidth")=='0px'
    assert trash_ui.evaluate("e=>e.spellcheck") is False
    assert '旧方式' not in trash_ui.inner_text()
    assert trash_ui.locator('section h3').count()==1
    acts=trash_ui.locator('.history-v2-actions')
    restore=acts.get_by_role('button',name='復元',exact=True); delete=acts.get_by_role('button',name='完全削除',exact=True)
    assert restore.is_visible() and delete.is_visible()
    assert abs(restore.bounding_box()['y']-delete.bounding_box()['y'])<=1
    assert delete.evaluate("e=>getComputedStyle(e).color")!=restore.evaluate("e=>getComputedStyle(e).color")
    x.click();trash_ui.wait_for(state='hidden')

    key=ts[0]['key'];assert any(r.get('fixed') for r in js(a,'id=>T.rows(id)',id))
    a.reload(wait_until='domcontentloaded');a.wait_for_function('T.ready()',timeout=20000);a.wait_for_timeout(500)
    assert js(a,'T.trash()')[0]['key']==key
    restored=js(a,'k=>T.restore(k)',key)
    assert restored==id and js(a,'id=>T.active(id)',id)
    obj=js(a,'id=>T.get(id)',id); assert 'LATEST' in json.dumps(obj)
    if APP=='writer':assert obj['comments']['comment1']['t']=='note' and obj['memos'][0]['t']=='memo' and 'data-c="comment1"' in obj['html']
    if APP=='kousei':assert 'ep-1' in obj['e'],obj
    assert not js(a,'T.trash()')
    js(a,'id=>T.version(id)',id)
    assert 'initial' in json.dumps(js(a,'id=>T.get(id)',id))
    assert any('LATEST' in json.dumps(r) for r in js(a,'id=>T.rows(id)',id))
    js(a,'id=>T.edit(id)',id);js(a,'id=>T.remove(id)',id)
    raw,data=export(a);assert len(data['trash'])==1
    c2,b,err2,dialogs2=fresh()
    js(b,'raw=>T.import(raw)',list(raw));b.wait_for_timeout(1100)
    assert len(js(b,'T.trash()'))==1,(dialogs2,js(b,'T.trash()'))
    js(b,'raw=>T.import(raw)',list(raw));b.wait_for_timeout(1100)
    assert len(js(b,'T.trash()'))==1
    k=js(b,'T.trash()')[0]['key'];newid=js(b,'k=>T.restore(k)',k)
    assert newid!=id and js(b,'id=>T.active(id)',newid)
    assert 'LATEST' in json.dumps(js(b,'id=>T.get(id)',newid))
    # Separate local remote deletion keeps the newest complete data in trash and dirty conflict copy.
    js(b,'id=>T.remote(id)',newid)
    assert not js(b,'id=>T.active(id)',newid) and len(js(b,'T.trash()'))==1
    js(b,'key=>T.purge(key)',js(b,'T.trash()')[0]['key'])
    assert not js(b,'T.trash()')
    for typ in ('rev','child','time','ok'):
        r=js(b,'conflict=>T.conditional(conflict)',typ)
        assert r['result']==('deleted' if typ=='ok' else 'conflict'),r
        assert any(c['method']=='POST' for c in r['calls'])==(typ in ('time','ok')),r
        if typ=='ok':
            writes=json.loads(r['calls'][-1]['body'])['writes'];assert len(writes)==2 and all(w.get('currentDocument',{}).get('updateTime') for w in writes)
    assert not err+err2,err+err2
    c.close();c2.close()
    # A real multi-item trash list at desktop and phone widths, with row-local actions.
    c,page,errors,dialogs=fresh()
    names=['一番目の原稿','二番目の原稿','三番目の原稿：'+('長い題名の確認' * 12)]
    ids=['trash-a','trash-b','trash-c']
    for ident,name in zip(ids,names):
        js(page,'x=>T.seed(x[0],x[1])',[ident,name])
        js(page,'id=>T.remove(id)',ident)
    trashdata=lambda:js(page,'T.trash()')
    js(page,"T.seed('proofing-active','校正テスト')")
    assert {r['doc'] for r in trashdata()}==set(ids)
    # Verify the fixture names belong to the intended IDs, not merely the number of rows.
    assert {r['doc']:(r['body']['w']['title'] if APP=='kousei' else r['body']['title']) for r in trashdata()}==dict(zip(ids,names))
    for width,height in [(1280,900),(390,844)]:
        page.set_viewport_size({'width':width,'height':height})
        js(page,'T.openTrash()')
        dialog=page.locator('.history-v2-dialog')
        dialog.wait_for(state='visible')
        rows=dialog.locator('.trash-row')
        assert rows.count()==3
        assert dialog.get_by_role('heading',name='ゴミ箱',exact=True).evaluate("e=>e.spellcheck===false&&!e.isContentEditable")
        geometries=[]
        for row in rows.all():
            info=row.locator('.trash-info');actions=row.locator('.history-v2-actions');h3=info.locator('h3')
            assert h3.evaluate("e=>[getComputedStyle(e).borderBottomWidth,e.spellcheck]")==['0px',False]
            assert row.evaluate("r=>r.scrollWidth<=r.clientWidth+1")
            assert actions.get_by_role('button',name='復元',exact=True).get_attribute('aria-describedby')==h3.get_attribute('id')
            assert actions.get_by_role('button',name='完全削除',exact=True).get_attribute('aria-describedby')==h3.get_attribute('id')
            rb,ib,ab=row.bounding_box(),info.bounding_box(),actions.bounding_box()
            assert ab['x']>=rb['x']-1 and ab['x']+ab['width']<=rb['x']+rb['width']+1
            if width>560:
                assert ab['x']>=ib['x']+ib['width']-1 and abs((ab['y']+ab['height']/2)-(ib['y']+ib['height']/2))<=2
            else:
                assert ab['y']>=ib['y']+ib['height']-1 and ab['y']+ab['height']<=rb['y']+rb['height']+1
            geometries.append(rb)
        assert all(y['y']>=x['y']+x['height']-1 for x,y in zip(geometries,geometries[1:]))
        result=js(page,'T.proofingScope()')
        assert result['scoped'] and result['heading'] and (not result['supported'] or result['editorOnly']),result
        dialog.get_by_role('button',name='閉じる',exact=True).click()
        dialog.wait_for(state='hidden')
    page.set_viewport_size({'width':1280,'height':900})
    js(page,'T.openTrash()');dialog.wait_for(state='visible')
    def item(name):return dialog.locator('.trash-row').filter(has=page.get_by_role('heading',name=name,exact=True))
    item(names[1]).get_by_role('button',name='復元',exact=True).click()
    # Restore is asynchronous: wait until the dialog is actually closed.
    dialog.wait_for(state='hidden')
    remaining={r['doc'] for r in trashdata()}
    assert remaining=={ids[0],ids[2]},remaining
    assert js(page,'id=>T.active(id)',ids[1])
    js(page,'T.openTrash()')
    dialog.wait_for(state='visible')
    item(names[2]).get_by_role('button',name='完全削除',exact=True).click()
    # Purge redraws the dialog after the storage transaction completes.
    page.wait_for_function("document.querySelectorAll('.history-v2-dialog .trash-row').length===1")
    remaining={r['doc'] for r in trashdata()}
    assert remaining=={ids[0]},remaining
    assert any('「'+names[2]+'」を完全削除しますか？' in d for d in dialogs),dialogs
    assert not errors,errors
    print('PASS: multi-row trash geometry, mobile stacking, named confirmation and exact restore/purge target',flush=True)
    c.close();browser.close()

    print(APP,'history & trash OK')
