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
  section('const SPECIES_EMOJI', 'let S = load()'),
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
    GardenParkState: require('../wx-minigame/src/park-state'),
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

test('failed pet additions, removals and replacements restore the original garden and references', () => {
  const env = boot();
  assert.equal(env.run('save()'), true);
  const before = env.run('JSON.stringify(S)');
  const stored = env.data[MAIN];
  Object.assign(env.context, {
    gardenNotices: null, rewardQ: [], housePet: null,
    pumpToast() {}, refreshHUD() {}, refreshHouseStats() {},
  });
  env.run(section('function commitGarden(change,credit=true){', 'function bump(') +
    'const originalPets = S.pets, originalRecords = S.pets.slice();');
  env.faults.write = MAIN;
  for (const change of [
    'S.pets.push({...S.pets[0], id: "synthetic-added"})',
    'S.pets.splice(0, 1)',
    'S.pets = S.pets.slice(1).reverse()',
  ]) {
    assert.equal(env.run('commitGarden(() => { S.pets[0].name = "temporary"; ' +
      change + '; }, false)'), false);
    assert.equal(env.run('JSON.stringify(S)'), before);
    assert.equal(env.data[MAIN], stored);
    assert.equal(env.run('S.pets === originalPets && S.pets.every((pet, i) => pet === originalRecords[i])'), true);
  }
  env.faults.write = null;
  assert.equal(env.run('commitGarden(() => S.pets.pop(), false)'), true);
  assert.equal(JSON.parse(env.data[MAIN]).pets.length, JSON.parse(stored).pets.length - 1);
});

test('import schema removes prototype keys and bounds unsupported pet assets before room rendering', () => {
  const env = boot();
  env.run(section('const FURN_KITS = ', 'function bedXFor('));
  for (const key of ['__proto__', 'constructor', 'toString', 'unknown-species']) {
    const input = env.state(2);
    Object.assign(input.pets[0], { species: key, coat: key, furnish: { A: key, B: key } });
    const encoded = JSON.stringify(input).replace('{', '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},');
    const clean = env.context.parseSave(encoded), pet = clean.pets[0];
    const target = {}; Object.assign(target, clean);
    assert.equal(Object.getPrototypeOf(target), Object.prototype);
    assert.equal(target.polluted, undefined);
    assert.equal(pet.species, 'cat');
    assert.equal(pet.coat, '');
    assert.doesNotThrow(() => env.context.furnishOf(pet));
    assert.deepEqual(Object.keys(pet.furnish), []);
  }
  assert.equal(primaryWrites(env), 0);
});

test('valid legacy furniture, explicit empty slots and portable profile fields survive H5 validation', () => {
  const env = boot(), input = env.state(2);
  Object.assign(input.pets[0], {
    // Earlier versions allowed any known item in its matching room slot.
    furnish: { A: 'dog_basket2', B: 'cat_nest2' }, coat: 'cat-short-black',
    customCoat: true, birthday: '05-05', outfit: '围巾', keepsakes: ['心愿祝福牌'],
    decor: ['decor_tree'], unlocks: ['cat_tree2'],
    offerings: [{ kind: 'mouse', x: 330, roomSlot: 5 }],
  });
  Object.assign(input.pets[1], { species: 'other', coat: '', furnish: { A: 'none', B: 'none' }, breed: '自定义' });
  const before = JSON.stringify(input), clean = env.context.validateSave(input);
  assert.equal(JSON.stringify(input), before, 'normalization never mutates the caller');
  for (const key of ['furnish', 'coat', 'customCoat', 'birthday', 'outfit', 'keepsakes', 'decor', 'unlocks', 'offerings']) {
    assert.equal(JSON.stringify(clean.pets[0][key]), JSON.stringify(input.pets[0][key]), key);
  }
  assert.equal(clean.pets[1].species, 'other');
  assert.equal(clean.pets[1].breed, '自定义');
  assert.equal(JSON.stringify(clean.pets[1].furnish), JSON.stringify(input.pets[1].furnish));
  const wrongSlot = structuredClone(input);
  wrongSlot.pets[0].furnish = { A: 'cat_nest', B: 'cat_tree', D: 'decor_tree' };
  assert.deepEqual(Object.keys(env.context.validateSave(wrongSlot).pets[0].furnish), []);
  const crossCoat = structuredClone(input); crossCoat.pets[0].coat = 'dog-std-black';
  assert.equal(env.context.validateSave(crossCoat).pets[0].coat, '');
});

