"""Run real game.js + Canvas, with WeChat consent/clipboard/photo simulated in memory.
Usage: python -B tests/wx_privacy_play.py /tmp/isolated-privacy-evidence
"""
import os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout

before_boot = r"""
 const activity=window.activity=[], trace=window.privacyTrace=[];
 const image=wx.createImage;
 wx.createImage=()=>{const i=image();if(activity.includes('chooseMedia:agree')){
   i.addEventListener('load',()=>trace.push('selected image loaded'));
   i.addEventListener('error',()=>trace.push('selected image failed to load'));
 }return i;};
 const fileSystem=wx.getFileSystemManager;
 wx.getFileSystemManager=()=>{const fs=fileSystem(),save=fs.saveFileSync;
   fs.saveFileSync=(...a)=>{const result=save(...a);trace.push('synthetic photo written');return result;};
   return fs;};
 wx.onTouchEnd = f => listeners.end=f; wx.onTouchCancel=f=>listeners.cancel=f;
 wx.openPrivacyContract = o => {activity.push('contract');window.closeGuide=()=>o.success({});};
 window.contacts=(x,y)=>{const t={clientX:x,clientY:y,identifier:7};listeners.touch({touches:[t]});
   listeners.end({touches:[],changedTouches:[t]});};
 for(const name of ['chooseMedia','setClipboardData','getClipboardData']){
   const api=wx[name];wx[name]=o=>{
     activity.push(name+':request');
     listeners.privacy(({event})=>{
       activity.push(name+':'+event);
       if(event==='agree'){trace.push(name+':host invoked');api({...o,success:r=>{
         trace.push(name+':host success');o.success(r);
       }});}
       if(event==='disagree') o.fail({errMsg:name+':fail privacy permission is not authorized'});
     });
   };
 }
"""
needle = " moduleOf('game');tick();"
def touch(p, label):
    p.evaluate("""label => {
      const row=texts.find(t=>t[0]===label);
      if(!row)throw Error('Control not found: '+label+'; '+texts.map(t=>t[0]));
      contacts(row[1],row[2]);tick();
    }""", label)
def wait_for_prompt(p, api):
    p.wait_for_function("name=>activity.includes(name+':request')",arg=api,polling=50,timeout=30000)
    # Get the resulting drawn controls, without advancing additional empty frames.
    p.evaluate("if (!texts.some(t=>t[0]==='同意并继续')) tick()")
    assert p.evaluate("texts.some(t=>t[0]==='同意并继续')")
    assert p.evaluate("a=>activity.includes(a+':exposureAuthorization')",api)
def redraw(p):
    p.evaluate("tick(3)")
def idle(p):
    p.evaluate("new Promise(resolve=>setTimeout(resolve,10))")
    redraw(p)
def verify_privacy(boot, shim, out):
    assert needle in shim
    hook=shim.replace(needle,before_boot+needle)
    p=boot(375,667,24,16,seed=1,shim_source=hook)
    # Real memorial selection and camera control, using synthetic pre-seeded pet.
    touch(p,'小屋');p.evaluate('tick(18)');touch(p,'进屋');p.evaluate('ready()')
    original=p.evaluate("JSON.stringify(store)"); p.evaluate("window.originalFiles=JSON.stringify(files)")
    touch(p,'照片');wait_for_prompt(p,'chooseMedia')
    p.screenshot(path=out/'privacy-375x667.png')
    touch(p,'《星星爱宠小园隐私保护指引》')
    assert p.evaluate("activity.filter(s=>s==='contract').length===1 && !activity.includes('chooseMedia:agree')")
    p.evaluate('closeGuide();tick()');touch(p,'暂不使用');idle(p)
    assert p.evaluate("JSON.stringify(files)===originalFiles && activity.includes('chooseMedia:disagree')")
    assert p.evaluate("JSON.stringify(store)") == original
    touch(p,'照片');wait_for_prompt(p,'chooseMedia');touch(p,'同意并继续')
    # Game time and RAF belong to this deterministic fixture. Chromium's test
    # polling must not use the game's reserved RAF slot to wait for decoding.
    assert p.evaluate("activity.at(-1)==='chooseMedia:agree' && privacyTrace.includes('chooseMedia:host success')")
    try:
        p.wait_for_function("()=>{tick(1,0);return save().pets.some(p=>!!p.photoPath)}",
                            polling=50,timeout=30000)
    except PlaywrightTimeout as err:
        # Only phase names/counts from this entirely synthetic context.
        diag=p.evaluate("()=>({events:activity,phases:privacyTrace,toasts:log.slice(-5),files:Object.keys(files).length,hasPath:save().pets.some(p=>!!p.photoPath)})")
        raise AssertionError(f'Photo was not committed after an explicit user tap: {diag}') from err
    assert p.evaluate("Object.keys(files).length>0 && privacyTrace.includes('synthetic photo written')")
    p.close()
    # Fresh independent browser context: clipboard export/import through the save menu.
    p=boot(375,667,24,16,shim_source=hook)
    touch(p,'进入星星小园');touch(p,'存档')
    before=p.evaluate('JSON.stringify(store)')
    touch(p,'导出');wait_for_prompt(p,'setClipboardData');touch(p,'暂不使用');idle(p)
    assert p.evaluate("window.clip===undefined && activity.includes('setClipboardData:disagree')")
    touch(p,'导出');wait_for_prompt(p,'setClipboardData');touch(p,'同意并继续');idle(p)
    assert p.evaluate("!!window.clip && !!JSON.parse(window.clip).pets")
    # A distinguishable, synthetic clipboard proves privacy consent alone
    # cannot replace a save; the existing, separate in-game confirmation must allow it.
    p.evaluate("const imported=JSON.parse(clip);imported.inv.flower=37;window.clip=JSON.stringify(imported)")
    touch(p,'存档')  # A successful export closes the sheet in the real game.
    touch(p,'导入');wait_for_prompt(p,'getClipboardData');touch(p,'暂不使用');idle(p)
    assert p.evaluate("activity.includes('getClipboardData:disagree') && !log.includes('确认替换当前园子？')")
    assert p.evaluate('JSON.stringify(store)') == before
    p.evaluate('window.confirmOK=false')
    touch(p,'导入');wait_for_prompt(p,'getClipboardData');touch(p,'同意并继续');idle(p)
    assert p.evaluate("activity.includes('getClipboardData:agree') && log.includes('确认替换当前园子？')")
    assert p.evaluate('JSON.stringify(store)') == before
    p.evaluate('window.confirmOK=true')
    touch(p,'导入');wait_for_prompt(p,'getClipboardData');touch(p,'同意并继续');idle(p)
    assert p.evaluate("save().inv.flower===37 && JSON.parse(store.star_garden_wx_before_import_v1).inv.flower!==37")
    assert not p.evaluate('faults'),p.evaluate('faults');p.close()
    print('PASS real game Canvas / isolated wx shim / 375x667: photo guide, decline, accept, export/import decline and agree; no cross-context state')

if __name__ == '__main__':
    out=Path(sys.argv[1]).resolve()
    fixture=Path(__file__).with_name('wx_play.py')
    ns={'__file__':str(fixture)}
    exec(fixture.read_text('utf8').split('with sync_playwright() as pw:')[0],ns)
    with sync_playwright() as pw:
        opts={'headless':True}
        if os.environ.get('CHROMIUM_PATH'): opts['executable_path']=os.environ['CHROMIUM_PATH']
        browser=pw.chromium.launch(**opts);ns['browser']=browser
        verify_privacy(ns['boot'],ns['shim'],out)
        assert not ns['faults'],ns['faults']
        browser.close()
