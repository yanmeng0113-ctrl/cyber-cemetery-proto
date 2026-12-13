'use strict';
// Exercise the shipped H5/WX choice handlers and transaction boundaries without a browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { grantCredit: wxGrantCredit } = require('../wx-minigame/src/state');
const h5Source = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8').replace(/\r\n/g, '\n');
const wxSource = fs.readFileSync(path.join(__dirname, '../wx-minigame/src/scene.js'), 'utf8').replace(/\r\n/g, '\n');
const clone = value => JSON.parse(JSON.stringify(value));
const day = '2026-12-13';

function section(source, first, next) {
  const start = source.indexOf(first), end = source.indexOf(next, start + first.length);
  assert(start >= 0 && end > start, 'Source section missing: ' + first);
  return source.slice(start, end);
}

function seed(status, credit = 10) {
  const pet = {
    id: 'old-pet', name: '星宝', species: 'cat', status, mine: true, line: '', dates: '',
    blessWish: '长命百岁', lastBlessDate: '2026-12-12', lastWishDate: '2026-12-12',
    keepsakes: ['旧信物'], offerings: [],
    counts: { fed: 3, candle: 2, starLamp: 2, flower: 1, pray: 2, bless: 6, wish: 8, interact: 1, incense: 4 },
    daily: { d: day, pray: 0, play: 0 },
  };
  return { pets: [pet], myPetId: pet.id, playerTotal: credit, creditToday: credit, creditDate: day,
    inv: { food: 5, candle: 5, starLamp: 5, flower: 5, toy: 3, clothes: 2 } };
}

function element(tag) {
  const node = { tag, children: [], style: {}, dataset: {}, attributes: {},
    appendChild(child) { this.children.push(child); }, setAttribute(key, value) { this.attributes[key] = value; } };
  Object.defineProperty(node, 'innerHTML', { set() { this.children = []; } });
  return node;
}
function flatten(node) { return [node, ...node.children.flatMap(flatten)]; }

function bootH5(status = 'memorial', credit = 10) {
  const state = seed(status, credit), pet = state.pets[0], messages = [], effects = [], box = element('div');
  let saved = clone(state), fail = false;
  const context = {
    S: state, housePet: pet, selPlaque: null, KEEP_NAMES: {}, gardenNotices: null, rewardQ: [], _saveLock: false,
    todayStr: () => day, structuredClone,
    document: { getElementById: () => box, createElement: element },
    isMine: p => p.mine, plotOf: () => ({ no: 1 }), birthdayText: () => '',
    refreshHUD() {}, refreshHouseStats() {}, checkMilestones() {},
    feedback: message => messages.push(message), soulReact: reaction => effects.push(reaction),
    FXM: { spawn: () => effects.push('fx') }, SFX: { bless: () => effects.push('sound') },
    soulState: { x: 440 }, soulCanvas: { height: 880 },
    save() { if (fail) return false; saved = clone(state); return true; },
  };
  context.toast = message => context.gardenNotices ? context.gardenNotices.push(message) : messages.push(message);
  context.pumpToast = () => messages.push(...context.rewardQ.splice(0));
  vm.createContext(context);
  vm.runInContext([
    section(h5Source, 'const SPECIES_EMOJI = ', 'const FOOD_LABEL = '),
    section(h5Source, 'function grantCredit(){', 'function checkMilestones(){'),
    section(h5Source, 'function commitGarden(change,credit=true){', '/* 每日计次'),
    section(h5Source, 'function countedToday(pet, kind){', '/* 在养宠物心愿祝福'),
    section(h5Source, 'function houseAction(act){', '/* 灵魂体动画'),
    section(h5Source, 'function wishOptions(pet){', 'document.getElementById("btnBlessLeave")'),
    section(h5Source, 'function wishPetPortrait(pet){', 'document.getElementById("btnIncense")'),
  ].join('\n'), context);
  return { state, pet, messages, effects, context, saved: () => saved, fail: value => { fail = value; },
    choices() { context.renderPlaqueInfo(pet); return flatten(box).filter(n => n.className === 'wishOption')
      .map(n => ({ label: n.textContent, click: n.onclick })); } };
}

function bootWX(status = 'memorial', credit = 10) {
  const state = seed(status, credit), pet = state.pets[0], messages = [], choices = [];
  let saved = clone(state), fail = false;
  const context = {
    state, detail: null, buttons: [], todayStr: () => day, grantCredit: wxGrantCredit,
    view: { w: 390, h: 844, menuBottom: 83, safeBottom: 34 },
    ctx: { fillRect() {}, fill() {}, fillText() {} }, drawRoundRect() {}, fit: text => text,
    wxAdapter: { showToast: message => messages.push(message) },
    addButton(x, y, w, h, label, click) { choices.push({ label, click }); },
    persist() { if (fail) return false; saved = clone(state); return true; },
  };
  vm.createContext(context);
  vm.runInContext([
    section(wxSource, '  function commitAction(change, rollbackWorld = null) {', '  function checkIn(entering) {'),
    section(wxSource, '  function wishOptions(pet) {', '  function closeLayout(save) {'),
  ].join('\n'), context);
  return { state, pet, messages, context, saved: () => saved, fail: value => { fail = value; },
    choices() { choices.length = 0; context.detail = { type: 'blessing', pet }; context.drawDetail();
      return choices.filter(n => n.label !== '返回'); } };
}

