"""Isolated H5 UI regression. Usage: python -X utf8 -B h5_coat_care.py PROJECT_ROOT EVIDENCE_DIR"""
from pathlib import Path
import http.server,functools,threading,json,sys,traceback
from playwright.sync_api import sync_playwright
SOURCE=Path(sys.argv[1]).resolve();OUT=Path(sys.argv[2]).resolve();OUT.mkdir(parents=True,exist_ok=True)
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
class TestServer(http.server.ThreadingHTTPServer):
 request_queue_size=128
 daemon_threads=True
srv=TestServer(('127.0.0.1',0),functools.partial(Handler,directory=str(SOURCE)))
threading.Thread(target=srv.serve_forever,daemon=True).start()
report={'source':str(SOURCE),'cases':[],'failures':[],'pageErrors':[],'networkFailures':[]};stage='environment'
def check(value,message):
 if not value:raise AssertionError(message)
def snapshot(page):
 return page.evaluate('''()=>JSON.stringify({pet:housePet,inv:S.inv,creditDate:S.creditDate,creditToday:S.creditToday,playerTotal:S.playerTotal,milestonesHit:S.milestonesHit,petMilestonesHit:S.petMilestonesHit,titles:S.titles})''')
def inject(page,on):
 page.evaluate('''on=>{if(on){window._careSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===SAVE_KEY)throw new DOMException('test quota','QuotaExceededError');return window._careSet.call(this,k,v)}}else Storage.prototype.setItem=window._careSet}''',on)
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(channel='chrome',headless=True)
  for width in (390,320):
   page=browser.new_page(viewport={'width':width,'height':844 if width==390 else 640})
   # Reject any unexpected egress. Test data and every asset come from the local server.
   page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(('http://127.0.0.1:','data:','blob:')) else route.abort())
   page.on('pageerror',lambda e:report['pageErrors'].append(str(e)))
   page.on('requestfailed',lambda r:report['networkFailures'].append({'url':r.url,'error':r.failure}))
   page.set_default_timeout(45000)
   page.goto('http://127.0.0.1:%s/'%srv.server_port,wait_until='load')
   stage='business'
   page.evaluate('''()=>{document.getElementById('titleOverlay').style.display='none';const p=S.pets.find(p=>p.species==='cat');const c=document.createElement('canvas');c.width=c.height=8;c.getContext('2d').fillRect(0,0,8,8);Object.assign(p,{mine:true,status:'memorial',species:'cat',coat:'cat-short-tabby',breed:'虚构测试品种',pack:'',customCoat:true,photo:c.toDataURL(),outfit:'围巾',furnish:{A:'cat_tree2',B:'none'},offerings:[{kind:'yarn',roomSlot:5,x:500},{kind:'bell',roomSlot:2,x:400}],unlocks:[],counts:{fed:0,candle:0,flower:0,pray:0,interact:0,bless:0,incense:0,visits:0},daily:{d:'',pray:0,play:0},firstLightPending:false,bowl:0});S.inv={food:20,candle:20,flower:20,toy:20,clothes:0};S.playerTotal=0;S.creditToday=0;S.creditDate='';enterHouse(p);save();}''')
   page.wait_for_function("houseEl.dataset.roomReady==='true'")
   page.evaluate('stopSoul()')
   preserved=page.evaluate('()=>({photo:housePet.photo,outfit:housePet.outfit,offerings:JSON.stringify(housePet.offerings)})')
   page.locator('#btnCoat').click()
   species=page.locator('#coatSpecies button').evaluate_all('(bs)=>bs.map(b=>b.dataset.species)')
   check(len(species)==12,'expected 12 species '+str(species));total=0;gallery=[]
   for sp in species:
    print('Loading',width,sp,flush=True)
    page.locator('#coatSpecies button[data-species="%s"]'%sp).click()
    page.wait_for_function("document.querySelectorAll('#coatSwatches button').length>0 && [...document.querySelectorAll('#coatSwatches button')].every(b=>!b.disabled)")
    pictures=page.locator('#coatSwatches button').evaluate_all('''bs=>bs.map(b=>{const c=b.querySelector('canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>20)n++;return {key:b.dataset.coat,opaque:n}})''')
    check(all(p['opaque']>30 for p in pictures),'blank swatch '+str(pictures));total+=len(pictures)
    check(page.evaluate("()=>{const d=document.getElementById('coatPicker');return d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().left>=0 && d.getBoundingClientRect().right<=innerWidth+1}"),'coat modal horizontal overflow at '+str(width))
    gallery.append({'species':sp,'count':len(pictures),'minOpaque':min(p['opaque'] for p in pictures)})
   check(total==149,'expected 149 coats, got '+str(total))
   page.locator('#coatSpecies button[data-species="cat"]').click()
   page.wait_for_function("[...document.querySelectorAll('#coatSwatches button')].every(b=>!b.disabled)")
   page.locator('#coatPicker').evaluate('(el)=>{el.scrollTop=0}')
   page.locator('#coatPicker').screenshot(path=OUT/f'coat-{width}.png')
   labels=page.locator('#coatSwatches button').evaluate_all('''bs=>bs.map(b=>{const node=[...b.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim());if(!node||node.textContent.length<3)return null;const r=document.createRange();r.selectNodeContents(node);return {key:b.dataset.coat,text:node.textContent,width:r.getBoundingClientRect().width,fontSize:parseFloat(getComputedStyle(b).fontSize),buttonWidth:b.getBoundingClientRect().width}}).filter(Boolean)''')
   check(all(r['width']>=r['fontSize']*1.7 for r in labels),'coat labels squeezed into vertical text: '+str([r for r in labels if r['width']<r['fontSize']*1.7]))
   # Same-species choice keeps custom furniture and all personal belongings.
   button=page.locator('#coatSwatches button').nth(1);key=button.get_attribute('data-coat');button.click()
   check(page.evaluate('housePet.coat')==key,'same-species choice not applied')
   check(page.evaluate('JSON.stringify(housePet.furnish)')=='{"A":"cat_tree2","B":"none"}','same-species furniture changed')
   # Exercise an actual choice in every species tab (including cross-species furniture resets).
   for sp in species:
    page.locator('#btnCoat').click();page.locator('#coatSpecies button[data-species="%s"]'%sp).click()
    page.wait_for_function("[...document.querySelectorAll('#coatSwatches button')].every(b=>!b.disabled)")
    before_sp=page.evaluate('housePet.species');key=page.locator('#coatSwatches button').first.get_attribute('data-coat');page.locator('#coatSwatches button').first.click()
    check(page.evaluate('housePet.coat')==key,'cross coat not applied '+sp)
    check(page.evaluate('housePet.species')==sp,'cross species not applied '+sp)
    if sp!=before_sp:check(page.evaluate('()=>JSON.stringify(housePet.furnish)===JSON.stringify(defaultFurnish(housePet.species))'),'cross-species furniture not reset '+sp)
    actual=page.evaluate('()=>({photo:housePet.photo,outfit:housePet.outfit,offerings:JSON.stringify(housePet.offerings)})')
    check(actual==preserved,'personal belongings changed '+sp)
    page.evaluate('stopSoul()')
   petid=page.evaluate('housePet.id');expected=page.evaluate('()=>({species:housePet.species,coat:housePet.coat,furnish:housePet.furnish,photo:housePet.photo,outfit:housePet.outfit,offerings:housePet.offerings})')
   page.reload();page.evaluate('id=>{document.getElementById("titleOverlay").style.display="none";enterHouse(S.pets.find(p=>p.id===id));}',petid);page.wait_for_function("houseEl.dataset.roomReady==='true'");page.evaluate('stopSoul()')
   check(page.evaluate('()=>({species:housePet.species,coat:housePet.coat,furnish:housePet.furnish,photo:housePet.photo,outfit:housePet.outfit,offerings:housePet.offerings})')==expected,'refresh lost personal state')
   # Zero inventory must still let an already worn accessory cycle and eventually be removed.
   for _ in range(6):page.locator('[data-act="dress"]').click()
   check(page.evaluate('housePet.outfit')=='','zero-clothes existing accessory cannot be removed')
   # Pause animations and force a real storage exception at the primary write boundary.
   page.evaluate('''()=>{stopSoul();housePet.bowl=0;housePet.firstLightPending=false;housePet.daily={d:todayStr(),play:0,pray:0};housePet.counts={fed:0,candle:0,flower:0,pray:0,interact:0,bless:0,incense:0,visits:0};S.playerTotal=0;S.creditDate=todayStr();S.creditToday=0;save();}''')
   inject(page,True);before=snapshot(page)
   page.locator('#btnCoat').click();page.locator('#coatSpecies button[data-species="cat"]').click();page.wait_for_function("[...document.querySelectorAll('#coatSwatches button')].every(b=>!b.disabled)");page.locator('#coatSwatches button').first.click()
   check(snapshot(page)==before,'failed coat save changed business state');check(page.locator('#coatPicker').evaluate('(el)=>el.open'),'failed coat save closed modal');page.locator('#coatClose').click()
   rollback=[]
   for act in ('feed','candle','flower','offer','play','pray'):
    before=snapshot(page);page.locator('[data-act="%s"]'%act).click();check(snapshot(page)==before,'failed '+act+' save changed business state');rollback.append(act)
   inject(page,False)
   report['cases'].append({'width':width,'species':gallery,'totalCoats':total,'realChoices':13,'sameSpeciesPreserved':True,'crossSpeciesResetFurniture':True,'preservedPersonalBelongings':True,'refresh':True,'zeroClothesRemove':True,'rollback':['coat']+rollback})
   page.close()
  browser.close()
except Exception as e:
 try:
  report['diagnostic']=page.evaluate('''()=>({status:document.getElementById('coatStatus')?.textContent,selected:[...document.querySelectorAll('#coatSpecies button')].filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.species),disabled:[...document.querySelectorAll('#coatSwatches button')].filter(b=>b.disabled).map(b=>{const key=b.dataset.coat,i=_coatImg[key];return {key,src:i?.src,complete:i?.complete,width:i?.naturalWidth,failed:i?._failed}})})''')
 except Exception:pass
 report['failures'].append({'classification':'business' if isinstance(e,AssertionError) else ('environment' if stage=='environment' else 'ui_or_environment'),'error':str(e),'trace':traceback.format_exc()})
finally:
 srv.shutdown();srv.server_close();(OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
if report['failures'] or report['pageErrors']:
 print(json.dumps({'failures':report['failures'],'pageErrors':report['pageErrors']},ensure_ascii=False,indent=2));sys.exit(1)
print('PASS 12 species / 149 nonblank loaded coats at 390 and 320px; real choices, preserved belongings, refresh, zero-clothes removal and storage-error rollback')
