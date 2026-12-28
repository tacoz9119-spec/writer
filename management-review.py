"""Single isolated Chrome review: migration, UI, actual conditional sync, backup.
No external Firebase or personal data. Uses existing fixture."""
import sys,json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parent
f=root/'sync-browser-test.py'
ns={'__file__':str(f),'__name__':'__fixture__'}
sys.argv=[str(f),'writer']
exec(compile(f.read_text().split('with sync_playwright() as p:',1)[0],str(f),'exec'),ns)
base=ns['base'];src=ns['instrumented']
src=src.replace('window.T={',r'''window.T={
 legacy:async()=>{
   S.cats=[{id:'cat-default',name:'未分類',mode:'g',rules:[]},{id:'legacy-a',name:'旧A',mode:'g',rules:[{id:'a-r',t:'確認事項'}],notation:[{id:'a-n',ng:'NG',ok:'OK'}],docOrder:['old','old2']},{id:'legacy-b',name:'旧B',mode:'n',rules:[{id:'b-r',t:'別ルール'}],notation:[]}];
   touchCats();
   for(const [id,cat,mode,html,stamp] of [['old','legacy-a','g','<p>NG original</p>',100],['old2','legacy-b','n','<p>別の検索語</p>',200]]){
    const d={...blankDoc(cat,mode),id,title:id,html,created:stamp,updatedAt:stamp,dirty:true};await putLocal(d)
   }
   showDoc('old');await requireSaved();
 },
 management:()=>({list:S.cats,rows:live().map(d=>({id:d.id,title:d.title,html:d.html,mode:d.mode,updatedAt:d.updatedAt,link:rawLink(d),tags:docTags(d),rule:docRuleSet(d)?.id||'',order:ruleItems(docRuleSet(d)).map(x=>x.s+':'+x.it.id)})),cur:S.cur,lint:lintHits.map(h=>h[3]),meta:catsMeta}),
 open:id=>openDoc(id),pushManaged:async()=>{await requireSaved();await pushCats();for(const d of live())if(d.dirty)await pushOne(d)},
 receiveManaged:async(ids)=>{await syncRemote('_cats');for(const id of ids)await syncRemote(id)},
 doBackup:()=>saveBackup(),readBackup:txt=>restoreBackup(new File([txt],'fixture.json',{type:'application/json'})),
 remove:delDoc,restoreTrash:async()=>{const t=(await V.trash())[0];return V.restore(t.key)},
 dropCatalogLinks:async()=>{const s=session(),old=await AS.read(s,'_cats',null),list=catList(old).filter(c=>!isLinks(c));const t=await AS.target({cats:JSON.stringify(list),updatedAt:old.parent.updatedAt+1,device:'legacy'});await AS.commit(s,'_cats',null,old,t);await syncRemote('_cats')},
''',1)

def page_for(browser):
    c=browser.new_context(viewport={'width':1200,'height':820},service_workers='block',accept_downloads=True)
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and 'firebase' not in r.request.url else r.abort())
    page=c.new_page();errors=[];dialogs=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def accept(d):
        dialogs.append(d.message)
        d.accept()
    page.on('dialog',accept)
    page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=src))
    page.goto(base+'/index.html',wait_until='domcontentloaded')
    page.wait_for_function('window.T && T.ready()',timeout=15000)
    return c,page,errors,dialogs

def tab(p,name):p.locator(f'[role=tab][data-tab={name}]').click()
def choose(p,anchor,label):
    p.locator(anchor).click()
    p.get_by_role('menuitem',name=label,exact=True).click()
def state(p):return p.evaluate('T.management()')
def row(p,id):return next(x for x in state(p)['rows'] if x['id']==id)
def name_dialog(p,name):
    p.locator('#catalogName').fill(name)
    p.locator('#scrim [data-ok]').click()
def menu_open(p,anchor):p.locator(anchor).click()

