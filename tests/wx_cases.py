# Executed from wx_play.py in its isolated Playwright session.
def click(label):
    p.evaluate("s=>clickText(s)",label)
    p.evaluate("tick(2)")
def tap(x,y):
    p.evaluate("([x,y])=>tap(x,y)",[x,y])
    p.evaluate("tick(2)")
def run(js):
    return p.evaluate(js)
def check(js):
    assert run(js), (js,run('[log.slice(-4),texts.map(t=>t[0])]'))
def draw(name):
    shot(p,name)
def fill(starts,v):
    p.evaluate("([s,v])=>{input(v);clickText(texts.find(t=>t[0].startsWith(s))[0])}",[starts,v])
    p.evaluate("tick(2)")
def wait_save(js):
    p.wait_for_function(js,timeout=6500)
    run('tick(3)')
def finish():
    faults.extend(run('faults'))
    p.close()

# Actual taps through registration, validation and the ceremony, no seed data.
p=boot(320,568,20,0)
tap(190,382)
click('进入星星小园')
check("save().avatar==='a3' && save().checkin.total===1")
click('选个空位')
run('tick(55)')
click('登记')
click('过彩虹桥并安家')
check("log.at(-1).includes('名字')")
fill('点击输入','小雨')
fill('点击填写生日','2025-02-29')
click('过彩虹桥并安家')
check("log.at(-1).includes('有效生日')")
fill('生日','2024-02-29')
click('兔')
draw('register')
click('过彩虹桥并安家')
check("save().pets.at(-1).name==='小雨' && save().pets.at(-1).plot>0")
run('tick(41)')
draw('ceremony')
run('tick(115)')
click('首灯免费')
check('save().inv.starLamp===5 && save().pets.at(-1).counts.starLamp===1')
click('点灯')
click('献花')
check("save().pets.at(-1).counts.starLamp===2 && save().inv.flower===4 && save().inv.starLamp===4")
draw('lamp')
click('进屋')
run('ready()')
click('喂食')
check("save().inv.food===4 && save().inv.starLamp===7 && save().inv.flower===7 && save().pets.at(-1).bowl===1")
run('tick(22)')
check('save().pets.at(-1).bowl===0')
for i in range(4): click('玩具')
check('save().pets.at(-1).offerings.length===4 && save().inv.toy===0')
click('家具')
for i in range(6):
    click('配饰')
    check('save().pets.at(-1).outfit===moduleOf("coats").OUTFIT_LIST['+str(i+1)+']')
draw('320-room')
click('照片')
wait_save("save().pets.at(-1).photoPath")
draw('photo')
run("window.photoBefore=save().pets.at(-1).photoPath;window.failWrite=mainKey")
click('照片')
wait_save("log.at(-1).includes('保留原照片')")
check('save().pets.at(-1).photoPath===photoBefore && !!files[photoBefore]')
run('window.failWrite=null; tick()')
tap(160,122)
tap(30,78)
run('changeDay();changeDay();tick(4)')
check('save().checkin.total===3 && save().pets.at(-1).stoneTier===1')
tap(227,80)
draw('save')
click('导出')
wait_save('window.clip && JSON.parse(clip).pets.at(-1).photo')
check("!clip.includes('wxfile:') && JSON.parse(clip).pets.at(-1).photo.startsWith('data:image/jpeg;base64,')")
portable=run('clip')
finish()
print('PASS first visit, invalid name/date, leap birthday, crossing, lamp, flower, food, toys, six outfits, photo rollback, check-in, portable export',flush=True)

# Fresh independent device. Simulated clipboard + photo filesystem.
p=boot()
click('进入星星小园')
tap(227,70)
run("window.original=store[mainKey];window.clip='{}'")
click('导入')
check('store[mainKey]===original')
p.evaluate("raw=>{window.clip=raw;window.confirmOK=false}",portable)
click('导入')
check('store[mainKey]===original')
run("window.confirmOK=true;window.noSpace=true")
click('导入')
check('store[mainKey]===original && Object.keys(files).length===0')
run('window.noSpace=false;window.failWrite=mainKey;log.length=0')
click('导入')
wait_save("log.some(e=>e.includes('未替换'))")
check("store[mainKey]===original && Object.keys(files).length===0")
run('window.failWrite=null;tick()')
click('导入')
wait_save('save().pets.length===7')
check("save().pets.at(-1).name==='小雨' && !!files[save().pets.at(-1).photoPath]")
tap(227,70)
click('恢复上一次导入前的园子')
wait_save('save().pets.length===6')
check('!save().myPetId')
finish()
print('PASS invalid / canceled / no-space / write failure / cross-device photo import / local restore',flush=True)

