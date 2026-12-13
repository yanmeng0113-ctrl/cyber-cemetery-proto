"""Real atlas/Canvas pet poses; generated isolated fixtures only."""
from pathlib import Path
import sys,json
base=Path(__file__).parent
# Reuse the read-only shim and instrumented renderer without running its suite.
exec((base/'wx_room_gallery.py').read_text('utf8').split('faults = []')[0])
sources['pet-renderer'] += "\nconst petCheckDraw=module.exports.drawHousePetInRoom;module.exports.drawHousePetInRoom=function(ctx,pet,...args){window.checkPet=pet;return petCheckDraw(ctx,pet,...args)};"
cases=[('rabbit','rabbit-longhair-white'),('rabbit','rabbit-longhair-gray'),('rabbit','rabbit-longhair-brown'),('ferret','ferret-std-sable'),('guineapig','guineapig-longhair-longhair'),('dog','dog-shortleg-yellow'),('bird','bird-large-colorful')]
results=[]
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True)
 for sp,coat in cases:
  inject="""const gs=JSON.parse(store[mainKey]),gp=gs.pets.find(p=>p.mine);gp.species=SP;gp.coat=COAT;gp.outfit='小帽子';moduleOf('furniture').syncSpeciesFurnish(gp);gp.offerings=[];for(let i=0;i<6;i++)moduleOf('furniture').addFloorToy(gp);gp.bowl=3;store[mainKey]=JSON.stringify(gs);""".replace('SP',json.dumps(sp)).replace('COAT',json.dumps(coat))
  shim=original_shim.replace("moduleOf('game');tick();",inject+"moduleOf('game');tick();")
  p=boot(390,844,47,34,seed=15)
  try:
   p.evaluate("tap(143,70);tick(4);clickText('进屋');ready()")
   p.evaluate('ready()')
   for mode,index in [('toBowl',-1),('toBed',-1),('toToy',0),('toToy',5)]:
    result=p.evaluate("""([mode,index])=>{gallerySoul.mode=mode;gallerySoul.toyIndex=index;let n=0;while(gallerySoul.mode===mode&&n<180){tick(1,50);n++}return {mode:gallerySoul.mode,ticks:n,soul:{...gallerySoul},view:roomView,sprites:petDraws,faults:[...faults]}}""",[mode,index])
    assert result['mode']=={'toBowl':'eat','toBed':'sleep','toToy':'toy'}[mode],result
    if coat.startswith('rabbit-longhair-') and mode in ('toBowl','toBed'):
     expected=p.evaluate("c=>moduleOf('wx-adapter').resolveAssetPath('assets/v65/coats/'+c+'.webp')",coat)
     assert any(s.endswith('/'+expected) for s in result['sprites']),result
    rv=result.pop('view');name=f'{coat}-{mode}-{index}.png'
    p.screenshot(path=out/name,clip=dict(x=rv['x'],y=rv['y'],width=rv['w'],height=rv['h']))
    result.update(species=sp,coat=coat,file=name);results.append(result)
  finally:p.close()
 browser.close()
(out/'pet-motion-report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),'utf8')
print(f'PASS {len(results)} real Canvas pose screenshots; isolated generated storage')
