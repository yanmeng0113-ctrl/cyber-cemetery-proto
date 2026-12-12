"""Five UI regressions in isolated, offline Chrome contexts (including en-US).

python tests/h5_ui_regression.py --out ../h5ui/fixed
Use --html ../h5ui/baseline.html to run a captured index with checkout assets.
No existing browser profile, live save, public server, or external request is used.
"""
import argparse
import functools
import hashlib
import http.server
import json
import re
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--html', type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    source = (args.html or root / 'index.html').resolve()
    html = source.read_bytes()
    args.out.mkdir(parents=True, exist_ok=True)

    class Local(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            if self.path.split('?')[0] in ('/', '/index.html'):
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(html)))
                self.end_headers()
                self.wfile.write(html)
            else:
                super().do_GET()

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Local, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = 'http://127.0.0.1:' + str(server.server_port)
    report = dict(source=str(source), sha256=hashlib.sha256(html).hexdigest(), cases=[], errors=[], blocked=[])
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', headless=True, args=['--lang=en-US'])
            report['browser'] = browser.version
            for mobile in (False, True):
                mode = 'mobile' if mobile else 'desktop'
                context = browser.new_context(locale='en-US', timezone_id='Asia/Shanghai',
                    viewport=dict(width=390, height=844) if mobile else dict(width=1280, height=900),
                    is_mobile=mobile, has_touch=mobile)
                page = context.new_page()
                page.set_default_timeout(20000)
                page.on('pageerror', lambda e: report['errors'].append(str(e)))

                def route(request):
                    if request.request.url.startswith(origin + '/'):
                        request.continue_()
                    else:
                        report['blocked'].append(request.request.url)
                        request.abort()

                page.route('**/*', route)

                def check(name, passed, evidence):
                    report['cases'].append(dict(mode=mode, name=name, passed=bool(passed), evidence=evidence))

                def snap(name):
                    page.wait_for_timeout(300)  # Avoid recording card/fade entrance frames.
                    page.screenshot(path=args.out / (mode + '-' + name + '.png'))

                page.goto(origin, wait_until='load')
                page.locator('#btnTitleMain').click()
                page.locator('[data-av=a4]').click()
                page.locator('#btnMapTop').click()
                for i in range(page.locator('#mapZones button').count()):
                    page.locator('#mapZones button').nth(i).click()
                    plot = page.locator('#plotChoices [data-plot="1"]')
                    if plot.count():
                        plot.click()
                        page.locator('#btnWalkPlot').click()
                        break
                    page.locator('#btnMapOverview').click()
                page.locator('#btnRegHere').wait_for(state='visible', timeout=40000)
                page.wait_for_function('!player.destQ.length && Math.hypot(player.tx-player.x,player.ty-player.y)<=4', timeout=40000)
                page.locator('#btnRegHere').click()
                page.locator('#regStatus').select_option('memorial')
                page.locator('#regName').fill('界面回归小星')
                page.wait_for_timeout(300)  # Finish the documented card entrance animation.
                layering = page.evaluate('''() => {
                    const panel=document.getElementById('infoPanel'), r=panel.getBoundingClientRect();
                    const top=document.elementFromPoint(Math.max(1,Math.min(innerWidth-1,r.x+r.width/2)), Math.max(1,Math.min(innerHeight-1,r.y+r.height/2)));
                    return {panelDisplay:getComputedStyle(panel).display,panelVisibility:getComputedStyle(panel).visibility,
                        hit:top?.id, hitInsidePanel:!!top?.closest('#infoPanel'),
                        panelZ:getComputedStyle(panel).zIndex, modalZ:getComputedStyle(regOverlay).zIndex};
                }''')
                check('registration hides underlying plot information',
                    layering['panelDisplay'] == 'none' or layering['panelVisibility'] == 'hidden', layering)
                snap('registration')

                # Keep the native date value and file chooser functional while inspecting Chinese facades.
                page.locator('#regBirthday').fill('2024-02-29')
                page.locator('#regBirthday').dispatch_event('change')
                page.locator('#regBirthday').scroll_into_view_if_needed()
                snap('birthday')
                date_ui = page.evaluate('''() => {
                    const e=document.getElementById('regBirthday'), s=getComputedStyle(e);
                    return {value:e.value, opacity:s.opacity, appearance:s.appearance,
                        surrounding:e.parentElement.innerText};
                }''')
                page.locator('label[for="regPhoto"]').last.scroll_into_view_if_needed()
                snap('photo-empty')
                file_ui = page.evaluate('''() => {
                    const e=document.getElementById('regPhoto'),s=getComputedStyle(e);
                    return {opacity:s.opacity,display:s.display,clip:s.clipPath, surrounding:e.parentElement.innerText};
                }''')
                localized = date_ui['value'] == '2024-02-29' and '2024年' in re.sub(r'\s+', '', date_ui['surrounding'])
                localized = localized and ('选择照片' in file_ui['surrounding'] or '选照片' in file_ui['surrounding'])
                check('Chinese date and photo appearance under en-US', localized, dict(date=date_ui, photo=file_ui))
                payload = page.evaluate('''() => { const c=document.createElement('canvas');c.width=c.height=48;
                    c.getContext('2d').fillRect(0,0,48,48);return c.toDataURL().split(',')[1]; }''')
                import base64
                target = page.locator('#regPhotoButton') if page.locator('#regPhotoButton').count() else page.locator('#regPhoto')
                with page.expect_file_chooser() as chooser:
                    target.click()
                chooser.value.set_files(dict(name='回归照片.png', mimeType='image/png', buffer=base64.b64decode(payload)))
                page.wait_for_function('regPhotoState==="ready" || regPhotoState==="error"')
                check('native photo chooser still reads selected image', page.evaluate('regPhotoState==="ready"'), page.locator('#regPhotoStatus').inner_text())
                snap('photo-selected')
                page.locator('#btnRegPhotoRemove').click()
                page.locator('#btnRegister').click()
                page.locator('#btnSkipCer').wait_for(state='visible')
                bounds = page.evaluate('''() => {
                    const a=document.getElementById('map').getBoundingClientRect(),b=document.getElementById('btnSkipCer').getBoundingClientRect();
                    return {canvas:{x:a.x,y:a.y,right:a.right,bottom:a.bottom},button:{x:b.x,y:b.y,right:b.right,bottom:b.bottom},
                        inside:b.left>=a.left && b.right<=a.right && b.top>=a.top && b.bottom<=a.bottom};
                }''')
                check('skip ceremony is inside the game canvas', bounds['inside'], bounds)
                snap('ceremony')
                page.locator('#btnSkipCer').click()
                page.locator('#btnFirstCandleSkip').click()
                page.locator('#btnDrawer').click()
                page.locator('#btnDir').click()
                metadata = page.locator('#dirList .meta').all_text_contents()
                check('directory has no consecutive or leading separators', not any(re.search(r'·\s*·|^\s*·', t) for t in metadata), metadata)
                snap('directory')
                page.locator('#btnDirClose').click()
                page.locator('#btnDrawer').click()
                page.locator('#btnEnter').click()
                page.wait_for_function("houseEl.dataset.roomReady==='true'")
                before = page.evaluate('({...housePet.counts})')
                page.locator('[data-act=candle]').click()
                candle = page.locator('#toast').inner_text()
                page.locator('[data-act=flower]').click()
                flower = page.locator('#toast').inner_text()
                after = page.evaluate('({...housePet.counts})')
                clear = page.evaluate("""() => {
                    const b = document.getElementById('toast').getBoundingClientRect();
                    const a = document.getElementById('houseActions').getBoundingClientRect();
                    return b.bottom <= a.top || b.top >= a.bottom;
                }""")
                counted = all(after[k] == before[k] + 1 for k in ('candle', 'flower'))
                check('rapid candle and flower toast reflects latest action',
                      '点了一盏烛' in candle and '一束花' in flower and counted and clear,
                      dict(candleToast=candle, flowerToast=flower, before=before, after=after, clearOfButtons=clear))
                snap('rapid-care')
                context.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        (args.out / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), 'utf-8')
    failures = [r for r in report['cases'] if not r['passed']]
    print(json.dumps(dict(checks=len(report['cases']), failures=failures, errors=report['errors']), ensure_ascii=False))
    raise SystemExit(bool(failures or report['errors']))


if __name__ == '__main__':
    main()
