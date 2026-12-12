// Run with node --test tests/wx_save.test.js. No network, device or real user data.
const test = require('node:test');
const assert = require('node:assert/strict');
const { freshState, normalizeState } = require('../wx-minigame/src/state');
const PRIMARY = 'star_garden_wx_save_v1';
const BACKUP = 'star_garden_wx_backup_v1';
const storage = new Map();
const files = new Set();
const notices = [];
const original = () => normalizeState({ ...freshState(), avatarChosen: true, playerTotal: 2 });
const incoming = () => ({ ...original(), playerTotal: 4 });
let failKey, clipboard, confirmed, photoFailure, reads;
global.wx = {
  createImage: () => ({}),
  getStorageSync: key => storage.get(key) ?? '',
  setStorageSync(key, data) {
    if (failKey === key) throw Error('storage full');
    storage.set(key, data);
  },
  showToast: ({title}) => notices.push(title),
  showModal: ({success}) => success({confirm: confirmed}),
  getClipboardData({success}) { reads++; success({data: clipboard}); },
  env: {USER_DATA_PATH: '/test'},
  getFileSystemManager: () => ({
    writeFileSync(path, b64) {
      if (photoFailure === b64) throw Error('disk full');
      files.add(path);
    },
    unlinkSync: path => files.delete(path),
  }),
};
const adapter = require('../wx-minigame/src/wx-adapter');
const { createGameScene } = require('../wx-minigame/src/scene');

test.beforeEach(() => {
  storage.clear();
  files.clear();
  notices.length = 0;
  failKey = photoFailure = null;
  confirmed = true;
  reads = 0;
  storage.set(PRIMARY, JSON.stringify(original()));
  clipboard = JSON.stringify(incoming());
  adapter.readSave();
});

function openSaveMenu() {
  // Default 375x667 logical viewport. Exercise real Canvas button bindings.
  const state = adapter.readSave();
  const ctx = new Proxy({}, {get: (target, key) => target[key] || (() => {})});
  const scene = createGameScene({getContext: () => ctx}, state, adapter.createAudioManager());
  scene.render(0);
  scene.handleTap(225, 46);
  scene.render(1);
  return {state, tapImport: () => scene.handleTap(262, 370)};
}
const settle = () => new Promise(resolve => setImmediate(resolve));

for (const raw of ['', '{', '{"pets":null}', '{"pets":[]}']) {
  test('load usable backup and never rotate invalid primary ' + JSON.stringify(raw), () => {
    const backup = storage.get(PRIMARY);
    storage.set(BACKUP, backup);
    storage.set(PRIMARY, raw);
    const recovered = adapter.readSave();
    assert.equal(recovered?.playerTotal, 2);
    assert.equal(adapter.writeSave(recovered), true);
    assert.equal(storage.get(BACKUP), backup);
  });
}

test('do not overwrite two unreadable slots with a fresh garden', () => {
  storage.set(PRIMARY, '{');
  storage.set(BACKUP, '[]');
  adapter.readSave();
  assert.equal(adapter.writeSave(original()), false);
  assert.equal(storage.get(PRIMARY), '{');
  assert.equal(storage.get(BACKUP), '[]');
});

test('storage quota counts Chinese and emoji as UTF-8 bytes', () => {
  const large = {...original(), extra: '星🌟'.repeat(150000)};
  assert.ok(JSON.stringify(large).length < 900 * 1024);
  assert.equal(adapter.writeSave(large), false);
});

for (const key of [PRIMARY, BACKUP]) {
  test('failed write to ' + key + ' keeps current garden and permits retry', async () => {
    const prev = storage.get(PRIMARY);
    const {state, tapImport} = openSaveMenu();
    failKey = key;
    tapImport();
    await settle();
    assert.equal(state.playerTotal, 2);
    assert.equal(storage.get(PRIMARY), prev);
    assert.match(notices.at(-1), /失败|未能|未导入/);
    failKey = null;
    tapImport();
    await settle();
    assert.equal(state.playerTotal, 4);
    assert.equal(adapter.readSave().playerTotal, 4);
    assert.equal(JSON.parse(storage.get(BACKUP)).playerTotal, 2);
    assert.match(notices.at(-1), /成功恢复/);
  });
}

test('partial photo failure cleans only files created for this import', async () => {
  files.add('/test/old.jpg');
  const data = incoming();
  data.pets[0].photo = 'data:image/png;base64,AAAA';
  data.pets[1].photo = 'data:image/png;base64,BBBB';
  clipboard = JSON.stringify(data);
  photoFailure = 'BBBB';
  const {state, tapImport} = openSaveMenu();
  tapImport();
  await settle();
  assert.deepEqual([...files], ['/test/old.jpg']);
  assert.equal(state.playerTotal, 2);
  assert.equal(adapter.readSave().playerTotal, 2);
  assert.match(notices.at(-1), /照片/);
});

test('cancel and repeated taps do not replace the garden twice', async () => {
  const {state, tapImport} = openSaveMenu();
  confirmed = false;
  tapImport();
  tapImport();
  await settle();
  assert.equal(reads, 1);
  assert.equal(state.playerTotal, 2);
  assert.equal(storage.has(BACKUP), false);
  confirmed = true;
  tapImport();
  await settle();
  assert.equal(state.playerTotal, 4);
});