test('malformed or nonportable photos reject the entire archive without erasing source photo or current save', () => {
  const env = boot({ [MAIN]: raw(1), [BACKUP]: raw(0) }), before = snapshot(env);
  for (const photo of ['https://example.invalid/photo.jpg', 'data:image/png,invalid', 'data:image/svg+xml;base64,PHN2Zy8+', 42]) {
    const input = env.state(2); input.pets[0].photo = photo;
    assert.throws(() => env.context.validateSave(input), /invalid pet photo/);
    assert.equal(input.pets[0].photo, photo);
  }
  const localOnly = env.state(3); localOnly.pets[0].photoPath = 'wxfile://usr/pet_photo_1.jpg';
  assert.throws(() => env.context.validateSave(localOnly), /missing portable photo/);
  assert.equal(snapshot(env), before);
  assert.equal(primaryWrites(env), 0);
});

const SAMPLE_PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAALUlEQVR4nGPMW/WMgZaAiaamj1owasGoBaMWjFowasGoBaMWjFowasGoBVQEALTjAj66EEogAAAAAElFTkSuQmCC';
const settleImport = () => new Promise(resolve => setImmediate(resolve));
function importHarness(initial = { [MAIN]: raw(1), [BACKUP]: raw(0) }) {
  const env = boot(initial), images = [], previews = [], elements = new Map();
  const element = id => {
    if (!elements.has(id)) {
      const listeners = {};
      elements.set(id, { id, value: '', disabled: false, listeners,
        addEventListener(type, callback) { listeners[type] = callback; },
        click() {}, focus() {}, select() {},
        showModal() { this.open = true; },
        close() { this.open = false; if (this.deferClose) this.queuedClose = listeners.close; else listeners.close?.(); },
      });
    }
    return elements.get(id);
  };
  Object.assign(env.context, {
    document: { getElementById: element }, AbortController, DOMException,
    Image: class {
      constructor() { this.naturalWidth = this.naturalHeight = 480; images.push(this); }
      removeAttribute(key) { if (key === 'src') this.src = ''; }
    },
    clearTimeout(id) { if (env.timers[id - 1]) env.timers[id - 1].cancelled = true; },
    openSavePreview(change) {
      previews.push(change); env.context.testChange = change;
      env.run('pendingReplacement = testChange');
    },
  });
  env.run(section('const SAVE_IMPORT_MAX_BYTES', 'function validateSave(obj){') +
    section('const PHOTO_MAX_BYTES', 'class LocalPhotoError') +
    section('let importOrigin = null,', 'function updateRestoreAvailability()'));
  const file = (text, options = {}) => {
    env.context.chooseImport({ currentTarget: element(options.origin || 'btnImport') });
    const selected = { size: Buffer.byteLength(text), text: async () => text, ...options };
    element('importFile').files = [selected];
    return element('importFile').onchange();
  };
  const withPhoto = (photo = SAMPLE_PHOTO) => {
    const incoming = env.state(9); incoming.pets[0].photo = photo;
    return JSON.stringify(incoming);
  };
  return { ...env, images, previews, element, file, withPhoto };
}

test('file import rejects an oversized file before reading its contents', async () => {
  const env = importHarness(), before = snapshot(env);
  let reads = 0;
  await env.file('{}', { size: 8 * 1024 * 1024 + 1, text: async () => { reads++; throw Error('must not read'); } });
  assert.equal(reads, 0);
  assert.equal(env.previews.length, 0);
  assert.equal(env.images.length, 0);
  assert.equal(snapshot(env), before);
  assert(env.messages.some(message => message.includes('8 MB')));
});

test('pasted text applies the same UTF-8 byte limit before parsing or decoding', async () => {
  const env = importHarness(), before = snapshot(env);
  env.context.openTransfer({ currentTarget: env.element('btnPasteWechat') });
  env.element('transferText').value = JSON.stringify({ notes: '好'.repeat(3 * 1024 * 1024) });
  await env.element('transferAction').onclick();
  assert.match(env.element('transferStatus').textContent, /8 MB/);
  assert.equal(env.element('transferAction').disabled, false);
  assert.equal(env.previews.length, 0);
  assert.equal(env.images.length, 0);
  assert.equal(snapshot(env), before);
});

test('a base64-shaped payload must decode before import preview and a decode error preserves all storage', async () => {
  const env = importHarness(), before = snapshot(env);
  const read = env.file(env.withPhoto('data:image/png;base64,aGVsbG8='));
  await settleImport();
  assert.equal(env.images.length, 1);
  assert.equal(env.previews.length, 0);
  assert.equal(primaryWrites(env), 0);
  env.images[0].onerror(); await read;
  assert.equal(env.previews.length, 0);
  assert.equal(snapshot(env), before);
  assert(env.messages.some(message => message.includes('无法解码')));
  assert.equal(env.images[0].src, '');
});

