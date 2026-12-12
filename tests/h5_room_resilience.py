"""Isolated H5 room recovery checks; writes evidence outside the source tree."""
import functools, http.server, json, threading, time, sys
from pathlib import Path
import tempfile
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(sys.argv[1]) if len(sys.argv)>1 else Path(tempfile.mkdtemp(prefix='garden-h5-'))
OUT.mkdir(parents=True,exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
 def do_GET(self):
  if 'stall=1' in self.path and 'retry=' not in self.path: time.sleep(25)
  try: super().do_GET()
  except (BrokenPipeError,ConnectionError): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'checks':[], 'page_errors':[]}
ENTER="""()=>{document.getElementById('titleOverlay').style.display='none';const pet=S.pets.find(p=>p.species==='cat');pet.mine=true;pet.status='memorial';pet.bowl=3;pet.offerings=['yarn','mouse','bell','basket','yarn','mouse'].map(kind=>({kind}));enterHouse(pet);} """
with sync_playwright() as p:
 browser=p.chromium.launch(channel='chrome',headless=True)
 def fresh(width=390):
  page=browser.new_page(viewport={'width':width,'height':844},has_touch=True)
  page.on('pageerror',lambda e:report['page_errors'].append(str(e)))
  page.goto(f'http://127.0.0.1:{server.server_port}/',wait_until='networkidle')
  return page
 def ready(page):
  page.wait_for_function("houseEl.dataset.roomReady==='true'",timeout=15000)
  assert page.locator('#houseLoading').is_hidden()
  assert page.locator('#soul').evaluate("el=>getComputedStyle(el).visibility")=='visible'
 # Real HTTP error and explicit recovery.
 page=fresh(); page.route('**/assets/v65/room-spring.webp*',lambda r:r.abort())
 page.evaluate(ENTER)
 page.wait_for_function('failedArt.has(HPLATE)')
 assert page.locator('#artRetry').is_visible()
 page.screenshot(path=str(OUT/'network-failure.png'),full_page=True)
 page.unroute('**/assets/v65/room-spring.webp*');page.locator('#artRetry').click();ready(page)
 print('passed step',len(report['checks'])+1,flush=True);report['checks'].append('HTTP failure exposes retry; retry restores the fully decoded room')
 page.close()
 # No error event: a hung request must expose retry after a bounded wait.
 page=fresh()
 page.evaluate("HPLATE.dataset.source='assets/v65/room-spring.webp?stall=1'")
 page.evaluate(ENTER)
 page.wait_for_function('failedArt.has(HPLATE)',timeout=16000)
 assert page.locator('#artRetry').is_visible()
 assert '重试' in page.locator('#houseLoading').inner_text()
 page.screenshot(path=str(OUT/'stalled-request.png'),full_page=True)
 page.locator('#artRetry').click();ready(page)
 print('passed step',len(report['checks'])+1,flush=True);report['checks'].append('request with no load/error exposes recovery after 12 seconds and succeeds on retry')
 page.close()
 # Decode rejection, and old decode rejection racing with a new request.
 for scenario in ['decode-failure','decode-timeout','stale-decode']:
  page=fresh()
  page.evaluate("""()=>{const orig=HPLATE.decode.bind(HPLATE);let first=true;HPLATE.decode=()=>{if(first){first=false;return new Promise((resolve,reject)=>{window.rejectOldDecode=reject})}return orig()}}""")
  page.evaluate(ENTER)
  page.wait_for_function("typeof rejectOldDecode==='function'")
  if scenario=='decode-failure':
   page.evaluate("rejectOldDecode(new Error('test decode failure'))")
   page.wait_for_function('failedArt.has(HPLATE)')
  elif scenario=='decode-timeout':
   page.wait_for_function('failedArt.has(HPLATE)',timeout=16000)
  else:
   page.evaluate('failedArt.add(HPLATE);artRetry.hidden=false')
  page.locator('#artRetry').click();ready(page)
  if scenario=='stale-decode': page.evaluate("rejectOldDecode(new Error('old request'))")
  page.wait_for_timeout(120)
  assert page.evaluate('!failedArt.has(HPLATE)')
  print('passed step',len(report['checks'])+1,flush=True);report['checks'].append(scenario+' recovers without stale rejection poisoning new source')
  page.close()
 # Narrow viewport, room identity after switching, and all toys reachable.
 for width in [320,360,390]:
  page=fresh(width); page.evaluate(ENTER);ready(page)
  page.evaluate("""()=>{const dog=S.pets.find(p=>p.species==='dog');dog.mine=true;enterHouse(dog);const cat=S.pets.find(p=>p.species==='cat');enterHouse(cat)}""")
  ready(page)
  assert page.evaluate("housePet.species==='cat'")
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  for item in page.locator('#houseActions button:visible').all():
   item.scroll_into_view_if_needed();box=item.bounding_box()
   assert box['width']>=44 and box['height']>=44 and box['x']>=0 and box['x']+box['width']<=width+1
  page.evaluate("window.scrollTo(0,0);stopSoul();soulState.mode='idle';drawSoul(housePet)")
  page.screenshot(path=str(OUT/f'room-{width}.png'),full_page=True)
  slots=page.evaluate('''()=>{const p={offerings:[{roomSlot:5}]};const single=roomToySlots(p);p.offerings=[{roomSlot:5},{roomSlot:5},{roomSlot:1},{roomSlot:99},{roomSlot:0},{}];return {single,duplicate:roomToySlots(p)}}''')
  assert slots=={'single':[5],'duplicate':[5,1,2,3,0,4]},slots
  assert page.evaluate('''()=>{const obj=JSON.parse(JSON.stringify(S));obj.pets[0].offerings=[{kind:'yarn',roomSlot:5},{kind:'mouse',roomSlot:99},{kind:'bell',roomSlot:1.5}];validateSave(obj);return obj.pets[0].offerings[0].roomSlot===5 && !('roomSlot' in obj.pets[0].offerings[1]) && !('roomSlot' in obj.pets[0].offerings[2])}''')
  page.evaluate('window.savedToys=housePet.offerings;housePet.offerings=[{kind:"yarn",roomSlot:1}];S.inv.toy=1')
  page.locator('[data-act="offer"]').click()
  assert page.evaluate('housePet.offerings[1].roomSlot===0 && housePet.offerings[0].roomSlot===1')
  page.evaluate('housePet.offerings=window.savedToys')
  for i in range(6):
   pos=page.evaluate('(i)=>roomToy(housePet,i)',i)
   box=page.locator('#soul').bounding_box()
   page.locator('#soul').click(position={'x':pos['x']*box['width']/880,'y':(pos['y']-17)*box['height']/660})
   assert page.evaluate("soulState.mode==='toToy'")
   page.evaluate("()=>{for(let i=0;i<400 && soulState.mode!=='playToy';i++)drawSoul(housePet)}")
   assert page.evaluate("soulState.mode==='playToy'")
  print('passed step',len(report['checks'])+1,flush=True);report['checks'].append(f'{width}px: no horizontal overflow; 44px controls; rapid room switching; six toys click/arrive; roomSlot fallback/import/new toy collision')
  page.close()
 browser.close()
server.shutdown()
(OUT/'resilience-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
assert not report['page_errors'],report
print(json.dumps(report,ensure_ascii=False))
