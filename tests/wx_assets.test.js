const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {COATPACKS}=require('../wx-minigame/src/coats');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const match=html.match(/const COATPACKS = (\{[^\n]+\});/);
const browser=JSON.parse(JSON.stringify(vm.runInNewContext('('+match[1]+')')));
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
