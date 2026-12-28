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

def metrics(form,field,tabs,header):
    return form.evaluate("""(form,selectors)=>{const f=form.querySelector(selectors[0]),h=form.querySelector('.hint'),t=document.querySelector(selectors[1]),head=document.querySelector(selectors[2]);
    const box=e=>e.getBoundingClientRect();const s=getComputedStyle(form),fs=getComputedStyle(f),hs=getComputedStyle(h);
    return {width:Math.round(box(form).width),height:Math.round(box(form).height),fieldHeight:Math.round(box(f).height),hintHeight:Math.round(box(h).height),top:Math.round(box(form).top-box(t).bottom),headerGap:Math.round(box(form).top-box(head).bottom),padding:s.padding,gap:s.gap,background:s.backgroundColor,radius:s.borderRadius,fieldFont:fs.fontSize,fieldLine:fs.lineHeight,fieldBorder:fs.borderBottomWidth,fieldColor:fs.color,hintFont:hs.fontSize,hintLine:hs.lineHeight,hintColor:hs.color}}""",[field,tabs,header])

with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    unit={'person':{},'add':{},'edit':{}}
    for app in ('hongaki','bunpitu','writer'):
        env=fixture(app);base=env['base'];instrumented=env['instrumented'];server=env['server']
        context=browser.new_context(viewport={'width':1280,'height':850},service_workers='block')
        context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and 'firebase' not in r.request.url else r.abort())
        page=context.new_page();errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
        page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=instrumented))
        page.goto(base+'/index.html',wait_until='domcontentloaded')
        page.wait_for_function('window.T && T.ready()',timeout=20000)
        page.evaluate('T.start(null)')
        if app!='writer':
            page.evaluate('T.lintFixture()')
            tab(page,'people')
            page.locator('#castAdd').click()
            person=page.locator('#castList .panel-entry')
            expect(person.locator('input')).to_have_attribute('placeholder','人物の名前')
            expect(person.locator('.hint')).to_have_text('Enterで追加・Escでやめる')
            unit['person'][app]=metrics(person,'input','#outline .tabs','#castBox .chead')
            person.locator('input').fill('人物確認用')
            person.locator('input').press('Enter')
            expect(page.locator('#castList')).to_contain_text('人物確認用')
            tab(page,'notes')
            container='#memoList';header='#memoBox .chead';tabs='#outline .tabs';count='#memoN';add='#memoAdd';card='.pcard'
        else:
            page.evaluate('T.seed()')
            tab(page,'board')
            page.locator('#bsMemos .bit').filter(has_text='memo').click()
            page.locator('#bsMemos [data-op=del]').click()
            container='#bsMemos';header='#bsMemos .hrow';tabs='.ptabs';count='#bsMemos .hrow small';add='#bsMemos [data-add=m]';card='.bit'
        expect(page.locator(count)).to_be_hidden()
        page.locator(add).click()
        form=page.locator(container+' .panel-entry')
        expect(form.locator('textarea')).to_have_attribute('placeholder','メモ')
        expect(form.locator('.hint')).to_have_text('Enterで追加・Shift＋Enterで改行・Escでやめる')
        unit['add'][app]=metrics(form,'textarea',tabs,header)
        form.locator('textarea').fill('一つ目のメモ')
        form.locator('textarea').press('Shift+Enter')
        form.locator('textarea').press('End')
        form.locator('textarea').press('a')
        form.locator('textarea').press('Enter')
        expect(page.locator(count)).to_have_text('1件')
        page.locator(add).click()
        form.locator('textarea').fill('二つ目のメモ')
        form.locator('textarea').press('Enter')
        expect(page.locator(count)).to_have_text('2件')
        page.locator(container+' '+card).filter(has_text='二つ目のメモ').click()
        expect(form.locator('.hint')).to_have_text('Enterで決定・Shift＋Enterで改行・Escでやめる')
        expect(form.locator('[data-op=up]')).to_be_disabled()
        expect(form.locator('[data-op=down]')).to_be_enabled()
        unit['edit'][app]=metrics(form,'textarea',tabs,header)
        form.locator('textarea').fill('変更したメモ')
        form.locator('textarea').press('Shift+Enter')
        form.locator('textarea').press('z')
        form.locator('textarea').press('Enter')
        expect(page.locator(container+' '+card).first).to_contain_text('変更したメモ')
        page.locator(container+' '+card).last.click()
        expect(form.locator('[data-op=down]')).to_be_disabled()
        expect(form.locator('[data-op=up]')).to_be_enabled()
        form.locator('textarea').press('Escape')
        assert not errors,(app,errors)
        print(f'PASS {app}: target input and edit interactions',flush=True)
        context.close();server.shutdown();server.server_close()
    for kind,values in unit.items():
        print(f'{kind}: {values}',flush=True)
        first=next(iter(values.values()))
        for app,value in values.items():
            assert value==first,(kind,app,first,value)
    print('PASS: computed person/memo add/edit form styles and dimensions match',flush=True)
    browser.close()
