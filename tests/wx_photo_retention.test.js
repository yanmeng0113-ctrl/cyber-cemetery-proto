'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeState } = require('../wx-minigame/src/state');
const adapterPath = require.resolve('../wx-minigame/src/wx-adapter');
const MAIN = 'star_garden_wx_save_v1';
const BACKUP = 'star_garden_wx_backup_v1';
const RESTORE = 'star_garden_wx_before_import_v1';
const CORRUPT = 'star_garden_wx_corrupt_v1';
const DIR = 'wxfile://usr';
const DAY = 86400000, INTERVAL = 600000, START = 1800000000000;
const OLD = START - 2 * DAY;
const file = (n, kind = 'photo', ext = 'jpg', time = OLD) =>
  DIR + '/pet_' + kind + '_' + time + '_' + n + '.' + ext;
const garden = (...paths) => {
  const state = normalizeState(null);
  paths.forEach((path, i) => { state.pets[i].photoPath = path; });
  return state;
};
const raw = (...paths) => JSON.stringify(garden(...paths));

let adapter, store, files, fs, listings, removed, images, now, failWrite;
test.beforeEach(t => {
  now = START;
  t.mock.method(Date, 'now', () => now);
  store = new Map();
  files = new Set();
  listings = [];
  removed = [];
  images = [];
  failWrite = null;
  fs = {
    readdir(job) { listings.push(job); },
    unlinkSync(path) { removed.push(path); files.delete(path); },
    writeFileSync(path) { files.add(path); },
    saveFileSync(from, path) { files.add(path); },
    readFileSync(path) { if (!files.has(path)) throw Error('missing photo'); return 'YQ=='; },
  };
  global.wx = {
    env: { USER_DATA_PATH: DIR },
    getFileSystemManager: () => fs,
    getStorageSync(key) { return store.has(key) ? structuredClone(store.get(key)) : ''; },
    setStorageSync(key, value) {
      if (key === failWrite) throw Error('quota');
      store.set(key, value);
    },
    createImage() { const img = { width: 100, height: 100 }; images.push(img); return img; },
    chooseMedia(job) { job.success({ tempFilePaths: ['album.jpg'] }); },
    createCanvas: () => ({
      getContext: () => ({ fillRect() {}, drawImage() {} }),
      toTempFilePathSync: () => 'temp.jpg',
    }),
  };
  delete require.cache[adapterPath];
  adapter = require(adapterPath);
});

function complete(job = listings.at(-1)) {
  assert.equal(job.dirPath, DIR);
  job.success({ files: [...files].map(p => p.slice(DIR.length + 1)) });
}

test('only unreferenced copies are collected, including after actual backup rotation', () => {
  const old = file(1), other = file(2), restored = file(3, 'import', 'webp'), archived = file(4);
  const orphan = file(5, 'import', 'png'), extra = file(6);
  files = new Set([old, other, restored, archived, orphan, extra]);
  store.set(MAIN, raw(old, other));
  store.set(RESTORE, JSON.stringify({ ...garden(restored), legacy: { picture: extra } }));
  store.set(CORRUPT, garden(archived)); // Legacy storage can hold a raw object.
  const state = adapter.readSave();
  const replacement = adapter.persistDataUrlPhoto('data:image/jpeg;base64,YQ==');
  state.pets[0].photoPath = replacement;
  assert.equal(adapter.writeSave(state), true);
  assert.equal(JSON.parse(store.get(BACKUP)).pets[0].photoPath, old);
  complete();
  assert.deepEqual(removed, [orphan]);
  assert.equal(adapter.portableSave(JSON.parse(store.get(BACKUP))).pets[0].photo, 'data:image/jpeg;base64,YQ==');
  assert.equal(adapter.portableSave(adapter.readBeforeImport()).pets[0].photo, 'data:image/webp;base64,YQ==');
  now += 2 * DAY;
  state.playerTotal++;
  assert.equal(adapter.writeSave(state), true);
  assert.equal(JSON.parse(store.get(BACKUP)).pets[0].photoPath, replacement);
  complete();
  assert.deepEqual(removed, [orphan, old]);
  assert.deepEqual(files, new Set([other, restored, archived, extra, replacement]));
  adapter.discardNewPhoto(replacement);
  assert.ok(files.has(replacement), 'a stale rollback cannot discard the committed path');
});

test('restoring a pre-import save preserves both gardens and the routine backup', () => {
  files = new Set([file(1), file(2), file(3), file(4)]);
  store.set(MAIN, raw(file(1)));
  store.set(BACKUP, garden(file(2)));
  store.set(RESTORE, raw(file(3)));
  const state = adapter.readSave(), restore = adapter.readBeforeImport();
  assert.equal(adapter.writeSave(restore, state), true);
  complete();
  assert.deepEqual(removed, [file(4)]);
  assert.equal(adapter.readBeforeImport().pets[0].photoPath, file(1));
  assert.equal(adapter.readSave().pets[0].photoPath, file(3));
});

