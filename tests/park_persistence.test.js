'use strict';
// Execute production code; geometry checks below are independent of its collision helper.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ParkState = require('../wx-minigame/src/park-state');
const { normalizeState, PLOTS, WORLD, BRIDGE, POND, WISH_HOUSE, todayStr } = require('../wx-minigame/src/state');
const { createParkEcosystem } = require('../wx-minigame/src/park-world');
const { buildPath } = require('../wx-minigame/src/pathfinding');
const clone = x => JSON.parse(JSON.stringify(x));
const html = fs.readFileSync(require.resolve('../index.html'),'utf8').replace(/\r\n/g,'\n');
function part(first, next) {
  const start=html.indexOf(first), end=html.indexOf(next,start+first.length);
  assert.ok(start>=0 && end>start,first);
  return html.slice(start,end);
}
function h5(raw) {
  const state=raw?clone(raw):normalizeState(null);
  state.inv.candle=state.inv.starLamp||state.inv.candle||0;delete state.inv.starLamp;
  ParkState.rollDay(state,todayStr(),'candle');
  const context=vm.createContext({S:state,Math,Date,structuredClone,GardenParkState:ParkState,
    WORLD,BRIDGE,POND,BLESS_HOUSE:WISH_HOUSE,todayStr,
    player:{x:3050,y:1990,tx:3050,ty:1990,destQ:[]},
    ceremony:null,housePet:null,pendingHomePet:null,walkPlotTarget:null,
    SFX:{disperse(){}},FXM:{spawn(){}},feedback(){},refreshHUD(){},refreshHouseStats(){},
    save:()=>!context.failSave, rewardQ:[],pumpToast(){},_saveLock:false,gardenNotices:null,
    clamp:(v,a,b)=>Math.max(a,Math.min(b,v))});
  vm.runInContext([
    part('function onBlessHouse(', 'const BRIDGE'),
    part('function segRectHit(', 'function pondWaypoints'),
    part('const NAV_CELL =', 'function cancelWalk'),
    part('const PICK_TYPES = [', 'for(let i=0;i<32;i++) spawnPickup();'),
    part('function commitGarden(', 'function bump('),
    part('let blobs = [], pendingBlob', 'function drawBlobs(now)'),
    part('for(const saved of S.parkState.blobs)', '/* ============ v0.11'),
  ].join('\n'),context);
  return {context,run:code=>vm.runInContext(code,context),state};
}
function random(value, fn) {
  const old=Math.random;Math.random=typeof value==='function'?value:()=>value;
  try{return fn();}finally{Math.random=old;}
}
// Rectangle-interior test by endpoint containment and four edge cross products;
// deliberately not pathfinding's Liang-Barsky implementation or obstacle list.
function inside(p,r) {return p.x>r.x0 && p.x<r.x1 && p.y>r.y0 && p.y<r.y1;}
function intersects(a,b,r) {
  const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  const cut=(c,d)=>cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0;
  const c={x:r.x0,y:r.y0},d={x:r.x1,y:r.y0},e={x:r.x1,y:r.y1},f={x:r.x0,y:r.y1};
  return inside(a,r)||inside(b,r)||cut(c,d)||cut(d,e)||cut(e,f)||cut(f,c);
}
function physical(pets) {
  return [
    {x0:0,y0:1088,x1:2400,y1:2048},{x0:3360,y0:1088,x1:4800,y1:2048},
    {x0:2200,y0:2140,x1:3650,y1:2900},
    {x0:3800,y0:2660,x1:4160,y1:2986},
    ...pets.filter(p=>p.status==='memorial').map(p=>({x0:p.x-40,x1:p.x+40,y0:p.y-88,y1:p.y-6})),
  ];
}
function assertLand(point,pets) {
  assert.ok(point.x>=0&&point.x<=4800&&point.y>=0&&point.y<=3200);
  for(const rect of physical(pets))assert.equal(inside(point,rect),false,JSON.stringify({point,rect}));
}

