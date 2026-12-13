'use strict';
// Exercise the real DOM selection handlers and their shared canvas/page state.
// Browser geometry remains covered by h5_touch_layout.py and wish_export.py.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8').replace(/\r\n/g, '\n');
const clone = value => JSON.parse(JSON.stringify(value));
function section(first, next) {
  const start = html.indexOf(first), end = html.indexOf(next, start + first.length);
  assert(start >= 0 && end > start, first);
  return html.slice(start, end);
}
function pet(index, mine = false) {
  return { id: 'pet-' + index, name: '宝贝' + index, species: index % 2 ? 'dog' : 'cat',
    status: index % 2 ? 'prereg' : 'memorial', mine, breed: index % 2 ? '小型犬' : '短毛猫',
    line: '一直记得你的陪伴', dates: '', photo: null, birthday: '', keepsakes: [],
    counts: { bless: index, pray: 99, incense: 77 }, lastBlessDate: '', blessWish: '' };
}

function boot(pets = Array.from({ length: 35 }, (_, i) => pet(i, i === 30))) {
  let document;
  class Element {
    constructor(tag, id = '') {
      this.tagName = tag.toUpperCase(); this.id = id; this.children = []; this.attributes = {};
      this.style = {}; this.dataset = {}; this.listeners = {}; this.value = ''; this.className = '';
      this.open = false; this.hidden = false; this.disabled = false; this._text = '';
      const classes = new Set();
      this.classList = { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) };
    }
    set textContent(text) { this._text = String(text); this.children = []; }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
    set innerHTML(value) { assert.equal(value, '', 'Imported pet text must never be interpreted as HTML'); this.replaceChildren(); }
    appendChild(child) { this.children.push(child); return child; }
    replaceChildren(...children) { this.children = children; this._text = ''; }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    getAttribute(key) { return this.attributes[key]; }
    addEventListener(type, callback) { this.listeners[type] = callback; }
    focus() { document.activeElement = this; }
    querySelectorAll(selector) {
      return this.children.flatMap(c => [c, ...c.querySelectorAll('*')]).filter(c =>
        selector === '*' || (selector[0] === '.' ? c.className.split(' ').includes(selector.slice(1)) : c.tagName === selector.toUpperCase()));
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 880, height: 500 }; }
  }
  const nodes = new Map();
  const get = id => { if (!nodes.has(id)) nodes.set(id, new Element(id === 'blessCanvas' ? 'canvas' : 'div', id)); return nodes.get(id); };
  const filters = ['all', 'mine', 'prereg', 'memorial'].map(value => {
    const button = new Element('button'); button.dataset.wishFilter = value; return button;
  });
  document = { activeElement: null, getElementById: get, createElement: tag => new Element(tag),
    querySelectorAll: selector => { assert.equal(selector, '[data-wish-filter]'); return filters; } };
  const state = { pets, myPetId: pets.find(p => p.mine)?.id, inv: { food: 5, candle: 5, clothes: 2 },
    playerTotal: 23, milestonesHit: [5, 15], petMilestonesHit: [] };
  let registrationResets = 0;
  const noop = () => {};
  const context = vm.createContext({ S: state, document, Date, Math,
    blessCanvas: get('blessCanvas'), bctx: new Proxy({}, { get: () => noop, set: () => true }),
    artReady: () => false, BLESS_PLATE: {}, ATLAS_PLAQUE: {}, ATLAS_FXB: {}, PLAQUER: [0, 0, 409, 904],
    FXSHEETS: {}, SFX: { pickup: noop, bless: noop }, KEEP_NAMES: {},
    todayStr: () => '2026-12-13', plotOf: () => ({ no: 1 }), birthdayText: () => '',
    cancelWalk: noop, hideInfoPanel: noop, positionNotice: noop, fitCanvas: noop,
    requestAnimationFrame: noop, setInterval: () => 1, clearInterval: noop,
    resetRegForm: () => registrationResets++, regFromBlessRoom: false,
    regStatusEl: get('regStatus'), regOverlay: get('regOverlay'), syncRegMode: noop,
  });
  vm.runInContext([
    section('const SPECIES_EMOJI = ', 'const FOOD_LABEL = '),
    section('const BLESS_TIERS = ', 'function checkMilestones(){'),
    section('function wishOptions(pet){', 'document.getElementById("btnBlessLeave")'),
    section('let blessTimer = null, selPlaque', 'const regStatusEl = '),
  ].join('\n'), context);
  const run = code => vm.runInContext(code, context);
  return { state, context, run, get, filters, document, registrationResets: () => registrationResets,
    choices: () => get('wishPetList').children,
    select: index => context.selectWishPet(state.pets[index]),
    search(value) { get('wishSearch').value = value; get('wishSearch').oninput(); },
    filter(value) { filters.find(b => b.dataset.wishFilter === value).onclick(); },
    tap(rect) { get('blessCanvas').listeners.pointerdown({ clientX: rect.x + rect.w / 2, clientY: rect.y + rect.h / 2 }); },
  };
}

