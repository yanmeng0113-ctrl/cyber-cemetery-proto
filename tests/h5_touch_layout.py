"""Small viewport touch targets, toast clearance and wish wall hit testing.
Run python -B tests/h5_touch_layout.py --out ../layout-check
"""
import argparse, functools, json, threading
from pathlib import Path
from wish_export import Server, Quiet, fresh, expect, sync_playwright, ROOT

def scene(browser,url,dest,w,h):
    errors=[]
    p=fresh(browser,url,errors)
    p.set_viewport_size(dict(width=w,height=h))
    checks={}
    def check(name,ok,data=True):
        checks[name]=data if ok else dict(failed=True,data=data)
        if not ok: print('FAIL',w,name,data,flush=True)
    def snap(n,full=False):
        p.wait_for_timeout(270)
        p.screenshot(path=dest/f'{w}-{n}.png',full_page=full)
        check(n+'-fits',p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
    def size(n,s):
        rects=p.locator(s).evaluate_all("""buttons=>buttons.map(b=>b.getBoundingClientRect()).filter(b=>b.width&&b.height).map(b=>[b.left,b.right,b.height,b.width])""")
        check(n,len(rects)>0 and all(x>=-1 and r<=w+1 and ht>=43.9 and wd>=43.9 for x,r,ht,wd in rects),rects)
    def clear(n,s):
        ok=p.evaluate("""s=>{let b=document.querySelector('#toast').getBoundingClientRect();
          return b.top>=0 && b.bottom<=innerHeight+1 && Array.from(document.querySelectorAll(s)).every(el=>{
            const r=el.getBoundingClientRect();return !r.width||!r.height||r.bottom<=b.top||r.top>=b.bottom||r.right<=b.left||r.left>=b.right;})}""",s)
        check(n,ok)
    click=lambda s:p.locator(s).click(timeout=7000)
    p.wait_for_function('document.querySelector(".tArt").naturalWidth>0')
    snap('title')
    size('start-buttons','.tBtn')
    check('start-visible',p.evaluate("document.querySelector('#btnTitleLoad').getBoundingClientRect().bottom<=innerHeight"))
    click('#btnTitleMain')
    p.wait_for_function("artReady(avatarPreviews)")
    snap('avatar')
    click('[data-av=a1]')
    click('#btnDrawer')
    snap('bag')
    check('drawer-expanded',p.locator('#btnDrawer').get_attribute('aria-expanded')=='true')
    click('#btnDir')
    snap('directory')
    p.locator('#dirSearch').fill('阿黄')
    snap('search')
    click('#btnDirClose')
    click('#btnMapTop')
    snap('map')
    click('#btnMapClose')
    p.evaluate("""()=>{const pet=S.pets.find(p=>p.species==='cat');pet.mine=true;S.myPetId=pet.id;refreshHUD();window.scrollTo(0,0)}""")
    p.wait_for_selector('#btnHome',state='visible')
    size('park-buttons','#hudBar button')
    snap('park')
    p.evaluate('enterHouse(myHomePet())')
    p.wait_for_function("houseEl.dataset.roomReady==='true'")
    p.evaluate("window.scrollTo(0,0)")
    size('room-buttons','#houseActions button,#btnLeave')
    p.evaluate("feedback('给它添了一碗粮。等它饿了，就会自己走过来吃。')")
    snap('care')
    clear('room-header-and-buttons','#houseActions button,#btnLeave,#houseStats')
    p.evaluate("stopSoul();soulState.mode='idle';drawSoul(housePet)")
    p.wait_for_function('!toastBusy && !toastQ.length',timeout=24000)
    snap('room',True)
    click('#btnFurn')
    snap('editor')
    size('editor-buttons','#toySlots button,#furnList button')
    click('#btnFurnClose')
    click('#btnLeave')
    p.evaluate("enterBlessRoom()")
    p.evaluate("window.scrollTo(0,0)")
    snap('wall')
    point=p.evaluate("""()=>{let a=plaqueRects.find(r=>!r.pet),b=blessCanvas.getBoundingClientRect();
      return [a.slot,(a.x+a.w/2+26)*b.width/880,(a.y+a.h/2)*b.height/500]}""")
    p.locator('#blessCanvas').click(position=dict(x=point[1],y=point[2]))
    check('near-edge-slot',p.evaluate("selSlot")==point[0])
    snap('empty')
    click('#plaqueInfo button')
    snap('form')
    p.locator('#regName').fill('汤圆')
    click('#btnRegister')
    expect(p.locator('#plaqueInfo b')).to_have_text('汤圆')
    click('#btnIncense')
    expect(p.locator('#plaqueInfo')).to_contain_text('暖光 1 炷')
    p.evaluate('window.scrollTo(0,0)')
    snap('lit')
    clear('wall-buttons','#blessRoom button,#plaqueInfo')
    size('bless-buttons','#blessRoom button')
    p.wait_for_function('!toastBusy && !toastQ.length',timeout=24000)
    snap('wish',True)
    check('no-errors',not errors,errors)
    p.context.close()
    return checks

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--out',required=True,type=Path)
    ap.add_argument('--root',type=Path,default=ROOT)
    ap.add_argument('--sizes',nargs='+',default=['320x568','390x844','812x375','1280x800'])
    args=ap.parse_args()
    args.out.mkdir(exist_ok=True,parents=True)
    server=Server(('127.0.0.1',0),functools.partial(Quiet,directory=str(args.root)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    report={}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome')
        for dim in args.sizes:
            w,h=map(int,dim.split('x'))
            print(dim,flush=True)
            report[dim]=scene(browser,f'http://127.0.0.1:{server.server_port}/',args.out,w,h)
            (args.out/'layout.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
        browser.close()
    server.shutdown()
    assert not any(isinstance(v,dict) and v.get('failed') for rec in report.values() for v in rec.values())
if __name__=='__main__':main()
