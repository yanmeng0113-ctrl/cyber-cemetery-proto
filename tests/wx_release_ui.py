"""Real game.js with a local Canvas and in-memory wx fixtures, no real account or saves."""
from pathlib import Path
import sys, json, os
from playwright.sync_api import sync_playwright
here=Path(__file__).resolve().parent
exec((here/'wx_play.py').read_text('utf8').split('with sync_playwright() as pw:')[0])
# Expose the private WeakMap only inside the simulated module, never in the game package.
sources['wx-adapter'] += "\nmodule.exports.simulateFailure = img => {const meta=imageInfo.get(img); meta.loaded=false;meta.failed=true;};"
normal=shim
report=[]
def capture(label):
    shot(p,label)
    assert not faults, faults
def names():
    return p.evaluate('texts.map(t=>t[0])')
def click(s):
    p.evaluate('s=>{clickText(s);tick(2)}',s)
def saved():
    return p.evaluate('save().pets.find(x=>x.mine)')
def setup(w,h,top,bottom,n=3):
    global shim,p
    seedmod="""
  const init=JSON.parse(store[mainKey]),pet=init.pets.find(p=>p.mine);
  pet.name="葵花籽"; pet.keepsakes=['心愿祝福牌','长寿结','金铃铛'];pet.decor=['decor_tree','decor_lamp'];
  pet.offerings=['yarn','mouse','bell','basket','yarn','mouse'].slice(0,NUMBER).map(kind=>({kind,x:330}));
  store[mainKey]=JSON.stringify(init);
""".replace('NUMBER',str(n))
    shim=normal.replace("moduleOf('game');tick();",seedmod+"moduleOf('game');tick();")
    p=boot(w,h,top,bottom,seed=15)
    p.evaluate('tap(143,'+str(top+60 if w<348 else top+23)+');tick(7)')
    click('进屋');p.evaluate('ready()')
    assert '布置' in names(),names()
