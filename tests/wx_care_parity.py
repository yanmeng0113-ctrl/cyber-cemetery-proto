"""Run: python -B tests/wx_care_parity.py OUTPUT
Offline real Chromium Canvas + generated in-memory wx/storage fixtures.
Set GARDEN_PROJECT_ROOT only when this file is outside the project's tests/.
"""
import os,sys,json,hashlib,traceback
from pathlib import Path
from playwright.sync_api import sync_playwright
project=Path(os.environ.get('GARDEN_PROJECT_ROOT',Path(__file__).resolve().parents[1])).resolve()
ns={'__file__':str(project/'tests/wx_play.py')}
exec((project/'tests/wx_play.py').read_text('utf8').split('with sync_playwright() as pw:')[0],ns)
out=ns['out'];root=ns['root'];base=ns['shim'];results=[];p=None

def launch(seed=1,persisted=None,day=0):
 global p
 fixture="""const fixture=JSON.parse(store[mainKey]);fixture.inv={food:100,starLamp:100,flower:100,toy:100,clothes:100};store[mainKey]=JSON.stringify(fixture);"""
 extra=('Object.assign(store,'+json.dumps(persisted)+');' if persisted else fixture)
 ns['shim']=base.replace("moduleOf('game');tick();",extra+'now+='+str(day*86400000)+";moduleOf('game');tick();")
 p=ns['boot'](390,844,47,34,seed=seed)
 return p

def r(js,arg=None):return p.evaluate(js,arg)
def click(text):
 r('s=>{clickText(s);tick(3)}',text)
 r('ready()')
def tick(n):r('n=>tick(n)',n)
def saved():return r('save()')
def owner():return next(v for v in saved()['pets'] if v.get('mine'))
def shot(label):ns['shot'](p,label)
def same(a,b,label):assert a==b,(label,a,b)
def home():
 click('小屋');tick(15);click('进屋');r('ready()')
def action(label):
 tick(80) # Let transient milestone notices finish before using the header control.
 click('互动');click(label)
def back():r('tap(30,109);tick(3)')
def wait_label(label):
 for _ in range(140):
  if r('s=>texts.some(t=>t[0]===s)',label):return
  tick(8)
 raise AssertionError(('label never appeared',label,r('texts.map(t=>t[0])')))
def newday():r('changeDay()')
def store():return r('JSON.parse(JSON.stringify(store))')
def record(label,fn):
 global p
 try:
  details=fn();results.append(dict(test=label,ok=True,details=details));print('PASS '+label,flush=True)
 except Exception as e:
  results.append(dict(test=label,ok=False,error=str(e),traceback=traceback.format_exc()));print('FAIL '+label+' '+str(e),flush=True)
  if p:shot(label+'-failure')
 finally:
  if p:
   ns['faults'].extend(r('faults.splice(0)'));p.close();p=None

def tiers():
 global p
 launch();same(saved()['checkin']['total'],1,'first auto checkin')
 # Simulated foreground entries on 29 distinct dates, not direct checkin calls.
 for _ in range(29):newday()
 same(saved()['checkin']['total'],30,'thirty foreground days')
 click('小屋');tick(15);click('石材');click('青铜');same(owner()['stoneTier'],1,'manual bronze selection')
 snapshot=saved();click('石材');r('window.failWrite=mainKey');click('黄金');same(saved(),snapshot,'tier failure storage unchanged')
 r('window.failWrite=null');click('白银');same(owner()['stoneTier'],2,'tier retry applies once')
 click('石材');click('青铜');cold=store();shot('01-manual-bronze-day30');p.close();p=None
 launch(persisted=cold,day=29);same(owner()['stoneTier'],1,'cold restart keeps manual tier');same(saved()['checkin']['total'],30,'same day no duplicate checkin')
 newday();same(owner()['stoneTier'],1,'day31 keeps manually selected lower tier');same(saved()['checkin']['total'],31,'day31 checkin')
 before=saved();r('window.failWrite=mainKey');newday();same(saved(),before,'failed checkin did not write')
 r('window.failWrite=null;events.show();tick(3)');same(saved()['checkin']['total'],32,'failed checkin retry once')
 shot('02-checkin-retry')
 return dict(total=saved()['checkin']['total'],selectedTier=owner()['stoneTier'],day30Reload=True)

