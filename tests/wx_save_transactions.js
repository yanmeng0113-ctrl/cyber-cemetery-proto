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
      get entry(){return {mode,guide,saveModalOpen,regModalOpen,selectedPlot,wishSelectedPetId}},
      enterWish(){mode='wishHouse';wishSelectedPetId=state.pets[0].id}, lightOrFlower, enterHouse,
      pickup(p){pendingPickup=p}, blob(b){pendingBlob=b}},`);
assert(source.includes('test: {get ecosystem()'));
const compiled = new Module(scenePath, module);
compiled.filename = scenePath;
compiled.paths = Module._nodeModulePaths(root);
compiled._compile(source, scenePath);
function boot(overrides = {}) {
  store={}; failKey=null; toasts=[]; writes=0;
  let seed=1903;Math.random=()=>((seed=seed*16807%2147483647)/2147483647);
  const initial=S.normalizeState(null);
  initial.avatarChosen=true;
  initial.checkin={last:S.todayStr(),total:7};
  const registered=S.mkPet('星宝','cat','prereg','#fff',-999,-999,'','想念',true);
  initial.pets=[registered]; initial.myPetId=registered.id;
  Object.assign(initial,overrides);
  store[SAVE]=JSON.stringify(initial);
  const state=adapter.readSave(),pet=state.pets[0];
  const scene=compiled.exports.createGameScene({getContext:()=>({})},state,{});
  // Stabilize initial entity clamping, then disable unrelated random wandering.
  Math.random=()=>0.5;scene.update(0);
  assert.equal(adapter.writeSave(state),true);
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
    // The first saved gameplay action also grants a one-time milestone.
    const e=boot({playerTotal:5}), eco=e.t.ecosystem, item=eco.pickups[3]; near(e,item);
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
    e.t.enterWish();
    const playerBefore=clone(e.t.player),entryBefore=clone(e.t.entry);failKey=key;
    e.t.triggerRainbowCeremony(e.pet,plot);
    assert.equal(e.t.ceremony,null,'failed conversion must not start an animation');
    assert.deepEqual(e.t.entry,entryBefore,'the original wish-house entry remains usable');
    e.scene.update(7.1);
    assert.deepEqual(e.state,before);assert.equal(e.state.pets[0],e.pet);assert.equal(store[SAVE],oldSave);
    assert.equal(e.t.ceremony,null);assert.deepEqual(e.t.player,playerBefore);noSuccess();
    assert.deepEqual(restart(),S.normalizeState(before));
    failKey=null;toasts=[];e.t.triggerRainbowCeremony(e.pet,plot);
    assert.equal(e.pet.status,'memorial');assert.equal(e.pet.plot,plot.no);assert.equal(e.pet.stoneTier,2);
    assert.equal(e.pet.firstLightPending,true);
    assert.deepEqual(restart(),S.normalizeState(e.state),'cold read is durable before frame one');
    const committed=store[SAVE],committedWrites=writes;
    assert(e.t.ceremony && e.t.ceremony.t===0);
    e.scene.update(5);
    assert(!/安家啦|已住进/.test(e.t.ceremony.caption));
    assert.equal(store[SAVE],committed);assert.equal(writes,committedWrites);
    assert.deepEqual(restart(),S.normalizeState(e.state),'cold read is durable during the animation');
    e.scene.update(2.1);
    assert.equal(writes,committedWrites,'animation completion must not save or grant twice');
    assert.equal(e.t.selectedPet,e.pet);
    assert(toasts.some(t=>t.includes('已住进')));assert.deepEqual(restart(),S.normalizeState(e.state));
    // Consuming the free first light survives a repeated ceremony without another grant.
    const lamps=e.state.inv.starLamp,lit=e.pet.counts.starLamp;
    assert.equal(e.t.lightOrFlower(e.pet,'starLamp'),true);
    assert.equal(e.pet.firstLightPending,false);assert.equal(e.state.inv.starLamp,lamps);
    assert.equal(e.pet.counts.starLamp,lit+1);const alreadyLit=clone(e.state);
    // An already registered memorial is durable and must not be written again.
    const savedWrites=writes;failKey=key;toasts=[];
    e.t.triggerRainbowCeremony(e.pet,plot);e.scene.update(7.1);
    assert.equal(writes,savedWrites);assert(toasts.some(t=>t.includes('已住进')));
    assert.deepEqual(e.state,alreadyLit);assert.deepEqual(restart(),S.normalizeState(alreadyLit));
  });
}
run('conversion cold-start resumes a memorial without replaying or granting again',()=>{
  const e=boot(),plot=S.PLOTS[0];e.t.enterWish();
  e.t.triggerRainbowCeremony(e.pet,plot);
  assert(e.t.ceremony && e.t.ceremony.t===0);
  // Replace the active scene from saved bytes before the first animation frame.
  const cold=adapter.readSave(),savedWrites=writes;
  const scene=compiled.exports.createGameScene({getContext:()=>({})},cold,{});
  const pet=cold.pets.find(p=>p.id===e.pet.id);
  assert.equal(pet.status,'memorial');assert.equal(pet.plot,plot.no);
  assert.equal(pet.stoneTier,2);assert.equal(pet.firstLightPending,true);
  assert.equal(scene.test.ceremony,null);assert.equal(scene.test.entry.mode,'park');
  assert.equal(scene.test.player.x,plot.x);assert.equal(scene.test.player.y,plot.y+56);
  assert.equal(writes,savedWrites);assert.deepEqual(cold.inv,e.state.inv);
  const lamps=cold.inv.starLamp,lit=pet.counts.starLamp;
  assert.equal(scene.test.lightOrFlower(pet,'starLamp'),true);
  assert.equal(cold.inv.starLamp,lamps);assert.equal(pet.counts.starLamp,lit+1);
  assert.equal(restart().pets[0].firstLightPending,false);
});
run('blob no-drop and three-drop cap survive failure/retry',()=>{
  for (const capped of [false,true]) {
    const e=boot(),eco=e.t.ecosystem,blob=eco.blobs[0];near(e,blob);
    if(capped){e.state.blobDrops=3;e.state.blobSpawned=5;} // Three completed, two still active.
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
run('enterHouse rolls back visits and milestone side effects on save failure',()=>{
  const e=boot({playerTotal:5});
  e.pet.status='memorial'; e.pet.plot=1; e.pet.x=S.PLOTS[0].x; e.pet.y=S.PLOTS[0].y;
  assert.equal(adapter.writeSave(e.state),true);
  const before=clone(e.state); toasts=[]; writes=0;
  failKey=SAVE;
  assert.equal(e.t.enterHouse(e.pet),false);
  assert.deepEqual(e.state,before);
  assert.equal(e.t.entry.mode,'park');
  noSuccess();
  failKey=null; toasts=[];
  assert.equal(e.t.enterHouse(e.pet),true);
  assert.equal(e.pet.counts.visits,before.pets[0].counts.visits+1);
  assert.equal(e.t.entry.mode,'house');
});
if (out) fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({baseline:process.argv.includes('--expect-bugs'),cases},null,2));
for(const c of cases) console.log((c.pass?'PASS ':'FAIL ')+c.name+(c.pass?'':'\n'+c.error));
if(process.argv.includes('--expect-bugs')) {
  assert.equal(cases.filter(c=>!c.pass).length,8,'baseline before v0.66.3 should reproduce transaction failures and lost conversion');
  console.log('EXPECTED BASELINE BUGS REPRODUCED');
} else assert(cases.every(c=>c.pass),'transaction regression failure');
