'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PLOTS, WISH_HOUSE, freshState, normalizeState, todayStr } = require('../wx-minigame/src/state');
const { buildPath, isClear, landPoint } = require('../wx-minigame/src/pathfinding');
const store = new Map();
let failKey = null;
global.wx = {
  env: { USER_DATA_PATH: 'wxfile://usr' },
  getStorageSync: key => store.get(key) || '',
  setStorageSync(key, value) {
    if (failKey === key) throw Error('quota');
    store.set(key, value);
  },
  getFileSystemManager: () => ({ readFileSync() { throw Error('unexpected file read'); } }),
};
const adapter = require('../wx-minigame/src/wx-adapter');
const park = require('../wx-minigame/src/park-world');
const { checkMilestones } = require('../wx-minigame/src/milestones');
const main = 'star_garden_wx_save_v1', bak = 'star_garden_wx_backup_v1';
const original = normalizeState(null);
original.avatarChosen = true;
test('every directed pair of 50 plots, bridge, wish house, spawn is reachable on dry paths', () => {
  const nodes = PLOTS.map(p => ({x:p.x, y:p.y+56})).concat([
    {x:WISH_HOUSE.x,y:WISH_HOUSE.y+76},{x:2880,y:1500},{x:1650,y:2400},
  ]);
  assert.equal(nodes.length, 53);
  let count = 0;
  for (const a of nodes) for (const b of nodes) {
    if (a === b) continue;
    const path = buildPath(a.x, a.y, b.x, b.y);
    assert.deepEqual(path.at(-1), b);
    let prev = a;
    for (const pt of path) {
      assert.ok(isClear(prev,pt), JSON.stringify([prev,pt]));
      prev = pt;
    }
    count++;
  }
  assert.equal(count, 2756);
  for (let x=0; x<=4800; x+=80) for (let y=0; y<=3200; y+=80) {
    const pt = landPoint(x, y);
    assert.ok(isClear(pt,pt), JSON.stringify(pt));
  }
});
test('on-disk primary, missing primary, malformed object fallback, same-day idempotency', () => {
  const obj = structuredClone(original);
  assert.ok(adapter.writeSave(obj));
  assert.deepEqual(adapter.readSave(), obj);
  assert.ok(park.performDailyCheckin(obj));
  assert.equal(park.performDailyCheckin(obj),null);
  assert.ok(adapter.writeSave(obj));
  store.delete(main);
  assert.deepEqual(adapter.readSave(), original);
  store.set(main, JSON.stringify({pets:[null]}));
  const recovered = adapter.readSave();
  assert.deepEqual(recovered, original);
  assert.ok(adapter.writeSave(recovered));
  assert.deepEqual(JSON.parse(store.get(bak)),original);
});
test('corrupt or unsafe files do not replace unreadable local saves', () => {
  store.clear();
  const bad=structuredClone(original);
  bad.pets[0].photoPath='https://invalid.invalid/ignored.jpg';
  const raw = JSON.stringify(bad);
  store.set(main,raw);
  assert.equal(adapter.readSave(),null);
  assert.equal(adapter.writeSave(original),false);
  assert.equal(store.get(main),raw);
  assert.throws(()=>adapter.portableSave(bad), /Invalid photo/);
  assert.ok(adapter.writeSave(original,original));
});
test('restore slot survives routine saves, second import failing rolls back snapshot', () => {
  store.clear();
  adapter.readSave(); // The cleared fixture starts a new storage session.
  const first=structuredClone(original), next=structuredClone(original);
  next.playerTotal=70;
  assert.ok(adapter.writeSave(first));
  assert.ok(adapter.writeSave(next,first));
  next.playerTotal++;
  assert.ok(adapter.writeSave(next));
  assert.deepEqual(adapter.readBeforeImport(),first);
  failKey=main;
  assert.equal(adapter.writeSave(first,next), false);
  failKey=null;
  assert.deepEqual(adapter.readBeforeImport(),first);
  assert.deepEqual(adapter.readSave(),next);
  const huge=structuredClone(first);
  huge.longText='花'.repeat(320000);
  assert.equal(adapter.writeSave(huge), false);
  assert.deepEqual(adapter.readSave(),next);
});
test('pickups, dropped gifts, cap, day change, tiers, milestone idempotency', () => {
  const obj = structuredClone(original);
  const e = park.createParkEcosystem(obj);
  for(let i=0;i<10;i++) assert.ok(e.tryCollectAt({},e.pickups[0]).collected);
  const before=e.pickups.length;
  assert.ok(e.tryCollectAt({},e.pickups[0]).capped);
  assert.equal(e.pickups.length,before);
  const random = Math.random;
  try {
    Math.random = () => .6;
    assert.equal(e.disperseBlob(e.blobs[0]).dropped,true);
  } finally {Math.random=random;}
  assert.equal(obj.guardDays,1);assert.equal(obj.blobDrops,1);
  assert.equal(e.pickups.at(-1).type,'toy');
  assert.equal(obj.playerTotal,0);
  assert.equal(e.disperseBlob(e.blobs[0]),null);
  assert.ok(e.tryCollectAt({},e.pickups.at(-1)).collected);
  assert.equal(obj.pickToday,10);
  obj.pickDate='2001-01-01';
  assert.ok(e.tryCollectAt({},e.pickups[0]).collected);
  assert.equal(obj.pickToday,1);
  obj.pets[0].mine=true;
  for(const [i,n] of [1,3,7,14,30].entries()){
    obj.checkin = {total:n-1,last:''};
    assert.equal(park.performDailyCheckin(obj).tier,i);
    assert.equal(obj.pets[0].stoneTier,i);
  }
  obj.playerTotal=60;
  obj.pets[0].counts.bless=obj.pets[0].counts.wish=40;
  assert.equal(checkMilestones(obj).length,6);
  assert.deepEqual(obj.milestonesHit,[5,15,30,50]);
  assert.deepEqual(obj.pets[0].keepsakes,['心愿祝福牌','长寿结']);
  const prev=JSON.stringify(obj);
  assert.deepEqual(checkMilestones(obj),[]);
  assert.equal(JSON.stringify(obj),prev);
  assert.equal(obj.checkin.last,todayStr());
});


test('legacy records do not displace an assigned plot or resurrect a stale lamp counter', () => {
  const obj = structuredClone(original);
  obj.pets[0].plot = null;
  obj.pets[0].x = PLOTS[0].x;
  obj.pets[0].y = PLOTS[0].y;
  obj.pets[1].plot = 1;
  obj.pets[0].counts.candle = '9';
  obj.pets[0].counts.starLamp = 0;
  const s = normalizeState(obj);
  assert.notEqual(s.pets[0].plot, 1);
  assert.equal(s.pets[1].plot, 1);
  assert.equal(s.pets[0].counts.starLamp, 0);
});