test('successful decoded photos retain their original bytes in the reviewed replacement', async () => {
  const env = importHarness(), before = snapshot(env);
  const read = env.file(env.withPhoto()); await settleImport();
  assert.equal(env.previews.length, 0);
  env.images[0].onload(); await read;
  assert.equal(env.previews.length, 1);
  assert.equal(env.previews[0].state.pets[0].photo, SAMPLE_PHOTO);
  assert.equal(snapshot(env), before, 'decoding and preview do not commit');
  await env.context.applyReplacement(env.previews[0]);
  assert.equal(JSON.parse(env.data[MAIN]).pets[0].photo, SAMPLE_PHOTO);
});

for (const dimensions of [[0, 10], [12001, 1], [8000, 8000]]) {
  test('decoded photos outside valid dimensions never reach replacement: ' + dimensions.join('x'), async () => {
    const env = importHarness(), before = snapshot(env);
    const read = env.file(env.withPhoto()); await settleImport();
    [env.images[0].naturalWidth, env.images[0].naturalHeight] = dimensions;
    env.images[0].onload(); await read;
    assert.equal(env.previews.length, 0);
    assert.equal(snapshot(env), before);
    assert(env.messages.some(message => message.includes('尺寸无效或过大')));
  });
}

test('a photo decode timeout and its late completion cannot commit an import', async () => {
  const env = importHarness(), before = snapshot(env);
  const read = env.file(env.withPhoto()); await settleImport();
  const lateLoad = env.images[0].onload;
  for (const timer of env.timers) if (timer.delay === 15000 && !timer.cancelled) timer.fn();
  await read; lateLoad();
  assert.equal(env.previews.length, 0);
  assert.equal(snapshot(env), before);
  assert(env.messages.some(message => message.includes('超时')));
});

test('cancelled title imports and superseded file imports ignore late image callbacks', async () => {
  for (const cancel of [env => env.context.cancelTitleImport(), env => env.context.chooseImport({ currentTarget: env.element('btnImport') })]) {
    const env = importHarness(), before = snapshot(env);
    const read = env.file(env.withPhoto(), { origin: 'btnLoadImport' }); await settleImport();
    const lateLoad = env.images[0].onload;
    cancel(env); await read; lateLoad();
    assert.equal(env.previews.length, 0);
    assert.equal(snapshot(env), before);
    assert.equal(primaryWrites(env), 0);
    assert.equal(env.images[0].src, '');
  }
});

test('closing the paste dialog during photo decode cancels the request and late success', async () => {
  const env = importHarness(), before = snapshot(env);
  env.context.openTransfer({ currentTarget: env.element('btnPasteWechat') });
  env.element('transferText').value = env.withPhoto();
  const read = env.element('transferAction').onclick(); await settleImport();
  const lateLoad = env.images[0].onload;
  env.element('transferDialog').close(); await read; lateLoad();
  assert.equal(env.previews.length, 0);
  assert.equal(snapshot(env), before);
  assert.equal(env.element('transferAction').disabled, false);
  assert.equal(env.element('transferText').value, '');
});

for (const key of [MAIN, EPOCH]) {
  test('external ' + key + ' changes during photo decode cannot cross the existing replacement guard', async () => {
    const env = importHarness();
    const read = env.file(env.withPhoto()); await settleImport();
    env.data[key] = key === MAIN ? raw(99) : 'another-session';
    const before = snapshot(env);
    env.images[0].onload(); await read;
    assert.equal(env.previews.length, 1);
    await env.context.applyReplacement(env.previews[0]);
    assert.equal(snapshot(env), before);
    assert.equal(primaryWrites(env), 0);
  });
}


test('the native dialog close-event delay cannot allow a cancelled paste to reach preview', async () => {
  const env = importHarness(), before = snapshot(env), dialog = env.element('transferDialog');
  dialog.deferClose = true;
  env.context.openTransfer({ currentTarget: env.element('btnPasteWechat') });
  env.element('transferText').value = env.withPhoto();
  const read = env.element('transferAction').onclick(); await settleImport();
  dialog.close();
  env.images[0].onload(); await read;
  assert.equal(env.previews.length, 0);
  dialog.queuedClose();
  assert.equal(snapshot(env), before);
});

test('a queued close from a completed paste cannot cancel a newer file import', async () => {
  const env = importHarness(), dialog = env.element('transferDialog');
  dialog.deferClose = true;
  env.context.openTransfer({ currentTarget: env.element('btnPasteWechat') });
  env.element('transferText').value = env.withPhoto();
  const pasted = env.element('transferAction').onclick(); await settleImport();
  env.images[0].onload(); await pasted;
  assert.equal(env.previews.length, 1);
  const file = env.file(env.withPhoto()); await settleImport();
  const loadFile = env.images[1].onload;
  dialog.queuedClose();
  assert.equal(typeof env.images[1].onload, 'function');
  loadFile(); await file;
  assert.equal(env.previews.length, 2);
  assert.equal(primaryWrites(env), 0);
});
