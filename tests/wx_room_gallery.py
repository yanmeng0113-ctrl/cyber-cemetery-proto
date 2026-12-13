"""Offline real-Canvas room regression; never touches a user's save.

python -B tests/wx_room_gallery.py OUTPUT [--actions] [--strict]
GARDEN_WX_ROOT may point to an older wx-minigame delivery for comparison.
Reuses the shim and boot definitions from wx_play.py without executing its suite.
"""
import ast
import hashlib
import html
import json
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
root = Path(os.environ.get('GARDEN_WX_ROOT', HERE.parent / 'wx-minigame')).resolve()
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
actions_enabled = '--actions' in sys.argv
strict = '--strict' in sys.argv
tree = ast.parse((HERE / 'wx_play.py').read_text('utf8'))
original_shim = next(ast.literal_eval(n.value) for n in tree.body
                     if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'shim' for t in n.targets))
boot_node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'boot')
exec(compile(ast.Module(body=[boot_node], type_ignores=[]), str(HERE / 'wx_play.py'), 'exec'))
sources = {p.stem: p.read_text('utf8') for p in [*sorted((root / 'src').glob('*.js')), root / 'game.js']}
source_hashes = {k:hashlib.sha256(v.encode('utf8')).hexdigest() for k,v in sources.items()}

# Test-only instrumentation wraps exports in memory, leaving product files intact.
sources['furniture'] += r'''
const galleryDraw = module.exports.drawRoomProps;
module.exports.drawRoomProps = function(ctx,pet,now,assets) {
  window.roomDraws=[];
  const draw=ctx.drawImage;
  ctx.drawImage=function(img,...a) {
    const m=ctx.getTransform(), d=a.length===8?a.slice(4):a.length===4?a:[0,0,img.width,img.height];
    let id='';
    if(a.length===8) {
      if(img===assets.imgFurn) id=Object.keys(FURNR).find(k=>FURNR[k].slice(0,4).every((v,i)=>v===a[i]))||'furniture';
      else if(img===assets.imgOfferings) id='toy:'+Object.keys(OFFR).find(k=>OFFR[k].slice(0,4).every((v,i)=>v===a[i]));
      else if(img===assets.imgKeepsakes) id='keep:'+Object.keys(KEEPR).find(k=>KEEPR[k].slice(0,4).every((v,i)=>v===a[i]));
      else if(img===assets.imgBowl) id='bowl';
    }
    if(img===assets.imgRoom) {id='room';window.roomView={x:m.e/2,y:m.f/2,w:ROOM_W*m.a/2,h:ROOM_H*m.d/2,logicalW:ROOM_W,logicalH:ROOM_H};}
    window.roomDraws.push({id,src:img.src,rect:d,screen:[(d[0]*m.a+m.e)/2,(d[1]*m.d+m.f)/2,d[2]*m.a/2,d[3]*m.d/2]});
    return draw.call(ctx,img,...a);
  };
  try{return galleryDraw.apply(this,arguments)}finally{ctx.drawImage=draw}
};
'''
sources['pet-renderer'] += r'''
const gallerySoul=module.exports.createRoomSoul;
module.exports.createRoomSoul=function(...a){return window.gallerySoul=gallerySoul(...a)};
const galleryPet=module.exports.drawHousePetInRoom;
module.exports.drawHousePetInRoom=function(ctx,...args){
 const draw=ctx.drawImage;window.petDraws=[];window.petBounds=[];
 ctx.drawImage=function(img,...a){
   window.petDraws.push(img.src);
   const m=ctx.getTransform(),d=a.length===8?a.slice(4):a.length===4?a:[0,0,img.width,img.height];
   const x1=(d[0]*m.a+d[1]*m.c+m.e)/2,y1=(d[0]*m.b+d[1]*m.d+m.f)/2;
   const x2=((d[0]+d[2])*m.a+(d[1]+d[3])*m.c+m.e)/2,y2=((d[0]+d[2])*m.b+(d[1]+d[3])*m.d+m.f)/2;
   window.petBounds.push([Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1)]);
   return draw.call(ctx,img,...a)
 };
 try{return galleryPet(ctx,...args)}finally{ctx.drawImage=draw}
};
'''
faults = []
results = []
species = ['cat','dog','bird','rabbit','hamster','turtle','lizard','chinchilla','guineapig','hedgehog','ferret','snake']

def overlaps(a, b):
    x,y,w,h = a
    u,v,s,t = b
    return max(0,min(x+w,u+s)-max(x,u))*max(0,min(y+h,v+t)-max(y,v))

