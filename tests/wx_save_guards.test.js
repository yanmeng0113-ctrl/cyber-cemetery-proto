'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeState } = require('../wx-minigame/src/state');
const adapterPath = require.resolve('../wx-minigame/src/wx-adapter');
const MAIN = 'star_garden_wx_save_v1';
const BACKUP = 'star_garden_wx_backup_v1';
const RESTORE = 'star_garden_wx_before_import_v1';
let adapter, store, writes, readFailure, writeFailure;

const garden = score => ({ ...normalizeState(null), avatarChosen: true, playerTotal: score });
const rawGarden = score => JSON.stringify(garden(score));
const snapshot = () => structuredClone(Object.fromEntries(store));
const disk = () => JSON.parse(store.get(MAIN));

test.beforeEach(() => {
  store = new Map();
  writes = [];
  readFailure = writeFailure = null;
  global.wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getStorageSync(key) {
      if (key === readFailure) throw Error('temporarily unreadable');
      const value = store.get(key) ?? '';
      return typeof value === 'object' ? structuredClone(value) : value;
    },
    setStorageSync(key, value) {
      if (key === writeFailure) throw Error('quota');
      writes.push(key);
      store.set(key, value);
    },
    showToast() {},
  };
  // A fresh adapter is a new game session, without weakening production guards.
  delete require.cache[adapterPath];
  adapter = require(adapterPath);
});

test('a direct first save can initialize only a reliably empty three-slot store', () => {
  const first = garden(1);
  assert.equal(adapter.writeSave(first), true);
  const firstRaw = store.get(MAIN);
  first.playerTotal = 2;
  assert.equal(adapter.writeSave(first), true);
  assert.equal(store.get(BACKUP), firstRaw);
  assert.equal(disk().playerTotal, 2);
  assert.equal(adapter.saveFailed(), false);
});

test('a caller that has not loaded an existing save cannot replace it', () => {
  store.set(MAIN, rawGarden(99));
  store.set(BACKUP, rawGarden(90));
  store.set(RESTORE, rawGarden(80));
  const before = snapshot();
  assert.equal(adapter.writeSave(garden(0)), false);
  assert.equal(adapter.writeSave(garden(4), garden(0)), false);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(writes, []);
  const loaded = adapter.readSave();
  loaded.playerTotal++;
  assert.equal(adapter.writeSave(loaded), true);
  assert.equal(disk().playerTotal, 100);
});

test('a primary read error never promotes a stale backup or permits an import override', () => {
  store.set(MAIN, rawGarden(99));
  store.set(BACKUP, rawGarden(2));
  store.set(RESTORE, rawGarden(1));
  const before = snapshot();
  readFailure = MAIN;
  assert.equal(adapter.readSave(), null);
  readFailure = null;
  assert.equal(adapter.writeSave(garden(2)), false);
  assert.equal(adapter.writeSave(garden(4), garden(2)), false);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(writes, []);
  const reloaded = adapter.readSave();
  assert.equal(reloaded.playerTotal, 99);
  reloaded.playerTotal++;
  assert.equal(adapter.writeSave(reloaded), true);
  assert.equal(disk().playerTotal, 100);
});

test('an unreadable backup is not skipped in favor of an older restore slot', () => {
  store.set(MAIN, '{broken');
  store.set(BACKUP, rawGarden(20));
  store.set(RESTORE, rawGarden(1));
  const before = snapshot();
  readFailure = BACKUP;
  assert.equal(adapter.readSave(), null);
  readFailure = null;
  assert.equal(adapter.writeSave(garden(4), garden(0)), false);
  assert.deepEqual(snapshot(), before);
  assert.equal(adapter.readSave().playerTotal, 20);
});

for (const raw of ['', '{broken', '{"pets":[null]}', '{"pets":[]}']) {
  test('reliably missing or invalid primary can be repaired from backup: ' + JSON.stringify(raw), () => {
    if (raw !== '') store.set(MAIN, raw);
    const backup = rawGarden(7);
    const restore = rawGarden(3);
    store.set(BACKUP, backup);
    store.set(RESTORE, restore);
    const loaded = adapter.readSave();
    assert.equal(loaded.playerTotal, 7);
    loaded.playerTotal++;
    assert.equal(adapter.writeSave(loaded), true);
    assert.equal(disk().playerTotal, 8);
    assert.equal(store.get(BACKUP), backup);
    assert.equal(store.get(RESTORE), restore);
  });
}