def tapcell(i,w,h,t,b):
    top=t+42; span=h-b-top; short=span<605; header=47 if short else 60
    side=min(w-22,span-header-(193 if short else 234))
    base=top+header+side;rest=h-b-base
    tw=(w-49)/6
    p.evaluate('([x,y])=>tap(x,y)',[12+i*(tw+5)+tw/2,base+rest*.19+min(56,rest*.225)*.5])
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    for dims,n in [((320,568,20,0),1),((390,844,47,34),3),((430,932,59,34),6)]:
        w,h,t,b=dims
        setup(*dims,n)
        before=saved()
        pantry=p.evaluate('save().inv')
        click('布置');click('双层猫爬架');click('收起');tapcell(0,*dims);tapcell(5,*dims)
        click('取消')
        assert saved()==before
        click('布置');click('双层猫爬架');click('豪华圆床猫窝')
        tapcell(0,*dims)
        capture(str(w)+'-edit-selected')
        tapcell(5,*dims)
        capture(str(w)+'-edit')
        assert saved()==before
        if w==390:
            p.evaluate("window.failWrite=mainKey")
            click('保存')
            assert saved()==before and '取消' in names()
            p.evaluate("window.failWrite=null;tick()")
        click('保存')
        owner=saved()
        assert owner['offerings'][0]['roomSlot']==5 and owner['furnish']=={'A':'cat_tree2','B':'cat_nest2'}
        assert p.evaluate('save().inv')==pantry
        if n==6: assert owner['offerings'][5]['roomSlot']==0
        capture(str(w)+'-custom')
        if n<6:
            click('玩具')
            positions=p.evaluate("moduleOf('furniture').toyPositions(save().pets.find(v=>v.mine).offerings)")
            assert len(set(positions))==n+1 and positions[0]==5
        p.evaluate('events.hide();window.frozen=JSON.stringify(save());tap(30,110);tick(60);events.show();tick()')
        assert p.evaluate('frozen===JSON.stringify(save())') and '布置' in names()
        p.close(); report.append('edit and restore '+str(w))
    setup(390,844,47,34)
    # Simulate damaged images after the subpackage has successfully arrived.
    for key,button,inventory in [('furniture','家具',None),('offerings','玩具','toy'),('bowl','喂食','food')]:
        previous=saved()
        original=p.evaluate('save().inv')
        p.evaluate("""k=>{const a=moduleOf('wx-adapter'); const pic=a.loadImage('assets/v65/'+k+'.webp');
           a.simulateFailure(pic);tick(2)}""",key)
        assert '画面加载失败 · 点击重试' in names(),names()
        if key=='furniture':
            capture('missing-furniture')
            click('画面加载失败 · 点击重试')
        else:
            # Pressing an affected action directly retries its sprite, without spending inventory.
            click(button)
        assert p.evaluate('save().inv')==original and saved()==previous
        p.evaluate('ready()')
        assert p.evaluate("k=>{const a=moduleOf('wx-adapter');return a.isImageReady(a.loadImage('assets/v65/'+k+'.webp'))}",key)
        assert '画面加载失败 · 点击重试' not in names()
    capture('recovered');p.close()
    report.append('3 independent image failures recovered without mutation')
    for w,h,top,bottom in [(320,568,20,0),(390,844,47,34),(430,932,59,34)]:
        shim=normal.replace("moduleOf('game');tick();", """
          const ss=JSON.parse(store[mainKey]);
          const all=moduleOf('coats').SPECIES_LIST;
          ss.pets=S.PLOTS.map((q,i)=>Object.assign(S.mkPet('伙伴'+q.no,all[i%12].key,'memorial','#fff',q.x,q.y,'','',i===0),{plot:q.no}));
          ss.myPetId=ss.pets[0].id;store[mainKey]=JSON.stringify(ss);
          moduleOf('game');tick();
        """)
        p=boot(w,h,top,bottom,seed=1)
        p.evaluate("tap(101,"+str(top+(60 if w<348 else 23))+")")
        capture(str(w)+'-map')
        click('园友名录')
        capture(str(w)+'-directory')
        click('下一页');click('上一页')
        p.evaluate("input('没有这位')")
        click('输入名字或纪念石编号')
        p.evaluate('tick(2)')  # Keyboard resolution completes in a microtask.
        assert '没找到，换个名字或编号试试' in names(),names()
        click('全部')
        p.evaluate("input('伙伴50')")
        click('输入名字或纪念石编号')
        p.evaluate('tick(2)')
        assert '50 号纪念石' in ' '.join(names())
        capture(str(w)+'-search')
        click('前往  ›')
        p.evaluate('tick(350)')
        assert any(t.startswith('伙伴50 ·') for t in names()),names()
        click('进屋')
        assert '布置' not in names()
        p.evaluate('tap(30,'+str(top+60)+');tap(101,'+str(top+(60 if w<348 else 23))+')')
        click('去心愿小屋');p.evaluate('tick(350);')
        capture(str(w)+'-wishes')
        # The first page of 12 portraits is interactive. Select the second animal on the middle shelf.
        p.evaluate("""([w,h,top,b])=>{
          const t=top+90, small=h-b-(top+36)<560, ih=Math.min(w*500/880,h*.36,h-b-(small?124:166)-t-(small?171:185));
          const iw=ih*880/500;
          tap(w/2-.066*iw,t+ih*.25);
        }""",[w,h,top,bottom])
        assert any(t.startswith('伙伴6 ·') for t in names()),names()
        click('祝福');click('愿你安宁');click('全园点灯')
        assert p.evaluate("save().pets[5].counts.wish===1 && save().pets[5].counts.bless===1 && save().pets[0].counts.wish===0 && save().pets.every(p=>p.counts.incense===1)")
        capture(str(w)+'-lit')
        p.close(); report.append('full garden + name search + shelf '+str(w))
    browser.close()
assert not faults, faults
(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
print('PASS',report)