test('entry selects the owned pet across walls; an explicit guest selection takes precedence without changing saved order', () => {
  const e = boot(), before = clone(e.state);
  e.context.enterBlessRoom();
  assert.equal(e.run('selPlaque'), e.state.pets[30]); assert.equal(e.run('wallPage'), 1); assert.equal(e.run('selSlot'), -1);
  assert.equal(e.choices()[0].dataset.wishPet, 'pet-30');
  assert.equal(e.choices().filter(b => b.getAttribute('aria-pressed') === 'true').length, 1);
  assert(e.run('plaqueRects').some(r => r.pet === e.state.pets[30]));
  assert.equal(e.get('wishPickerName').textContent, '宝贝30');
  e.context.enterBlessRoom(e.state.pets[2]);
  assert.equal(e.run('selPlaque'), e.state.pets[2]); assert.equal(e.run('wallPage'), 0);
  assert.deepEqual(clone(e.state), before);
});

test('search and status filters share the real pet objects, clear hidden actions, and recover from no results', () => {
  const e = boot(); e.context.enterBlessRoom();
  e.filter('prereg');
  assert(e.choices().every(b => e.state.pets.find(p => p.id === b.dataset.wishPet).status === 'prereg'));
  assert.equal(e.run('selPlaque'), null); assert.equal(e.get('plaqueInfo').querySelectorAll('button').length, 0);
  e.search('  宝贝31  '); assert.equal(e.choices().length, 1);
  e.get('wishPicker').open = true; e.choices()[0].onclick();
  assert.equal(e.run('selPlaque'), e.state.pets[31]); assert.equal(e.run('wallPage'), 1); assert.equal(e.get('wishPicker').open, false);
  assert.equal(e.document.activeElement, e.get('wishPickerSummary'));
  e.search('没有这个名字'); assert.equal(e.choices().length, 0); assert.equal(e.run('selPlaque'), null);
  assert.match(e.get('wishListStatus').textContent, /没有找到/); assert.equal(e.get('btnWishClear').hidden, false);
  e.get('btnWishClear').onclick(); e.filter('all');
  assert.equal(e.choices().length, 35); assert.equal(e.get('btnWishClear').hidden, true);
  e.search('短毛猫'); assert(e.choices().every(b => e.state.pets.find(p => p.id === b.dataset.wishPet).breed === '短毛猫'));
});

test('list, canvas, wall navigation and empty plaques keep a single synchronized selection', () => {
  const e = boot(); e.context.enterBlessRoom(); e.filter('mine');
  const guestRect = e.run('plaqueRects').find(r => r.pet === e.state.pets[32]); e.tap(guestRect);
  assert.equal(e.run('selPlaque'), e.state.pets[32]); assert.equal(e.run('selSlot'), -1);
  assert.equal(e.choices().length, 35); assert.equal(e.run('wishFilter'), 'all');
  const selected = e.choices().filter(b => b.getAttribute('aria-pressed') === 'true');
  assert.equal(selected.length, 1); assert.equal(selected[0].dataset.wishPet, 'pet-32');
  e.get('btnWallPrev').onclick(); assert.equal(e.run('wallPage'), 0); assert.equal(e.run('selPlaque'), e.state.pets[0]);
  e.get('btnWallNext').onclick(); assert.equal(e.run('wallPage'), 1); assert.equal(e.run('selPlaque'), e.state.pets[30]);
  const empty = e.run('plaqueRects').find(r => !r.pet); e.tap(empty);
  assert.equal(e.run('selPlaque'), null); assert.equal(e.run('selSlot'), empty.slot);
  assert.equal(e.choices().filter(b => b.getAttribute('aria-pressed') === 'true').length, 0);
  assert.equal(e.get('plaqueInfo').querySelectorAll('b').length, 1);
  assert.equal(e.get('plaqueInfo').querySelectorAll('button').length, 1);
});

