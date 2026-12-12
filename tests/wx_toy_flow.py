"""Check zero-stock toy interactions on the rendered wx game. Pass an output directory."""
from pathlib import Path
import os,json,sys
from playwright.sync_api import sync_playwright
here=Path(__file__).resolve().parent
exec((here/'wx_play.py').read_text('utf8').split('with sync_playwright() as pw:')[0])
normal=shim
old='--capture-before' in sys.argv
result=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    for n,stock in [(3,0),(0,0),(1,0),(6,0),(6,2),(2,1)]:
        fixture="""
        const data=JSON.parse(store[mainKey]), pet=data.pets.find(p=>p.mine);
        for(let i=0;i<COUNT;i++)moduleOf('furniture').addFloorToy(pet);
        data.inv.toy=STOCK;store[mainKey]=JSON.stringify(data);
        moduleOf('game');tick();
        """.replace("COUNT",str(n)).replace("STOCK",str(stock))
        shim=normal.replace("moduleOf('game');tick();",fixture)
        p=boot(390,844,47,34,seed=1)
        p.evaluate("clickText('小屋');tick(260);clickText('进屋');ready()")
        snap=p.evaluate("JSON.stringify(save())")
        expected=p.evaluate("save().pets.find(p=>p.mine).offerings.map(o=>moduleOf('furniture').OFF_NAMES[o.kind])")
        messages=[]
        for i in range(2 if n and (not stock or n==6) else 1):
            p.evaluate("log.length=0;clickText('玩具');tick(2)")
            msg=p.evaluate("log.at(-1)")
            messages.append(msg)
            if n==3 and not stock and not i:shot(p,'empty-backpack')
            if n and (not stock or n==6):
                assert snap==p.evaluate("JSON.stringify(save())")
                if not old:
                    target=expected[i%n]
                    assert p.evaluate("target=>texts.some(([s])=>s==='正跑向'+target||s==='在玩'+target)",target),(n,stock,msg,target,p.evaluate("texts"))
                    for _ in range(70):
                        if p.evaluate("target=>texts.some(([s])=>s==='在玩'+target)",target):break
                        p.evaluate("tick(2)")
                    else:raise AssertionError((n,stock,target))
                    if n==3 and not i:shot(p,'arrived')
                    assert snap==p.evaluate("JSON.stringify(save())")
            elif not stock:
                assert '用完' in msg and snap==p.evaluate("JSON.stringify(save())")
            else:
                assert p.evaluate("save().inv.toy===0 && save().pets.find(p=>p.mine).offerings.length===3")
        result.append(dict(on_floor=n,in_bag=stock,feedback=messages))
        assert not faults,faults
        p.close()
    browser.close()
(out/'toy-flow.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8')
print('Captured baseline' if old else 'PASS',result)