def care():
 launch();home();initial=saved();pet=owner();food=initial['inv']['food'];fed=pet['counts']['fed']
 r('window.failWrite=mainKey');click('喂食');same(saved(),initial,'failed feed unchanged')
 r('window.failWrite=null');click('喂食');same(owner()['counts']['fed'],fed+1,'feed retry exactly once');same(saved()['inv']['food'],food-1,'feed spends one')
 initial=saved();interact=owner()['counts']['interact'];r('window.failWrite=mainKey');click('玩具');same(saved(),initial,'failed toy unchanged')
 r('window.failWrite=null');click('玩具');same(owner()['counts']['interact'],interact+1,'toy retry exactly once');same(len(owner()['offerings']),1,'toy placed')
 for button,key in [('点灯','starLamp'),('献花','flower')]:
  before=saved();count=owner()['counts'][key];stock=before['inv'][key]
  tick(80);click('互动');r('window.failWrite=mainKey');click(button);same(saved(),before,'failed '+button)
  r('window.failWrite=null');click(button);same(owner()['counts'][key],count+1,'retry '+button);bonus=sum(m['reward'].get(key,0) for m in r("moduleOf('milestones').PLAYER_MS") if m['n'] not in before['milestonesHit'] and m['n'] in saved()['milestonesHit']);same(saved()['inv'][key],stock-1+bonus,'consume '+button+' with milestone bonus')
 for button,key in [('陪它玩','play'),('心愿祝福','pray')]:
  before=saved();count=owner()['counts']['interact' if key=='play' else 'pray']
  tick(80);click('互动');r('window.failWrite=mainKey');click(button);same(saved(),before,'failed '+button)
  r('window.failWrite=null');click(button)
  for _ in range(3):action(button)
  same(owner()['daily'][key],3,'daily '+key+' limit')
  same(owner()['counts']['interact' if key=='play' else 'pray'],count+3,'lifetime '+key+' only three increments')
  same(owner()['counts']['bless'],0,'memorial wishes never increment daily blessing')
 shot('03-care-daily-three')
 before=owner()['counts']['flower']
 for _ in range(40):action('献花')
 same(owner()['counts']['flower'],before+40,'care continues after credit cap')
 same(saved()['creditToday'],36,'daily credit cap');capped=saved()['playerTotal'];action('献花');same(saved()['playerTotal'],capped,'no extra credit beyond cap')
 newday();same(saved()['creditToday'],1,'new day checkin credit reset')
 action('陪它玩');action('心愿祝福');same(owner()['daily']['play'],1,'next day play restored');same(owner()['daily']['pray'],1,'next day pray restored')
 same(saved()['playerTotal'],capped+3,'next day signup and two care credits')
 shot('04-care-next-day')
 return dict(creditCap=36,newDayCredit=saved()['creditToday'],daily=owner()['daily'],counts=owner()['counts'])

def wish():
 launch(seed=2)
 click('地图');click('去心愿小屋');wait_label('全园点灯')
 # Select the preregistered pet by its actual name card.
 click('小园2');before=saved();pet=next(v for v in before['pets'] if v.get('mine') and v['status']=='prereg')
 click('祝福');r('window.failWrite=mainKey');click('健健康康');same(saved(),before,'blessing write failure')
 r('window.failWrite=null');click('健健康康');after=saved();target=next(v for v in after['pets'] if v['id']==pet['id'])
 same(target['counts']['bless'],pet['counts']['bless']+1,'one daily personal blessing');same(target['counts']['pray'],pet['counts']['pray'],'blessing not memorial prayer')
 same(target['counts']['incense'],pet['counts']['incense'],'blessing not whole-house light')
 click('祝福');same(saved(),after,'duplicate blessing does not credit')
 before=saved();r('window.failWrite=mainKey');click('全园点灯');same(saved(),before,'whole-house write failure')
 r('window.failWrite=null');click('全园点灯');after=saved()
 for old in before['pets']:
  new=next(v for v in after['pets'] if v['id']==old['id'])
  same(new['counts']['incense'],old['counts']['incense']+1,'every pet gains incense')
  for key in ['bless','pray','wish','starLamp']:same(new['counts'][key],old['counts'][key],'all-house light preserves '+key)
 same(after['playerTotal'],before['playerTotal']+1,'whole-house light grants one player credit')
 same(after['inv'],before['inv'],'whole-house light free')
 click('全园点灯');same(saved(),after,'whole-house light once per day')
 newday();click('祝福');click('平平安安');click('全园点灯')
 target=next(v for v in saved()['pets'] if v['id']==pet['id']);same(target['counts']['bless'],pet['counts']['bless']+2,'personal blessing resets next day');same(target['counts']['incense'],pet['counts']['incense']+2,'whole house resets next day')
 shot('05-wish-vs-incense')
 return dict(bless=target['counts']['bless'],pray=target['counts']['pray'],incense=target['counts']['incense'])

with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True);ns['browser']=browser
 record('tiers',tiers);record('care',care);record('wish',wish)
 browser.close()
report=dict(results=results,faults=ns['faults'],environment='Real headless Chromium Canvas; simulated wx, storage, time, foreground and disk failure; no WeChat device',sources={n:hashlib.sha256(s.encode()).hexdigest() for n,s in ns['sources'].items()})
(out/'care-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
assert all(v['ok'] for v in results) and not report['faults'],report
print('PASS all 3 WX care groups',flush=True)
