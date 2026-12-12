"""Real Chromium Canvas; in-memory wx, generated saves, no live account."""
from pathlib import Path
import os,sys,json
source=Path(__file__).with_name('wx_play.py')
exec(source.read_text('utf8').split('with sync_playwright() as pw:')[0])
report=[]
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True)
 for w,h,t,b in [(320,568,20,0),(390,844,47,34),(430,932,59,34)]:
  p=boot(w,h,t,b)
  p.evaluate("clickText('进入星星小园');clickText('背包')")
  assert p.evaluate("texts.some(t=>t[0]==='背包 · 任务与奖励')")
  shot(p,f'{w}-rewards')
  before=p.evaluate('save().inv')
  p.evaluate("window.failWrite=mainKey;clickText('领今日物资 · 粮2 灯2 花1')")
  assert p.evaluate('save().inv')==before
  assert p.evaluate("texts.some(t=>t[0]==='领今日物资 · 粮2 灯2 花1')")
  p.evaluate("window.failWrite=null;clickText('领今日物资 · 粮2 灯2 花1')")
  assert p.evaluate('save().inv.food')==before['food']+2
  assert p.evaluate('save().inv.starLamp')==before['starLamp']+2
  assert p.evaluate('save().loginDays')==1
  p.evaluate("clickText('今日物资已领')")
  assert p.evaluate('save().inv.food')==before['food']+2
  p.evaluate("clickText('领入园礼包 · 粮20 灯20 衣3 玩具1')")
  assert p.evaluate('save().inv.food')==before['food']+22
  assert p.evaluate('save().claimed.pioneer') is True
  p.evaluate("clickText('入园礼包已领')")
  assert p.evaluate('save().inv.food')==before['food']+22
  shot(p,f'{w}-claimed')
  p.evaluate("clickText('陪伴任务')")
  assert p.evaluate("texts.some(t=>t[0]==='探望自家宝贝')")
  shot(p,f'{w}-tasks')
  p.evaluate("clickText('找空位 · 登记宝贝')")
  assert not p.evaluate("texts.some(t=>t[0]==='背包 · 任务与奖励')")
  p.evaluate("clickText('背包');clickText('换造型')")
  assert p.evaluate("texts.some(t=>t[0]==='进入星星小园')")
  p.evaluate("clickText('进入星星小园')")
  assert p.evaluate('save().checkin.total')==1
  report.append(dict(width=w,result='PASS gift failure/retry, claim idempotency, tasks route, avatar hook, no repeated checkin'))
  p.close()
 p=boot(seed=1)
 p.evaluate("tap(143,70);tick(7);clickText('进屋');clickText('背包')")
 shot(p,'house-rewards')
 assert p.evaluate("texts.some(t=>t[0]==='背包 · 任务与奖励')")
 p.evaluate("clickText('×')")
 assert p.evaluate("texts.some(t=>t[0]==='布置')")
 shot(p,'house-backpack-closed')
 p.close()
 browser.close()
 assert not faults,faults
 (out/'report.json').write_text(json.dumps(dict(results=report,faults=faults,environment='Headless Chromium real Canvas, wx/storage simulated; no WeChat device'),ensure_ascii=False,indent=2),'utf8')
 print(json.dumps(report,ensure_ascii=False))
