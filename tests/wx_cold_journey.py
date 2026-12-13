"""Play the release scripts with the existing offline wx + Canvas shim, with simulated process restarts."""
import sys, os, json, hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright
here = Path(__file__).resolve().parent
exec((here/'wx_play.py').read_text('utf8').split('with sync_playwright() as pw:')[0])
base=shim.replace("onShow:f=>listeners.show=f","onShow:f=>{const prev=listeners.show;listeners.show=()=>{if(prev)prev();f()}}")
logbook=[]
def launch(dims,persisted=None,day=0,delay=False):
    global shim,p,w,h,t,b
    w,h,t,b=dims
    shim=base.replace("moduleOf('game');tick();","Object.assign(store,"+json.dumps(persisted or {})+");now+="+str(day*86400000)+";moduleOf('game');tick();")
    if delay:shim=shim.replace("if(badPackage)fail({});else success({})","(window.downloads ||= {})[name]={ok:success,fail:fail}")
    p=boot(*dims)
    p.evaluate("()=>{window.taps=0;const f=events.touch;events.touch=e=>{taps++;return f(e)}}")
def r(js,arg=None):return p.evaluate(js,arg)
def tick(n=3):r("n=>tick(n)",n)
def labels():return r("texts.map(t=>t[0])")
def tap(x,y):r("([x,y])=>{tap(x,y);tick(2)}",[x,y])
def click(txt):r("s=>{clickText(s);tick(2)}",txt)
def pic(name):shot(p,name);assert not faults, faults
def owner():return r("save().pets.find(a=>a.mine)")
def room():
    data=owner()
    return {k:data.get(k) for k in ['name','plot','species','coat','furnish','offerings','outfit','birthday','bowl']}
def fill(lead,s):
    r("([lead,s])=>{input(s);clickText(texts.find(t=>t[0].startsWith(lead))[0])}",[lead,s]);tick()
def slot(i):
    xy=r("""i=>{const pts=texts.filter(t=>t[0]===String(i)); const a=pts.sort((a,b)=>b[2]-a[2])[0];return a.slice(1)}""",i)
    tap(*xy)
def finish(msg):
    d=r("JSON.parse(JSON.stringify(store))")
    assert not r("faults"),r("faults")
    logbook.append(dict(step=msg,screen=[w,h],touches=r("taps"),day=r("save()?.checkin.total"),screen_files=len(list(out.glob("*.png")))))
    print("PASS",logbook[-1],flush=True)
    p.close()
    return d
def waitLabel(text,limit=75):
    for i in range(limit):
        if text in labels(): return
        tick(4)
    raise AssertionError((text,labels()))
