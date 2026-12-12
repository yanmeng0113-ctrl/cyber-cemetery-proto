const test = require('node:test');
const assert = require('node:assert/strict');
const {freshState, normalizeState, parseSave, validateSave, grantCredit, saveSignature, PLOTS, todayStr} = require('../wx-minigame/src/state');
const {performDailyCheckin} = require('../wx-minigame/src/park-world');
const {checkMilestones} = require('../wx-minigame/src/milestones');

test('fresh state round-trip is idempotent and detached', () => {
  const raw = freshState(); const before = JSON.stringify(raw);
  const state = normalizeState(raw);
  assert.equal(JSON.stringify(raw), before);
  assert.notEqual(state.pets, raw.pets);
  assert.equal(saveSignature(state), saveSignature(parseSave(JSON.stringify(state))));
  assert.equal(state.inv.starLamp, 5);
  assert.equal(new Set(state.pets.map(p => p.plot)).size, 6);
});

test('old browser inventory, care, photos, titles and date keys survive migration', () => {
  const raw = freshState();
  raw.inv = {food: 12, candle: 8, flower: 9, toy: 4, clothes: 2};
  raw.pets[0].counts = {fed: 4, candle: 7, pray: 5, bless: 12, interact: 9, visits: 2};
  raw.pets[0].lastBlessDate = '2026/12/12';
  raw.pets[0].photo = 'data:image/png;base64,aGVsbG8=';
  raw.pets[0].photoPath = 'wxfile://usr/synthetic-photo.jpg';
  raw.pets[0].keepsakes = ['心愿祝福牌']; raw.pets[0].mine = true;
  raw.pets[0].plot = '3'; raw.pets[1].plot = 3;
  raw.checkin = {total: '30', last: '2026/12/12'};
  raw.creditDate = '2026/12/12'; raw.pickDate = '2026/12/12';
  raw.milestonesHit = ['5', 15]; raw.titles = ['守园人'];
  const s = validateSave(raw);
  assert.equal(s.inv.starLamp, 8); assert.equal(s.pets[0].counts.starLamp, 7);
  assert.equal(s.pets[0].counts.wish, 17);
  assert.equal(s.pets[0].lastWishDate, '2026-12-12');
  assert.equal(s.pets[0].photo, raw.pets[0].photo);
  assert.equal(s.pets[0].photoPath, raw.pets[0].photoPath);
  assert.deepEqual(s.pets[0].keepsakes, ['心愿祝福牌']);
  assert.equal(s.checkin.total, 30); assert.equal(s.checkin.last, '2026-12-12');
  assert.equal(s.creditDate, '2026-12-12'); assert.equal(s.pickDate, '2026-12-12');
  assert.equal(s.pets[0].plot, 3); assert.notEqual(s.pets[1].plot, 3);
  assert.equal(s.saveV, 37); assert.equal(s.mapV, 3);
  assert.deepEqual(s.milestonesHit, [5, 15]);
});

test('partial and hostile numeric fields become bounded integers before gameplay', () => {
  const raw = freshState();
  raw.inv = {food: -4, starLamp: '7', flower: Infinity, toy: 'bad', clothes: 1.5};
  raw.playerTotal = Infinity; raw.creditToday = -9; raw.pickToday = NaN;
  raw.pets[0].counts = {fed: '9', starLamp: -2, wish: Infinity};
  raw.checkin = {total: '4', last: {}};
  raw.pets[0].offerings = [null, 2, {kind:'yarn', x: 120}];
  const s = normalizeState(raw);
  assert.deepEqual(s.inv, {food:0, starLamp:7, flower:0, toy:0, clothes:1});
  assert.equal(s.playerTotal, 0); assert.equal(s.creditToday, 0);
  assert.equal(s.pets[0].counts.fed, 9); assert.equal(s.pets[0].counts.flower, 0);
  assert.equal(s.pets[0].counts.wish, 0); assert.equal(s.checkin.total, 4);
  assert.deepEqual(s.pets[0].offerings, [{kind:'yarn', x:120}]);
  assert.doesNotThrow(() => checkMilestones(s));
});

test('bad pet records are rejected without dropping a photo or changing source', () => {
  for (const bad of [null, 2, [], {id:'x',status:'unknown'}]) {
    const s = freshState(); s.pets.push(bad); const original = JSON.stringify(s);
    assert.throws(() => validateSave(s)); assert.equal(JSON.stringify(s), original);
  }
  const dupe = freshState(); dupe.pets[1].id = dupe.pets[0].id;
  assert.throws(() => validateSave(dupe));
  assert.throws(() => parseSave('{bad'));
  assert.throws(() => validateSave({pets:[]}));
});