for (const [surface, boot] of [['H5', bootH5], ['WX', bootWX]]) {
  test(surface + ' renders status-appropriate wishes without rewriting historical wishes or counters', () => {
    const living = boot('prereg'), memorial = boot('memorial');
    const oldLiving = clone(living.state), oldMemorial = clone(memorial.state);
    const livingLabels = living.choices().map(b => b.label), memorialLabels = memorial.choices().map(b => b.label);
    assert.equal(livingLabels.length, 4); assert.equal(memorialLabels.length, 4);
    assert(livingLabels.includes('长命百岁') && livingLabels.includes('健健康康'));
    assert(memorialLabels.includes('想你了') && memorialLabels.includes('愿你安宁'));
    assert(memorialLabels.every(label => !livingLabels.includes(label)));
    assert.deepEqual(clone(living.state), oldLiving); assert.deepEqual(clone(memorial.state), oldMemorial);
  });

  test(surface + ' living and memorial wishes retain history counts, save once and refuse a same-day repeat', () => {
    for (const status of ['prereg', 'memorial']) {
      const e = boot(status), before = clone(e.pet.counts), button = e.choices()[0];
      button.click();
      assert.equal(e.pet.counts.bless, before.bless + 1);
      assert.equal(e.pet.counts.pray, before.pray); assert.equal(e.pet.counts.incense, before.incense);
      assert.deepEqual(e.pet.keepsakes, ['旧信物']); assert.equal(e.pet.blessWish, button.label);
      assert.equal(e.pet[surface === 'H5' ? 'lastBlessDate' : 'lastWishDate'], day);
      assert.equal(e.state.playerTotal, 11); assert.deepEqual(e.saved(), clone(e.state));
      assert(e.messages.some(m => m.includes(button.label)));
      if (status === 'memorial') assert(e.messages.some(m => m.includes('说：「')));
      const committed = clone(e.state); button.click(); assert.deepEqual(clone(e.state), committed);
    }
  });

  test(surface + ' failed wish keeps the previous wish and counters; retry commits exactly once', () => {
    const e = boot(), before = clone(e.state), button = e.choices()[0];
    e.fail(true); button.click();
    assert.deepEqual(clone(e.state), before); assert.deepEqual(e.saved(), before);
    assert(!e.messages.some(m => m.includes(button.label))); assert(e.messages.some(m => /保存/.test(m)));
    if (e.effects) assert.deepEqual(e.effects, []);
    e.fail(false); e.messages.length = 0; button.click();
    assert.equal(e.pet.counts.bless, before.pets[0].counts.bless + 1);
    assert.equal(e.pet.blessWish, button.label); assert.equal(e.state.playerTotal, before.playerTotal + 1);
  });

  test(surface + ' a stale living-wish handler cannot overwrite a pet after conversion to memorial', () => {
    const e = boot('prereg'), oldButton = e.choices().find(b => b.label === '长命百岁');
    e.pet.status = 'memorial'; const before = clone(e.state);
    oldButton.click(); assert.deepEqual(clone(e.state), before); assert.deepEqual(e.messages, []);
  });
}

test('H5 prayer feedback follows the committed credit delta at 35 and 36', () => {
  for (const start of [35, 36]) {
    const e = bootH5('memorial', start), oldPrayer = e.pet.counts.pray;
    e.context.houseAction('pray');
    assert.equal(e.state.playerTotal, 36); assert.equal(e.state.creditToday, 36);
    assert.equal(e.pet.counts.pray, oldPrayer + 1); assert.equal(e.pet.daily.pray, 1);
    assert.equal(e.messages.some(m => /心意 \+1/.test(m)), start === 35);
    if (start === 36) assert(e.messages.some(m => m.includes('今日心意已记满')));
    assert.deepEqual(e.saved(), clone(e.state));
  }
});

test('H5 failed prayer does not claim success or credit; retry and daily limit remain accurate', () => {
  const e = bootH5('memorial', 35), before = clone(e.state);
  e.fail(true); e.context.houseAction('pray');
  assert.deepEqual(clone(e.state), before); assert.deepEqual(e.saved(), before);
  assert(!e.messages.some(m => m.includes('心意 +') || m.includes('默默为')));
  assert.deepEqual(e.effects, []);
  e.fail(false); e.messages.length = 0; e.context.houseAction('pray');
  assert.equal(e.state.playerTotal, 36); assert.equal(e.pet.daily.pray, 1);
  assert(e.messages.some(m => m.includes('心意 +1')));
  e.context.houseAction('pray'); e.context.houseAction('pray');
  const capped = clone(e.state); e.messages.length = 0; e.context.houseAction('pray');
  assert.deepEqual(clone(e.state), capped); assert.equal(e.pet.daily.pray, 3);
  assert(!e.messages.some(m => m.includes('心意 +')));
});
