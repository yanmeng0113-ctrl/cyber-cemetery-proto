from pathlib import Path
import http.server,threading,functools,json,sys
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
SOURCE=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT.parent
OUT=Path(sys.argv[2]).resolve() if len(sys.argv)>2 else ROOT/'evidence';OUT.mkdir(parents=True,exist_ok=True)
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
class LocalServer(http.server.ThreadingHTTPServer):
 request_queue_size=64
srv=LocalServer(('127.0.0.1',0),functools.partial(Handler,directory=str(SOURCE)))
threading.Thread(target=srv.serve_forever,daemon=True).start()
errors=[];results=[]
with sync_playwright() as pw:
 browser=pw.chromium.launch(channel='chrome',headless=True)
 for width,height in [(1100,1000),(390,844),(320,640),(740,360)]:
  page=browser.new_page(viewport={'width':width,'height':height})
  page.on('pageerror',lambda e:errors.append(str(e)))
  url='http://127.0.0.1:%s/'%srv.server_port
  page.goto(url)
  page.evaluate('''()=>{document.getElementById('titleOverlay').style.display='none';const p=S.pets.find(q=>q.species==='cat');Object.assign(p,{mine:true,status:'memorial',photo:'',coat:'',pack:'',furnish:defaultFurnish('cat'),offerings:['yarn','mouse','bell','basket','yarn','mouse'].map((kind,i)=>({kind,roomSlot:i})),unlocks:[],counts:{fed:0,candle:0,flower:0,pray:0,interact:0,bless:0},decor:['decor_tree','decor_lamp']});enterHouse(p);save();}''')
  try: page.wait_for_function("houseEl.dataset.roomReady==='true'",timeout=40000)
  except Exception:
   print(width,errors,page.evaluate("Array.from(failedArt).map(i=>[i.src,i.complete,i.naturalWidth])"))
   raise
  page.locator('.houseStage').screenshot(path=OUT/f'room-{width}.png')
  page.locator('#btnFurn').click()
  assert page.evaluate('''()=>{const p={offerings:[{kind:'yarn',roomSlot:0},{kind:'mouse',roomSlot:1}]};moveRoomToy(p,0,4);if(roomToySlots(p).join()!=='4,1')return false;moveRoomToy(p,0,1);return roomToySlots(p).join()==='1,4'}''')
  for slot in range(6):
   page.locator(f'[data-toy-slot="{slot}"]').click();assert page.locator(f'[data-toy-slot="{slot}"]').get_attribute('aria-pressed')=='true';page.locator(f'[data-toy-slot="{slot}"]').click()
  page.locator('#furnOverlay .furnCard').evaluate('(el)=>{el.scrollTop=0}')
  page.locator('#furnOverlay .furnCard').screenshot(path=OUT/f'editor-{width}.png')
  page.locator('[data-toy-slot="0"]').click()
  page.locator('#furnOverlay .furnCard').evaluate('(el)=>{el.scrollTop=0}')
  page.locator('#furnOverlay .furnCard').screenshot(path=OUT/f'editor-selected-{width}.png')
  page.locator('[data-toy-slot="0"]').click()
  page.locator('[data-toy-slot="0"]').click();assert page.locator('[data-toy-slot="0"]').get_attribute('aria-pressed')=='true'
  page.locator('[data-toy-slot="5"]').click()
  assert page.evaluate('roomToySlots(roomDraft.pet)[0]')==5
  assert page.evaluate('roomToySlots(housePet)[0]')==0
  page.locator('.furnRemove[data-slot="A"]').click()
  assert page.evaluate('roomDraft.pet.furnish.A')=='none'
  page.locator('#btnFurnClose').click()
  assert page.evaluate('housePet.furnish.A')=='cat_tree'
  page.locator('#btnFurn').click()
  page.locator('#furnOverlay .furnCard').evaluate('(el)=>{el.scrollTop=0}')
  # Use actual pointer coordinates in the preview: select 1 then swap with 6.
  for slot in (0,5):
   p=page.evaluate('slot=>({x:ROOM.toys[slot].x,y:ROOM.toys[slot].y-22})',slot)
   r=page.locator('#layoutPreview').bounding_box();page.mouse.click(r['x']+p['x']*r['width']/880,r['y']+p['y']*r['height']/660)
  assert page.evaluate('roomToySlots(roomDraft.pet)[0]')==5
  page.locator('.furnOpt[data-id="cat_tree2"]').click()
  page.evaluate('()=>{window.realSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===SAVE_KEY)throw new DOMException("quota","QuotaExceededError");return window.realSetItem.call(this,k,v)}}')
  page.locator('#btnFurnSave').click()
  assert '没有保存成功' in page.locator('#layoutHelp').inner_text()
  assert page.evaluate('housePet.furnish.A')=='cat_tree'
  assert page.evaluate('roomToySlots(roomDraft.pet)[0]')==5
  page.evaluate('()=>{Storage.prototype.setItem=window.realSetItem}')
  page.locator('#btnFurnSave').click()
  assert page.evaluate('housePet.furnish.A')=='cat_tree2'
  assert page.evaluate('roomToySlots(housePet)[0]')==5
  petid=page.evaluate('housePet.id')
  page.reload()
  assert page.evaluate('id=>S.pets.find(p=>p.id===id).furnish.A',petid)=='cat_tree2'
  assert page.evaluate('id=>roomToySlots(S.pets.find(p=>p.id===id))[0]',petid)==5
  results.append({'viewport':[width,height],'cancel':True,'swap':True,'failureDraftRetained':True,'refreshPersistence':True})
  page.close()
 browser.close()
srv.shutdown();srv.server_close()
assert not errors,errors
(OUT/'report.json').write_text(json.dumps({'results':results,'errors':errors},ensure_ascii=False,indent=2),'utf8')
print('PASS layout pointer swap, selection, cancel, save failure rollback and refresh persistence at 1100/390/320/740 landscape widths')