test('a reliably corrupt main and backup can recover from the third slot', () => {
  store.set(MAIN, '{main');
  store.set(BACKUP, '{backup');
  const restore = rawGarden(6);
  store.set(RESTORE, restore);
  const loaded = adapter.readSave();
  assert.equal(loaded.playerTotal, 6);
  assert.equal(adapter.writeSave(loaded), true);
  assert.equal(disk().playerTotal, 6);
  assert.equal(store.get(BACKUP), '{backup');
  assert.equal(store.get(RESTORE), restore);
});

test('explicit import can repair known bad JSON while preserving its original bytes', () => {
  const broken = '  {broken original bytes\n';
  store.set(MAIN, broken);
  store.set(BACKUP, '[]');
  assert.equal(adapter.readSave(), null);
  const current = garden(0);
  assert.equal(adapter.writeSave(current), false);
  assert.equal(adapter.writeSave(garden(9), current), true);
  assert.equal(store.get(RESTORE), broken);
  assert.equal(store.get(BACKUP), '[]');
  assert.equal(disk().playerTotal, 9);
  // The scene reuses this object after adopting the imported data.
  Object.assign(current, disk());
  current.playerTotal++;
  assert.equal(adapter.writeSave(current), true);
  assert.equal(disk().playerTotal, 10);
  assert.equal(store.get(RESTORE), broken);
});

test('an externally replaced primary blocks normal save, import and retries before any slot write', () => {
  store.set(MAIN, rawGarden(1));
  store.set(BACKUP, rawGarden(2));
  store.set(RESTORE, rawGarden(3));
  const current = adapter.readSave();
  store.set(MAIN, rawGarden(99));
  const before = snapshot();
  current.playerTotal = 4;
  assert.equal(adapter.writeSave(current), false);
  assert.equal(adapter.writeSave(garden(5), current), false);
  assert.equal(adapter.readBeforeImport().playerTotal, 3);
  assert.equal(adapter.writeSave(current), false);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(writes, []);
});

test('an external deletion is a change, not permission to recreate the old primary', () => {
  store.set(MAIN, rawGarden(1));
  store.set(BACKUP, rawGarden(2));
  const current = adapter.readSave();
  store.delete(MAIN);
  const before = snapshot();
  assert.equal(adapter.writeSave(current), false);
  assert.equal(adapter.writeSave(garden(5), current), false);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(writes, []);
});

test('reading a newer session never reauthorizes the older state object', () => {
  store.set(MAIN, rawGarden(1));
  const stale = adapter.readSave();
  store.set(MAIN, rawGarden(99));
  const latest = adapter.readSave();
  const before = snapshot();
  stale.playerTotal = 4;
  assert.equal(adapter.writeSave(stale), false);
  assert.equal(adapter.writeSave(garden(5), stale), false);
  assert.deepEqual(snapshot(), before);
  latest.playerTotal++;
  assert.equal(adapter.writeSave(latest), true);
  assert.equal(disk().playerTotal, 100);
});

for (const initialReadFailure of [false, true]) {
  test('an unbound fresh state cannot overwrite a later loaded primary, read failure: ' + initialReadFailure, () => {
    if (initialReadFailure) readFailure = MAIN;
    assert.equal(adapter.readSave(), null);
    const staleFresh = garden(0);
    readFailure = null;
    store.set(MAIN, rawGarden(99));
    const latest = adapter.readSave();
    const before = snapshot();
    staleFresh.playerTotal = 5;
    assert.equal(adapter.writeSave(staleFresh), false);
    assert.equal(adapter.writeSave(garden(6), staleFresh), false);
    assert.deepEqual(snapshot(), before);
    latest.playerTotal++;
    assert.equal(adapter.writeSave(latest), true);
    assert.equal(disk().playerTotal, 100);
  });
}