test('full basename, timestamp, serial, source extension and 24-hour age must all match', () => {
  const kept = ['album.jpg', 'pet_photo_123.jpg', 'pet_import_123_1.png',
    'pet_photo_' + OLD + '.jpg', 'pet_photo_' + OLD + '_1.png', 'pet_photo_' + OLD + '_1.webp',
    'pet_photo_' + OLD + '_0.jpg', 'pet_photo_' + OLD + '_01.jpg', 'pet_import_' + OLD + '_1.jpeg',
    'pet_photo_' + OLD + '_1.jpg.bak', 'pet_photo_' + OLD + '_1.jpg\n', 'pet_photo_' + OLD + '_1.JPG',
    '../pet_photo_' + OLD + '_9.jpg', 'nested/pet_import_' + OLD + '_9.png', file(91)].map(n => DIR + '/' + n);
  kept.push(file(7, 'photo', 'jpg', now - DAY + 1), file(8, 'import', 'png', now + DAY));
  const eligible = [file(1), file(2, 'import'), file(3, 'import', 'png'), file(4, 'import', 'webp', now - DAY)];
  files = new Set([...kept, ...eligible]);
  assert.equal(adapter.writeSave(garden()), true);
  complete();
  assert.deepEqual(removed, eligible);
  assert.deepEqual(files, new Set(kept));
});

for (const key of [MAIN, BACKUP, RESTORE, CORRUPT]) {
  for (const mode of ['unreadable', 'corrupt']) {
    test(mode + ' ' + key + ' blocks all cleanup without changing save status', () => {
      files.add(file(1));
      assert.equal(adapter.writeSave(garden()), true);
      if (mode === 'corrupt') store.set(key, '{"pets":[{"photoPath":"' + file(1));
      else {
        const read = wx.getStorageSync;
        wx.getStorageSync = k => { if (k === key) throw Error('offline'); return read(k); };
      }
      complete();
      assert.deepEqual(removed, []);
      assert.equal(adapter.saveFailed(), false);
    });
  }
}

test('recovering from a damaged primary preserves its exact bytes and all local copies', () => {
  const damaged = '{"pets":[{"photoPath":"' + file(1);
  store.set(MAIN, damaged);
  store.set(BACKUP, raw(file(2)));
  files = new Set([file(1), file(2), file(3)]);
  const state = adapter.readSave();
  assert.equal(adapter.writeSave(state), true);
  assert.equal(store.get(CORRUPT), damaged);
  complete();
  assert.deepEqual(removed, []);
});

test('invalid shapes, future schemas, duplicate keys and lossy photo normalization fail closed', () => {
  const duplicate = raw().replace('"photoPath":null', '"photoPath":"' + file(1) + '","photoPath":null');
  const state = garden();
  files = new Set([file(1), file(2)]);
  for (const bad of [null, false, { pets: [] }, { ...garden(), saveV: 99 }, duplicate,
    garden({ path: file(1) }), garden('https://example.invalid/photo.png')]) {
    store.set(RESTORE, bad);
    assert.equal(adapter.writeSave(state), true);
    complete();
    assert.deepEqual(removed, []);
    now += INTERVAL;
  }
});

for (const key of [MAIN, BACKUP, RESTORE]) {
  test('failed write to ' + key + ' cancels earlier scans and only rolls back staged files', () => {
    files = new Set([file(1), file(2)]);
    const state = garden(file(1));
    assert.equal(adapter.writeSave(state), true);
    const pending = adapter.persistDataUrlPhoto('data:image/jpeg;base64,YQ==');
    const next = key === RESTORE ? garden(pending) : state;
    next.pets[0].photoPath = pending;
    failWrite = key;
    now += INTERVAL;
    assert.equal(adapter.writeSave(next, key === RESTORE ? state : null), false);
    assert.equal(listings.length, 1);
    complete();
    assert.deepEqual(removed, []);
    adapter.discardNewPhoto(file(1));
    adapter.discardNewPhoto(pending);
    assert.deepEqual(removed, [pending]);
    assert.equal(JSON.parse(store.get(MAIN)).pets[0].photoPath, file(1));
    assert.equal(adapter.saveFailed(), true);
  });
}

test('during staged import and album selection overlapping saves cannot collect in-flight photos', async () => {
  const state = garden();
  files.add(file(1));
  assert.equal(adapter.writeSave(state), true);
  const incoming = garden();
  incoming.pets[0].photo = 'data:image/webp;base64,YQ==';
  const staged = adapter.stagePhotos(incoming);
  const picked = adapter.pickAndSavePhoto();
  images[1].onload();
  const albumPath = await picked;
  complete();
  assert.deepEqual(removed, ['temp.jpg']);
  now += 2 * DAY;
  assert.equal(adapter.writeSave(state), true);
  assert.equal(listings.length, 1);
  images[0].onload();
  const [imported] = await staged;
  incoming.pets[1].photoPath = albumPath;
  assert.equal(adapter.writeSave(incoming, state), true);
  complete();
  assert.deepEqual(removed, ['temp.jpg', file(1)]);
  assert.deepEqual(files, new Set([albumPath, imported]));
});

