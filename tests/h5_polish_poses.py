"""Audit real drawSoul on one isolated local page; no real saves or external requests.

python -B tests/h5_polish_poses.py ./evidence/pose-h5
Preserves each run. Exact source rectangles, cache-to-room draw and room-to-visible
canvas copy are technical checks. Hats/muzzles fitting the art remain visual review.
"""
from pathlib import Path
from datetime import datetime
import base64, hashlib, html, io, json, sys, time
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

started=time.perf_counter()
root=Path(__file__).resolve().parents[1]
out=Path(sys.argv[1]).resolve()/datetime.now().strftime('run-%Y%m%d-%H%M%S-%f')
out.mkdir(parents=True)
errors=[]
results=[]
tiles=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    page=browser.new_page(viewport=dict(width=1050,height=850))
    page.on('pageerror',lambda e:errors.append(str(e)))
    def serve(route):
        url=route.request.url
        if not url.startswith('http://garden.local/'):
            errors.append('Unexpected request: '+url)
            route.abort()
            return
        path=(root/url.split('http://garden.local/',1)[1].split('?',1)[0]).resolve()
        if path==root: path=root/'index.html'
        if path.is_relative_to(root) and path.is_file(): route.fulfill(path=path)
        else:
            errors.append('Missing local asset: '+url)
            route.abort()
    page.route('**/*',serve)
    try:
        page.goto('http://garden.local/',wait_until='load')
        page.evaluate('''()=>{
          document.getElementById('titleOverlay').style.display='none';
          const pet=S.pets.find(p=>p.species==='cat');
          Object.assign(pet,{mine:true,status:'memorial',pack:'',photo:'',outfit:'小帽子',bowl:3,offerings:[],decor:[],keepsakes:[]});
          enterHouse(pet);
        }''')
        page.wait_for_function("houseEl.dataset.roomReady==='true'",timeout=16000)
        page.evaluate('''()=>{
          stopSoul();window.poseClock=0;
          Object.defineProperty(performance,'now',{value:()=>poseClock,configurable:true});
          const original=CanvasRenderingContext2D.prototype.drawImage;
          window.poseCalls=[];window.poseCapture=false;window.poseObjects=[];
          window.poseId=o=>{let i=poseObjects.indexOf(o);if(i<0){i=poseObjects.length;poseObjects.push(o)}return i};
          CanvasRenderingContext2D.prototype.drawImage=function(img,...args){
            if(poseCapture){
              const t=this.getTransform(),iw=img.naturalWidth||img.width,ih=img.naturalHeight||img.height;
              if(args.length===8 && (args[0]<0 || args[1]<0 || args[0]+args[2]>iw+.01 || args[1]+args[3]>ih+.01))
                throw Error('Source crop out of bounds '+img.src+' '+args);
              poseCalls.push({target:poseId(this.canvas),source:poseId(img),src:img.currentSrc||img.src||'',args,
                transform:[t.a,t.b,t.c,t.d,t.e,t.f],sourceSize:[iw,ih]});
            }
            return original.call(this,img,...args);
          };
        }''')
        keys=page.evaluate("Object.keys(COATPACKS).filter(k=>k.startsWith('cat-')||k.startsWith('dog-'))")
        counts={sp:sum(k.startswith(sp+'-') for k in keys) for sp in ['cat','dog']}
        assert counts=={'cat':38,'dog':30},counts
        cases=[(k,'eat') for k in keys]
        for key in ['cat-fold-white','cat-fold-cow','cat-curl-white','cat-curl-tabby']:
            cases += [(key,pose) for pose in ['walk1','walk2','lie','standUp','stand']]
        for key in ['cat-bobtail-calico','turtle-land-radial']:
            cases += [(key,pose) for pose in ['walk1','walk2']]
        for coat,pose in cases:
            result=page.evaluate('''async ([coat,pose])=>{
              const pet=housePet;
              Object.assign(pet,{species:coat.split('-')[0],coat,breed:'',pack:'',photo:'',outfit:'小帽子',bowl:3,furnish:{A:'none',B:'none'}});
              coatPackCanvas(coat,pose);
              await _coatImg[coat].decode();
              for(let n=0;!roomArtReady(pet)&&n<200;n++) await new Promise(r=>setTimeout(r,10));
              if(!roomArtReady(pet)) throw Error('Room art not ready: '+coat);
              // Recreate this frame so its original atlas crop is recorded, even if warmed earlier.
              delete _coatCvCache[coat+'|'+pose];
              const now=pose==='walk1'?170:pose==='walk2'?510:pose==='standUp'?5000:0;
              poseClock=now;
              Object.assign(soulState,{mode:pose==='eat'?'eat':pose==='lie'?'sleep':pose.startsWith('walk')?'walk':'idle',
                dir:-1,x:pose==='eat'?ROOM.food.x+roomMuzzleOffset(pet):440,until:now+60000,reactUntil:0});
              soulState.y=roomPetFloor(pet);
              poseCalls=[];poseCapture=true;
              try{drawSoul(pet)}finally{poseCapture=false}
              const cv=_coatCvCache[coat+'|'+pose];
              const body=poseCalls.find(c=>c.target===poseId(sbuf)&&c.source===poseId(cv));
              const source=poseCalls.find(c=>c.target===poseId(cv)&&c.src.split('?')[0].endsWith('/coats/'+coat+'.webp'));
              const hat=poseCalls.find(c=>c.target===poseId(sbuf)&&c.src.endsWith('/outfits.webp')&&c.args.slice(0,4).every((v,i)=>v===OUTR.hat[i]));
              const visible=poseCalls.find(c=>c.target===poseId(soulCanvas)&&c.source===poseId(sbuf));
              const bowl=poseCalls.find(c=>c.target===poseId(sbuf)&&c.src.endsWith('/bowl.webp'));
              function bounds(call){
                if(!call)return null;
                const r=call.args.length===8?call.args.slice(4):call.args;
                const [a,b,c,d,e,f]=call.transform,[x,y,w,h]=r;
                const pts=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([u,v])=>[a*u+c*v+e,b*u+d*v+f]);
                const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
                return [Math.min(...xs),Math.min(...ys),Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)];
              }
              const bodyBounds=bounds(body),hatBounds=bounds(hat),bowlBounds=bounds(bowl);
              const geometry={bodyBounds,hatBounds,bowlBounds,
                hatCenterFromBodyCenter:bodyBounds&&hatBounds?[hatBounds[0]+hatBounds[2]/2-bodyBounds[0]-bodyBounds[2]/2,
                  hatBounds[1]+hatBounds[3]/2-bodyBounds[1]-bodyBounds[3]/2]:null,
                note:'Axis-aligned draw rectangles include transparent padding; record only, not a head/muzzle fit verdict.'};
              const crop=[Math.max(0,Math.min(520,soulState.x-180)),Math.max(0,Math.min(260,soulState.y-180)),360,240];
              const tile=document.createElement('canvas');tile.width=360;tile.height=240;
              tile.getContext('2d').drawImage(soulCanvas,...crop,0,0,360,240);
              return {coat,pose,now,mode:soulState.mode,expected:COATPACKS[coat][pose].slice(0,4),source,body,hat,visible,bowl,
                state:{x:soulState.x,y:soulState.y,dir:soulState.dir},crop,geometry,
                png:tile.toDataURL('image/png').split(',')[1]};
            }''',[coat,pose])
            png=result.pop('png')
            assert result.get('source') and result['source']['args'][:4]==result['expected'],result
            assert result.get('body') and result.get('hat') and result.get('visible'),result
            if pose=='eat':
                assert result.get('bowl') and result['state']['dir']==-1,result
            tile=Image.open(io.BytesIO(base64.b64decode(png))).convert('RGB')
            name=f'{coat}-{pose}.png'
            tile.save(out/name)
            result['file']=name
            result['atlas_sha256']=hashlib.sha256((root/'assets/v65/coats'/f'{coat}.webp').read_bytes()).hexdigest()
            results.append(result)
            tiles.append(tile)
        assert not errors,errors
    finally:
        page.close()
        browser.close()