with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome',headless=True)
    c,p,errors,dialogs=page_for(b)
    assert state(p)['rows']==[],state(p)
    assert p.locator('#bNew').count()==0
    menu_open(p,'#bDoc')
    expect(p.get_by_role('menuitem',name='新しい原稿',exact=True)).to_be_visible()
    assert not p.get_by_role('menuitem',name='原稿を複製',exact=True).count()
    p.locator('#bDoc').click()
    p.evaluate('T.start(null)');p.evaluate('T.legacy()')
    assert row(p,'old')['tags']==['legacy-a'] and row(p,'old')['rule']=='legacy-a'
    assert row(p,'old')['updatedAt']==100 and row(p,'old')['html']=='<p>NG original</p>'
    assert p.locator('#cards .card').first.get_attribute('data-id')=='old2'
    p.locator('#q').fill('別の検索語')
    expect(p.locator('#cards .card')).to_have_count(1)
    assert p.locator('#cards .card').first.get_attribute('data-id')=='old2'
    p.locator('#q').fill('')
    choose(p,'#catBtn','note');expect(p.locator('#cards .card')).to_have_count(1)
    choose(p,'#catBtn','旧A');expect(p.locator('#cards .card')).to_have_count(0)
    assert len(state(p)['rows'])==2
    choose(p,'#catBtn','すべての原稿')
    print('PASS: legacy docs, rules, preserved timestamps, all-doc search and fixed mode filters',flush=True)
    p.locator('#editTags').click()
    p.locator('#tagAddFromEdit').click();name_dialog(p,'取材')
    expect(p.locator('#scrim .tag-choice').filter(has_text='取材').locator('input')).to_be_checked()
    p.locator('#scrim [data-ok]').click()
    assert len(row(p,'old')['tags'])==2
    choose(p,'#catBtn','取材');choose(p,'#catBtn','旧A')
    expect(p.locator('#cards .card')).to_have_count(1)
    choose(p,'#catBtn','すべての原稿')
    tab(p,'lint')
    expect(p.locator('#ruleSetName')).to_have_text('旧A')
    choose(p,'#ruleSetBtn','ルールセットを管理')
    p.locator('#catAdd').click();name_dialog(p,'独立セット')
    expect(p.locator('#scrim .manage-row').filter(has_text='独立セット')).to_be_visible()
    p.locator('#scrim .x').click()
    choose(p,'#ruleSetBtn','独立セット')
    choose(p,'#bsRules [data-add=rules]','執筆ルール')
    p.locator('#bIn').fill('参照用');p.locator('#bIn').press('Enter')
    choose(p,'#bsRules [data-add=rules]','表記ルール')
    p.locator('#nNg').fill('NG');p.locator('#nNg').press('Enter')
    p.locator('#nOk').fill('OK');p.locator('#nOk').press('Enter')
    expect(p.locator('#bsRules .bit')).to_have_count(2)
    assert any('表記ルール：NG→OK'==x for x in state(p)['lint'])
    p.locator('#bsRules .bit[data-s=r]').click()
    p.locator('#bsRules .bedit [data-op=up]').click()
    assert row(p,'old')['order'][0].startswith('r:')
    assert row(p,'old2')['rule']=='legacy-b'
    choose(p,'#ruleSetBtn','適用しない')
    assert not any(x.startswith('表記ルール：') for x in state(p)['lint'])
    choose(p,'#ruleSetBtn','独立セット')
    p.evaluate('T.flush()')
    print('PASS: tag add/assign, multi-filter, independent set, mixed order, lint and no-set',flush=True)
    p.evaluate('T.pushManaged()')
    saved=p.evaluate('T.cloud()')
    p.reload(wait_until='domcontentloaded');p.wait_for_function('T.ready()')
    p.evaluate('x=>T.start(x)',saved)
    assert len(row(p,'old')['tags'])==2 and row(p,'old')['order'][0].startswith('r:')
    c2,q,err2,dialogs2=page_for(b)
    q.evaluate('x=>T.start(x)',saved);q.evaluate("T.receiveManaged(['old','old2'])")
    assert row(q,'old')['tags']==row(p,'old')['tags']
    assert row(q,'old')['rule']==row(p,'old')['rule']
    assert row(q,'old')['order']==row(p,'old')['order']
    # A legacy document-only write leaves management information intact.
    q.evaluate("T.cloudSeed('old','legacy edited body')");q.evaluate("T.sync()") if False else q.evaluate("T.receiveManaged(['old'])")
    assert row(q,'old')['html']=='<p>legacy edited body</p>' and row(q,'old')['tags']==row(p,'old')['tags']
    print('PASS: reload, two independent storage contexts, real conditional _cats send/receive, legacy body update',flush=True)
    with p.expect_download(timeout=15000) as d:p.evaluate('T.doBackup()')
    raw=Path(d.value.path()).read_text()
    c3,z,err3,dialogs3=page_for(b)
    z.evaluate('x=>T.readBackup(x)',raw)
    z.wait_for_function("T.management().rows.length===2",timeout=10000)
    r=next(x for x in state(z)['rows'] if x['title']=='old')
    assert len(r['tags'])==2 and r['rule'] and r['order'][0].startswith('r:'),state(z)
    z.evaluate('x=>T.readBackup(x)',raw)
    z.wait_for_function("!document.querySelector('#scrim:not([hidden])')")
    assert len(state(z)['rows'])==2,state(z)
    z.evaluate('id=>T.remove(id)',r['id'])
    assert len(state(z)['rows'])==1
    restored=z.evaluate('T.restoreTrash()')
    assert row(z,restored)['tags']==r['tags'] and row(z,restored)['rule']==r['rule']
    print('PASS: JSON export/import, repeat import, delete/restore association',flush=True)
    q.evaluate('T.dropCatalogLinks()')
    assert state(q)['meta']['conflict'] and row(q,'old')['tags'],state(q)
    print('PASS: legacy client deleting management row raises durable conflict instead of discarding links',flush=True)
    assert not errors+err2+err3,errors+err2+err3
    c.close();c2.close();c3.close();b.close()