test('overlapping re-loads, identical saves and external primary updates invalidate listings', () => {
  files.add(file(1));
  const state = garden();
  assert.equal(adapter.writeSave(state), true);
  adapter.readSave();
  complete();
  now += INTERVAL;
  assert.equal(adapter.writeSave(state), true);
  assert.equal(adapter.writeSave(state), true);
  complete();
  now += INTERVAL;
  assert.equal(adapter.writeSave(state), true);
  store.set(MAIN, raw(file(2)));
  complete();
  assert.deepEqual(removed, []);
});

test('a changed recovery slot between two unlinks halts the batch immediately', () => {
  files = new Set([file(1), file(2), file(3)]);
  const unlink = fs.unlinkSync;
  fs.unlinkSync = path => { unlink(path); store.set(RESTORE, raw(file(2))); };
  assert.equal(adapter.writeSave(garden()), true);
  complete();
  assert.deepEqual(removed, [file(1)]);
  assert.ok(files.has(file(2)));
});

test('four deletions per pass, a ten-minute cooldown and single-use callbacks', () => {
  const state = garden();
  files = new Set(Array.from({ length: 10 }, (_, i) => file(i + 1)));
  assert.equal(adapter.writeSave(state), true);
  complete(); complete();
  assert.equal(removed.length, 4);
  now += INTERVAL - 1;
  for (let i = 0; i < 20; i++) assert.equal(adapter.writeSave(state), true);
  assert.equal(listings.length, 1);
  now++;
  assert.equal(adapter.writeSave(state), true);
  complete();
  assert.equal(removed.length, 8);
  now += INTERVAL;
  assert.equal(adapter.writeSave(state), true);
  complete();
  assert.equal(removed.length, 10);
});

test('large directory windows rotate without touching unrelated files', () => {
  const state = garden();
  files = new Set(Array.from({ length: 256 }, (_, i) => DIR + '/other-' + i));
  files.add(file(1));
  assert.equal(adapter.writeSave(state), true);
  complete();
  assert.deepEqual(removed, []);
  now += INTERVAL;
  assert.equal(adapter.writeSave(state), true);
  complete();
  assert.deepEqual(removed, [file(1)]);
});

for (const failure of ['missing', 'manager', 'listing', 'failed callback', 'unlink']) {
  test(failure + ' filesystem error never turns a committed write into a failed transaction', () => {
    const state = garden();
    const fail = () => { throw Error('filesystem error'); };
    files.add(file(1));
    if (failure === 'missing') delete wx.getFileSystemManager;
    if (failure === 'manager') wx.getFileSystemManager = fail;
    if (failure === 'listing') fs.readdir = fail;
    if (failure === 'failed callback') fs.readdir = job => { job.fail({}); complete(job); };
    if (failure === 'unlink') { fs.unlinkSync = fail; fs.readdir = job => complete(job); }
    assert.equal(adapter.writeSave(state), true);
    assert.equal(store.get(MAIN), JSON.stringify(state));
    assert.equal(adapter.saveFailed(), false);
    assert.deepEqual(removed, []);
    state.playerTotal++;
    assert.equal(adapter.writeSave(state), true);
    assert.equal(store.get(MAIN), JSON.stringify(state));
  });
}

test('a pending album selection cancels an earlier scan before a file exists', async () => {
  files.add(file(1));
  let select;
  wx.chooseMedia = job => { select = job; };
  assert.equal(adapter.writeSave(garden()), true);
  const picking = adapter.pickAndSavePhoto();
  complete();
  select.fail(Error('cancel'));
  await assert.rejects(picking, /cancel/);
  assert.deepEqual(removed, []);
});

test('a failed concurrent writer cannot roll back a staged path another save already references', () => {
  const state = garden();
  assert.equal(adapter.writeSave(state), true);
  const pending = adapter.persistDataUrlPhoto('data:image/png;base64,YQ==');
  store.set(MAIN, raw(pending));
  state.pets[0].photoPath = pending;
  assert.equal(adapter.writeSave(state), false);
  adapter.discardNewPhoto(pending);
  assert.ok(files.has(pending));
  assert.deepEqual(removed, []);
});

test('a decoder failure cannot discard a staged photo adopted by another recovery snapshot', async () => {
  const incoming = garden();
  incoming.pets[0].photo = 'data:image/png;base64,YQ==';
  const staged = adapter.stagePhotos(incoming);
  const [pending] = files;
  assert.ok(pending);
  store.set(RESTORE, raw(pending));
  images[0].onerror();
  await assert.rejects(staged, /Invalid image/);
  assert.equal(adapter.saveFailed(), false);
  assert.deepEqual(removed, []);
  assert.ok(files.has(pending));
});
