/* Offline integration regression: actual scene/world/milestones/storage, no account.
 * node tests/wx_save_transactions.js [OUTPUT] [--expect-bugs]
 * Tests expose closure references only in the in-memory source under test.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const outputArg = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const out = outputArg ? path.resolve(outputArg) : null;
if (out) fs.mkdirSync(out, { recursive: true });
const SAVE = 'star_garden_wx_save_v1', BACKUP = 'star_garden_wx_backup_v1';
let store = {}, failKey = null, toasts = [], writes = 0;
global.wx = {
  getStorageSync: k => store[k] || '',
  setStorageSync(k, v) { writes++; if (k === failKey) throw Error('simulated quota failure'); store[k] = v; },
  showToast: o => toasts.push(o.title),
};
const root = path.resolve(process.env.GARDEN_WX_SRC || path.join(__dirname, '../wx-minigame/src'));
const adapter = require(path.join(root, 'wx-adapter'));
adapter.loadImage = () => ({});
adapter.getViewport = () => ({width:390,height:844,dpr:1,safeTop:47,safeBottom:34});
const S = require(path.join(root, 'state'));
const scenePath = path.join(root, 'scene.js');
const source = fs.readFileSync(scenePath, 'utf8').replace('    refreshExtraImages,', `    refreshExtraImages,
    test: {get ecosystem(){return ecosystem}, player, triggerRainbowCeremony,
      get ceremony(){return ceremony}, get selectedPet(){return selectedPet},
      pickup(p){pendingPickup=p}, blob(b){pendingBlob=b}},`);
assert(source.includes('test: {get ecosystem()'));
const compiled = new Module(scenePath, module);
compiled.filename = scenePath;
compiled.paths = Module._nodeModulePaths(root);
compiled._compile(source, scenePath);
function boot() {
  store={}; failKey=null; toasts=[]; writes=0;
  let seed=1903;Math.random=()=>((seed=seed*16807%2147483647)/2147483647);
  const state=S.normalizeState(null);
  state.avatarChosen=true;
  state.checkin={last:S.todayStr(),total:7};
  const pet=S.mkPet('星宝','cat','prereg','#fff',-999,-999,'','想念',true);
  state.pets=[pet]; state.myPetId=pet.id;
  const scene=compiled.exports.createGameScene({getContext:()=>({})},state,{});
  // Stabilize initial entity clamping, then disable unrelated random wandering.
  Math.random=()=>0.5;scene.update(0);
  store[SAVE]=JSON.stringify(state);
  toasts=[]; writes=0;
  return {state,pet,scene,t:scene.test};
}
const clone = o => JSON.parse(JSON.stringify(o));
function near(env, o) { env.t.player.x=o.x;env.t.player.y=o.y;env.t.player.destQ=[]; }
function world(env) { return clone({pickups:env.t.ecosystem.pickups,blobs:env.t.ecosystem.blobs}); }
function restart() { return S.normalizeState(JSON.parse(store[SAVE])); }
function noSuccess() {
  assert(!toasts.some(t=>/捡到了|小团子散开了|已住进/.test(t)),toasts.join(';'));
  assert(toasts.includes('未能保存，请稍后重试'),toasts.join(';'));
}
const cases=[];
function run(name, fn) { try { fn(); cases.push({name,pass:true}); } catch(e) {cases.push({name,pass:false,error:e.stack});} }
for (const key of [SAVE,BACKUP]) {
  run('pickup rollback and retry '+key,()=>{
    const e=boot(), eco=e.t.ecosystem, item=eco.pickups[3]; near(e,item);
    e.state.playerTotal=5; // persistence also grants a one-time milestone.
    store[SAVE]=JSON.stringify(e.state);
    const before=clone(e.state), beforeWorld=world(e), oldSave=store[SAVE];
    failKey=key; e.t.pickup(item); e.scene.update(0);
    assert.deepEqual(e.state,before); assert.deepEqual(world(e),beforeWorld);
    assert.equal(eco.pickups[3],item); assert.equal(store[SAVE],oldSave); noSuccess();
    assert.deepEqual(restart(),S.normalizeState(before));
    const failedWrites=writes;e.scene.update(0);assert.equal(writes,failedWrites,'failure waits for an explicit retry');
    e.t.pickup(item);e.scene.update(0);assert.deepEqual(e.state,before);assert.deepEqual(world(e),beforeWorld);
    failKey=null;toasts=[];e.t.pickup(item);e.scene.update(0);
    assert(!eco.pickups.includes(item));assert.equal(e.state.pickToday,before.pickToday+1);
    assert.equal(e.state.inv[item.type],before.inv[item.type]+1+(item.type==='flower'||item.type==='starLamp'?3:0));
    assert.deepEqual(e.state.milestonesHit,[5]);
    const saved=clone(e.state);e.t.pickup(item);e.scene.update(0);assert.deepEqual(e.state,saved);
    assert.deepEqual(restart(),S.normalizeState(saved));
  });
  run('blob rollback, drop retry and collect '+key,()=>{
    const e=boot(),eco=e.t.ecosystem,blob=eco.blobs[0];near(e,blob);
    const before=clone(e.state),beforeWorld=world(e),oldSave=store[SAVE];
    failKey=key;
    const random=Math.random;Math.random=()=>0.2;
    try {e.t.blob(blob);e.scene.update(0);} finally {Math.random=random;}
    assert.deepEqual(e.state,before);assert.deepEqual(world(e),beforeWorld);
    assert.equal(eco.blobs[0],blob);assert.equal(store[SAVE],oldSave);noSuccess();
    assert.deepEqual(restart(),S.normalizeState(before));
    const failedWrites=writes;e.scene.update(0);assert.equal(writes,failedWrites);
    failKey=null;toasts=[];Math.random=()=>0.2;
    try {e.t.blob(blob);e.scene.update(0);} finally {Math.random=random;}
    assert.equal(blob.state,'dissolve');assert.equal(e.state.disperseTotal,(before.disperseTotal||0)+1);
    assert.equal(e.state.guardDays,(before.guardDays||0)+1);assert.equal(e.state.blobDrops,before.blobDrops+1);
    const drops=eco.pickups.filter(p=>p.id==='drop_'+blob.id);assert.equal(drops.length,1);
    const saved=clone(e.state);e.t.blob(blob);e.scene.update(0);assert.deepEqual(e.state,saved);
    e.state.pickToday=10;const inv=e.state.inv[drops[0].type];
    e.t.pickup(drops[0]);e.scene.update(0);
    assert.equal(e.state.pickToday,10);assert.equal(e.state.inv[drops[0].type],inv+1);
    assert.deepEqual(restart(),S.normalizeState(e.state));
  });
  run('rainbow rollback and retry '+key,()=>{
    const e=boot(),plot=S.PLOTS[0],before=clone(e.state),oldSave=store[SAVE];
    const playerBefore=clone(e.t.player);failKey=key;
    e.t.triggerRainbowCeremony(e.pet,plot);e.scene.update(5);
    assert(!/安家啦|已住进/.test(e.t.ceremony.caption));
    e.scene.update(2.1);
    assert.deepEqual(e.state,before);assert.equal(e.state.pets[0],e.pet);assert.equal(store[SAVE],oldSave);
    assert.equal(e.t.ceremony,null);assert.deepEqual(e.t.player,playerBefore);noSuccess();
    assert.deepEqual(restart(),S.normalizeState(before));
    failKey=null;toasts=[];e.t.triggerRainbowCeremony(e.pet,plot);e.scene.update(7.1);
    assert.equal(e.pet.status,'memorial');assert.equal(e.pet.plot,plot.no);assert.equal(e.pet.stoneTier,2);
    assert.equal(e.pet.firstLightPending,true);assert.equal(e.t.selectedPet,e.pet);
    assert(toasts.some(t=>t.includes('已住进')));assert.deepEqual(restart(),S.normalizeState(e.state));
    // An already registered memorial is durable before the animation starts.
    const savedWrites=writes;failKey=key;toasts=[];
    e.t.triggerRainbowCeremony(e.pet,plot);e.scene.update(7.1);
    assert.equal(writes,savedWrites);assert(toasts.some(t=>t.includes('已住进')));
  });
}
run('blob no-drop and three-drop cap survive failure/retry',()=>{
  for (const capped of [false,true]) {
    const e=boot(),eco=e.t.ecosystem,blob=eco.blobs[0];near(e,blob);
    if(capped)e.state.blobDrops=3;
    const before=clone(e.state),beforeWorld=world(e),random=Math.random;
    Math.random=()=>0.99;failKey=SAVE;
    try {
      e.t.blob(blob);e.scene.update(0);assert.deepEqual(e.state,before);assert.deepEqual(world(e),beforeWorld);noSuccess();
      failKey=null;toasts=[];e.t.blob(blob);e.scene.update(0);
      assert.equal(e.state.blobDrops,before.blobDrops);assert.equal(eco.pickups.length,beforeWorld.pickups.length);
      assert.equal(e.state.disperseTotal,(before.disperseTotal||0)+1);
      assert(toasts.some(t=>t==='小团子散开了，园子安静了一点'));
      assert.deepEqual(restart(),S.normalizeState(e.state));
    } finally {Math.random=random;}
  }
});
run('capped, missing pickup, non-drifting blob and full garden validations',()=>{
  const e=boot(),eco=e.t.ecosystem,item=eco.pickups[0];near(e,item);e.state.pickToday=10;
  const before=clone(e.state),beforeWorld=world(e);toasts=[];writes=0;
  e.t.pickup(item);e.scene.update(0);assert.deepEqual(e.state,before);assert.deepEqual(world(e),beforeWorld);
  assert(toasts.some(t=>t.includes('捡满 10 件')));assert.equal(writes,0);
  e.t.pickup({...item});e.scene.update(0);assert.equal(writes,0);
  const blob=eco.blobs[0];blob.state='dissolve';near(e,blob);e.t.blob(blob);e.scene.update(0);assert.equal(writes,0);
  e.state.pets.push(...S.PLOTS.map(p=>({...S.mkPet('邻居','cat','memorial','#fff',p.x,p.y,'','',false),plot:p.no})));
  const full=clone(e.state);e.t.triggerRainbowCeremony(e.pet,null);assert.equal(e.t.ceremony,null);
  assert.deepEqual(e.state,full);assert(toasts.some(t=>t.includes('没有空位')));
});
if (out) fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({baseline:process.argv.includes('--expect-bugs'),cases},null,2));
for(const c of cases) console.log((c.pass?'PASS ':'FAIL ')+c.name+(c.pass?'':'\n'+c.error));
if(process.argv.includes('--expect-bugs')) {
  assert.equal(cases.filter(c=>!c.pass).length,7,'baseline should reproduce all transaction failure cases');
  console.log('EXPECTED BASELINE BUGS REPRODUCED');
} else assert(cases.every(c=>c.pass),'transaction regression failure');
