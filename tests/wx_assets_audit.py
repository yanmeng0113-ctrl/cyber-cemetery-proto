"""Offline asset audit. Uses existing Pillow, Node and ffmpeg; no network or source mutations."""
import argparse, hashlib, html, json, math, re, subprocess
from pathlib import Path
import tempfile

IMAGE_SUFFIXES = {'.webp', '.png', '.jpg', '.jpeg'}
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--out',type=Path,default=Path(tempfile.mkdtemp(prefix='garden-assets-')))
args=parser.parse_args(); OUT=args.out;OUT.mkdir(parents=True,exist_ok=True)
def audit_font():
    for name in ['C:/Windows/Fonts/msyh.ttc', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'DejaVuSans.ttf']:
        try:return ImageFont.truetype(name,12)
        except OSError:pass
    return ImageFont.load_default()
FONT=audit_font()
issues=[]; warnings=[]; rows=[]; crop_rows=[]

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def logical(p):
    rel=p.relative_to(ROOT/'wx-minigame').as_posix()
    rel = re.sub(r'^subpackages/(coats|extras)/v65/', 'assets/v65/', rel)
    if p.suffix.lower() in IMAGE_SUFFIXES and (ROOT / Path(rel).with_suffix('.webp')).exists():
        rel = str(Path(rel).with_suffix('.webp')).replace('\\', '/')
    return rel
wxfiles=[p for p in (ROOT/'wx-minigame').rglob('*') if p.is_file()]
h5files=[p for p in (ROOT/'assets').rglob('*') if p.is_file()]
images={}; audio=[]
hash_file = ROOT/'tests/wx_media_hashes.json'
media_hashes = json.loads(hash_file.read_text('utf8')) if hash_file.exists() else {}
for surface,files in [('H5',h5files),('WX',wxfiles)]:
    for p in files:
        if p.suffix.lower() not in ['.webp','.png','.jpg','.jpeg','.mp3','.wav','.ogg']:continue
        rel=p.relative_to(ROOT).as_posix();row={'surface':surface,'path':rel,'bytes':p.stat().st_size,'sha256':sha(p)}
        try:
            if p.suffix.lower() in ['.mp3','.wav','.ogg']:
                result=subprocess.run(['ffmpeg','-v','error','-i',str(p),'-f','null','-'],capture_output=True,text=True,timeout=90)
                row['decode_ok']=result.returncode==0
                row['decode_error']=result.stderr.strip()
                probe=subprocess.run(['ffprobe','-v','error','-show_entries','format=duration:stream=codec_name,sample_rate,channels','-of','json',str(p)],capture_output=True,text=True,timeout=20)
                row['probe']=json.loads(probe.stdout);audio.append(row)
                if result.returncode:issues.append({'type':'audio_decode','path':rel,'error':result.stderr})
            else:
                with Image.open(p) as im:
                    im.load(); row.update(width=im.width,height=im.height,mode=im.mode,decode_ok=True)
                    images[rel]=im.convert('RGBA')
        except Exception as e:
            row['decode_ok']=False;row['error']=str(e);issues.append({'type':'decode','path':rel,'error':str(e)})
        if surface=='WX':
            other=ROOT/logical(p);row['h5_peer']=other.relative_to(ROOT).as_posix();row['same_as_h5']=other.exists() and sha(other)==row['sha256']
            if p.suffix.lower() in IMAGE_SUFFIXES:
                proof = media_hashes.get(logical(p))
                row['approved_media_hashes'] = bool(proof and proof.get('h5') == (sha(other) if other.exists() else None) and proof.get('wx') == row['sha256'])
                peer = images.get(row['h5_peer']); native = images.get(rel)
                row['same_dimensions'] = peer is not None and native is not None and peer.size == native.size
                row['same_alpha'] = bool(row['same_dimensions'] and peer.getchannel('A').tobytes() == native.getchannel('A').tobytes())
                # Approved byte hashes bind the separately reviewed native conversion;
                # JPEG color pixels are lossy, while dimensions and alpha must agree.
                if not (row['approved_media_hashes'] and row['same_dimensions'] and row['same_alpha']):
                    issues.append({'type':'h5_wx_image_provenance','path':rel,'h5_peer':row['h5_peer']})
            elif not row['same_as_h5']:issues.append({'type':'h5_wx_difference','path':rel,'h5_peer':row['h5_peer']})
        rows.append(row)

