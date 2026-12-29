"""One isolated Chrome test of actual form layout/interaction and Writer image layout."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def fixture(app):
    f=Path(app)/'sync-browser-test.py'
    prefix=f.read_text().split('with sync_playwright() as p:',1)[0]
    scope={'__file__':str(f.resolve()),'__name__':'__fixture__'}
    old=sys.argv
    try:
        sys.argv=[str(f),app]
        exec(compile(prefix,str(f),'exec'),scope)
    finally:
        sys.argv=old
    return scope

def tab(page,name):
    page.locator(f'[role=tab][data-tab={name}]').click()

def heights(form):
    return form.evaluate("""e=>{const f=e.querySelector('input,textarea'),hint=e.querySelector('.hint');return {frame:Math.round(e.getBoundingClientRect().height),field:Math.round(f.getBoundingClientRect().height),hint:Math.round(hint.getBoundingClientRect().height)}}""")

def textarea_test(form):
    ta=form.locator('textarea')
    empty=heights(form)
    assert empty=={'frame':66,'field':30,'hint':18},empty
    expect(ta).to_have_attribute('rows','1')
    expect(form.locator('.hint')).to_have_text('Enterで追加・Escでやめる')
    ta.fill('1行目')
    assert heights(form)==empty,heights(form)
    ta.press('End');ta.press('Shift+Enter');ta.press('a')
    assert heights(form)['field']>empty['field'],heights(form)
    ta.fill('折り返しを確認する長い文章です。'*12)
    assert heights(form)['field']>empty['field'],heights(form)
    ta.fill('短文')
    assert heights(form)==empty,heights(form)
    ta.press('Enter')

with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    for app in ('writer',):
        env=fixture(app);base=env['base'];instrumented=env['instrumented'];server=env['server']
        if app=='writer':
            marker='window.T={\n'
            assert instrumented.count(marker)==1
            instrumented=instrumented.replace(marker,marker+""" imagePreviewForTest:async url=>{const f=document.createElement('figure');f.className='im';f.dataset.img='smoke';f.dataset.name='fixture.png';document.querySelector('#ed').append(f);const original=loadImg;try{loadImg=async()=>null;await renderFig(f);const missing=!!f.querySelector('.immiss')&&f.textContent.includes('fixture.png');loadImg=async()=>url;await renderFig(f);return missing&&f.children.length===1&&f.firstElementChild.tagName==='IMG'&&f.firstElementChild.alt==='fixture.png'}finally{loadImg=original}},
""")

        context=browser.new_context(viewport={'width':1280,'height':850},service_workers='block')
        context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and 'firebase' not in r.request.url else r.abort())
        page=context.new_page();errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
        page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
        page.goto(base+'/index.html',wait_until='domcontentloaded')
        page.wait_for_function('window.T && T.ready()',timeout=20000)
        page.evaluate('T.start(null)')
        if app!='writer':
            page.evaluate('T.lintFixture()');tab(page,'people')
            page.locator('#castAdd').click()
            person=page.locator('#castList .panel-entry')
            baseline=heights(person)
            assert baseline=={'frame':66,'field':30,'hint':18},(app,baseline)
            person.locator('input').fill('人物確認用');person.locator('input').press('Enter')
            if app=='bunpitu':
                page.locator('#psetAdd').click()
                textarea_test(page.locator('#psetList .panel-entry'))
                expect(page.locator('#psetList')).to_contain_text('短文')
            tab(page,'notes')
            page.locator('#memoAdd').click()
            textarea_test(page.locator('#memoList .panel-entry'))
            expect(page.locator('#memoList')).to_contain_text('短文')
        else:
            page.evaluate('T.seed()')
            tab(page,'board')
            page.locator('#bsMemos [data-add=m]').click()
            textarea_test(page.locator('#bsMemos .panel-entry'))
            expect(page.locator('#bsMemos')).to_contain_text('短文')
            # Test actual preview and rename using a locally fulfilled image.
            # Use a deterministic SVG as the isolated image fixture; no external URL.
            page.route(base+'/fixture.svg',lambda r:r.fulfill(status=200,content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24" fill="gray"/></svg>'))
            result=page.evaluate('url=>T.imagePreviewForTest(url)',base+'/fixture.svg')
            assert result,'Writer image caption rendering'
            img=page.locator('#ed figure[data-img=smoke] img')
            page.wait_for_function("document.querySelector('#ed figure[data-img=smoke] img')?.naturalWidth>0")
            img.dblclick()
            expect(page.locator('#namePop input')).to_have_value('fixture.png')
            page.locator('#namePop input').press('Escape')
            img.click(button='right')
            page.get_by_role('menuitem',name='画像名を変更').click()
            expect(page.locator('#namePop input')).to_have_value('fixture.png')
            page.locator('#namePop input').press('Escape')
            page.locator('#ed figure[data-img=smoke]').evaluate('e=>e.remove()')
        assert not errors,(app,errors)
        print(f'PASS {app}: compact initial form and multiline growth/shrink, submission',flush=True)
        context.close();server.shutdown();server.server_close()
    browser.close()