test('imported photo commits once with the new garden, never on failed save', async () => {
  const data = incoming();
  data.pets[0].photo = 'data:image/png;base64,AAAA';
  clipboard = JSON.stringify(data);
  const {state, tapImport} = openSaveMenu();
  failKey = PRIMARY;
  tapImport();
  await settle();
  assert.equal(files.size, 0);
  failKey = null;
  tapImport();
  await settle();
  assert.equal(files.size, 1);
  assert.ok(files.has(state.pets[0].photoPath));
  assert.equal(adapter.readSave().pets[0].photoPath, state.pets[0].photoPath);
  assert.equal('photo' in state.pets[0], false);
});

test('a new garden can save with both slots absent, then rotate normally', () => {
  storage.clear();
  assert.equal(adapter.readSave(), null);
  assert.equal(adapter.writeSave(original()), true);
  assert.equal(adapter.writeSave(incoming()), true);
  assert.equal(JSON.parse(storage.get(BACKUP)).playerTotal, 2);
  assert.equal(adapter.readSave().playerTotal, 4);
});

test('do not overwrite a save changed during confirmation', async () => {
  const {state, tapImport} = openSaveMenu();
  tapImport();
  const other = JSON.stringify({...original(), playerTotal: 99});
  storage.set(PRIMARY, other);
  await settle();
  assert.equal(state.playerTotal, 2);
  assert.equal(storage.get(PRIMARY), other);
  assert.equal(storage.has(BACKUP), false);
});

test('reject partially unreadable pet lists without dropping a pet', async () => {
  const bad = incoming();
  bad.pets.push(null);
  clipboard = JSON.stringify(bad);
  const {state, tapImport} = openSaveMenu();
  tapImport();
  await settle();
  assert.equal(state.playerTotal, 2);
  assert.equal(storage.has(BACKUP), false);
  assert.match(notices.at(-1), /有效/);
});

test('a read error must not let a new session overwrite the original', () => {
  const prior = storage.get(PRIMARY);
  const get = wx.getStorageSync;
  wx.getStorageSync = () => { throw Error('storage busy'); };
  try {
    assert.equal(adapter.readSave(), null);
  } finally {
    wx.getStorageSync = get;
  }
  assert.equal(adapter.writeSave(incoming()), false);
  assert.equal(storage.get(PRIMARY), prior);
});

test('an ordinary action never claims success if storage fails', () => {
  const state = adapter.readSave();
  const ctx = new Proxy({}, {get: (target, key) => target[key] || (() => {})});
  const scene = createGameScene({getContext: () => ctx}, state, adapter.createAudioManager());
  scene.render(0);
  failKey = PRIMARY;
  scene.handleTap(183, 46); // mute
  assert.match(notices.at(-1), /未能保存/);
  assert.equal(adapter.readSave().muted, false);
});

test('narrow save menu warns before export and never copies embedded photo data', async t => {
  t.mock.method(adapter, 'getViewport', () => ({width: 320, height: 568, dpr: 2, safeTop: 24, safeBottom: 0}));
  const labels = [];
  const ctx = new Proxy({fillText: (text, x, y) => labels.push({text, x, y})}, {
    get: (target, key) => target[key] || (() => {}),
  });
  const state = adapter.readSave();
  state.pets[0].photoPath = '/test/local.jpg';
  state.pets[1].photo = 'data:image/png;base64,AAAA';
  state.pets.forEach(p => { p.mine = true; p.name = '一个很长很长很长的名字'; });
  let copied;
  wx.setClipboardData = ({data, success}) => { copied = data; success(); };
  t.after(() => { delete wx.setClipboardData; });
  const scene = createGameScene({getContext: () => ctx}, state, adapter.createAudioManager());
  scene.render(0);
  scene.handleTap(225, 46);
  scene.render(1);
  const warning = labels.find(item => item.text.includes('不含照片原图'));
  const keep = labels.find(item => item.text.includes('保留原档'));
  const button = labels.find(item => item.text === '导出进度');
  assert.ok(warning && keep && button);
  assert.ok(warning.y < keep.y && keep.y < button.y);
  assert.equal(copied, undefined);
  assert.equal(reads, 0);
  scene.handleTap(button.x, button.y);
  await settle();
  assert.doesNotMatch(copied, /data:image|base64/);
  assert.equal(JSON.parse(copied).pets[0].photoPath, '/test/local.jpg');
  assert.equal(state.pets[1].photo, 'data:image/png;base64,AAAA');
  assert.match(notices.at(-1), /不含照片/);
});

test('import confirmation warns before replacing progress and allows cancellation', async t => {
  let message;
  t.mock.method(wx, 'showModal', ({content, success}) => {
    message = content;
    success({confirm: false});
  });
  const {tapImport, state} = openSaveMenu();
  tapImport();
  await settle();
  assert.match(message, /覆盖当前进度/);
  assert.match(message, /照片/);
  assert.match(message, /保留原档/);
  assert.equal(state.playerTotal, 2);
  assert.equal(storage.has(BACKUP), false);
});