# All 149 real choice buttons reached through the picker, including second pages.
p=boot(seed=15)
tap(143,70)
run("tick(4)")
click('进屋')
click('花色')
species=run('moduleOf("coats").SPECIES_LIST.map(s=>[s.label,moduleOf("coats").getSpeciesCoats(s.key).map(o=>o.key)])')
tested=[]
for label,keys in species:
    click(label)
    for i,key in enumerate(keys):
        if i==24: click('下一页')
        if i%24==0:
            run('ready()')
            if label in ('猫','狗','蛇','鸟'):draw('palette-'+label+'-'+str(i//24+1))
        x=27+((i%6)+0.5)*56
        y=207+114+((i%24)//6)*64+24
        tap(x,y)
        assert run('save().pets[6].coat')==key,(label,i,key,run('save().pets[6].coat'))
        tested.append(key)
assert len(set(tested))==149
tap(349,234)
draw('snake-room')
tap(30,107)
tap(101,70)
draw('map')
click('去心愿小屋')
run('tick(350)')
draw('wish-1')
click('下一页')
draw('wish-2')
check("texts.some(t=>t[0].startsWith('小园13'))")
click('祝福')
click('平平安安')
click('祝福')
click('全园点灯')
click('全园点灯')
check("save().pets[18].counts.wish===1 && save().pets[18].counts.bless===1 && save().pets[18].blessWish==='平平安安' && save().pets[0].counts.wish===0 && save().pets.every(p=>p.counts.incense===1)")
click('过彩虹桥')
run('tick(165)')
check("save().pets[18].status==='memorial' && new Set(save().pets.filter(p=>p.status==='memorial').map(p=>p.plot)).size===8")
finish()
print('PASS 149/149 coats, all 12 species, wish wall page 2, daily blessings, preregistered pet ceremony',flush=True)

p=boot()
click('进入星星小园')
click('选个空位')
run('tick(45)')
click('登记')
fill('点击输入','还在身边')
click('预登记（还在身边）')
click('完成预登记')
check("save().pets.at(-1).status==='prereg' && !save().pets.at(-1).plot")
draw('prereg')
tap(30,107)
tap(101,70)
click('去心愿小屋')
tap(160,415)
run('tick(310)')
check("!texts.some(t=>t[0]==='祝福')")
finish()
print('PASS direct preregistration and changing destination cancels auto-entry',flush=True)
p=boot(bad=True)
check("!texts.some(t=>t[0].includes('素材未加载'))")
click('进入星星小园')
draw('package-failure')
check("texts.some(t=>t[0].includes('素材未加载'))")
check('save().avatarChosen')
click('地图')
check("texts.some(t=>t[0]==='全园地图')")
finish()
print('PASS simulated package outage; core game remains playable',flush=True)

# Render all four directions for all four avatars with the real runtime compositor.
p=boot()
run('''async()=>{
document.querySelector("div").style.display="none";
const g=document.querySelector("canvas").getContext("2d"),draw=moduleOf("scene").drawAvatarFrame;
g.setTransform(2,0,0,2,0,0);g.fillStyle="#f4f0e2";g.fillRect(0,0,390,844);
for (let a=0;a<4;a++) {
 const id="a"+(a+1),img=moduleOf("wx-adapter").loadImage("assets/v65/avatars/"+id+".webp");
 await img.decode();
 for(let i=0;i<16;i++) {
  const key=["down","left","right","up"][i>>2]+"_"+i%4;
  draw(g,img,id,key,34+(i%6)*64,87+(a*3+Math.floor(i/6))*67,69);
 }
}
}''')
p.screenshot(path=out/'avatar-poses.png')
finish()
print('PASS avatar renderer 64 poses',flush=True)

# Import a crowded park through UI. Refuse the 51st ceremony without overwriting plot 1.
p=boot()
click('进入星星小园')
tap(227,70)
run('''()=>{
const s=save();
s.pets=S.PLOTS.map(pl=>Object.assign(S.mkPet('伙伴'+pl.no,'cat','memorial','#fff',pl.x,pl.y,'',''),{plot:pl.no}));
const owner=S.mkPet('小园','dog','prereg','#fff',0,0,'','',true);
s.pets.push(owner);s.myPetId=owner.id;window.clip=JSON.stringify(s);
}''')
click('导入')
wait_save('save().pets.length===51')
tap(143,70)
run('tick(320)')
click('过彩虹桥')
check("save().pets.at(-1).status==='prereg' && log.at(-1).includes('已满')")
check("new Set(save().pets.slice(0,50).map(p=>p.plot)).size===50")
tap(30,107)
tap(101,70)
draw('full-map')
# Map tap plot 50 at bottom edge; a guest cannot edit the host photo.
run('''()=>{const pl=S.PLOTS.at(-1);tap(16+pl.x/4800*358,844/2-16-358/3+pl.y/3200*358*2/3);tick(230)}''')
draw('bottom-plot')
click('进屋')
check("!texts.some(t=>['照片','家具','花色','配饰'].includes(t[0]))")
draw('guest-room')
finish()
print('PASS full park, 51st ceremony refused, bottom plot and guest controls',flush=True)
