"""Drive the H5 canvas through the room's real pointer handler and a 50 ms test clock."""
from pathlib import Path
import functools,http.server,json,sys,threading
from playwright.sync_api import sync_playwright
out=Path(sys.argv[1])
out.mkdir(parents=True,exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  try: super().do_GET()
  except (BrokenPipeError,ConnectionError): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parents[1])))
threading.Thread(target=srv.serve_forever,daemon=True).start()
errors=[]
cases=[]
with sync_playwright() as pw:
 browser=pw.chromium.launch(channel="chrome",headless=True)
 for sp in 'cat dog bird rabbit hamster turtle lizard chinchilla guineapig hedgehog ferret snake'.split():
  page=browser.new_page(viewport=dict(width=980,height=850))
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto('http://127.0.0.1:%s/'%srv.server_port,wait_until='load')
  page.evaluate("""sp=>{
   document.getElementById('titleOverlay').style.display='none';
   const p=S.pets.find(q=>q.species==='cat');
   Object.assign(p,{mine:true,species:sp,breed:'',pack:'',coat:'',photo:'',status:'memorial',bowl:3,furnish:defaultFurnish(sp),
    offerings:['yarn','mouse','bell','basket','yarn','mouse'].map((kind,i)=>({kind,roomSlot:5-i})),decor:['decor_tree','decor_lamp']});
   enterHouse(p);
  }""",sp)
  page.wait_for_function("houseEl.dataset.roomReady==='true'")
  page.evaluate("""()=>{stopSoul();soulState.mode='idle';soulState.until=performance.now()+60000;drawSoul(housePet)}""")
  page.locator('#soul').screenshot(path=out/(sp+'.png'))
  rows=page.evaluate("""()=>{
   const can=soulCanvas, r=can.getBoundingClientRect(),rows=[];
   let now=performance.now(),captions=[];
   Object.defineProperty(performance,'now',{value:()=>now,configurable:true});
   const write=sctx.fillText.bind(sctx);sctx.fillText=(t,x,y,...a)=>{if(y===26) captions.push(t);write(t,x,y,...a)};
   function tap(name,x,y,expected,final){
    can.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',clientX:r.left+x*r.width/can.width,clientY:r.top+y*r.height/can.height}));
    const mode=soulState.mode;
    if(!(expected?mode===expected:mode.startsWith('to')))throw Error([housePet.species,name,mode,expected]);
    let ticks=0;
    while(soulState.mode===mode&&ticks<80){
      ticks++;now+=50;captions=[];drawSoul(housePet);
      if(captions.length>1)throw Error('overlap '+captions);
    }
    if(soulState.mode===mode||(final&&soulState.mode!==final))throw Error([housePet.species,name,soulState.mode,final]);
    if((name==='water'||name==='food')&&soulState.dir!==-1)throw Error('facing away');
    if(name.startsWith('toy') && (soulState.toyX!==x||soulState.toyY!==y+17))throw Error('wrong toy');
    if((name==='A' && soulState.x>350)||(name==='B' && soulState.x<530)) throw Error('wrong furnishing '+housePet.species+' '+name);
    rows.push({name,mode,final:soulState.mode,ticks,x:soulState.x,y:soulState.y,caption:captions[0]});
   }
   function furnish(slot){const g=roomFurniture(housePet,slot);tap(slot,g.x,g.y-g.h/2,null,g.id.includes('tunnel')?'playTunnel':null)}
   furnish('B');tap('food',ROOM.food.x,ROOM.food.y-20,'toBowl','eat');
   tap('water',ROOM.water.x,ROOM.water.y-18,'toDrink','drink');furnish('A');
   for(let i=0;i<6;i++){const t=roomToy(housePet,i);tap('toy'+i,t.x,t.y-17,'toToy','playToy')}
   Object.assign(housePet.furnish,FURN_ALTS[housePet.species]);
   furnish('B');furnish('A');
   return rows;
  }""")
  assert len(rows)==12 and len({(r['x'],r['y']) for r in rows[4:10]})==6,rows
  page.locator('#soul').screenshot(path=out/(sp+'-advanced-action.png'))
  cases.append(dict(species=sp,actions=rows))
  page.close()
 browser.close()
srv.shutdown();srv.server_close()
assert not errors,errors
(out/'report.json').write_text(json.dumps(dict(cases=cases,errors=errors),indent=2,ensure_ascii=False),'utf8')
print('PASS 12 H5 rooms, 144 pointer targets and arrivals, 0 duplicate captions; maximum ticks',max(x['ticks'] for s in cases for x in s['actions']))