for (const slot of [BACKUP, RESTORE]) {
  test('an unbound fresh state cannot replace a later recovery from ' + slot, () => {
    assert.equal(adapter.readSave(), null);
    const staleFresh = garden(0);
    store.set(slot, rawGarden(99));
    const recovered = adapter.readSave();
    assert.equal(recovered.playerTotal, 99);
    const before = snapshot();
    assert.equal(adapter.writeSave(staleFresh), false);
    assert.equal(adapter.writeSave(garden(6), staleFresh), false);
    assert.deepEqual(snapshot(), before);
    recovered.playerTotal++;
    assert.equal(adapter.writeSave(recovered), true);
    assert.equal(disk().playerTotal, 100);
  });
}

test('non-object write arguments fail before mutating any storage slot', () => {
  store.set(MAIN, rawGarden(1));
  store.set(BACKUP, rawGarden(2));
  store.set(RESTORE, rawGarden(3));
  const current = adapter.readSave();
  const before = snapshot();
  for (const bad of [null, undefined, 0, 7, true, 'save', []]) {
    assert.equal(adapter.writeSave(bad), false);
    assert.equal(adapter.writeSave(bad, current), false);
  }
  for (const bad of [7, true, 'save', []]) {
    assert.equal(adapter.writeSave(garden(4), bad), false);
  }
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(writes, []);
});

test('comparison uses stored bytes and detached legacy objects rather than normalized output', () => {
  const legacy = garden(7);
  legacy.checkin = { total: '2', last: '2026/12/01' };
  store.set(MAIN, legacy);
  const current = adapter.readSave();
  assert.notDeepEqual(current.checkin, legacy.checkin);
  current.playerTotal++;
  assert.equal(adapter.writeSave(current), true);
  assert.equal(disk().playerTotal, 8);
  store.set(MAIN, '\n' + JSON.stringify(disk(), null, 2) + '\n');
  const reloaded = adapter.readSave();
  reloaded.playerTotal++;
  assert.equal(adapter.writeSave(reloaded), true);
  assert.equal(disk().playerTotal, 9);
});

test('a transient primary read failure during save keeps the baseline for a safe retry', () => {
  store.set(MAIN, rawGarden(1));
  const current = adapter.readSave();
  const before = snapshot();
  current.playerTotal = 2;
  readFailure = MAIN;
  assert.equal(adapter.writeSave(current), false);
  assert.deepEqual(snapshot(), before);
  readFailure = null;
  assert.equal(adapter.writeSave(current), true);
  assert.equal(disk().playerTotal, 2);
  assert.equal(adapter.saveFailed(), false);
});

for (const key of [MAIN, BACKUP]) {
  test('failed ordinary write to ' + key + ' does not advance the baseline', () => {
    store.set(MAIN, rawGarden(1));
    const current = adapter.readSave();
    const original = store.get(MAIN);
    current.playerTotal = 2;
    writeFailure = key;
    assert.equal(adapter.writeSave(current), false);
    assert.equal(store.get(MAIN), original);
    writeFailure = null;
    assert.equal(adapter.writeSave(current), true);
    assert.equal(disk().playerTotal, 2);
    assert.equal(store.get(BACKUP), original);
  });
}

for (const key of [MAIN, RESTORE]) {
  test('failed import write to ' + key + ' preserves the restore slot and permits retry', () => {
    store.set(MAIN, rawGarden(1));
    store.set(BACKUP, rawGarden(2));
    store.set(RESTORE, rawGarden(3));
    const current = adapter.readSave();
    const incoming = garden(10);
    const before = snapshot();
    writeFailure = key;
    assert.equal(adapter.writeSave(incoming, current), false);
    assert.deepEqual(snapshot(), before);
    writeFailure = null;
    assert.equal(adapter.writeSave(incoming, current), true);
    assert.equal(disk().playerTotal, 10);
    assert.equal(adapter.readBeforeImport().playerTotal, 1);
    Object.assign(current, incoming);
    current.playerTotal++;
    assert.equal(adapter.writeSave(current), true);
    assert.equal(disk().playerTotal, 11);
    assert.equal(adapter.readBeforeImport().playerTotal, 1);
  });
}

