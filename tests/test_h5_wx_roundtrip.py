"""Offline H5 -> WX Canvas -> H5 normal import regression.
Run from any directory:
 python -B tests/test_h5_wx_roundtrip.py --project-root . --output evidence/roundtrip
No server, real account, real saves, installation or source mutations.
WX platform calls are simulated; browser Canvas and H5 file chooser are real.
"""
import argparse, json, os, sys, hashlib
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright

ap=argparse.ArgumentParser()
ap.add_argument('--project-root',type=Path,default=Path(__file__).resolve().parents[1])
ap.add_argument('--wx-root',type=Path)
ap.add_argument('--output',type=Path,default=Path('roundtrip-evidence'))
ap.add_argument('--allow-unmerged',action='store_true',help='Report expected draft mismatches without asserting equality')
args=ap.parse_args(); project=args.project_root.resolve();out=args.output.resolve();out.mkdir(parents=True,exist_ok=True)
wxroot=(args.wx_root or project/'wx-minigame').resolve()
# Reuse the checked-in wx fixtures, keeping this script portable when placed in tests/.
ns={'__file__':str(project/'tests/wx_play.py')}
oldargv=sys.argv;sys.argv=['wx_play.py',str(out)]
os.environ['GARDEN_WX_ROOT']=str(wxroot)
exec((project/'tests/wx_play.py').read_text('utf8').split('with sync_playwright() as pw:')[0],ns)
sys.argv=oldargv
fixed=datetime.fromtimestamp(1797033600000/1000,timezone.utc).isoformat()
errors=[]; report={'environment':'Chromium Canvas; in-memory wx platform; isolated H5 browser contexts; file chooser + text transfer with isolated clipboard','cases':[]}

def canonical(s):
 inv=s.get('inv',{})
 return dict(inv={k:inv.get('starLamp',inv.get('candle',0)) if k=='starLamp' else inv.get(k,0) for k in ['food','starLamp','flower','toy','clothes']},
  claimed={k:s.get('claimed',{}).get(k,False) for k in ['pioneer','loginSession']},lastGiftDate=s.get('lastGiftDate',''),loginDays=s.get('loginDays',0),
  checkin=s.get('checkin',{'total':0,'last':''}),playerTotal=s.get('playerTotal',0),avatar=s.get('avatar','a1'),avatarChosen=s.get('avatarChosen',False),
  blobDate=s.get('blobDate',''),blobSpawned=s.get('blobSpawned',0),blobDrops=s.get('blobDrops',0),
  parkState=dict(v=s.get('parkState',{}).get('v'),day=s.get('parkState',{}).get('day'),
   blobs=[dict(id=b['id']) for b in s.get('parkState',{}).get('blobs',[])],
   drops=s.get('parkState',{}).get('drops',[])))

def compare(label,a,b,case):
 ca,cb=canonical(a),canonical(b)
 result=dict(step=label,ok=ca==cb,before=ca,after=cb)
 case['checks'].append(result)
 if not args.allow_unmerged: assert result['ok'],json.dumps(result,ensure_ascii=False)

def h5page(browser):
 c=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,timezone_id='Asia/Shanghai',accept_downloads=True)
 p=c.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.clock.set_fixed_time(fixed)
 def serve(route):
  name=unquote(urlparse(route.request.url).path).lstrip('/') or 'index.html'
  path=(project/name).resolve()
  if path.is_relative_to(project) and path.is_file():route.fulfill(path=path)
  else:route.abort()
 p.route('**/*',serve);p.goto('http://h5.garden.local/',wait_until='domcontentloaded')
 p.wait_for_function("typeof S !== 'undefined' && typeof SAVE_KEY !== 'undefined'")
 return c,p

def enter(p):
 if p.locator('#titleOverlay').is_visible():p.locator('#btnTitleMain').click()
 if p.locator('#avatarOverlay').is_visible():p.locator('#avatarGrid [data-av="a2"]').click()

def drawer(p):
 if not p.locator('#hudDrawer').is_visible():p.locator('#btnDrawer').click()

