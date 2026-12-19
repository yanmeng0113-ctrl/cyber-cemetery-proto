"""Play the actual game.js against a local wx shim and real Chromium Canvas.
All storage, clipboard, time, permissions and files are simulated. No server or account.
python -B tests/wx_play.py OUTPUT [--before]
"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root = Path(os.environ.get('GARDEN_WX_ROOT', Path(__file__).resolve().parents[1] / 'wx-minigame')).resolve()
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
before = '--before' in sys.argv
sources = {p.stem:p.read_text('utf8') for p in [*sorted((root/'src').glob('*.js')), root/'game.js']}
shim = r"""
({sources,w,h,top,bottom,seed,badPackage})=>{
 const errors=window.faults=[], store=window.store={}, log=window.log=[], texts=window.texts=[];
 const files=window.files={}, listeners={}, mods={}, q=[];
 let next, now=1797033600000, val='星宝', rand=1903;
 Math.random=()=>((rand=rand*16807%2147483647)/2147483647);
 const RealDate=Date;
 window.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[now]))}static now(){return now}};
 window.requestAnimationFrame=fn=>{next=fn;return 1};
 window.tick=(n=1,dt=50)=>{for(let i=0;i<n;i++){now+=dt;texts.length=0;next(now)}};
 window.changeDay=()=>{now+=86400000;listeners.show?.();tick(3)};
 window.input=v=>val=v;
 window.tap=(x,y)=>{listeners.touch({touches:[{clientX:x,clientY:y}]});tick()};
 window.clickText=(text)=>{const a=texts.find(a=>a[0]===text);if(!a)throw Error('missing '+text+' '+JSON.stringify(texts));tap(a[1],a[2])};
 window.mainKey='star_garden_wx_save_v1';
 window.save=()=>JSON.parse(store[mainKey]||'null');
 window.events=listeners;
 const menu={left:w-96,top:top+4,width:88,height:32,bottom:top+36,right:w-8};
 let main;
 window.wx={
   getWindowInfo:()=>({windowWidth:w,windowHeight:h,pixelRatio:2,safeArea:{top,bottom:h-bottom}}),
   getMenuButtonBoundingClientRect:()=>menu,
   createCanvas:()=>{const c=document.createElement('canvas');
     if(!main){main=c;c.style.width=w+'px';c.style.height=h+'px';document.body.appendChild(c);
       const ctx=c.getContext('2d'), fill=ctx.fillText.bind(ctx),draw=ctx.drawImage.bind(ctx);
       ctx.fillText=(...a)=>{const m=ctx.getTransform();texts.push([String(a[0]),(a[1]*m.a+m.e)/2,(a[2]*m.d+m.f)/2]);fill(...a)};
       ctx.drawImage=(img,...a)=>{if(a.length===8&&(a[0]<0||a[1]<0||a[0]+a[2]>img.width+0.01||a[1]+a[3]>img.height+0.01))errors.push('crop '+img.src+' '+a);draw(img,...a)};
     }
     c.toTempFilePath=o=>{files['tmp.jpg']=c.toDataURL('image/jpeg',.85).split(',')[1];o.success({tempFilePath:'tmp.jpg'})};return c},
   createImage:()=>{const i=new Image();q.push(i);const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
     Object.defineProperty(i,'src',{get(){return d.get.call(i)},set(v){d.set.call(i,files[v]?'data:image/jpeg;base64,'+files[v]:v)}});return i},
   getStorageSync:k=>store[k]||'', setStorageSync:(k,v)=>{if(window.failWrite===k)throw Error('full');store[k]=v},
   loadSubpackage:({name,success,fail})=>{if(badPackage)fail({});else success({})},
   createInnerAudioContext:()=>({play(){log.push('play')},pause(){log.push('pause')},onError(){}}),
   onTouchStart:f=>listeners.touch=f,onShow:f=>listeners.show=f,onHide:f=>listeners.hide=f,
   onNeedPrivacyAuthorization:f=>listeners.privacy=f,
   showToast:o=>log.push(o.title),showModal:o=>{log.push(o.title);o.success({confirm:window.confirmOK!==false})},
   onKeyboardConfirm:f=>listeners.kc=f,onKeyboardComplete:f=>listeners.ke=f,offKeyboardConfirm(){},offKeyboardComplete(){},
   hideKeyboard(){},showKeyboard:o=>listeners.kc({value:val.slice(0,o.maxLength)}),
   env:{USER_DATA_PATH:'wxfile://usr'},
   chooseMedia:o=>o.success({tempFiles:[{tempFilePath:'assets/v65/cover.jpg'}]}),
   getFileSystemManager:()=>({writeFileSync(k,v){if(window.noSpace)throw Error('full');files[k]=v},
    readFileSync(k){if(!files[k])throw Error('missing');return files[k]},saveFileSync(a,b){files[b]=files[a];return b},
    unlinkSync(k){delete files[k]}}),
   setClipboardData:o=>{window.clip=o.data;o.success({})},getClipboardData:o=>o.success({data:window.clip}),
 };
 window.ready=async()=>{for(const i of [...q])await i.decode().catch(()=>{});tick(2)};
 window.moduleOf=function load(key){
    key=key.split('/').pop().replace(/\.js$/,''); if(mods[key])return mods[key].exports;
    const mod=mods[key]={exports:{}};new Function('require','module','exports',sources[key]+'\n//# sourceURL='+key+'.js')(load,mod,mod.exports);return mod.exports;
 };
 const state=moduleOf('state');window.S=state;
 if(seed){const s=state.normalizeState(null);s.avatarChosen=true;
   for(let i=0;i<seed;i++){const p=state.mkPet('小园'+(i+1),'cat',i?'prereg':'memorial','#fff',0,0,'','希望你每天都开心。',true);
      if(!i){p.plot=25;s.myPetId=p.id} s.pets.push(p)}
   store[mainKey]=JSON.stringify(s)}
 moduleOf('game');tick();
 const cap=document.createElement('div');cap.style.cssText='position:absolute;border:1px solid #ffffff90;box-sizing:border-box;border-radius:20px;color:white;background:#16181964;text-align:center;font:600 16px/30px sans-serif;left:'+menu.left+'px;top:'+menu.top+'px;width:88px;height:32px';cap.innerText='···    |    ◎';document.body.appendChild(cap);
}
"""
def boot(w=390,h=844,top=47,bottom=34,seed=0,bad=False,shim_source=None):
    p=browser.new_page(viewport=dict(width=w,height=h),device_scale_factor=1,has_touch=True)
    p.on('pageerror',lambda err: faults.append(str(err)))
    def serve(route):
        path=(root/route.request.url.split('garden.local/')[-1]).resolve()
        if path.is_relative_to(root) and path.is_file():
            route.fulfill(path=path)
        elif path==root:
            route.fulfill(content_type='text/html',body='<meta charset="utf-8"><style>body{margin:0;overflow:hidden}</style>')
        else:
            faults.append(route.request.url); route.abort()
    p.route('**/*',serve)
    p.goto('http://garden.local/')
    p.evaluate(shim_source or shim,dict(sources=sources,w=w,h=h,top=top,bottom=bottom,seed=seed,badPackage=bad))
    p.evaluate('ready()')
    return p
def shot(p,name):
    p.evaluate('ready()')
    p.screenshot(path=out/(name+'.png'))
    faults.extend(p.evaluate('faults.splice(0)'))
def start():
    for w,h,t,b in [(320,568,20,0),(390,844,47,34),(430,932,59,34)]:
        p=boot(w,h,t,b)
        shot(p,f'{w}-title')
        p.evaluate("clickText('进入星星小园')")
        shot(p,f'{w}-park')
        p.close()
    if before: return
    p=boot(seed=15)
    p.evaluate("const spot=texts.find(t=>t[0]==='小园1');tap(spot[1],spot[2]+38);tick(10)")
    shot(p,'selected')
    p.evaluate("clickText('进屋')")
    shot(p,'room')
    p.evaluate("clickText('花色')")
    shot(p,'coats')
    assert p.evaluate("texts.some(t=>t[0].includes('品种与花色'))")
    print('PASS title/park 320, 390, 430 and seeded house/picker',flush=True)
    p.close()
faults=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    start()
    if not before:
        exec((Path(__file__).parent/'wx_cases.py').read_text('utf8'))
        from wx_privacy_play import verify_privacy
        verify_privacy(boot,shim,out)
    browser.close()
    assert not faults, faults[:10]
    print('Canvas + wx shim PASS',flush=True)