def run_case(sp, advanced, width=390):
    global shim
    case = dict(species=sp, advanced=advanced)
    inject = r'''
const gc=GALLERY_CASE, gs=JSON.parse(store[mainKey]), gp=gs.pets.find(p=>p.mine);
gp.species=gc.species;gp.coat=moduleOf('coats').DEFAULT_COAT[gp.species];
moduleOf('furniture').syncSpeciesFurnish(gp);
if(gc.advanced)moduleOf('furniture').cycleFurnishStyle(gp);
gp.offerings=[];for(let i=0;i<6;i++)moduleOf('furniture').addFloorToy(gp);
gp.bowl=3;gp.decor=['decor_tree','decor_lamp'];gp.keepsakes=['心愿祝福牌','长寿结','金铃铛'];
store[mainKey]=JSON.stringify(gs);
'''.replace('GALLERY_CASE', json.dumps(case))
    shim = original_shim.replace("moduleOf('game');tick();", inject + "moduleOf('game');tick();")
    sizes = {320:(568,20,0),390:(844,47,34),430:(932,59,34)}
    h,top,bottom = sizes[width]
    p = boot(width,h,top,bottom,seed=15)
    try:
        # The real UI's owner shortcut selects the registered companion.
        p.evaluate("tap(143,70);tick(4);clickText('进屋')")
        p.evaluate('ready()')
        p.evaluate('ready()')
        name = f'{width}-{sp}-' + ('advanced' if advanced else 'base')
        p.screenshot(path=out/(name+'.png'))
        data = p.evaluate('''()=>({draws:roomDraws,view:roomView,pet:petDraws,
          save:save(),layout:moduleOf('furniture').roomLayout?moduleOf('furniture').roomLayout(save().pets.find(p=>p.mine)):null})''')
        rv=data['view']
        p.screenshot(path=out/(name+'-detail.png'),clip=dict(x=rv['x'],y=rv['y'],width=rv['w'],height=rv['h']))
        owner=next(v for v in data['save']['pets'] if v.get('mine'))
        assert len(owner['offerings'])==6 and len(owner['keepsakes'])==3
        assert len([d for d in data['draws'] if d['id'].startswith('toy:')])==6
        assert len([d for d in data['draws'] if d['id'].startswith('keep:')])==3
        assert all(any(d['id']==k for d in data['draws']) for k in ['bowl','water','decor_tree','decor_lamp',*owner['furnish'].values()])
        assert data['pet'], 'No real pet sprite was drawn'
        assert any('/'+sp+'-' in v or '/'+sp+ext in v for ext in ('.webp','.png','.jpg') for v in data['pet']), (sp,data['pet'])
        # Save is a generated fixture, captured for reproducibility.
        (out/(name+'-fixture.json')).write_text(json.dumps(data['save'],ensure_ascii=False,indent=2),'utf8')
        bounded=[d for d in data['draws'] if d['id'] and d['id']!='room']
        clipping=[d['id'] for d in bounded if d['rect'][0]<0 or d['rect'][1]<0 or d['rect'][0]+d['rect'][2]>rv['logicalW']+.1 or d['rect'][1]+d['rect'][3]>rv['logicalH']+.1]
        collisions=[]
        for i,a in enumerate(bounded):
            for b in bounded[i+1:]:
                area=overlaps(a['rect'],b['rect'])
                if area>1:
                    collisions.append(dict(a=a['id'],b=b['id'],area=round(area,1)))
        touches=[]
        actions=[]
        do_actions=actions_enabled and width==390 and advanced and sp in ['cat','bird','rabbit']

        def arrive(target, expected, toy_index=None):
            if not do_actions:
                return
            arrival=p.evaluate('''([expected,index])=>{
              let ticks=0;
              while(gallerySoul.mode!==expected && ticks<500){tick(1,50);ticks++}
              return {soul:{...gallerySoul},ticks,pass_:gallerySoul.mode===expected && (index===null || gallerySoul.toyIndex===index),petBounds:window.petBounds}
            }''',[expected,toy_index])
            arrival['target']=target
            arrival['expected']=expected
            arrival['expected_toy_index']=toy_index
            arrival['file']=name+'-action-'+target.replace(':','-')+'.png'
            arrival['clipped_pet_bounds']=[b for b in arrival['petBounds'] if b[0]<rv['x']-.1 or b[1]<rv['y']-.1 or b[0]+b[2]>rv['x']+rv['w']+.1 or b[1]+b[3]>rv['y']+rv['h']+.1]
            p.screenshot(path=out/arrival['file'],clip=dict(x=rv['x'],y=rv['y'],width=rv['w'],height=rv['h']))
            actions.append(arrival)

        targets={'bowl':('toBowl','eat'),'water':('toDrink','drink'),owner['furnish']['A']:('toFurn','play'),owner['furnish']['B']:('toBed','sleep')}
        for target,expected in targets.items():
            d=next(d for d in bounded if d['id']==target)
            x,y,w,hh=d['screen']
            p.evaluate('''([x,y])=>{gallerySoul.mode='idle';gallerySoul.until=Date.now()+99999;tap(x,y)}''',[x+w/2,y+hh*.7])
            got=p.evaluate('gallerySoul.mode')
            touches.append(dict(target=target,mode=got,expected=list(expected),pass_=got in expected))
            arrive(target,expected[-1])
        for i,d in enumerate(d for d in bounded if d['id'].startswith('toy:')):
            x,y,w,hh=d['screen']
            p.evaluate('''([x,y])=>{gallerySoul.mode='idle';gallerySoul.until=Date.now()+99999;tap(x,y)}''',[x+w/2,y+hh/2])
            got=p.evaluate('gallerySoul.mode')
            touches.append(dict(target=f"toy-{i+1}:{d['id']}",mode=got,expected=['toToy','toy'],pass_=got in ['toToy','toy']))
            arrive(f'toy-{i+1}', 'toy', i)
        # UI button semantics and persistence, including full-toy inventory cap.
        toy_before=p.evaluate('save().inv.toy')
        p.evaluate("clickText('玩具')")
        assert p.evaluate('save().inv.toy')==toy_before
        p.evaluate("clickText('家具')")
        p.wait_for_function('(expected)=>JSON.stringify(save().pets.find(p=>p.mine).furnish)!==expected',arg=json.dumps(owner['furnish'],ensure_ascii=False,separators=(',',':')),timeout=3000)
        faults.extend(p.evaluate('faults.splice(0)'))
        toy_positions=[d['rect'][:2] for d in bounded if d['id'].startswith('toy:')]
        result=dict(name=name,species=sp,advanced=advanced,width=width,view=rv,pet_sprites=data['pet'],layout=data['layout'],draws=data['draws'],clipped=clipping,bounding_box_overlaps=collisions,touches=touches,actions=actions,toy_positions_distinct=len({tuple(v) for v in toy_positions})==6,fixture=name+'-fixture.json')
        results.append(result)
        print(name, 'PASS sprites/save/cap/style;', len(collisions),'bbox overlaps;', sum(t['pass_'] for t in touches),f'/{len(touches)} visible-target touches',flush=True)
    finally:
        p.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    try:
        for sp in species:
            for advanced in [False,True]:
                run_case(sp,advanced)
        for width in [320,430]:
            for sp in ['cat','bird']:
                run_case(sp,True,width)
    finally:
        browser.close()

