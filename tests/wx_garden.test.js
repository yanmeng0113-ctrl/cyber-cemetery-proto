// Node-only tests. Exercise actual Canvas tap handlers without a WeChat runtime.
const test = require('node:test');
const assert = require('node:assert/strict');
const { PLOTS, freshState, mkPet, normalizeState, todayStr } = require('../wx-minigame/src/state');
const { getSpeciesCoats, SPECIES_LIST } = require('../wx-minigame/src/coats');
const KEY = 'star_garden_wx_save_v1';
const storage = new Map();
let width, height, readOnly, frame, lastToast, resume;
const rendered = [];
const ctx = new Proxy({
  createRadialGradient: () => ({addColorStop() {}}),
  fillText: (label, x, y) => rendered.push({label, x, y}),
}, {get: (obj, key) => obj[key] || (() => {})});
global.wx = {
  getWindowInfo: () => ({windowWidth: width, windowHeight: height, pixelRatio: 2, statusBarHeight: 24}),
  createImage: () => ({}),
  createCanvas: () => ({getContext: () => ctx}),
  getStorageSync: key => storage.get(key) ?? '',
  setStorageSync(key, data) {
    if (readOnly) throw Error('write rejected');
    storage.set(key, data);
  },
  showToast: ({title}) => { lastToast = title; },
  showModal: ({success}) => success({confirm: true}),
  loadSubpackage: ({fail}) => fail(),
  onShow: callback => resume.push(callback),
};
global.requestAnimationFrame = cb => { frame = cb; };
const adapter = require('../wx-minigame/src/wx-adapter');
const { createGameScene } = require('../wx-minigame/src/scene');
const saved = () => JSON.parse(storage.get(KEY));
const settle = () => new Promise(resolve => setImmediate(resolve));
function start(state) {
  storage.set(KEY, JSON.stringify(state));
  const loaded = adapter.readSave();
  const scene = createGameScene(wx.createCanvas(), loaded, adapter.createAudioManager());
  const draw = () => {
    rendered.length = 0;
    scene.render(0);
  };
  const tap = (x, y) => { scene.handleTap(x, y); draw(); };
  const tapLabel = label => {
    const hit = rendered.find(t => t.label === label);
    assert.ok(hit, 'missing button ' + label);
    assert.ok(hit.x >= 0 && hit.x <= width && hit.y >= 0 && hit.y <= height);
    tap(hit.x, hit.y);
  };
  draw();
  return {tap, tapLabel, scene, draw, loaded};
}
function garden(n = 1) {
  const state = normalizeState(freshState());
  state.avatarChosen = true;
  state.pets = PLOTS.slice(0, n).map(p => ({
    ...mkPet('宠' + p.no, 'cat', 'memorial', '', p.x, p.y, '', '', true), plot: p.no,
  }));
  state.myPetId = state.pets[0].id;
  return state;
}

test.beforeEach(t => {
  t.mock.method(Math, 'random', (() => {
    let seed = 537;
    return () => ((seed = seed * 16807 % 2147483647) / 2147483647);
  })());
  width = 375;
  height = 667;
  lastToast = '';
  readOnly = false;
  resume = [];
  storage.clear();
});

test('existing player gets a single check-in on cold start and repeated foreground events', () => {
  const state = garden();
  state.checkin = {total: 2, last: '2025-01-01'};
  storage.set(KEY, JSON.stringify(state));
  require('../wx-minigame/game');
  frame();
  assert.deepEqual(saved().checkin, {total: 3, last: todayStr()});
  for (const callback of resume) { callback(); callback(); }
  assert.equal(saved().checkin.total, 3);
  assert.equal(saved().pets[0].stoneTier, 1);
  assert.equal(saved().playerTotal, 1);
});

for (const [w, h] of [[320,568], [390,844]]) {
  test('all 149 coats are individually selectable at ' + w + 'x' + h, () => {
    width = w;
    height = h;
    const {tap, tapLabel} = start(garden());
    tap(142, 45); // home
    tap(width - 70, h - 44); // enter room
    tap(24 + 2.5 * ((w - 78) / 6) + 12, h - 70); // coat palette
    const seen = new Set();
    const top = (h - 430) / 2;
    for (const species of SPECIES_LIST) {
      tapLabel(species.label);
      const coats = getSpeciesCoats(species.key);
      for (let i = 0; i < coats.length; i++) {
        if (i && i % 24 === 0) tapLabel('下一页');
        const col = i % 6;
        const row = Math.floor(i % 24 / 6);
        tap(50 + col * ((w - 100) / 5), top + 138 + row * 51);
        const actual = saved().pets[0].coat;
        assert.equal(actual, coats[i].key);
        seen.add(actual);
      }
      if (coats.length > 24) tapLabel('上一页');
    }
    assert.equal(seen.size, 149);
  });
}