test('a failed empty-store bootstrap can retry once all three reads succeed', () => {
  const first = garden(1);
  readFailure = BACKUP;
  assert.equal(adapter.writeSave(first), false);
  assert.deepEqual(snapshot(), {});
  readFailure = null;
  assert.equal(adapter.writeSave(first), true);
  assert.equal(disk().playerTotal, 1);
});

const CORRUPT = 'star_garden_wx_corrupt_v1';
for (const damaged of ['  {broken exact bytes\n', { pets: [null], latestUnrecoverableField: 'keep me' }]) {
  test('automatic fallback isolates the original primary independently of both valid snapshots: ' + typeof damaged, () => {
    store.set(MAIN, structuredClone(damaged));
    const backup = rawGarden(7), restore = rawGarden(3);
    store.set(BACKUP, backup); store.set(RESTORE, restore);
    const recovered = adapter.readSave(); recovered.playerTotal = 8;
    assert.equal(adapter.writeSave(recovered), true);
    assert.deepEqual(store.get(CORRUPT), damaged);
    assert.equal(store.get(BACKUP), backup);
    assert.equal(store.get(RESTORE), restore);
    assert(writes.indexOf(CORRUPT) < writes.indexOf(MAIN));
    recovered.playerTotal = 9;
    assert.equal(adapter.writeSave(recovered), true);
    assert.deepEqual(store.get(CORRUPT), damaged, 'routine saves never rotate away the isolated original');
  });
}

for (const fault of ['read', 'write']) {
  test('failed corrupt-primary isolation ' + fault + ' blocks recovery and import writes and safely retries', () => {
    const damaged = ' {broken primary\n', oldIsolation = '{older recovery';
    store.set(MAIN, damaged); store.set(BACKUP, rawGarden(7)); store.set(RESTORE, rawGarden(3));
    store.set(CORRUPT, oldIsolation);
    const recovered = adapter.readSave(), before = snapshot();
    recovered.playerTotal = 8;
    if (fault === 'read') readFailure = CORRUPT; else writeFailure = CORRUPT;
    assert.equal(adapter.writeSave(recovered), false);
    assert.equal(adapter.writeSave(garden(50), recovered), false);
    assert.deepEqual(snapshot(), before);
    assert.deepEqual(writes, []);
    readFailure = writeFailure = null;
    assert.equal(adapter.writeSave(recovered), true);
    assert.equal(store.get(CORRUPT), damaged);
    assert.equal(disk().playerTotal, 8);
    assert.equal(store.get(BACKUP), before[BACKUP]);
    assert.equal(store.get(RESTORE), before[RESTORE]);
  });
}

test('primary failure after isolation retains exact corrupt bytes and good fallback for retry', () => {
  const damaged = ' {broken primary\n', backup = rawGarden(7), restore = rawGarden(3);
  store.set(MAIN, damaged); store.set(BACKUP, backup); store.set(RESTORE, restore);
  const recovered = adapter.readSave(); recovered.playerTotal = 8;
  writeFailure = MAIN;
  assert.equal(adapter.writeSave(recovered), false);
  assert.equal(store.get(MAIN), damaged);
  assert.equal(store.get(CORRUPT), damaged);
  assert.equal(store.get(BACKUP), backup);
  assert.equal(store.get(RESTORE), restore);
  // No second copy is needed: an already isolated original can survive a quota
  // failure affecting only that slot while the primary save succeeds on retry.
  writeFailure = CORRUPT;
  assert.equal(adapter.writeSave(recovered), true);
  assert.equal(disk().playerTotal, 8);
  assert.equal(store.get(CORRUPT), damaged);
  assert.equal(writes.filter(key => key === CORRUPT).length, 1);
});

test('a replacement seen after corrupt-primary recovery is rejected before touching quarantine', () => {
  store.set(MAIN, '{broken'); store.set(BACKUP, rawGarden(7));
  const recovered = adapter.readSave();
  store.set(MAIN, rawGarden(99));
  const before = snapshot();
  assert.equal(adapter.writeSave(recovered), false);
  assert.equal(adapter.writeSave(garden(9), recovered), false);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(writes, []);
});
