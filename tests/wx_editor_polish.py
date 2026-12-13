"""Real Canvas, isolated wx fixture. No account, server, installed dependency or real save.

python -B tests/wx_editor_polish.py OUTPUT
"""
from pathlib import Path
import json, sys
from playwright.sync_api import sync_playwright

here=Path(__file__).resolve().parent
exec((here/'wx_play.py').read_text('utf8').split('with sync_playwright() as pw:')[0])
sources['room-editor'] += '''
const realEditor=module.exports.drawLayout;
module.exports.drawLayout=function(...args) {
  window.editorDraft=args[3];window.editorView=args[1];
  return realEditor(...args);
};
'''
original=shim
results=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    for w,h,t,b in [(320,568,20,0),(390,844,47,34),(430,932,59,34)]:
        shim=original.replace("moduleOf('game');tick();", '''
const st=JSON.parse(store[mainKey]), owner=st.pets.find(v=>v.mine);
owner.offerings=['yarn','mouse','bell','basket','yarn','mouse'].map(kind=>({kind,x:330}));
owner.decor=['decor_tree','decor_lamp'];
store[mainKey]=JSON.stringify(st);moduleOf('game');tick();
''')
        p=boot(w,h,t,b,seed=15)
        p.evaluate('tap(143,'+str(t+60 if w<348 else t+23)+');tick(7);clickText("进屋");ready()')
        p.evaluate('clickText("布置")')
        initial=p.evaluate('JSON.stringify(save())')
        # Number badges share the same logical slot as the sprite beneath them.
        for slot in range(6):
            p.evaluate('''slot=>{
              const v=editorView, top=v.menuBottom+6,bottom=v.h-v.safeBottom;
              const short=bottom-top<605,header=short?47:60;
              const side=Math.max(86,Math.min(v.w-22,bottom-top-header-(short?193:234)));
              const [x,y]=moduleOf('furniture').TOY_SLOTS[slot];
              editorDraft.selected=-1;tick();
              tap(v.w/2-side/2+(x+36)*side/880,top+header+(y-54)*side/880);
            }''',slot)
            assert p.evaluate('editorDraft.selected')==slot,(w,slot)
        shot(p,str(w)+'-six-selected')
        # A tap 19px above a tiny first-row sprite still selects it on 320px screens.
        p.evaluate('''()=>{
          const v=editorView,top=v.menuBottom+6,span=v.h-v.safeBottom-top;
          const short=span<605,header=short?47:60;
          const side=Math.max(86,Math.min(v.w-22,span-header-(short?193:234)));
          editorDraft.selected=-1;tick();
          tap(v.w/2-side/2+316*side/880,top+header+670*side/880-19);
        }''')
        assert p.evaluate('editorDraft.selected')==0,w
        # Swap through the actual numbered on-screen buttons, then preserve cancel semantics.
        p.evaluate('''()=>{
          const v=editorView,top=v.menuBottom+6,span=v.h-v.safeBottom-top;
          const short=span<605,header=short?47:60;
          const side=Math.max(86,Math.min(v.w-22,span-header-(short?193:234)));
          const base=top+header+side,rest=v.h-v.safeBottom-base,tw=(v.w-49)/6;
          tap(12+5*(tw+5)+tw/2,base+rest*.19+Math.min(56,rest*.225)/2);
        }''')
        assert p.evaluate('editorDraft.pet.offerings[0].roomSlot')==5
        assert p.evaluate('editorDraft.pet.offerings[5].roomSlot')==0
        assert p.evaluate('JSON.stringify(save())')==initial
        shot(p,str(w)+'-six-swapped')
        p.evaluate('clickText("取消")')
        assert p.evaluate('JSON.stringify(save())')==initial
        assert not faults,faults
        results.append(dict(width=w,number_badges_selected=6,expanded_touch=True,swap=True,cancel_preserved=True))
        p.close()
    browser.close()
(out/'editor-polish-report.json').write_text(json.dumps(dict(results=results,faults=faults,limitations='Headless real Canvas with isolated wx fixtures; no WeChat real device.'),ensure_ascii=False,indent=2),'utf8')
print('PASS',results)
