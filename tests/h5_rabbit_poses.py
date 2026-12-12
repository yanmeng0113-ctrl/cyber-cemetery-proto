"""Exercise actual H5 room, including supplemental atlas loading and frame selection."""
import functools,http.server,json,sys,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path(sys.argv[1])
out.mkdir(exist_ok=True,parents=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parents[1])))
threading.Thread(target=server.serve_forever,daemon=True).start()
errors=[]; shots=[]
with sync_playwright() as pw:
 browser=pw.chromium.launch(channel="chrome",headless=True)
 for i,color in enumerate(['white','brown','gray']):
  page=browser.new_page(viewport=dict(width=1050,height=850))
  page.on("pageerror",lambda e:errors.append(str(e)))
  page.goto('http://127.0.0.1:%s/'%server.server_port,wait_until='load')
  page.evaluate("""color=>{document.getElementById('titleOverlay').style.display='none';const pet=S.pets.find(p=>p.species==='cat');
    Object.assign(pet,{species:'rabbit',pack:'',coat:'rabbit-longhair-'+color,furnish:null,bowl:3,mine:true,status:'memorial'});
    enterHouse(pet)}""",color)
  page.wait_for_function("houseEl.dataset.roomReady==='true'",timeout=16000)
  page.evaluate("""()=>{stopSoul();window.seen=[];const draw=stx.drawImage.bind(stx);
    stx.drawImage=(cv,...args)=>{for(const [k,v] of Object.entries(_coatCvCache)) if(v===cv) seen.push(k);return draw(cv,...args)}}""")
  for mode,final,pose in [('toBowl','eat','eat'),('toBed','sleep','lie')]:
   result=page.evaluate("""([mode,pose])=>{soulState.mode=mode;seen=[];let ticks=0;
    while(soulState.mode===mode&&ticks<800){drawSoul(housePet);ticks++}
    const pack=coatPackCanvas(housePet.coat,pose);
    return {mode:soulState.mode,seen:seen.at(-1),bounds:pack[1],ticks,dir:soulState.dir,x:soulState.x,y:soulState.y}}""",[mode,pose])
   assert result['mode']==final and result['bounds'][2:]==[96,96,74] and result['seen']=='rabbit-longhair-'+color+'|'+pose,result
   assert page.evaluate("pose=>COATPACKS[housePet.coat][pose]",pose)==result['bounds']
   file=color+'-'+pose+'.png'
   page.locator('#soul').screenshot(path=out/file)
   shots.append(dict(file=file,**result))
  page.close()
 browser.close()
server.shutdown();server.server_close()
(out/'report.json').write_text(json.dumps(dict(shots=shots,errors=errors),indent=2),'utf8')
assert not errors,errors
print('PASS H5 room drew all six longhair rabbit frames from the new atlas, no page errors')
