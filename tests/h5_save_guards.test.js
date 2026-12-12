'use strict';
// Execute the actual inline H5 save/entry functions without a browser or debug exports.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(process.env.GARDEN_H5_SOURCE || path.join(__dirname, '../index.html'), 'utf8').replace(/\r\n/g, '\n');
function section(first, next) {
  const start = source.indexOf(first), end = source.indexOf(next, start + first.length);
  assert(start >= 0 && end > start, 'H5 source section missing: ' + first);
  return source.slice(start, end);
}
const MAIN = 'cyberCemeteryProtoV1';
const EPOCH = MAIN + '__epoch';
const CORRUPT = MAIN + '__corrupt';
const BACKUP = MAIN + '__bak';
const GUARD = MAIN + '__replacing';
const RECOVERY = MAIN + '__recovery_20261212-old';
const functions = [
  section('let infoNeedsRender = true;', 'const SPECIES_EMOJI'),
  section('const PLOTS = (()=>', 'let S = load()'),
  section('function migrateStarLamp(record){', 'function normalizeSave(){'),
  section('function freshState(){', 'function load(){'),
  section('function load(){', 'try{ if(navigator.storage'),
  section('function validateSave(obj){', 'const savePreview'),
  section('function serializeReplacement(run){', 'previewCancel.onclick'),
].join('\n');

function boot(initial = {}, initialReadFault = null, initialWriteFault = null) {
  const data = { ...initial }, reads = [], writes = [], messages = [], timers = [];
  const faults = { read: initialReadFault, write: initialWriteFault };
  const storage = {};
  Object.defineProperties(storage, {
    getItem: { value(key) {
      reads.push(key);
      if (faults.read === key) throw Error('simulated unreadable storage');
      return Object.hasOwn(data, key) ? data[key] : null;
    } },
    setItem: { value(key, value) {
      writes.push(key);
      if (faults.write === key) throw Error('simulated storage quota');
      data[key] = String(value);
      if (!Object.hasOwn(storage, key)) Object.defineProperty(storage, key, { value: true, enumerable: true, configurable: true });
    } },
    removeItem: { value(key) { delete data[key]; delete storage[key]; } },
  });
  for (const key of Object.keys(data)) Object.defineProperty(storage, key, { value: true, enumerable: true, configurable: true });
  const context = {
    localStorage: storage, window: {}, navigator: {}, performance: { timeOrigin: 1000, now: () => 50 },
    feedback: text => messages.push(text), toast: text => messages.push(text), showStale: () => messages.push('stale'),
    replacementError: text => messages.push(text), setTimeout: (fn, delay) => timers.push({ fn, delay }),
    location: { reload() {} }, importRevision: 1, pendingReplacement: null,
    previewConfirm: { disabled: false }, previewCancel: { disabled: false }, previewError: { hidden: true },
    structuredClone,
  };
  vm.createContext(context);
  const run = code => vm.runInContext(code, context);
  run(functions + '\nlet S = load() || freshState();');
  const state = score => {
    const value = run('freshState()');
    value.avatarChosen = true;
    value.playerTotal = score;
    return value;
  };
  const replace = async (incoming, preview = false) => {
    const change = { state: incoming, expectedRaw: run('lastSavedRaw'), revision: 1 };
    if (preview) context.pendingReplacement = change;
    await context.applyReplacement(change);
  };
  return { context, data, reads, writes, messages, timers, faults, run, state, replace };
}
const stateSource = boot();
const raw = score => JSON.stringify(stateSource.state(score));
const snapshot = env => JSON.stringify(env.data);
const primaryWrites = env => env.writes.filter(key => key === MAIN).length;

test('a partly unreadable pet list is rejected rather than silently dropping records', () => {
  const env = boot();
  for (const invalid of [null, false, 'broken pet', []]) {
    const input = env.state(1);
    input.pets.push(invalid);
    const encoded = JSON.stringify(input);
    assert.throws(() => env.context.parseSave(encoded), /invalid pet records/);
  }
  assert.equal(primaryWrites(env), 0);
  const input = env.state(1), ids = input.pets.map(pet => pet.id);
  assert.deepEqual(Array.from(env.context.parseSave(JSON.stringify(input)).pets, pet => pet.id), Array.from(ids));
});

