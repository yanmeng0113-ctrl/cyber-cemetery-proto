'use strict';
// Real game entry + scene with a deterministic wx host. We count Image.src assignments
// and subpackage requests. This does not measure network traffic, decode time or FPS.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../wx-minigame');

function launch({ returning = false, audio = true } = {}) {
  const jobs = [], images = [], plays = [], labels = new Map(), drawn = new Set();
  const store = {}, events = {}, timers = new Map(), modules = new Map();
  let next, serial = 0, now = Date.UTC(2026, 11, 12, 12), seed = 1903;
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const ctx = new Proxy({
    measureText: text => ({ width: String(text).length * 9 }),
    fillText: (text,x,y) => labels.set(String(text), [x,y]),
    drawImage: img => drawn.add(img.src),
    createLinearGradient: gradient, createRadialGradient: gradient,
  }, { get: (obj,key) => obj[key] ?? noop });
  const wx = {
    createCanvas: () => ({ getContext: () => ctx }),
    getWindowInfo: () => ({ windowWidth:390, windowHeight:844, pixelRatio:1, safeArea:{top:47,bottom:810} }),
    getStorageSync: k => store[k] || '', setStorageSync: (k,v) => { store[k] = v; },
    onTouchStart: fn => { events.touch = fn; },
    onNetworkStatusChange: fn => { events.network = fn; },
    onHide: fn => { events.hide = fn; }, onShow: fn => { events.show = fn; },
    loadSubpackage: job => jobs.push(job),
    createImage: () => ({
      width:880, height:500,
      set src(value) { this.path = value; images.push(value); this.onload(); },
      get src() { return this.path; },
    }),
  };
  if (audio) wx.createInnerAudioContext = () => {
    if (audio === 'unavailable') throw Error('audio unavailable');
    return { play() { plays.push(this.src); }, pause:noop, onError:noop };
  };
  const context = vm.createContext({ wx,
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } },
    Math: Object.assign(Object.create(Math), { random: () => (seed = seed * 16807 % 2147483647) / 2147483647 }),
    requestAnimationFrame: fn => { next = fn; },
    setTimeout(fn, delay) { timers.set(++serial,{fn,delay}); return serial; },
    clearTimeout(id) { timers.delete(id); },
  });
  function load(name) {
    const key = path.basename(name);
    if (!modules.has(key)) {
      const file = path.join(root, key === 'game' ? '' : 'src', key + '.js');
      const mod = {exports:{}};
      modules.set(key, mod);
      vm.runInContext('(function(require,module){' + fs.readFileSync(file,'utf8') + '\n})', context, {filename:file})(load,mod);
    }
    return modules.get(key).exports;
  }
  function tick(n = 1) {
    while (n--) { now += 50; labels.clear(); drawn.clear(); next(now); }
  }
  function after(ms) {
    for (const [id,t] of [...timers]) if (t.delay===ms) { timers.delete(id); t.fn(); }
  }
  function tap(x,y) { events.touch({touches:[{clientX:x,clientY:y}]}); tick(2); }
  function click(label) {
    assert.ok(labels.has(label), 'Missing ' + label + ' among ' + [...labels.keys()].join(' '));
    tap(...labels.get(label));
  }
  if (returning) {
    const state = load('state').normalizeState(null);
    state.avatarChosen = state.muted = state.pets[0].mine = true;
    state.myPetId = state.pets[0].id;
    store.star_garden_wx_save_v1 = JSON.stringify(state);
  }
  load('game');
  tick();
  return { jobs, images, plays, labels, drawn, events, tick, after, tap, click,
    adapter:load('wx-adapter'), packages:() => jobs.map(job => job.name),
    optional:() => images.filter(file => file.startsWith('subpackages/')),
    enterRoom() { click('小屋'); tick(12); click('进屋'); },
  };
}

