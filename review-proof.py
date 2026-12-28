"""Targeted three-app smoke test, using the existing isolated fixtures and installed Chrome."""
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

def summary_style(locator, tabs):
    result=locator.evaluate("""el=>{const s=getComputedStyle(el);return [s.fontSize,s.lineHeight,s.fontWeight,s.color]}""")
    gap=locator.bounding_box()['y']-(tabs.bounding_box()['y']+tabs.bounding_box()['height'])
    return result,round(gap,1)

with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    summaries={}
    for app in ('hongaki','bunpitu','writer'):
        env=fixture(app)
        base=env['base']; instrumented=env['instrumented']; server=env['server']
        context=browser.new_context(viewport={'width':1280,'height':850},service_workers='block')
        context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and 'firebase' not in r.request.url else r.abort())
        page=context.new_page(); errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('dialog',lambda d:d.accept())
        page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
        page.goto(base+'/index.html',wait_until='domcontentloaded')
        page.wait_for_function('window.T && T.ready()',timeout=20000)
        page.evaluate('T.start(null)')
        page.evaluate('T.seed()')
        if app!='writer':
            page.evaluate("T.edit('')")
            tab(page,'lint')
            expect(page.locator('#lEmpty')).to_be_visible()
            expect(page.locator('#lEmpty')).to_have_text('指摘事項はありません')
            expect(page.locator('#lCount')).to_be_hidden()
            expect(page.locator('#tabLint')).not_to_contain_text('原稿の順')
            summaries[app]=summary_style(page.locator('#lEmpty'),page.locator('#outline .tabs'))
            page.evaluate('T.lintFixture()')
            expect(page.locator('#lCount')).to_have_text('1件')
            expect(page.locator('#lEmpty')).to_be_hidden()
            expect(page.locator('#lList .proof-item')).to_have_count(1)
            assert page.locator('#lList .proof-item').evaluate('el=>getComputedStyle(el.querySelector(".k")).fontSize')=='14px'
            if app=='bunpitu':
                tab(page,'toc')
                expect(page.locator('#olEmpty')).to_have_text('見出しはまだありません。')
                expect(page.locator('#olMeta')).to_be_hidden()
                tab(page,'people')
                expect(page.locator('#castList')).to_be_empty()
                expect(page.locator('#psetList')).to_be_empty()
                page.locator('#castAdd').click()
                page.locator('#castList input').fill('人物テスト')
                page.locator('#castList input').press('Enter')
                expect(page.locator('#castList')).to_contain_text('人物テスト')
                page.locator('#psetAdd').click()
                page.locator('#psetList textarea').fill('人物設定テスト')
                page.locator('#psetList textarea').press('Enter')
                expect(page.locator('#psetList')).to_contain_text('人物設定テスト')
        else:
            tab(page,'board')
            expect(page.locator('#pBoard')).to_contain_text('この原稿のメモ')
            expect(page.locator('#pBoard')).not_to_contain_text('基本ルール')
            expect(page.locator('#pBoard')).not_to_contain_text('表記ルール')
            tab(page,'lint')
            expect(page.locator('#lintCap')).to_have_text('指摘事項はありません')
            summaries[app]=summary_style(page.locator('#lintCap'),page.locator('.ptabs'))
            expect(page.locator('#bsRules')).to_be_visible()
            expect(page.locator('#bsNot')).to_be_visible()
            page.locator('#bsRules [data-add=r]').click()
            page.locator('#bsRules #bIn').fill('基本ルール確認用')
            page.locator('#bsRules #bIn').press('Enter')
            rule=page.locator('#bsRules .bit').filter(has_text='基本ルール確認用')
            expect(rule).to_be_visible()
            page.locator('#bsRules [data-fold=r]').click()
            expect(rule).to_have_count(0)
            page.locator('#bsRules [data-fold=r]').click()
            expect(rule).to_be_visible()
            rule.click()
            page.locator('#bsRules #eT').fill('基本ルール変更済み')
            page.locator('#bsRules #eT').press('Enter')
            expect(page.locator('#bsRules')).to_contain_text('基本ルール変更済み')
            page.locator('#bsNot [data-add=n]').click()
            page.locator('#nNg').fill('alpha')
            page.locator('#nOk').fill('beta')
            page.locator('#nOk').press('Enter')
            expect(page.locator('#bsNot')).to_contain_text('alpha')
            expect(page.locator('#lintCap')).to_have_text('1件')
            expect(page.locator('#lints .proof-item')).to_contain_text('表記ルール')
            tab(page,'board')
            expect(page.locator('#bsMemos')).to_contain_text('memo')
            page.locator('#bsMemos [data-add=m]').click()
            page.locator('#bsMemos #bIn').fill('メモ確認用')
            page.locator('#bsMemos #bIn').press('Enter')
            expect(page.locator('#bsMemos')).to_contain_text('メモ確認用')
            tab(page,'lint')
            expect(page.locator('#bsRules')).to_contain_text('基本ルール変更済み')
            expect(page.locator('#bsNot')).to_contain_text('alpha')
        assert not errors,(app,errors)
        print(f'PASS {app}: targeted panel behavior, summary {summaries[app]}',flush=True)
        context.close();server.shutdown();server.server_close()
    # Compare computed result style and top alignment relative to the tab bar.
    assert len({tuple(v[0]) for v in summaries.values()})==1,summaries
    assert max(v[1] for v in summaries.values())-min(v[1] for v in summaries.values())<=1,summaries
    print('PASS: identical summary styling and alignment',flush=True)
    browser.close()