test('a damaged local pet record follows recovery instead of loading a shortened garden', () => {
  const input = stateSource.state(9);
  input.pets.push(null);
  const damaged = JSON.stringify(input), backup = raw(7);
  const env = boot({ [MAIN]: damaged, [BACKUP]: backup });
  assert.equal(env.run('S.playerTotal'), 7);
  assert.equal(env.data[MAIN], damaged);
  assert.equal(env.data[BACKUP], backup);
  assert.equal(primaryWrites(env), 0);
});

for (const key of [MAIN, EPOCH]) {
  test('startup read failure blocks normal save and replacement until a reliable reload: ' + key, async () => {
    const original = { [MAIN]: raw(99), [BACKUP]: raw(88), [EPOCH]: 'known-epoch' };
    const env = boot(original, key), before = snapshot(env);
    env.faults.read = null;
    env.run('S.playerTotal = 1');
    assert.equal(env.run('save()'), false);
    await env.replace(env.state(2));
    assert.equal(snapshot(env), before);
    assert.equal(primaryWrites(env), 0);
    const fresh = boot(original);
    fresh.run('S.playerTotal = 100');
    assert.equal(fresh.run('save()'), true);
    assert.equal(JSON.parse(fresh.data[MAIN]).playerTotal, 100);
  });
}

test('unrecoverable raw content is never overwritten by a fresh garden or coat backfill save', () => {
  const damaged = ' {broken original bytes\n';
  const env = boot({ [MAIN]: damaged }, null, CORRUPT);
  env.run("S.pets[0].coat = 'cat-short-blue'");
  assert.equal(env.run('save()'), false);
  assert.equal(env.data[MAIN], damaged);
  assert.equal(primaryWrites(env), 0);
});

test('a valid fallback cannot overwrite damaged raw content when its safety copy fails', () => {
  const damaged = '{broken main', backup = raw(7);
  const env = boot({ [MAIN]: damaged, [BACKUP]: backup }, null, CORRUPT);
  assert.equal(env.run('S.playerTotal'), 7);
  env.run('S.playerTotal = 8');
  assert.equal(env.run('save()'), false);
  assert.equal(env.data[MAIN], damaged);
  assert.equal(env.data[BACKUP], backup);
  assert.equal(primaryWrites(env), 0);
  env.faults.write = null;
  assert.equal(env.run('save()'), true);
  assert.equal(env.data[CORRUPT], damaged);
  assert.equal(JSON.parse(env.data[MAIN]).playerTotal, 8);
  assert.equal(env.data[BACKUP], backup);
});

test('explicit import preserves damaged bytes, fails safely on quota, and can retry', async () => {
  const damaged = '  {broken archive\n';
  const env = boot({ [MAIN]: damaged, [BACKUP]: '[]' }, null, CORRUPT);
  const before = snapshot(env), incoming = env.state(50);
  await env.replace(incoming);
  assert.equal(snapshot(env), before);
  assert.equal(primaryWrites(env), 0);
  assert.equal(env.data[GUARD], undefined);
  env.faults.write = null;
  await env.replace(incoming);
  assert.equal(env.data[CORRUPT], damaged);
  assert.equal(env.data[BACKUP], '[]');
  assert.equal(JSON.parse(env.data[MAIN]).playerTotal, 50);
  assert.equal(env.data[GUARD], undefined);
  assert.equal(env.timers.length, 1);
  const reopened = boot(env.data);
  reopened.run('S.playerTotal++');
  assert.equal(reopened.run('save()'), true);
  assert.equal(JSON.parse(reopened.data[MAIN]).playerTotal, 51);
  assert.equal(reopened.data[CORRUPT], damaged);
});