function openWall(memorialCount) {
  const state = garden(memorialCount);
  const future = mkPet('云朵', 'dog', 'prereg', '', -999, -999, '', '', true);
  state.pets.unshift(future);
  const ui = start(state);
  ui.tap(98, 45); // minimap
  ui.tap(300, 436); // walk to the south side of the wish house
  for (let i = 0; i < 500; ++i) ui.scene.update(0.05);
  ui.tap(190, 528);
  assert.ok(rendered.some(t => t.label === '心愿小屋'));
  return ui;
}

test('a garden with 50 occupied plots cannot reuse plot 1', async () => {
  const ui = openWall(50);
  ui.tapLabel('过彩虹桥');
  await settle();
  ui.scene.update(8);
  assert.equal(saved().pets[0].status, 'prereg');
  assert.match(lastToast, /已满/);
});

test('confirmed registration is already durable before the seven-second animation finishes', async () => {
  const ui = openWall(2);
  ui.tapLabel('过彩虹桥');
  await settle();
  assert.equal(saved().pets[0].status, 'memorial');
  assert.equal(saved().pets[0].plot, 3);
  const atStart = storage.get(KEY);
  ui.scene.update(8);
  assert.equal(storage.get(KEY), atStart);
});

test('failed registration remains editable, then retries without duplicating a plot', async () => {
  const ui = openWall(2);
  readOnly = true;
  ui.tapLabel('过彩虹桥');
  await settle();
  ui.scene.update(8);
  ui.draw();
  assert.equal(ui.loaded.pets[0].status, 'prereg');
  assert.equal(saved().pets[0].status, 'prereg');
  readOnly = false;
  ui.tapLabel('过彩虹桥');
  await settle();
  assert.equal(saved().pets[0].plot, 3);
});

test('wish wall includes the last of 51 records and retains the selected pet', () => {
  const ui = openWall(50);
  for (let page = 1; page < 5; ++page) ui.tapLabel('下一页');
  ui.tapLabel('宠50');
  ui.tap(90, height - 60);
  assert.equal(saved().pets[50].counts.wish, 1);
  assert.equal(saved().pets[0].counts.wish, 0);
  for (let page = 5; page > 1; --page) ui.tapLabel('上一页');
  assert.ok(rendered.some(t => t.label === '过彩虹桥'));
});

for (const prereg of [true, false]) {
  test('new ' + (prereg ? 'pre-registration' : 'memorial') + ' retries from the form after storage failure', async t => {
    t.mock.method(adapter, 'promptText', async () => '小园');
    const ui = start(garden());
    ui.tap(195, 317); // open plot 6 beside the first home
    ui.tap(width / 2, height - 40);
    ui.tapLabel('点击输入宝贝名字 *');
    await settle();
    ui.draw();
    if (prereg) ui.tapLabel('预登记（还在身边）');
    const label = prereg ? '完成预登记' : '过彩虹桥并安家';
    readOnly = true;
    ui.tapLabel(label);
    assert.equal(ui.loaded.pets.length, 1);
    assert.equal(saved().pets.length, 1);
    readOnly = false;
    ui.tapLabel(label);
    const data = saved();
    assert.equal(data.pets.length, 2);
    assert.equal(data.myPetId, data.pets[1].id);
    assert.equal(data.pets[1].name, '小园');
    assert.equal(data.pets[1].status, prereg ? 'prereg' : 'memorial');
    assert.equal(data.pets[1].plot, prereg ? null : 6);
  });
}

test('foreground after a day boundary grants only one check-in', () => {
  const ui = start(garden());
  ui.loaded.checkin = {total: 6, last: '2025-01-01'};
  ui.scene.onShow();
  ui.scene.onShow();
  assert.equal(saved().checkin.total, 7);
  assert.equal(saved().pets[0].stoneTier, 2);
  assert.equal(saved().playerTotal, 1);
});