test('same-day reload restores unfinished blobs without consuming the five daily slots (both engines)',()=>{
  let s=normalizeState(null);s.avatarChosen=true;
  let ids;
  for(let visit=0;visit<6;visit++) {
    const world=createParkEcosystem(s);
    ids ||= world.blobs.map(b=>b.id);
    assert.deepEqual(world.blobs.map(b=>b.id),ids);
    assert.equal(s.blobSpawned,2);assert.equal(s.disperseTotal,0);
    s=normalizeState(clone(s));
  }
  let env=h5();ids=env.run('blobs.map(b=>b.id).join()');
  for(let visit=0;visit<6;visit++) {
    env=h5(env.state);
    assert.equal(env.run('blobs.map(b=>b.id).join()'),ids);
    assert.equal(env.state.blobSpawned,2);assert.equal(env.state.disperseTotal,0);
  }
});

test('WX pending reward persists, collection is once only and completed blob never returns',()=>{
  let s=normalizeState(null);s.avatarChosen=true;let world=createParkEcosystem(s);
  const completed=world.blobs[0].id;
  random(.6,()=>assert.equal(world.disperseBlob(world.blobs[0]).dropped,true));
  assert.equal(s.parkState.blobs.some(b=>b.id===completed),false);
  s=normalizeState(clone(s));world=createParkEcosystem(s);
  const drop=world.pickups.find(p=>p.fromBlob);assert.equal(drop.id,'drop_'+completed);
  const before=s.inv.toy;
  assert.equal(world.tryCollectAt({},drop).collected,true);
  assert.equal(world.tryCollectAt({},drop),null);
  assert.equal(s.inv.toy,before+1);assert.equal(s.parkState.drops.length,0);
  s=normalizeState(clone(s));world=createParkEcosystem(s);
  assert.equal(world.pickups.some(p=>p.fromBlob),false);
  assert.equal(world.blobs.some(b=>b.id===completed),false);assert.equal(s.inv.toy,before+1);
});

test('WX reset makes old pending references inert rather than rewarding a removed encounter',()=>{
  const s=normalizeState(null);s.avatarChosen=true;const world=createParkEcosystem(s);
  const old=world.blobs[0];world.reset();const before=clone(s);
  assert.equal(world.disperseBlob(old),null);assert.deepEqual(s,before);
  assert.equal(world.disperseBlob({...world.blobs[0]}),null);assert.deepEqual(s,before);
});

test('H5 completion rollback preserves live object; successful reward and cross-engine queue survive reload',()=>{
  let env=h5();env.context.failSave=true;
  const before=clone(env.state), ids=env.run('blobs.map(b=>b.id).join()');
  random(.6,()=>assert.equal(env.run('finishDisperse(blobs[0])'),false));
  assert.deepEqual(env.state,before);assert.equal(env.run('blobs.map(b=>b.id).join()'),ids);
  env.context.failSave=false;
  const id=env.run('blobs[0].id');
  random(.6,()=>assert.equal(env.run('finishDisperse(blobs[0])'),true));
  assert.equal(env.run('finishDisperse(blobs[0])'),false);
  env.run('syncParkWorld()');
  assert.equal(env.state.parkState.blobs.some(b=>b.id===id),false);
  assert.equal(env.state.parkState.drops[0].id,'drop_'+id);
  let s=normalizeState(clone(env.state));s.avatarChosen=true;const world=createParkEcosystem(s);
  assert.equal(world.pickups.filter(p=>p.fromBlob).length,1);
  env=h5(s);
  assert.equal(env.state.parkState.drops.length,1);assert.equal(env.run('pickups.filter(p=>p.fromBlob).length'),1);
  assert.equal(env.run('blobs.some(b=>b.id===\"'+id+'\")'),false);
});

test('pending rewards settle once at midnight; failed writes/restart never duplicate inventory',()=>{
  const s=normalizeState(null);s.blobDate='2026-12-01';s.blobSpawned=3;s.blobDrops=2;
  s.parkState={v:1,day:s.blobDate,blobs:[{id:'open',x:500,y:2500}],drops:[
    {id:'old_lamp',x:500,y:2500,type:'starLamp'},{id:'old_food',x:520,y:2500,type:'food'}]};
  const disk=clone(s),lamp=s.inv.starLamp,food=s.inv.food;
  assert.equal(ParkState.rollDay(s,'2026-12-02','starLamp'),true);
  assert.equal(s.inv.starLamp,lamp+1);assert.equal(s.inv.food,food+1);
  assert.equal(s.parkState.drops.length,0);assert.equal(s.parkState.blobs.length,0);
  assert.equal(s.blobSpawned,0);assert.equal(s.blobDrops,0);
  assert.equal(ParkState.rollDay(s,'2026-12-02','starLamp'),false);
  // A failed persistence keeps the old bytes. Reopen recomputes the same single award.
  const cold=normalizeState(disk);ParkState.rollDay(cold,'2026-12-02','starLamp');
  assert.deepEqual(cold,s);
  const saved=normalizeState(clone(s));ParkState.rollDay(saved,'2026-12-02','starLamp');assert.deepEqual(saved,s);
});

