const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {COATPACKS}=require('../wx-minigame/src/coats');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const match=html.match(/const COATPACKS = (\{[^\n]+\});/);
const browser=JSON.parse(JSON.stringify(vm.runInNewContext('('+match[1]+')')));
const path=require('node:path');
const root=path.dirname(require.resolve('../index.html'));
const wxRoot=path.join(root,'wx-minigame');
const literalAssets=source=>new Set(source.match(/assets\/v65\/[a-zA-Z0-9_/-]+\.(?:webp|png|jpg|jpeg|mp3|wav|ogg)/g)||[]);
const coatAssets=Object.keys(COATPACKS).map(key=>'assets/v65/coats/'+key+'.webp');

test('every H5 static and dynamic atlas reference has a deployable file',()=>{
 const assets=new Set([...literalAssets(html),...coatAssets,...['a1','a2','a3','a4'].map(key=>'assets/v65/avatars/'+key+'.webp')]);
 for(const asset of assets)assert.ok(fs.existsSync(path.join(root,asset)),asset);
});

test('every WeChat runtime asset survives package exclusions and matches its H5 peer',()=>{
 const {resolveAssetPath}=require('../wx-minigame/src/wx-adapter');
 const project=JSON.parse(fs.readFileSync(path.join(wxRoot,'project.config.json'),'utf8'));
 const game=JSON.parse(fs.readFileSync(path.join(wxRoot,'game.json'),'utf8'));
 const ignored=new Set(project.packOptions.ignore.filter(rule=>rule.type==='file').map(rule=>rule.value));
 const source=[fs.readFileSync(path.join(wxRoot,'game.js'),'utf8'),...fs.readdirSync(path.join(wxRoot,'src')).filter(name=>name.endsWith('.js')).map(name=>fs.readFileSync(path.join(wxRoot,'src',name),'utf8'))].join('\n');
 // WeChat filters WebP at pack time. Pin the native and web encodings of each approved image.
 const pairs=require('./wx_media_hashes.json');
 const hash=buffer=>require('node:crypto').createHash('sha256').update(buffer).digest('hex');
 const assets=new Set([...literalAssets(source),...coatAssets,...Object.keys(pairs)]);
 assert.equal(Object.keys(pairs).length,186);
 const physical=new Set();
 for(const asset of assets){
  const packaged=resolveAssetPath(asset);
  assert.ok(!ignored.has(packaged),'runtime asset is excluded: '+packaged);
  if(packaged.startsWith('subpackages/'))assert.ok(game.subpackages.some(pkg=>packaged.startsWith(pkg.root)),'undeclared subpackage: '+packaged);
  assert.ok(fs.existsSync(path.join(wxRoot,packaged)),packaged);
  const mobile=fs.readFileSync(path.join(wxRoot,packaged)),web=fs.readFileSync(path.join(root,asset));
  if(!asset.endsWith('.webp')){assert.deepEqual(mobile,web,asset);continue;}
  assert.match(packaged,/\.(png|jpg)$/);
  assert.ok(!physical.has(packaged),packaged);
  physical.add(packaged);
  assert.deepEqual({h5:hash(web),wx:hash(mobile)},pairs[asset],asset);
 }
 for(const pkg of game.subpackages)assert.ok(fs.existsSync(path.join(wxRoot,pkg.root,'game.js')),'missing subpackage entry: '+pkg.name);
});

test('H5 and WeChat atlas dictionaries stay identical',()=>assert.deepEqual(COATPACKS,browser));
test('all 149 coats have unique, non-overlapping animation frames',()=>{
 assert.equal(Object.keys(COATPACKS).length,149);
 for(const [key,rects] of Object.entries(COATPACKS)) {
  const sorted=Object.values(rects).sort((a,b)=>a[0]-b[0]);
  assert.equal(sorted.length,/^(cat|dog)-/.test(key)?7:6,key);
  for(let i=1;i<sorted.length;i++)assert.ok(sorted[i-1][0]+sorted[i-1][2]<=sorted[i][0],key);
 }
 for(const key of ['rabbit-longhair-white','rabbit-longhair-brown','rabbit-longhair-gray']) {
  for(const pose of ['lie','eat'])assert.deepEqual(COATPACKS[key][pose].slice(2),[96,96,74]);
 }
});
test('the two renderers share crown positions and never re-use one anchor across gaits',()=>{
 const mobile=fs.readFileSync(require.resolve('../wx-minigame/src/coats'),'utf8');
 const source=s=>s.slice(s.indexOf('const HEAD_POINTS = '),s.indexOf('const OUTFIT_ANCH = ')).replace(/\r/g,'');
 assert.equal(source(mobile),source(html));
 const {fittedOutfit,OUTFIT_ANCH}=require('../wx-minigame/src/coats');
 for(const key of Object.keys(COATPACKS).filter(k=>/^(cat|dog)-/.test(k))) {
  const eating=fittedOutfit(OUTFIT_ANCH.quad,key,'eat',1.25).eat;
  const standing=fittedOutfit(OUTFIT_ANCH.quad,key,'stand',1.25).side;
  assert.ok(eating.hat[1]>standing.hat[1],key);
  assert.ok(eating.hat[0]>0 && eating.hat[0]<COATPACKS[key].eat[2]*.625,key);
 }
});