test('primary failure after the corrupt copy preserves both original and backup for retry', async () => {
  const damaged = '{original', backup = raw(8);
  const env = boot({ [MAIN]: damaged, [BACKUP]: backup });
  env.faults.write = MAIN;
  await env.replace(env.state(30), true);
  assert.equal(env.data[MAIN], damaged);
  assert.equal(env.data[CORRUPT], damaged);
  assert.equal(env.data[BACKUP], backup);
  assert.equal(Object.keys(env.data).filter(key => key.startsWith(MAIN + '__recovery_')).length, 0);
  env.faults.write = null;
  await env.replace(env.state(30), true);
  assert.equal(JSON.parse(env.data[MAIN]).playerTotal, 30);
  assert.equal(env.data[CORRUPT], damaged);
});

test('malformed primary recovers from a referenced snapshot without retiring it', () => {
  const damaged = JSON.stringify({ pets: [null], __gardenRecovery: [RECOVERY] });
  const backup = raw(12), env = boot({ [MAIN]: damaged, [RECOVERY]: backup });
  assert.equal(env.run('S.playerTotal'), 12);
  assert.equal(env.run('save()'), true);
  assert.equal(env.data[CORRUPT], damaged);
  assert.equal(env.data[RECOVERY], backup);
  assert.deepEqual(JSON.parse(env.data[MAIN]).__gardenRecovery, [RECOVERY]);
});

test('external replacement and epoch changes still reject stale actions before any data write', async () => {
  for (const changed of [MAIN, EPOCH]) {
    const env = boot({ [MAIN]: raw(1), [BACKUP]: raw(2), [EPOCH]: 'before' });
    env.data[changed] = changed === MAIN ? raw(99) : 'after';
    const before = snapshot(env);
    env.run('S.playerTotal = 4');
    assert.equal(env.run('save()'), false);
    await env.replace(env.state(5), true);
    assert.equal(snapshot(env), before);
    assert.equal(env.writes.length, 0);
  }
});

test('a pristine garden still saves and transient write failure does not advance its raw baseline', () => {
  const env = boot();
  assert.equal(env.run('save()'), true);
  const first = env.data[MAIN];
  env.run('S.playerTotal = 4');
  env.faults.write = MAIN;
  assert.equal(env.run('save()'), false);
  assert.equal(env.data[MAIN], first);
  env.faults.write = null;
  assert.equal(env.run('save()'), true);
  assert.equal(JSON.parse(env.data[MAIN]).playerTotal, 4);
});

test('avatar failure keeps the old choice and picker; retry saves before closing and signs in once', () => {
  const env = boot();
  assert.equal(env.run('save()'), true);
  const before = env.run('JSON.stringify(S)'), stored = env.data[MAIN];
  const card = { dataset: { av: 'a4' } }, overlay = { style: { display: 'flex' } };
  Object.assign(env.context, {
    document: { querySelectorAll: () => [card] }, avatarOverlay: overlay, avatarNext: 'enter',
    gardenNotices: null, rewardQ: [], housePet: null,
    todayStr: () => '2026-12-12', unlockedTier: () => 0, myPets: () => [],
    grantCredit() {}, checkMilestones() {}, pumpToast() {}, refreshHUD() {}, refreshHouseStats() {}, refreshCheckin() {},
  });
  env.run(section('function commitGarden(change,credit=true){', 'function bump(') +
    section('function checkInOnEntry(){', 'document.getElementById("btnCheckin")') +
    section('document.querySelectorAll("#avatarGrid .avCard").forEach(card => card.onclick', 'document.getElementById("btnAvatar").onclick'));
  env.faults.write = MAIN;
  card.onclick();
  assert.equal(env.run('JSON.stringify(S)'), before);
  assert.equal(env.data[MAIN], stored);
  assert.equal(overlay.style.display, 'flex');
  assert.equal(env.context.avatarNext, 'enter');
  assert(!env.messages.some(text => text === '就这个样子了'));
  env.faults.write = null;
  card.onclick();
  assert.equal(overlay.style.display, 'none');
  assert.equal(JSON.parse(env.data[MAIN]).avatar, 'a4');
  assert.equal(JSON.parse(env.data[MAIN]).avatarChosen, true);
  assert.equal(JSON.parse(env.data[MAIN]).checkin.total, 1);
  card.onclick();
  assert.equal(JSON.parse(env.data[MAIN]).checkin.total, 1);
});
