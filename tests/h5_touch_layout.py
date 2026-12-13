"""Small viewport touch targets, toast clearance and wish wall hit testing.
Run python -B tests/h5_touch_layout.py --out ../layout-check
"""
import argparse, functools, json, threading
from pathlib import Path
from wish_export import Server, Quiet, fresh, expect, sync_playwright, ROOT

# Closed native details can retain nonzero descendant rectangles. Those controls
# are not rendered; the expanded-picker checks below measure them separately.
VISIBLE = """
function visible(el){
  if(!el.getClientRects().length)return false;
  if(el.checkVisibility && !el.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}))return false;
  if(getComputedStyle(el).visibility!=="visible")return false;
  for(let parent=el.parentElement;parent;parent=parent.parentElement){
    if(parent.tagName==="DETAILS" && !parent.open && !parent.querySelector(":scope > summary")?.contains(el))return false;
  }
  const r=el.getBoundingClientRect();return r.width>0 && r.height>0;
}
function bounds(el){
  const r=el.getBoundingClientRect();return {label:el.id||el.dataset.act||el.textContent.trim().slice(0,60),left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};
}
"""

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
        data=p.locator(s).evaluate_all("elements=>{"+VISIBLE+"""
          return {controls:elements.filter(visible).map(bounds),excluded:elements.filter(el=>!visible(el)).map(el=>el.id||el.textContent.trim().slice(0,40))};}""")
        rects=data['controls']
        check(n,len(rects)>0 and all(r['left']>=-1 and r['right']<=w+1 and r['height']>=43.9 and r['width']>=43.9 for r in rects),data)
    def clear(n,s):
        data=p.locator(s).evaluate_all("elements=>{"+VISIBLE+"""
          const b=bounds(document.querySelector('#toast')),controls=elements.filter(visible).map(bounds);
          return {notice:b,controls,excluded:elements.filter(el=>!visible(el)).map(el=>el.id||el.textContent.trim().slice(0,40)),
            overlaps:controls.filter(r=>!(r.bottom<=b.top||r.top>=b.bottom||r.right<=b.left||r.left>=b.right)),
            inside:b.top>=0 && b.bottom<=innerHeight+1};}""")
        check(n,data['inside'] and not data['overlaps'],data)
    def search_inside(n):
        search=p.locator('#wishSearch');search.scroll_into_view_if_needed()
        r=search.evaluate("el=>{"+VISIBLE+"return bounds(el);}")
        check(n,r['left']>=-1 and r['right']<=w+1 and r['top']>=-1 and r['bottom']<=h+1 and r['height']>=43.9,r)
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
    primary=p.locator('#houseActions [data-act="feed"],#houseActions [data-act="play"]').evaluate_all("elements=>{"+VISIBLE+"return elements.filter(visible).map(bounds);}")
    check('room-primary-position',len(primary)==2,dict(viewport=[w,h],controls=primary))
    if (w,h)==(390,844):
        check('room-primary-first-row-visible',len(primary)==2 and all(r['top']>=0 and r['bottom']<=h+1 for r in primary),primary)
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
    click('#wishPickerSummary')
    check('wish-picker-expanded',p.locator('#wishPicker').evaluate('el=>el.open'))
    size('wish-picker-summary','#wishPickerSummary')
    size('wish-picker-filters','#wishPicker [data-wish-filter]')
    size('wish-picker-choices','#wishPetList .wishPetChoice')
    size('wish-picker-register','#btnWishRegister')
    search_inside('wish-picker-input-inside')
    snap('wish-picker',True)
    target=p.locator('#wishPetList .wishPetChoice').nth(1)
    target_id=target.get_attribute('data-wish-pet')
    target_name=target.locator('.wishPetChoiceName').inner_text()
    click('[data-wish-filter="mine"]')
    expect(p.locator('[data-wish-filter="mine"]')).to_have_attribute('aria-pressed','true')
    mine=p.locator('.wishPetChoiceMeta').all_text_contents()
    check('wish-picker-mine-filter',bool(mine) and all('自家' in text for text in mine),mine)
    click('[data-wish-filter="all"]')
    p.locator('#wishSearch').fill(target_name)
    expect(p.locator('#wishPetList .wishPetChoice')).to_have_count(1)
    expect(p.locator('#btnWishClear')).to_be_visible()
    size('wish-picker-search-controls','#wishPicker [data-wish-filter],#wishPetList .wishPetChoice,#btnWishClear,#btnWishRegister')
    size('wish-picker-clear','#btnWishClear')
    search_inside('wish-picker-search-input-inside')
    snap('wish-picker-search',True)
    click('#btnWishClear')
    expect(p.locator('#wishSearch')).to_have_value('')
    expect(p.locator('#btnWishClear')).to_be_hidden()
    check('wish-picker-clear-restores-list',p.locator('#wishPetList .wishPetChoice').count()>1)
    p.locator('#wishSearch').fill(target_name)
    p.locator('#wishPetList .wishPetChoice').first.click()
    selected=p.evaluate('({open:wishPicker.open,id:String(selPlaque?.id),name:document.getElementById("wishPickerName").textContent,slot:selSlot})')
    check('wish-picker-selects-and-closes',not selected['open'] and selected['id']==target_id and selected['name']==target_name and selected['slot']==-1,selected)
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
    if (w,h)==(320,568):
        p.evaluate('window.scrollTo(0,0)')
        before=p.evaluate('({scroll:window.scrollY,bless:selPlaque.counts.bless||0})')
        p.mouse.move(w/2,h/2);p.mouse.wheel(0,h)
        p.locator('#plaqueInfo .wishOption').first.click(timeout=7000)
        after=p.evaluate('({scroll:window.scrollY,bless:selPlaque.counts.bless||0})')
        check('wish-action-scroll-and-click',after['scroll']>before['scroll'] and after['bless']==before['bless']+1,dict(before=before,after=after))
        snap('wish-action')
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