test('all 50 plots are unique and overflow is rejected without changing records', () => {
  const s = freshState(); const seed = s.pets[0];
  s.pets = Array.from({length:50}, (_,i) => ({...seed,id:'test-'+i,plot:1}));
  const result = validateSave(s);
  assert.equal(new Set(result.pets.map(p=>p.plot)).size, 50);
  for (const p of result.pets) {
    assert.equal(p.x,PLOTS[p.plot-1].x); assert.equal(p.y,PLOTS[p.plot-1].y);
  }
  s.pets.push({...seed,id:'overflow'});
  assert.throws(() => validateSave(s), /not enough/);
  assert.equal(s.pets.length,51);
});

test('grantCredit prevents negative, nonfinite, string concatenation and over-cap rewards', () => {
  const s = normalizeState(freshState());
  assert.equal(grantCredit(s, '3'), 3); assert.equal(s.playerTotal, 3);
  for (const n of [-5, NaN, Infinity, '-4', 'bad']) assert.equal(grantCredit(s,n),0);
  assert.equal(s.playerTotal,3);
  assert.equal(grantCredit(s,1000),33); assert.equal(grantCredit(s),0);
  assert.equal(s.creditToday,36); assert.equal(s.playerTotal,36);
  s.creditDate = '2000-01-01'; assert.equal(grantCredit(s,2),2);
  assert.equal(s.creditToday,2); assert.equal(s.playerTotal,38);
  s.playerTotal = Number.MAX_SAFE_INTEGER; assert.equal(grantCredit(s,2),0);
});

test('legacy current-day check-in does not repeat and milestone reward is stable after reload', () => {
  const s = freshState(); const today = todayStr();
  s.checkin = {total:'4', last:today.replaceAll('-', '/')};
  s.playerTotal=15; s.milestonesHit=['5', '15'];
  const loaded=validateSave(s); const inv=JSON.stringify(loaded.inv);
  assert.equal(performDailyCheckin(loaded),null);
  assert.deepEqual(checkMilestones(loaded),[]); assert.equal(JSON.stringify(loaded.inv),inv);
  const next=validateSave(loaded); next.checkin.last='2000-01-01';
  assert.equal(performDailyCheckin(next).total,5);
  assert.equal(performDailyCheckin(next),null);
});

test('prototype keys never reach state assignment and remote photo links are dropped', () => {
  const s = freshState(); s.pets[0].photo=null;
  const json=JSON.stringify(s).replace('{','{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},');
  const loaded=parseSave(json); const target={}; Object.assign(target,loaded);
  assert.equal(Object.getPrototypeOf(target),Object.prototype);
  assert.equal(target.polluted,undefined); assert.equal({}.polluted,undefined);
  assert.equal(Object.hasOwn(loaded,'__proto__'),false);
  assert.equal(Object.hasOwn(loaded,'constructor'),false);
  assert.equal(loaded.pets[0].photo,null);
});

test('unsupported asset keys and old alive status are safe to render', () => {
  const {furnishOf} = require('../wx-minigame/src/furniture');
  for (const key of ['constructor', 'toString', '__proto__', 'unknown']) {
    const s=freshState(); s.pets[0].species=key; s.pets[0].coat=key; s.pets[0].status='alive';
    s.pets[0].furnish={A:key,B:key};
    const pet=validateSave(s).pets[0];
    assert.equal(pet.species,'cat'); assert.equal(pet.status,'prereg'); assert.equal(pet.coat,'');
    assert.doesNotThrow(()=>furnishOf(pet));
    assert.equal(pet.furnish.A,'cat_tree');
  }
});

test('other is a portable profile category and never becomes a cat on reload', () => {
  const {DEFAULT_COAT, COATPACKS, REG_SPECIES}=require('../wx-minigame/src/coats');
  const {furnishOf}=require('../wx-minigame/src/furniture');
  const s=freshState();Object.assign(s.pets[0],{species:'other',coat:'',furnish:{},breed:'自定义'});
  const p=validateSave(validateSave(s)).pets[0];
  assert.equal(p.species,'other');assert.equal(p.breed,'自定义');assert.equal(p.coat,'');
  assert.ok(REG_SPECIES.some(sp=>sp.key==='other') && COATPACKS[DEFAULT_COAT.other]);
  assert.deepEqual(furnishOf(p),{A:'none',B:'none'});
});

test('nonempty invalid photo aborts import without silently erasing it', () => {
  for (const photo of ['https://example.invalid/private.jpg','data:image/png,invalid',42]) {
    const s=freshState();s.pets[0].photo=photo;
    assert.throws(()=>validateSave(s),/invalid pet photo/);
    assert.equal(s.pets[0].photo,photo);
  }
});
