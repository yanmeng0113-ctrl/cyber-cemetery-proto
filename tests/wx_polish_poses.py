"""Offline Chromium Canvas pose audit. Generated saves only; no source writes.

python -B tests/wx_polish_poses.py ./evidence/pose-wx
Each invocation creates its own run folder, preserving earlier review evidence.
"""
from pathlib import Path
import base64
from datetime import datetime
import io
import json
import sys
import time
from PIL import Image, ImageDraw, ImageFont

started = time.perf_counter()
base = Path(__file__).parent
# Reuse only the established shim/instrumentation definitions, never its suite.
exec((base / 'wx_room_gallery.py').read_text('utf8').split('faults = []')[0])
out = out / datetime.now().strftime('run-%Y%m%d-%H%M%S-%f')
out.mkdir(parents=True)
sources['pet-renderer'] += r'''
const polishDraw=module.exports.drawHousePetInRoom;
module.exports.drawHousePetInRoom=function(ctx,pet,soul,now,assets){
 window.polishAssets=assets;window.polishPet=pet;
 return polishDraw(ctx,pet,soul,now,assets);
};
'''
faults = []
results = []
tiles = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    shim = original_shim
    p = boot(390,844,47,34,seed=15)
    try:
        p.evaluate("tap(143,70);tick(4);clickText('进屋');ready()")
        p.evaluate('ready()')
        keys = p.evaluate("Object.keys(moduleOf('coats').COATPACKS).filter(k=>k.startsWith('cat-')||k.startsWith('dog-')||k==='turtle-land-radial')")
        counts = {sp:sum(k.startswith(sp+'-') for k in keys) for sp in ['cat','dog','turtle']}
        assert counts == {'cat':38,'dog':30,'turtle':1}, counts
        cases = [(k,'eat') for k in keys]
        for k in ['cat-curl-tabby','cat-curl-white','cat-fold-cow','cat-fold-white']:
            cases += [(k,pose) for pose in ['stand','walk1','walk2','standUp','lie']]
        for k in ['cat-bobtail-calico','turtle-land-radial']:
            cases += [(k,pose) for pose in ['walk1','walk2']]
        for coat,pose in cases:
            result = p.evaluate(r'''async ([coat,pose])=>{
 const a=moduleOf('wx-adapter'),c=moduleOf('coats'),f=moduleOf('furniture'),r=moduleOf('pet-renderer');
 const pet={...polishPet,species:coat.split('-')[0],coat,outfit:'小帽子',offerings:[],bowl:3,furnish:null};
 f.syncSpeciesFurnish(pet);
 const atlas=a.loadImage('assets/v65/coats/'+coat+'.webp');await atlas.decode();
 const mode=pose==='eat'?'eat':pose==='lie'?'sleep':pose.startsWith('walk')?'walk':'idle';
 const now=pose==='walk1'?170:pose==='walk2'?510:pose==='standUp'?5000:0;
 const target=r.roomTarget(pet,pose==='lie'?'toBed':'toBowl',-1);
 const soul={...r.createRoomSoul(),...target,mode,dir:-1,until:100000};
 const canvas=document.createElement('canvas');canvas.width=880;canvas.height=880;
 const ctx=canvas.getContext('2d'),calls=[];ctx.imageSmoothingEnabled=false;
 const plan=f.drawRoomProps(ctx,pet,now,polishAssets,soul);
 const draw=ctx.drawImage;
 ctx.drawImage=function(img,...args){
  const m=ctx.getTransform();
  if(args.length===8&&(args[0]<0||args[1]<0||args[0]+args[2]>img.width||args[1]+args[3]>img.height))throw Error('out of bounds '+img.src+' '+args);
  calls.push({src:img.src,rect:args.slice(0,4),destination:args.slice(4),transform:[m.a,m.b,m.c,m.d,m.e,m.f]});
  return draw.call(this,img,...args);
 };
 r.drawHousePetInRoom(ctx,pet,soul,now,polishAssets);
 ctx.drawImage=draw;
 f.drawNearProps(ctx,pet,soul,now,polishAssets,plan);
 const body=calls.find(v=>v.src.endsWith('/'+a.resolveAssetPath('assets/v65/coats/'+coat+'.webp')));
 const expected=c.COATPACKS[coat][pose].slice(0,4);
 const hat=calls.find(v=>v.src.endsWith('/'+a.resolveAssetPath('assets/v65/outfits.webp'))&&v.rect.every((x,i)=>x===c.OUTR.hat[i]));
 const cv=document.createElement('canvas');cv.width=360;cv.height=240;
 const x=Math.max(0,Math.min(520,soul.x-170)),y=Math.max(0,Math.min(640,soul.y-180));
 cv.getContext('2d').drawImage(canvas,x,y,360,240,0,0,360,240);
 return {coat,pose,mode,now,expected,body,hat:!!hat,calls,soul,crop:[x,y,360,240],png:cv.toDataURL('image/png').split(',')[1],faults:[...faults]};
}''',[coat,pose])
            assert result['body'], result
            assert result['body']['rect'] == result['expected'], result
            assert result['hat'], result
            assert not result['faults'], result['faults']
            tile=Image.open(io.BytesIO(base64.b64decode(result.pop('png')))).convert('RGB')
            name=f'{coat}-{pose}.png'
            tile.save(out/name)
            result['file']=name
            results.append(result)
            tiles.append(tile)
        faults.extend(p.evaluate('faults.splice(0)'))
    finally:
        p.close()
        browser.close()
assert not faults, faults
font=ImageFont.truetype('C:/Windows/Fonts/consola.ttf',13)
for start in range(0,len(tiles),12):
    group=tiles[start:start+12]
    sheet=Image.new('RGB',(1080,((len(group)+2)//3)*270),'#edf0e9')
    draw=ImageDraw.Draw(sheet)
    for j,tile in enumerate(group):
        x,y=j%3*360,j//3*270
        sheet.paste(tile,(x,y+30))
        row=results[start+j]
        draw.text((x+5,y+5),row['coat']+' / '+row['pose'],fill='#202b25',font=font)
    sheet.save(out/f'gallery-{start//12+1:02}.jpg',quality=94)
elapsed=round(time.perf_counter()-started,2)
report={'scope':'Real Chromium Canvas, existing offline wx shim; simulated platform, no device or live account.',
        'counts':counts,'cases':len(results),'elapsed_seconds':elapsed,'source_hashes':source_hashes,'browser_faults':faults,'results':results}
(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
print(f'PASS {len(results)} poses: exact coat source rectangles and hats, no browser errors; {elapsed}s; {out}')