test('accessible empty-plaque entry works after a completely full wall and retains the existing registration quota', () => {
  const e = boot(Array.from({ length: 27 }, (_, i) => pet(i)));
  e.context.enterBlessRoom(); e.get('btnWishRegister').onclick();
  assert.equal(e.run('wallPage'), 1); assert.equal(e.run('selSlot'), 27);
  assert.equal(e.run('plaqueRects')[0].slot, 27);
  e.get('plaqueInfo').querySelector('button').onclick();
  assert.equal(e.registrationResets(), 1); assert.equal(e.context.regFromBlessRoom, true);
  assert.equal(e.context.regStatusEl.value, 'prereg'); assert.equal(e.context.regOverlay.style.display, 'flex');
  assert.equal(e.get('blessRoom').classList.contains('show'), false);
  const full = boot([pet(0, true), pet(1, true)]); full.context.enterBlessRoom();
  assert.equal(full.get('btnWishRegister').disabled, true); full.get('btnWishRegister').onclick();
  assert.equal(full.registrationResets(), 0); assert.equal(full.run('selSlot'), -1);
});

test('arrow and Home/End focus navigation is bounded; Escape clears search before closing the chooser', () => {
  const e = boot(); e.context.enterBlessRoom(); const selection = e.run('selPlaque');
  const key = value => ({ key: value, preventDefault() {}, stopPropagation() {} });
  let buttons = e.choices(); buttons[0].onkeydown(key('ArrowRight')); assert.equal(e.document.activeElement, buttons[1]);
  buttons[0].onkeydown(key('ArrowLeft')); assert.equal(e.document.activeElement, buttons[0]);
  buttons[0].onkeydown(key('End')); assert.equal(e.document.activeElement, buttons.at(-1));
  buttons.at(-1).onkeydown(key('Home')); assert.equal(e.document.activeElement, buttons[0]);
  assert.equal(e.run('selPlaque'), selection, 'moving focus does not silently choose another pet');
  e.get('wishPicker').open = true; e.search('宝贝30'); e.get('wishSearch').onkeydown(key('Escape'));
  assert.equal(e.get('wishSearch').value, ''); assert.equal(e.get('wishPicker').open, true);
  e.get('wishSearch').onkeydown(key('Escape')); assert.equal(e.get('wishPicker').open, false);
  assert.equal(e.document.activeElement, e.get('wishPickerSummary'));
});

test('blessing progress uses only the existing tiers and blessing count; imported text stays literal', () => {
  const e = boot([pet(0, true)]), p = e.state.pets[0];
  for (const [total, goal] of [[0, 7], [6, 7], [7, 30], [29, 30], [30, 100], [99, 100], [100, 100], [130, 100]]) {
    p.counts.bless = total; const before = clone(e.state); e.context.enterBlessRoom();
    const progress = e.get('plaqueInfo').querySelector('progress');
    assert.equal(progress.max, goal); assert.equal(progress.value, Math.min(total, goal));
    assert.deepEqual(clone(e.state), before, 'viewing progress cannot issue a reward or edit a save');
  }
  p.name = '<img src=x onerror=alert(1)>'; p.line = '<script>not executable</script>';
  p.lastBlessDate = '2026-12-13'; p.blessWish = '想你了'; e.context.enterBlessRoom();
  assert.equal(e.get('plaqueInfo').querySelectorAll('b').length, 1);
  assert.equal(e.get('plaqueInfo').querySelector('b').textContent, p.name);
  assert(e.get('plaqueInfo').textContent.includes(p.line));
  assert.equal(e.get('plaqueInfo').querySelectorAll('script').length, 0);
  assert(e.get('plaqueInfo').querySelectorAll('.wishOption').every(b => !b.disabled), 'daily repeat feedback remains available');
});