report=dict(root=str(root),source_sha256=source_hashes,scope='24 species/style cases at 390; cat/bird advanced at 320 and 430; isolated generated saves',
            limitations='Offline wx shim, not WeChat real-device. Bounding boxes include transparent pixels and are review hints, not pixel occlusion proof.',
            faults=faults,results=results)
report['summary']=dict(cases=len(results),runtime_faults=len(faults),clipped=sum(len(r['clipped']) for r in results),
                       touches_passed=sum(t['pass_'] for r in results for t in r['touches']),
                       touches_total=sum(len(r['touches']) for r in results),
                       actions_passed=sum(a['pass_'] for r in results for a in r['actions']),
                       actions_total=sum(len(r['actions']) for r in results))
(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
cards=[]
for r in results:
    n=html.escape(r['name'])
    cards.append(f'<article><h2>{n}</h2><a href="{n}.png"><img src="{n}-detail.png"></a><p>bbox overlaps: {len(r["bounding_box_overlaps"])}; visible target touches: {sum(t["pass_"] for t in r["touches"])}/{len(r["touches"])}</p><a href="{n}.png">全屏</a> · <a href="{n}-fixture.json">生成存档</a></article>')
    for a in r['actions']:
        cards.append(f'<article><h2>{n} · {html.escape(a["target"])} → {html.escape(a["soul"]["mode"])}</h2><img src="{html.escape(a["file"])}"><p>到达: {a["pass_"]}; index: {a["soul"].get("toyIndex")}; ticks: {a["ticks"]}</p></article>')
(out/'index.html').write_text('<!doctype html><meta charset="utf-8"><title>小屋视觉与触控回归</title><style>body{background:#eee7d6;font:15px sans-serif;margin:20px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(390px,1fr));gap:18px}article{background:#fffaf0;padding:12px}img{width:100%;image-rendering:auto}h2{font-size:16px}</style><h1>小屋视觉与触控回归</h1><p>真实素材，独立生成存档。24种物种/家具组合，320/430代表。框重叠含透明区域，仅提示人工复核。</p><main>'+''.join(cards)+'</main>','utf8')
assert not faults, faults[:10]
if strict:
    violations=[]
    for r in results:
        if r['clipped'] or r['bounding_box_overlaps'] or not r['toy_positions_distinct'] or not all(t['pass_'] for t in r['touches']):
            violations.append(r['name']+': static layout / touch failure')
        for a in r['actions']:
            if not a['pass_'] or a['clipped_pet_bounds']:
                violations.append(r['name']+': action '+a['target']+' failed / clipped')
    assert not violations, violations
print(f'COMPLETE {len(results)} rendered cases; touches {report["summary"]["touches_passed"]}/{report["summary"]["touches_total"]}; report/gallery: {out}',flush=True)