font=ImageFont.truetype('C:/Windows/Fonts/consola.ttf',13)
galleries=[]
for start in range(0,len(tiles),12):
    group=tiles[start:start+12]
    sheet=Image.new('RGB',(1080,((len(group)+2)//3)*270),'#edf0e9')
    draw=ImageDraw.Draw(sheet)
    for j,tile in enumerate(group):
        x,y=j%3*360,j//3*270
        sheet.paste(tile,(x,y+30))
        row=results[start+j]
        draw.text((x+5,y+5),row['coat']+' / '+row['pose'],fill='#202b25',font=font)
    file=f'gallery-{start//12+1:02}.jpg'
    sheet.save(out/file,quality=94)
    galleries.append(file)
elapsed=round(time.perf_counter()-started,2)
report=dict(counts=counts,cases=len(results),elapsed_seconds=elapsed,errors=errors,
    index_sha256=hashlib.sha256((root/'index.html').read_bytes()).hexdigest(),results=results,
    verified='Exact atlas crop -> cached sprite -> real drawSoul room buffer -> visible soul canvas; hats rendered; eating faces food with bowl rendered.',
    limitations='Isolated headless browser with local routes. Geometric draw receipts do not prove subjective hat/head or mouth/bowl fit; inspect galleries. No live user save or real device.')
(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
(out/'index.html').write_text('<!doctype html><meta charset="utf-8"><title>H5 pose audit</title><style>body{background:#edf0e9;font:15px sans-serif}img{max-width:100%}</style><h1>H5 real drawSoul · '+str(len(results))+' poses</h1><p>'+html.escape(report['limitations'])+'</p>'+''.join('<h2>'+f+'</h2><a href="'+f+'"><img src="'+f+'"></a>' for f in galleries),'utf8')
print(f'PASS {len(results)} H5 poses, exact crops + actual room/visible draw chain + hats, {elapsed}s; {out}')
