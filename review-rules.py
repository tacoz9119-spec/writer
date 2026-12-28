"""Targeted three-app form smoke test, using the existing isolated fixtures and installed Chrome."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

def fixture(app):
    f=Path(app)/'sync-browser-test.py'
    # Reuse the existing server, route fixture and instrumentation; not its full regression suite.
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

def metrics(form):
    return form.evaluate("""f=>{const t=f.querySelector('textarea'),h=f.querySelector('.hint'),s=getComputedStyle(f),ts=getComputedStyle(t),hs=getComputedStyle(h),r=e=>Math.round(e.getBoundingClientRect().height);return [Math.round(f.getBoundingClientRect().width),r(f),r(t),r(h),s.padding,s.gap,s.backgroundColor,s.borderRadius,ts.fontSize,ts.lineHeight,ts.borderBottomWidth,hs.fontSize,hs.lineHeight,hs.color]}""")

with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    sizes={}
    for app in ('bunpitu','writer'):
        env=fixture(app);base=env['base'];instrumented=env['instrumented'];server=env['server']
        if app=='writer':
            instrumented=instrumented.replace('window.T={','window.T={\n emptyRules:()=>{cat().rules=[];cat().notation=[];renderBoard();renderLint()},',1)
        context=browser.new_context(viewport={'width':1280,'height':850},service_workers='block')
        context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and 'firebase' not in r.request.url else r.abort())
        page=context.new_page();errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
        page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
        page.goto(base+'/index.html',wait_until='domcontentloaded')
        page.wait_for_function('window.T && T.ready()',timeout=20000)
        page.evaluate('T.start(null)')
        if app=='bunpitu':
            page.evaluate('T.lintFixture()')
            tab(page,'notes')
            page.locator('#memoAdd').click()
            memo=page.locator('#memoList .panel-entry')
            reference=metrics(memo)
            memo.locator('textarea').press('Escape')
            tab(page,'people')
            expect(page.locator('#psetN')).to_be_hidden()
            page.locator('#psetAdd').click()
            form=page.locator('#psetList .panel-entry')
            expect(form.locator('textarea')).to_have_attribute('placeholder','人物の設定')
            expect(form.locator('.hint')).to_have_text('Enterで追加・Shift＋Enterで改行・Escでやめる')
            sizes['pset']=metrics(form)
            assert sizes['pset']==reference,(sizes['pset'],reference)
            form.locator('textarea').fill('人物設定確認用')
            form.locator('textarea').press('Enter')
            expect(page.locator('#psetN')).to_have_text('1件')
            page.locator('#psetList .pcard').click()
            expect(form.locator('.hint')).to_have_text('Enterで決定・Shift＋Enterで改行・Escでやめる')
            expect(form.locator('[data-op=up]')).to_be_disabled()
            expect(form.locator('[data-op=down]')).to_be_disabled()
            form.locator('textarea').fill('人物設定を編集')
            form.locator('textarea').press('Shift+Enter');form.locator('textarea').press('a');form.locator('textarea').press('Enter')
            expect(page.locator('#psetList .pcard')).to_contain_text('人物設定を編集')
        else:
            page.evaluate('T.seed()');page.evaluate('T.emptyRules()')
            tab(page,'board')
            page.locator('#bsMemos [data-add=m]').click()
            memo=page.locator('#bsMemos .panel-entry')
            reference=metrics(memo)
            memo.locator('textarea').press('Escape')
            tab(page,'lint')
            expect(page.locator('#bsRules .hrow small')).to_be_hidden()
            expect(page.locator('#bsNot .hrow small')).to_be_hidden()
            page.locator('#bsRules [data-add=r]').click()
            form=page.locator('#bsRules .panel-entry')
            expect(form.locator('textarea')).to_have_attribute('placeholder','基本ルール')
            expect(form.locator('.hint')).to_have_text('Enterで追加・Shift＋Enterで改行・Escでやめる')
            sizes['basic']=metrics(form)
            assert sizes['basic']==reference,(sizes['basic'],reference)
            form.locator('textarea').fill('基本ルール確認用')
            form.locator('textarea').press('Enter')
            expect(page.locator('#bsRules .hrow small')).to_have_text('1件')
            page.locator('#bsRules .bit').filter(has_text='基本ルール確認用').click()
            expect(form.locator('.hint')).to_have_text('Enterで決定・Shift＋Enterで改行・Escでやめる')
            form.locator('textarea').fill('基本ルールを編集')
            form.locator('textarea').press('Shift+Enter');form.locator('textarea').press('a');form.locator('textarea').press('Enter')
            expect(page.locator('#bsRules .bit')).to_contain_text('基本ルールを編集')
            page.locator('#bsNot [data-add=n]').click()
            form=page.locator('#bsNot .panel-entry-notation')
            expect(form.locator('#nNg')).to_have_attribute('placeholder','使わない語')
            expect(form.locator('#nOk')).to_have_attribute('placeholder','使う語（任意）')
            assert form.evaluate("f=>Array.from(f.querySelectorAll('input')).every(i=>getComputedStyle(i).borderBottomWidth==='0px')")
            assert form.evaluate("f=>{const a=f.querySelector('#nNg').getBoundingClientRect(),b=f.querySelector('#nOk').getBoundingClientRect();return b.top-a.bottom>=8}")
            form.locator('#nNg').fill('alpha');form.locator('#nNg').press('Enter')
            expect(form.locator('#nOk')).to_be_focused()
            form.locator('#nOk').press('Enter')
            expect(page.locator('#bsNot .hrow small')).to_have_text('1件')
            expect(page.locator('#bsNot .bit')).to_contain_text('alphaは使わない')
            expect(page.locator('#lintCap')).to_have_text('1件')
            page.locator('#bsNot .bit').click()
            expect(form.locator('#eOk')).to_have_attribute('placeholder','使う語（任意）')
            expect(form.locator('.hint')).to_have_text('Enterで決定・Escでやめる')
            form.locator('#eOk').fill('beta');form.locator('#eOk').press('Enter')
            expect(page.locator('#bsNot .bit')).to_contain_text('alpha→beta')
            expect(page.locator('#lintCap')).to_have_text('1件')
        assert not errors,(app,errors)
        print(f'PASS {app}: shared design and input/edit actions',flush=True)
        context.close();server.shutdown();server.server_close()
    assert sizes['pset']==sizes['basic'],sizes
    print('PASS: matching multiline form metrics',sizes,flush=True)
    browser.close()