test('title needs only its cover and avatars; music obeys mute during a delayed package load', () => {
  const h = launch();
  h.tick(20);
  assert.deepEqual(h.packages(), []);
  assert.deepEqual(h.images.slice().sort(), ['avatars/a1.png','avatars/a2.png','avatars/a3.png','avatars/a4.png','cover.jpg'].map(file=>'assets/v65/'+file));
  h.click('进入星星小园');
  h.tick(20);
  assert.deepEqual(h.packages(), ['extras']);
  assert.ok(h.drawn.has('assets/v65/park.jpg'));
  assert.equal(h.images.length, 14);
  h.click('音乐');
  h.jobs[0].success();
  h.tick(10);
  assert.deepEqual(h.plays, []);
  h.click('音乐');
  h.tick(10);
  assert.deepEqual(h.plays, ['subpackages/extras/v65/music.mp3']);
  assert.deepEqual(h.optional(), []);
  const silent = launch({audio:false});
  silent.click('进入星星小园');
  assert.deepEqual(silent.packages(), []);
});

test('late audio completion cannot start playback in the background or interrupt park input', () => {
  const h = launch();
  h.click('进入星星小园');
  h.events.hide();
  h.jobs[0].success();
  h.tick(20);
  assert.deepEqual(h.plays, []);
  h.events.show();
  h.tick(2);
  assert.equal(h.plays.length,1);
  const broken = launch({audio:'unavailable'});
  broken.click('进入星星小园');
  broken.jobs[0].success();
  broken.tick();
  broken.click('地图');
  assert.ok(broken.labels.has('全园地图'));
});

test('package retries are bounded and never pull in an unrelated package', () => {
  const h = launch();
  h.click('进入星星小园');
  h.jobs[0].fail();
  h.tick(40);
  assert.deepEqual(h.packages(), ['extras']);
  h.after(1500);
  h.jobs[1].fail();
  h.tick(10);
  h.events.network({isConnected:true});
  h.jobs[2].fail();
  h.tick();
  h.click('部分素材未加载 · 点击重试');
  h.jobs[3].success();
  h.jobs[0].fail();
  h.tick();
  assert.deepEqual(h.packages(), ['extras','extras','extras','extras']);
  assert.equal(h.adapter.subpackageState.coats, false);
  assert.equal(h.adapter.failedPackages.size, 0);
  assert.equal(h.plays.length, 1);
  assert.deepEqual(h.optional(), []);
});

test('room and picker share pending requests; back cancels decoding and a warm room reuses art', () => {
  const h = launch({returning:true});
  assert.deepEqual(h.packages(), []);
  assert.equal(h.images.length,13);
  h.enterRoom();
  assert.ok(h.drawn.has('assets/v65/pets/cat.png'));
  h.click('花色');
  h.tick(10);
  assert.deepEqual(h.packages(), ['extras','coats']);
  assert.deepEqual(h.optional(), []);
  h.tap(10,150); // outside picker
  h.tap(30,110); // back to park
  assert.ok(h.labels.has('地图'));
  h.jobs.forEach(job => job.success());
  h.tick(10);
  assert.deepEqual(h.optional(), []);
  h.enterRoom();
  assert.equal(h.optional().length, 2);
  assert.ok(h.drawn.has('subpackages/extras/v65/furniture.png'));
  assert.ok(h.optional().some(file => file.startsWith('subpackages/coats/') && h.drawn.has(file)));
  const count = h.images.length;
  h.tap(30,110);
  h.enterRoom();
  assert.equal(h.images.length, count);
  assert.deepEqual(h.packages(), ['extras','coats']);
  assert.deepEqual(h.plays, []);
});

test('directory portraits require only coats; a muted walk to the wish house draws no furniture', () => {
  const h = launch({returning:true});
  h.click('地图');
  h.click('园友名录');
  h.tick(10);
  assert.deepEqual(h.packages(), ['coats']);
  h.jobs[0].success();
  h.tick(4);
  assert.ok(h.optional().some(file => h.drawn.has(file)));
  h.click('地图');
  h.click('去心愿小屋');
  for (let i=0; i<400 && h.jobs.length===1; i++) h.tick();
  assert.deepEqual(h.packages(), ['coats','extras']);
  h.jobs[1].success();
  h.tick();
  assert.ok(h.drawn.has('subpackages/extras/v65/shrine-exterior.png'));
  h.tick(350);
  assert.ok(h.drawn.has('subpackages/extras/v65/shrine-room.jpg'));
  assert.ok(!h.images.some(file => file.includes('furniture') || file.includes('room-spring')));
  assert.deepEqual(h.plays, []);
});