def export_h5(p):
 drawer(p)
 if not p.locator('#btnExport').is_visible():p.locator('#saveManagement summary').click()
 if clipboard:
  p.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>window.localCopy=value},configurable:true})")
  p.locator('#btnCopyWechat').click();p.locator('#transferAction').click()
  p.wait_for_function("document.querySelector('#transferStatus').textContent.includes('已复制')")
  data=p.evaluate('window.localCopy')
  assert json.loads(data)==hsave(p)
  p.screenshot(path=out/'h5-copy.png');p.locator('#transferClose').click()
  p.locator('#btnPasteWechat').click();p.locator('#transferText').fill(data);p.locator('#transferAction').click()
  assert '相同' in p.locator('#transferStatus').inner_text()
  other=json.loads(data);other['playerTotal']+=10
  p.locator('#transferText').fill(json.dumps(other));p.locator('#transferAction').click()
  p.locator('#savePreviewOverlay').wait_for(state='visible');p.keyboard.press("Escape")
  live=hsave(p);prior=json.loads(data)
  diffs={k:([str(prior.get(k))[:88],str(live.get(k))[:88]] if k!='pets' else [{f:[a.get(f),b.get(f)] for f in set(a)|set(b) if a.get(f)!=b.get(f)} for a,b in zip(prior[k],live[k]) if a!=b][:2]) for k in set(live)|set(prior) if prior.get(k)!=live.get(k)}
  assert not diffs,diffs
  case['checks'].append(dict(step="copy, identical paste and cancel replacement preserve original state",ok=True))
  return data.encode()
 with p.expect_download() as d:p.locator('#btnExport').click()
 return d.value.path().read_bytes()

def hsave(p):return p.evaluate('JSON.parse(JSON.stringify(S))')
def click(p,text):
 p.evaluate('text=>{clickText(text);tick(3)}',text)
 p.evaluate('ready()')

def import_h5(p,raw):
 # Fresh device: title Load -> choose a file, preserving the product flow.
 p.locator('#btnTitleLoad').click()
 if clipboard:
  p.locator('#btnLoadPaste').click();p.locator('#transferText').fill('invalid')
  p.locator('#transferAction').click()
  assert '无法读取' in p.locator('#transferStatus').inner_text() and not hsave(p).get('avatarChosen')
  p.locator('#transferText').fill(raw.decode())
  with p.expect_navigation(wait_until='domcontentloaded'):p.locator('#transferAction').click()
  p.wait_for_function("typeof S !== 'undefined'")
  case['checks'].append(dict(step="invalid paste refused, fresh title paste import succeeds",ok=True))
  return
 with p.expect_file_chooser() as fc:p.locator('#btnLoadImport').click()
 with p.expect_navigation(wait_until='domcontentloaded'):
  fc.value.set_files({'name':'微信园子.json','mimeType':'application/json','buffer':raw})
  try:
   p.locator('#btnSavePreviewConfirm').wait_for(state='visible',timeout=1500)
   p.locator('#btnSavePreviewConfirm').click()
  except Exception:
   pass # Fresh device applies directly; no replacement confirmation is needed.
 p.wait_for_function("typeof S !== 'undefined'")

