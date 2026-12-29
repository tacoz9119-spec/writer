"""One isolated Chrome smoke check: Writer toolbar geometry and interactions."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
f=Path('writer/sync-browser-test.py');scope={'__file__':str(f.resolve()),'__name__':'__fixture__'}
sys.argv=[str(f),'writer']
exec(compile(f.read_text().split('with sync_playwright() as p:',1)[0],str(f),'exec'),scope)
base=scope['base']
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    for touch,width,height in [(True,1133,744),(False,1440,900)]:
        c=browser.new_context(viewport={'width':width,'height':height},has_touch=touch,service_workers='block')
        if touch:
            c.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true});Object.defineProperty(navigator,'maxTouchPoints',{get:()=>5});")
        c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') and 'firebase' not in r.request.url else r.abort())
        page=c.new_page();errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('dialog',lambda d:d.accept())
        page.route(base+'/index.html',lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=scope['instrumented']))
        page.goto(base+'/index.html',wait_until='domcontentloaded')
        page.wait_for_function('window.T && T.ready()',timeout=20000)
        page.evaluate('T.start(null)')
        page.evaluate('T.seed()')
        assert page.evaluate("document.documentElement.classList.contains('ipadapp')")==touch
        assert page.locator('#topInfo').count()==0
        page.wait_for_function("parseInt(document.querySelector('#sNet').textContent)>0")
        page.evaluate("""()=>{let r=document.createRange();r.selectNodeContents(document.querySelector('#ed p'));let s=getSelection();s.removeAllRanges();s.addRange(r);document.dispatchEvent(new Event('selectionchange'))}""")
        page.wait_for_function("!document.querySelector('#sSelW').hidden&&parseInt(document.querySelector('#sSel').textContent)>0")
        for w in ([1133,1366] if touch else [1440]):
            page.set_viewport_size({'width':w,'height':height})
            for mode in ['mG','mN']:
                page.locator('#'+mode).click()
                # Check long-count geometry without generating a large fixture document.
                page.evaluate("""()=>{document.querySelector('#sNet').textContent='21,552';document.querySelector('#sSelW').hidden=false;document.querySelector('#sSel').textContent='12,345'}""")
                m=page.evaluate("""()=>{let b=document.querySelector('#bar'),r=b.getBoundingClientRect(),l=document.querySelector('.layout').getBoundingClientRect(),s=document.querySelector('.stats').getBoundingClientRect(),buttons=[...b.querySelectorAll('button')].filter(e=>e.getClientRects().length),p=getComputedStyle(document.body,'::before');return {height:r.height,barTop:r.top,layoutTop:l.top,barBottom:r.bottom,overflow:b.scrollWidth-b.clientWidth,statsRight:s.right,buttonRight:Math.max(...buttons.map(e=>e.getBoundingClientRect().right)),viewport:innerWidth,guard:p.position,guardHeight:p.height,guardEvents:p.pointerEvents,statDisplay:getComputedStyle(document.querySelector('.stats .col')).display}}""")
                assert abs(m['height']-55)<1 and abs(m['layoutTop']-m['barBottom'])<1,m
                assert m['overflow']<=1 and max(m['statsRight'],m['buttonRight'])<=w+1,m
                assert m['statDisplay']!='none',m
                if touch:assert m['guard']=='fixed' and m['guardHeight']=='1px' and m['guardEvents']=='none',m
                print(f'PASS {w}px {mode}: {m}',flush=True)
            page.locator('#bMore').click()
            assert page.locator('.writing-settings-menu:visible').count()>=1
            page.keyboard.press('Escape')
        assert not errors,errors
        c.close()
    browser.close()