def run():
    launch((375,667,20,0),delay=True)
    assert r("save()===null && !window.downloads")
    pic("01-first")
    click("进入星星小园")
    assert r("save().checkin.total===1")
    assert r("downloads.extras && !downloads.coats && !log.includes('play')")
    pic("02-delayed")
    r("downloads.extras.ok({});tick(3)")
    assert r("log.filter(x=>x==='play').length===1")
    click("选个空位"); waitLabel("登记");click("登记")
    fill("点击输入","奶糖和小熊一起看星星");fill("点击填写生日","2024-02-29")
    pic("03-register")
    click("过彩虹桥并安家");waitLabel("进屋")
    click("首灯免费");click("献花")
    assert r("!downloads.coats")
    click("进屋");r("ready()")
    r("downloads.coats.fail({});tick(3)")
    a=next(s for s in labels() if "重试" in s)
    pic("04-coat-fallback")
    click(a);r("downloads.coats.ok({});tick(4)");r("ready()")
    assert not any("重试" in s for s in labels())
    click("玩具");click("玩具");click("玩具");click("配饰")
    pic("04-arrival")
    assert len(owner()["offerings"])==3
    pantry=r("save().inv")
    click("布置");slot(1);slot(6);slot(2);slot(3)
    click("双层猫爬架"); click("豪华圆床猫窝")
    pic("05-editor")
    r("events.hide();events.touch({touches:[{clientX:318,clientY:78}]});tick(40);events.show();tick(2)")
    assert "保存" in labels() and r("save().inv")==pantry and (owner()["offerings"][0]["roomSlot"]==0)
    click("保存")
    assert [o['roomSlot'] for o in owner()['offerings']]==[5,2,1] and owner()['furnish']==dict(A='cat_tree2',B='cat_nest2')
    assert r("save().inv")==pantry
    click("喂食");tick(85);assert owner()['bowl']==0
    pic("06-placed")
    expect=room(); pantry=r("save().inv")
    tap(30,t+60);click("音乐")
    assert r("save().muted===true")
    data=finish("cold launch, delayed extras, failed coats and retry, register, arrange, suspend, feed and mute")
    launch((393,852,59,34), data)
    assert "进入星星小园" not in labels()
    assert r("save().muted && !log.includes('play')") and room()==expect and r("save().inv")==pantry
    click("小屋");waitLabel("进屋");click("进屋");r("ready()")
    pic("07-reopen")
    assert room()==expect
    click("布置");slot(6);slot(1);click("收起")
    r("events.hide();changeDay();tick(5);events.show();tick(3)")
    assert r("save().checkin.total")==2 and "保存" in labels()
    click("取消");assert room()==expect
    click("布置");click("收起")
    r("window.failWrite=mainKey")
    click("保存");assert room()==expect and "保存" in labels()
    pic("08-fail-safe")
    r("window.failWrite=null;tick(2)")
    click("保存");assert owner()['furnish']==dict(A="none",B="cat_nest2")
    expect=room()
    tap(30,t+60);click("存档");click("导出")
    p.wait_for_function("window.clip?.length>20",timeout=4500);tick()
    backup=r("clip")
    assert json.loads(backup)["pets"][-1]["offerings"]==expect["offerings"]
    click("音乐"); assert not r("save().muted")
    data=finish("cold reload across screens, mute, next-day resume twice, cancel, write failure, retry and export")
    key="star_garden_wx_save_v1";data[key]='{broken'
    launch((360,740,26,12),data,1)
    assert r("log.some(v=>v.includes('本机备份恢复'))"),r('log')
    click("小屋");waitLabel("进屋");click("进屋");r("ready()");pic("09-backup")
    assert room()==expect,(room(),expect)
    assert r("save().checkin.total===2")
    data=finish("corrupt primary save, new process fallback to prior backup")
    launch((320,568,20,0),day=1)
    click("进入星星小园");click("存档");r("s=>{window.clip=s}",backup)
    click("导入");p.wait_for_function("save().pets.length===7",timeout=4500);tick(3)
    assert room()==expect and r("save().checkin.total===2")
    click("小屋");waitLabel("进屋");click("进屋");r("ready()");pic("10-import")
    click("布置");slot(6);slot(5);click("保存")
    assert owner()["offerings"][0]["roomSlot"]==4
    expect=room()
    data=finish("fresh profile, clipboard restore and re-edit on a small screen")
    launch((430,932,59,34),data,1)
    click("小屋");waitLabel("进屋");click("进屋");r("ready()")
    assert room()==expect and r("save().checkin.total===2")
    click("布置");pic("11-final");click("取消")
    finish("last clean restart, layout and check-in persisted")
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    try:run()
    except Exception:
        print("last drawing",labels()[-35:],r("log.slice(-6)"))
        pic("failed")
        raise
    finally:browser.close()
(out/'journey.json').write_text(json.dumps(dict(sessions=logbook,errors=faults,files={k:hashlib.sha256(v.encode()).hexdigest() for k,v in sources.items()},environment="Chromium real Canvas, wx methods and cold-start storage simulated, no real account"),ensure_ascii=False,indent=2),'utf8')