with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True);ns['browser']=browser
 try:
  for seeded,clipboard in [(True,True),(False,False),(True,False)]:
   case={'name':'clipboard-six-slots' if clipboard else 'one-pet-six-slots' if seeded else 'clean-new-player','checks':[]};report['cases'].append(case)
   c,p=h5page(browser);enter(p)
   drawer(p)
   p.locator('#btnLoginGift').click();p.locator('#btnPioneer').click()
   initial=hsave(p)
   case['checks'].append(dict(step='H5 clean entry automatically signed in',ok=initial.get('checkin',{}).get('total')==1 and initial.get('playerTotal')==1))
   if not args.allow_unmerged:assert case['checks'][-1]['ok'],case['checks'][-1]
   if seeded:
    p.evaluate("""() => {
      const plot=PLOTS.find(q=>!S.pets.some(p=>p.status==='memorial'&&plotOf(p)?.no===q.no));
      const pet=mkPet('往返验收宝贝','cat','memorial','#fff',plot.x,plot.y,'','只用于本机测试');
      pet.mine=true;pet.plot=plot.no;pet.furnish={A:'cat_tree2',B:'cat_nest2'};pet.outfit='围巾';
      pet.offerings=['yarn','mouse','bell','basket','yarn','mouse'].map((kind,i)=>({kind,x:330,roomSlot:[5,2,0,4,1,3][i]}));
      pet.coat='cat-short-tabby';pet.customCoat=true;pet.firstLightPending=true;
      pet.daily={d:todayStr(),pray:3,play:2};pet.counts.incense=2;pet.counts.candle=4;pet.birthday="05-05";
      pet.keepsakes=['心愿祝福牌'];pet.decor=['decor_tree'];pet.counts.bless=7;pet.counts.pray=3;
      // Daily spawns normally continue while settings are open. Seed a completed
      // spawn day to isolate cancellation from background progression.
      S.blobDate=todayStr();S.blobSpawned=5;blobs=[];
      pickups=pickups.filter(item=>!item.fromBlob);
      S.blobDrops=1;pickups.push({id:'roundtrip_drop',x:180,y:2600,type:'candle',emoji:'🕯️',fromBlob:true});syncParkWorld();
      S.pets.push(pet);S.myPetId=pet.id;save();
    }""")
   if clipboard:
    p.evaluate("""()=>{
      const pet=mkPet('小耳朵','other','prereg','#d9a45b',-999,-999,'','另一位家人');
      Object.assign(pet,{mine:true,breed:'自定义',coat:'',outfit:'项圈',furnish:{A:'none',B:'none'}});
      S.pets.push(pet);save();
    }""")
   # Keep live-entity IDs stable while each renderer may move their coordinates.
   # Seeded cases also carry a real pending drop through both normal import flows.
   p.evaluate('S.blobSpawned=5;syncParkWorld();save()')
   raw=export_h5(p);start=json.loads(raw);(out/(case['name']+'-h5-start.json')).write_bytes(raw)
   p.screenshot(path=out/(case['name']+'-h5-start.png'));c.close()
   # Import through the WX Canvas save controls, with the actual imported payload in the simulated clipboard.
   w=ns['boot'](390,844,47,34);click(w,'进入星星小园');w.evaluate('s=>{window.clip=s}',raw.decode())
   click(w,'存档');click(w,'导入')
   w.wait_for_function("save()?.avatar==='a2'")
   w.evaluate('tick(4)');imported=w.evaluate('save()');compare('H5 payload -> WX imported state',start,imported,case)
   if clipboard:
    extra=next(q for q in imported['pets'] if q['name']=='小耳朵')
    assert extra['species']=='other' and extra['breed']=='自定义' and extra['outfit']=='项圈'
    case['checks'].append(dict(step='WeChat preserves the nonstandard second pet and its breed on import',ok=True))
   click(w,'背包')
   # Claimed buttons must still be enabled/readable for an explicit duplicate attempt.
   click(w,'今日物资已领');click(w,'入园礼包已领');after=w.evaluate('save()');compare('WX duplicate gift attempts',imported,after,case)
   home_expected=None
   if seeded:
    click(w,'×');click(w,'小屋');w.evaluate('tick(12)');click(w,'进屋');click(w,'布置')
    for number in [1,6]:
     w.evaluate('n=>{const a=texts.filter(t=>t[0]===String(n)).sort((a,b)=>b[2]-a[2])[0];if(!a)throw Error("missing room slot "+n);tap(a[1],a[2]);tick(2)}',number)
    click(w,'保存')
    home_expected=next(v for v in w.evaluate('save().pets') if v.get('mine'))
    slots=[o['roomSlot'] for o in home_expected['offerings']]
    case['checks'].append(dict(step='WX actual room editor swaps occupied slots 1 and 6',ok=slots==[0,2,5,4,1,3],slots=slots))
    if not args.allow_unmerged:assert case['checks'][-1]['ok'],case['checks'][-1]
    compare('WX room edit consumes no inventory or reward',after,w.evaluate('save()'),case)
    w.screenshot(path=out/(case['name']+'-wx-room-edited.png'))
    w.evaluate('tap(30,109);tick(3)');click(w,'背包')
   click(w,'换造型')
   # Target card labels are the public Canvas UI, no direct state write.
   click(w,'紫围裙')
   if w.evaluate("texts.some(t=>t[0]==='进入星星小园')"):click(w,'进入星星小园')
   changed=w.evaluate('save()');expected=dict(after,avatar='a4');compare('WX avatar change only',expected,changed,case)
   click(w,'存档');click(w,'导出');w.wait_for_function("typeof clip==='string' && JSON.parse(clip).avatar==='a4'")
   back=w.evaluate('clip').encode();(out/(case['name']+'-wx-return.json')).write_bytes(back)
   w.screenshot(path=out/(case['name']+'-wx.png'));ns['faults'].extend(w.evaluate('faults.splice(0)'));w.close()
   c,p=h5page(browser);import_h5(p,back)
   returned=hsave(p);compare('WX export -> fresh H5 '+('pasted text' if clipboard else 'file chooser'),changed,returned,case)
   enter(p);drawer(p)
   # H5 protects repeat gifts by disabled controls; verify flags and attempt programmatic DOM click as a no-op.
   assert p.locator('#btnLoginGift').is_disabled() and p.locator('#btnPioneer').is_disabled()
   p.locator('#btnLoginGift').dispatch_event('click');p.locator('#btnPioneer').dispatch_event('click')
   final=hsave(p);compare('H5 repeat gift attempts and re-entry',returned,final,case)
   if seeded:
    a=home_expected or next(v for v in start['pets'] if v.get('mine'));b=next(v for v in final['pets'] if v['id']==a['id'])
    fields=['furnish','offerings','outfit','keepsakes','decor','daily','firstLightPending','species','coat','customCoat','birthday'];ok=all(a.get(k)==b.get(k) for k in fields)
    case['checks'].append(dict(step='six custom slots + home assets preserved',ok=ok,before={k:a.get(k) for k in fields},after={k:b.get(k) for k in fields}))
    if not args.allow_unmerged:assert ok,case['checks'][-1]
    orig=next(v for v in start['pets'] if v.get('mine'))
    ok=all(orig.get(k)==b.get(k) for k in fields if k!='offerings') and all(b['counts'][k]==v for k,v in dict(bless=7,pray=3,candle=4,incense=2).items())
    case['checks'].append(dict(step='initial and final pet, decoration, free light, daily counters and separate wish categories',ok=ok))
    if not args.allow_unmerged:assert ok,(orig,b)
    if clipboard:
     extra=next(q for q in final['pets'] if q['name']=='小耳朵')
     assert extra['species']=='other' and extra['breed']=='自定义' and extra['outfit']=='项圈'
     case['checks'].append(dict(step='Returned second pet still has its original category, breed and accessory',ok=True))
     p.locator('#btnDrawer').click();p.locator('#btnMapTop').click();p.locator('.mapBadge.home').click()
     p.wait_for_function("houseEl.dataset.roomReady==='true'")
     p.locator('#soul').scroll_into_view_if_needed()
     p.screenshot(path=out/'h5-same-room.png')
   p.screenshot(path=out/(case['name']+'-h5-return.png'));c.close()
 finally:
  browser.close();report['errors']=errors+ns['faults'];report['sources']={str(p.relative_to(project)):hashlib.sha256(p.read_bytes()).hexdigest() for p in [project/'index.html',project/'wx-minigame/src/state.js',project/'wx-minigame/src/scene.js',project/'wx-minigame/src/wx-adapter.js']};(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
assert not report['errors'],report['errors']
print(json.dumps({'cases':len(report['cases']),'checks':sum(len(c['checks']) for c in report['cases']),'mismatches':sum(not x['ok'] for c in report['cases'] for x in c['checks'])},ensure_ascii=False))
