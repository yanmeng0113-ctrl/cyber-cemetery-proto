"""Check placed toys and daily credit via local Chrome. Pass an output directory."""
import functools,http.server,threading,json,traceback,hashlib,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(sys.argv[1]).resolve()
OUT.mkdir(exist_ok=True,parents=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'source_sha256':hashlib.sha256((ROOT/'index.html').read_bytes()).hexdigest(),'checks':[],'page_errors':[],'external_requests':[]}
with sync_playwright() as p:
 browser=p.chromium.launch(channel='chrome',headless=True)
 for mobile in [False,True]:
  for scenario in (['placed-only'] if '--placed-only' in sys.argv else ['placed-only','backpack-only','no-toys']):
   mode='touch' if mobile else 'desktop';row={'mode':mode,'scenario':scenario};report['checks'].append(row)
   ctx=browser.new_context(viewport={'width':390 if mobile else 1280,'height':844 if mobile else 900},has_touch=mobile,timezone_id='Asia/Shanghai')
   def route(r):
    if r.request.url.startswith('http://127.0.0.1:'):r.continue_()
    else:report['external_requests'].append(r.request.url);r.abort()
   ctx.route('**/*',route);page=ctx.new_page();page.on('pageerror',lambda e:report['page_errors'].append(str(e)))
   page.clock.set_fixed_time('2027-04-01T12:00:00+08:00')
   def click(sel):page.locator(sel).tap() if mobile else page.locator(sel).click()
   def enter():click('#btnMapTop');click('.mapBadge.home');page.wait_for_function("houseEl.dataset.roomReady==='true'")
   try:
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    fixture=page.evaluate('''()=>{const s=freshState();s.avatar='a2';const pet=s.pets.find(p=>p.species==='cat');pet.name='旧园小橘';pet.mine=true;pet.status='memorial';pet.offerings=['yarn','mouse','bell','basket','yarn'].map(kind=>({kind,x:250}));pet.counts={fed:20,candle:10,flower:10,pray:3,interact:2,bless:0};pet.furnish={A:'cat_tree',B:'cat_nest'};s.myPetId=pet.id;s.inv.toy=1;s.inv.food=5;s.inv.clothes=1;s.lastGiftDate='2027-4-1';return s}''')
    pet=next(x for x in fixture['pets'] if x.get('mine'))
    pet['daily']={'d':'2027-04-01','play':0,'pray':0};pet['counts']['interact']=2
    if scenario=='placed-only':
     fixture['inv']['toy']=0
     pet['offerings'].append({'kind':'mouse','x':250})
    else:pet['offerings']=[];fixture['inv']['toy']=1 if scenario=='backpack-only' else 0
    click('#btnTitleLoad')
    with page.expect_file_chooser() as fc:click('#btnLoadImport')
    with page.expect_navigation():fc.value.set_files({'name':'case.json','mimeType':'application/json','buffer':json.dumps(fixture).encode()})
    click('#btnTitleLoad');enter();page.wait_for_function('!toastBusy && !toastQ.length',timeout=25000)
    initial=page.evaluate('({count:housePet.counts.interact,toys:S.inv.toy,placed:housePet.offerings.length})')
    if scenario=='placed-only':
     click('[data-act=play]');assert page.evaluate("soulState.mode==='toToy'")
     page.wait_for_function("soulState.mode==='playToy'",timeout=20000)
     page.screenshot(path=OUT/f'{mode}-fix-placed-only-natural-playing.png',full_page=True)
     row['natural_animation']='real play button directs pet toward placed toy; naturally arrived playToy'
     for i in range(3):click('[data-act=play]')
    else:
     for i in range(4):click('[data-act=play]')
    state=page.evaluate('({count:housePet.counts.interact,daily:housePet.daily.play,toys:S.inv.toy,placed:housePet.offerings.length})')
    assert state['toys']==initial['toys'] and state['placed']==initial['placed']
    if scenario=='no-toys':
     assert state['count']==initial['count'] and state['daily']==0
     page.wait_for_function("document.getElementById('toast').textContent.includes('还没有玩具')")
    else:
     assert state['count']==initial['count']+3 and state['daily']==3,state
     page.wait_for_function("document.getElementById('toast').textContent.includes('每日计 3 次')",timeout=15000)
    page.screenshot(path=OUT/f'{mode}-fix-{scenario}.png',full_page=True)
    page.reload();click('#btnTitleLoad');enter();click('[data-act=play]')
    after=page.evaluate('({count:housePet.counts.interact,daily:housePet.daily.play,toys:S.inv.toy,placed:housePet.offerings.length})')
    assert after==state,(after,state)
    row.update({'status':'PASS','initial':initial,'afterFourClicks':state,'afterReloadRepeat':after})
   except Exception:row.update({'status':'FAIL','error':traceback.format_exc()});page.screenshot(path=OUT/f'{mode}-fix-{scenario}-failure.png',full_page=True)
   ctx.close();(OUT/('play-fix-natural-report.json' if '--placed-only' in sys.argv else 'play-fix-report.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
 browser.close()
server.shutdown();print(json.dumps(report,ensure_ascii=False,indent=2))

assert not report['page_errors'] and not report['external_requests']
assert all(c['status']=='PASS' for c in report['checks']),report
