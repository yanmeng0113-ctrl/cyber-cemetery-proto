"""Canvas UI edge-hit and small-screen review; storage and account remain simulated."""
from pathlib import Path
from playwright.sync_api import sync_playwright
here=Path(__file__).resolve().parent
exec((here/'wx_play.py').read_text('utf8').split('with sync_playwright() as pw:')[0])
report=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True)
    for w,h,t,b in [(320,568,20,0),(390,844,47,34),(430,932,59,34)]:
        p=boot(w,h,t,b,seed=15)
        top=t+44 if w==320 else t+6
        frozen=p.evaluate('JSON.stringify(save())')
        # HUD edge belongs to map, while the neighbour retains its own centre.
        p.evaluate('y=>tap(80,y)',top+24)
        assert p.evaluate("texts.some(v=>v[0]==='全园地图')")
        shot(p,str(w)+'-map')
        p.evaluate("clickText('园友名录')")
        shot(p,str(w)+'-directory')
        p.evaluate("clickText('地图')")
        # Outside the 36px artwork, inside the accessible 44px target.
        p.evaluate('y=>tap(13,y)',t+26)
        assert not p.evaluate("texts.some(v=>v[0]==='全园地图')")
        assert p.evaluate('JSON.stringify(save())')==frozen
        p.evaluate('y=>tap(101,y)',top+24)
        p.evaluate("clickText('去心愿小屋');tick(350)")
        assert p.evaluate("texts.some(v=>v[0]==='心愿小屋')")
        shot(p,str(w)+'-wish')
        p.evaluate("clickText('下一页')")
        shot(p,str(w)+'-wish-page2')
        p.close()
        p=boot(w,h,t,b)
        p.evaluate("clickText('进入星星小园');clickText('选个空位');tick(60);clickText('登记')")
        shot(p,str(w)+'-registration')
        my=max(t+44,(h-374)/2)
        # Seven pixels beside the 30px close artwork still closes the dialog.
        p.evaluate('([x,y])=>tap(x,y)',[w-22,my+27])
        assert not p.evaluate("texts.some(v=>v[0].startsWith('登记到'))")
        p.close()
        report.append(dict(width=w,edge_hits='PASS',screens='map/directory/wish/page2/registration'))
    browser.close()
assert not faults,faults
(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
print('PASS',report)