test('legacy quotas remain spent; bounded queue rejects inconsistent data and duplicate IDs',()=>{
  const s=normalizeState(null);delete s.parkState;s.blobDate=todayStr();s.blobSpawned=5;s.blobDrops=3;
  ParkState.normalize(s);s.avatarChosen=true;
  assert.equal(createParkEcosystem(s).blobs.length,0);assert.equal(s.blobSpawned,5);
  const b={id:'one',x:500,y:2500};
  for(const mutation of [
    x=>x.parkState.blobs=[b,b],x=>x.parkState.blobs=[{...b,x:NaN}],
    x=>x.parkState.drops=[{...b,type:'__proto__'}],
    x=>x.parkState.blobs=[b,{...b,id:'two'},{...b,id:'three'}],
    x=>x.parkState.day='2026-02-31',x=>x.parkState.blobs=Array(6).fill(b),
  ]){const bad=clone(s);mutation(bad);assert.throws(()=>ParkState.normalize(bad));}
});

test('H5 former pond drift and stone pickup repro remain on reachable ground; registration repairs both',()=>{
  const env=h5();env.run("S.blobSpawned=5;blobTimer=999;blobs=[{id:'pond',x:2500,y:2120,tx:2500,ty:2120,state:'drift',t:0,wait:0,dir:1,motes:[]}];syncParkWorld()");
  random(.999,()=>{for(let i=0;i<201;i++){env.run('blobTick(.05)');assertLand(env.run('blobs[0]'),env.state.pets);}});
  const seq=[.2,.8,(730-60)/4680,(930-60)/3080];let n=0;
  random(()=>seq[n++]??.999,()=>env.run('spawnPickup()'));
  assertLand(env.run('pickups.at(-1)'),env.state.pets);
  // A new memorial may cover an already spawned object. It must move to dry ground.
  env.run("pickups=[{id:'drop_new',x:1000,y:2350,type:'food',fromBlob:true}];blobs=[{id:'new',x:1000,y:2350,tx:1000,ty:2350,state:'drift',wait:10,t:0,motes:[]}];S.blobDrops=1;S.pets.push({status:'memorial',x:1000,y:2400});repairParkWorld();syncParkWorld()");
  assertLand(env.run('pickups[0]'),env.state.pets);assertLand(env.run('blobs[0]'),env.state.pets);
  const dest=env.run('pickups[0]');const route=env.run(`findPath(500,2500,${dest.x},${dest.y})`);
  assert.ok(route?.length);let prev={x:500,y:2500};
  for(const point of route){for(const rect of physical(env.state.pets))assert.equal(intersects(prev,point,rect),false);prev=point;}
});

test('WX plot routes and dynamic objects avoid real stone footprints, including a newly occupied plot',()=>{
  const s=normalizeState(null);s.avatarChosen=true;
  let checked=0;
  // All directed plot pairs, independently testing the rendered solid interior.
  for(const a of PLOTS)for(const b of PLOTS){if(a===b)continue;
    let prev={x:a.x,y:a.y+56};const route=buildPath(prev.x,prev.y,b.x,b.y+56,s.pets);
    assert.deepEqual(route.at(-1),{x:b.x,y:b.y+56});
    for(const point of route){for(const rect of physical(s.pets))assert.equal(intersects(prev,point,rect),false,JSON.stringify({a,b,prev,point,rect}));prev=point;}checked++;
  }
  assert.equal(checked,2450);
  const world=createParkEcosystem(s),b=world.blobs[0],p=world.pickups[0];
  Object.assign(b,{x:1000,y:2350,vx:0,vy:0});Object.assign(p,{x:1000,y:2350});
  s.pets.push({status:'memorial',x:1000,y:2400});world.update(.05,{x:3050,y:1990});
  assertLand(b,s.pets);assertLand(p,s.pets);
});