# Read exact runtime constants without adding exports to production files.
node=r'''
const fs=require('fs'),vm=require('vm'),path=require('path'),{createRequire}=require('module');
let result={};
const names={coats:['COATPACKS','OUTR'],scene:['PLAYR','PROPR','FLAMER'],furniture:['BOWLR','OFFR','KEEPR','FRAMER','FURNR'], 'pet-renderer':['CATR','DOGR','BIRDR'],'park-world':['ITEMR','BLOBR'],effects:['FXSHEETS']};
for(const [file,keys] of Object.entries(names)){
 const full=path.resolve('wx-minigame/src/'+file+'.js');
 const code=fs.readFileSync(full,'utf8')+'\nJSON.stringify({'+keys.join(',')+'})';
 result[file]=JSON.parse(vm.runInNewContext(code,{require:createRequire(full),module:{exports:{}},setTimeout,clearTimeout,console}));
}
const h5=fs.readFileSync('index.html','utf8');
result.browser={};
for(const name of ['R2','PCATR','NEW_PACKS']){
 const match=h5.match(new RegExp('const '+name+' = ([\\s\\S]*?);'));
 if(!match)throw new Error('missing H5 atlas '+name);
 result.browser[name]=vm.runInNewContext('('+match[1]+')',{_mkPack:(path,rects,h)=>({path,rects,h})});
}
console.log(JSON.stringify(result));
'''
metadata=json.loads(subprocess.check_output(['node','-e',node],cwd=ROOT,text=True,encoding='utf-8'))
(OUT/'runtime-atlas-constants.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2),encoding='utf-8')

# Resolve exactly as the shipping adapter does, including native extensions.
asset_logs=sorted({logical(p) for p in wxfiles if p.suffix.lower() in IMAGE_SUFFIXES})
resolver="const a=require('./wx-minigame/src/wx-adapter');console.log(JSON.stringify(Object.fromEntries(JSON.parse(process.argv[1]).map(p=>[p,a.resolveAssetPath(p)]))))"
resolved_paths=json.loads(subprocess.check_output(['node','-e',resolver,json.dumps(asset_logs)],cwd=ROOT,text=True,encoding='utf8'))
def wx_path(log):
    return 'wx-minigame/'+resolved_paths.get(log, log)

def slice_atlas(label,log,rects,surface='WX'):
    path=wx_path(log) if surface=='WX' else log;im=images.get(path)
    if im is None:issues.append({'type':'missing_atlas','label':label,'path':path});return
    for name,r in rects.items():
        x,y,w,h=r[:4];ok=x>=0 and y>=0 and w>0 and h>0 and x+w<=im.width and y+h<=im.height
        info={'atlas':label,'name':name,'path':path,'rect':r,'in_bounds':ok}
        if not ok:issues.append({'type':'slice_out_of_bounds',**info,'image_size':im.size})
        else:
            crop=im.crop((x,y,x+w,y+h));bbox=crop.getchannel('A').getbbox();info['nonempty']=bbox is not None;info['alpha_bbox']=bbox
            if bbox is None:
                (warnings if label.startswith('fx:') else issues).append({'type':'empty_animation_frame' if label.startswith('fx:') else 'empty_slice',**info})
            crop_rows.append((f'{label}/{name}',crop))
        slices.append(info)
slices=[]
slice_atlas('rabbit-rest','assets/v65/coats/rabbit-rest.webp',{color+'-'+pose:[i*96,j*96,96,96,74] for i,color in enumerate(['white','brown','gray']) for j,pose in enumerate(['lie','eat'])},surface='H5')
for coat,rects in metadata['coats']['COATPACKS'].items():slice_atlas('coat:'+coat,'assets/v65/coats/'+coat+'.webp',rects)
map_atlas={('coats','OUTR'):'outfits',('scene','PROPR'):'stone-and-house',('scene','FLAMER'):'candle',('furniture','BOWLR'):'bowl',('furniture','OFFR'):'offerings',('furniture','KEEPR'):'keepsakes',('furniture','FRAMER'):'photo-frame',('furniture','FURNR'):'furniture',('pet-renderer','CATR'):'pets/cat',('pet-renderer','DOGR'):'pets/dog',('pet-renderer','BIRDR'):'pets/bird',('park-world','ITEMR'):'pickups',('park-world','BLOBR'):'park-spirit'}
for (module,key),name in map_atlas.items():slice_atlas(key,'assets/v65/'+name+'.webp',metadata[module][key])
slice_atlas('room-actions','assets/v65/room-actions.webp',{k:[i%3*128,i//3*128,128,128] for i,k in enumerate(['food','toy','palette','bow','furniture','camera'])})
for avatar in ['a1','a2','a3','a4']:slice_atlas('avatar:'+avatar,'assets/v65/avatars/'+avatar+'.webp',metadata['scene']['PLAYR'])
for key,sh in metadata['effects']['FXSHEETS'].items():
    name={'blessing':'blessing','sleep':'sleep','collectBurst':'collect'}[key]
    slice_atlas('fx:'+key,'assets/v65/effects/'+name+'.webp',{str(i):[i*sh['fw'],0,sh['fw'],sh['fh']] for i in range(sh['n'])})
for species,pack in metadata['browser']['NEW_PACKS'].items():slice_atlas('base:'+species,pack['path'],pack['rects'],surface='H5')
slice_atlas('legacy','assets/v65/pets/legacy.webp',metadata['browser']['R2'],surface='H5')
slice_atlas('photo-cat','assets/v65/pets/photo-cat.webp',metadata['browser']['PCATR'],surface='H5')
slice_atlas('photo-cat-walk','assets/v65/pets/photo-cat-walk.webp',{str(i):[i*126,0,126,96] for i in range(8)},surface='H5')
slice_atlas('cat-outfit','assets/v65/pets/cat-outfit.webp',metadata['pet-renderer']['CATR'])
# Stone tiers are dynamically sliced into five equal horizontal cells in scene.js.
path=wx_path('assets/v65/stone-tiers.webp')
if path in images:
    im=images[path];fw=119
    slice_atlas('stone-tiers','assets/v65/stone-tiers.webp',{str(i):[i*fw,0,fw,104] for i in range(5)})

def gallery(items,prefix,cols=6,cell=(220,150),page_rows=8):
    pages=[]; per=cols*page_rows
    for start in range(0,len(items),per):
        chunk=items[start:start+per];sheet=Image.new('RGB',(cols*cell[0],math.ceil(len(chunk)/cols)*cell[1]),'#eef0eb');g=ImageDraw.Draw(sheet)
        for i,(name,im) in enumerate(chunk):
            x=(i%cols)*cell[0];y=(i//cols)*cell[1]
            thumb=im.copy();thumb.thumbnail((cell[0]-12,cell[1]-40))
            sheet.paste(thumb,(x+(cell[0]-thumb.width)//2,y+4),thumb)
            for j,line in enumerate([name[k:k+max(18,cell[0]//8)] for k in range(0,min(len(name),2*max(18,cell[0]//8)),max(18,cell[0]//8))]):g.text((x+5,y+cell[1]-34+j*15),line,font=FONT,fill='#1a2d27')
        filename=f'{prefix}-{len(pages)+1:02}.jpg';sheet.save(OUT/filename,quality=90);pages.append(filename)
    return pages
asset_pages=gallery([(r['path'].removeprefix('wx-minigame/'),images[r['path']]) for r in rows if r['surface']=='WX' and r['path'] in images],'all-assets')
coat_pages=gallery([(n,im) for n,im in crop_rows if n.startswith('coat:')],'coat-slices',cols=7,cell=(160,140),page_rows=10)
other_pages=gallery([(n,im) for n,im in crop_rows if not n.startswith('coat:')],'other-slices')
code='\n'.join(p.read_text(encoding='utf-8') for p in (ROOT/'wx-minigame'/'src').glob('*.js'))
unref=[]
for r in rows:
    if r['surface']!='WX':continue
    log=logical(ROOT/r['path']);name=Path(log).stem
    # Exact paths plus the dictionaries that construct paths dynamically.
    referenced=log in code or (log.startswith('assets/v65/coats/') and name in metadata['coats']['COATPACKS']) or (log.startswith('assets/v65/avatars/') and name in ['a1','a2','a3','a4'])
    if not referenced:unref.append(r['path'])
project=json.loads((ROOT/'wx-minigame/project.config.json').read_text(encoding='utf-8'))
packages=json.loads((ROOT/'wx-minigame/game.json').read_text(encoding='utf-8'))['subpackages']
ignored={rule['value'] for rule in project['packOptions']['ignore'] if rule['type']=='file'}
def file_sizes(files):
    return {'total_bytes':sum(p.stat().st_size for p in files),'main_bytes':sum(p.stat().st_size for p in files if not any(p.relative_to(ROOT/'wx-minigame').as_posix().startswith(pkg['root']) for pkg in packages)),'subpackages':{pkg['name']:sum(p.stat().st_size for p in files if p.relative_to(ROOT/'wx-minigame').as_posix().startswith(pkg['root'])) for pkg in packages}}
excluded=[p for p in wxfiles if p.relative_to(ROOT/'wx-minigame').as_posix() in ignored]
size={'scope':'Source-file bytes before compilation; after_config_ignore applies configured file exclusions only. Official developer-tool upload sizes may differ.','source_files':file_sizes(wxfiles),'after_config_ignore':file_sizes([p for p in wxfiles if p not in excluded]),'excluded_files':[p.relative_to(ROOT/'wx-minigame').as_posix() for p in excluded]}
report={'scope':'Offline decode, approved H5/native hash provenance, dimensions/alpha, audio byte comparison, runtime rectangle bounds and nontransparent content; thumbnails require human visual review; no real-device rendering or listening claimed.','counts':{'h5_media':sum(r['surface']=='H5' for r in rows),'wx_media':sum(r['surface']=='WX' for r in rows),'coat_atlases':len(metadata['coats']['COATPACKS']),'slices':len(slices)},'package_size':size,'issues':issues,'warnings':warnings,'unreferenced_candidates':unref,'assets':rows,'slices':slices,'gallery_pages':asset_pages+coat_pages+other_pages}
(OUT/'audit.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
page='<meta charset="utf-8"><title>星星小园素材审核</title><style>body{background:#f8faf7;font:16px sans-serif;margin:24px}img{max-width:100%;display:block;margin-bottom:30px}pre{white-space:pre-wrap}</style><h1>星星小园素材审核</h1><p>原始图集按文件切片展示。头像原图中分散在相邻行的帽沿已在游戏绘制时拼合，实际效果见 avatar-poses.png。</p><pre>'+html.escape(json.dumps({k:report[k] for k in ['counts','package_size','issues','warnings','unreferenced_candidates']},ensure_ascii=False,indent=2))+'</pre>'
for name in [fn for fn in ['coat-before-after-01.jpg','coat-before-after-02.jpg','../after/avatar-poses.png'] if (OUT/fn).exists()]+report['gallery_pages']:page+=f'<h2>{name}</h2><a href="{name}"><img loading="lazy" src="{name}"></a>'
(OUT/'index.html').write_text(page,encoding='utf-8')
print(json.dumps({k:report[k] for k in ['counts','package_size','issues','warnings','unreferenced_candidates']},ensure_ascii=False,indent=2))
raise SystemExit(1 if issues else 0)
