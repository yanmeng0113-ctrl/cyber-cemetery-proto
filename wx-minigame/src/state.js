/**
 * 《星星小园》微信小游戏核心状态与世界数据
 */

const ParkState = require('./park-state');

const WORLD = { w: 4800, h: 3200, riverY: 1088, riverH: 960, eastBankY: 1680 };
const BRIDGE = { x0: 2400, x1: 3360 };
const POND = { x0: 2200, y0: 2140, x1: 3650, y1: 2900 };
const WISH_HOUSE = { x: 3980, y: 2960 }; // 心愿小屋坐标

// 一园 · 春樱园 50 个纪念石位（与原版坐标 1:1 对齐）
const PLOTS = (() => {
  const rows = [
    [470, [560, 1240, 1920, 3280, 3960]],
    [730, [560, 900, 1240, 1580, 1920, 2260, 2600, 2940, 3280, 3620, 3960, 4300]],
    [990, [730, 1410, 2090, 2770, 3450, 4130]],
    [2330, [560, 900, 1240, 1580, 1920, 3960, 4300]],
    [2590, [560, 900, 1240, 1580, 1920, 4300]],
    [2850, [560, 900, 1240, 1580, 1920]],
    [3070, [560, 900, 1240, 1580, 1920, 2260, 2600, 2940, 3280]],
  ];
  const out = [];
  for (const [y, xs] of rows) {
    for (const x of xs) {
      const n = out.length;
      out.push({
        no: n + 1,
        x: x + (((n * 67) % 53) - 26),
        y: y + (((n * 41) % 33) - 16),
      });
    }
  }
  return out;
})();

const DAILY_CREDIT_CAP = 36;

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mkPet(name, species, status, color, x, y, dates, line, mine = false) {
  return {
    id: 'p' + Math.random().toString(36).slice(2, 9),
    name,
    species,
    status,
    color,
    x,
    y,
    dates,
    birthday: '',
    line,
    mine,
    plot: null,
    coat: '',
    outfit: '',
    bowl: 0,
    furnish: null,
    offerings: [],
    decor: [],
    keepsakes: [],
    photoPath: null, // 微信本地用户目录文件路径，不塞 Base64 进 Storage
    stoneTier: 0,
    lastWishDate: '', blessWish: '', daily: { d:'', pray:0, play:0 },
    counts: {
      fed: 0,
      starLamp: 0, // 原 candle -> 星灯
      flower: 0,
      wish: 0, pray: 0, bless: 0, incense: 0, // 全园点灯单独记录
      interact: 0,
      visits: 0,
    },
  };
}

function freshState() {
  return {
    saveV: 37,
    mapV: 3,
    playerTotal: 0,
    creditDate: '',
    creditToday: 0,
    pickDate: '',
    pickToday: 0,
    disperseTotal: 0,
    wishHouseDate: '',
    loginDays: 0, lastGiftDate: '', claimed: {loginSession:false, pioneer:false},
    blobDate: '', blobSpawned: 0, blobDrops: 0, guardDays: 0, lastGuardDate: '',
    muted: false,
    avatar: 'a1',
    avatarChosen: false,
    checkin: { total: 0, last: '' },
    milestonesHit: [],
    petMilestonesHit: [],
    titles: [],
    inv: { food: 5, starLamp: 5, flower: 5, toy: 3, clothes: 2 },
    myPetId: null,
    pets: [
      mkPet('团团', 'cat', 'memorial', '#b8b0a8', 1040, 1300, '2015 – 2024', '它把一生都用来等我回家。'),
      mkPet('啾啾', 'bird', 'memorial', '#7fb6d9', 2300, 1180, '2019 – 2025', '每天清晨的第一声歌。'),
      mkPet('阿黄', 'dog', 'memorial', '#d9a45b', 3500, 1380, '2012 – 2023', '村口最威风的保安队长。'),
      mkPet('小白', 'rabbit', 'memorial', '#e8e0d0', 1500, 2720, '2018 – 2025', '最爱的那口胡萝卜。'),
      mkPet('奶糖', 'dog', 'memorial', '#d9a45b', 3050, 2900, '2016 – 2026', '散步时总走在前面等我们。'),
      mkPet('煤球', 'cat', 'memorial', '#33333a', 4100, 2720, '2019 – 2026', '黑得发亮，睡在窗台正中央。'),
    ],
  };
}

function plotOf(pet) {
  if (pet.plot && PLOTS[pet.plot - 1]) return PLOTS[pet.plot - 1];
  let best = null;
  let bd = 1e9;
  for (const pl of PLOTS) {
    const d = Math.hypot(pet.x - pl.x, pet.y - pl.y);
    if (d < bd) {
      bd = d;
      best = pl;
    }
  }
  return bd < 180 ? best : null;
}

// Reserve valid explicit plots before assigning legacy coordinate-only records.
function alignPlots(s) {
  const used = new Set();
  for (const p of s.pets) {
    if (p.status !== 'memorial') { p.plot = null; continue; }
    if (!p.plot || used.has(p.plot)) { p.plot = null; continue; }
    used.add(p.plot);
  }
  for (const p of s.pets) {
    if (p.status !== 'memorial') continue;
    if (p.plot) {
      const pl = PLOTS[p.plot - 1];
      p.x = pl.x;
      p.y = pl.y;
      continue;
    }
    let best = null;
    let bd = 1e9;
    for (const pl of PLOTS) {
      if (used.has(pl.no)) continue;
      const d = Math.hypot((p.x || 0) - pl.x, (p.y || 0) - pl.y);
      if (d < bd) {
        bd = d;
        best = pl;
      }
    }
    if (best) {
      p.plot = best.no;
      p.x = best.x;
      p.y = best.y;
      used.add(best.no);
    }
  }
  return s;
}

function normalizeState(raw) {
  return validateSave(raw == null ? freshState() : raw);
}

function grantCredit(state, amount = 1) {
  const t = todayStr();
  state.playerTotal = safeNonNegInt(state.playerTotal);
  state.creditToday = state.creditDate === t ? Math.min(DAILY_CREDIT_CAP, safeNonNegInt(state.creditToday)) : 0;
  state.creditDate = t;
  const remain = Math.min(DAILY_CREDIT_CAP - state.creditToday, Number.MAX_SAFE_INTEGER - state.playerTotal);
  const add = Math.min(remain, safeNonNegInt(amount));
  state.creditToday += add;
  state.playerTotal += add;
  return add;
}

function onWishHouse(x, y, padding = 0) {
  return Math.abs(x - WISH_HOUSE.x) < 195 + padding &&
    y > WISH_HOUSE.y - 385 - padding &&
    y < WISH_HOUSE.y + 30 + padding;
}

function isMine(state, pet) {
  return !!(pet && (pet.mine || pet.id === state.myPetId));
}

function myHomePet(state) {
  const ms = state.pets.filter((p) => p.status === 'memorial' && isMine(state, p));
  if (!ms.length) return null;
  return ms.find((p) => p.id === state.myPetId) || ms[0];
}

function safeNonNegInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(n)) : 0;
}

// Never mutate the supplied save: callers can reject or roll back a replacement safely.
function normalizeDay(value) {
  if (typeof value !== 'string') return '';
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value);
  if (!match) return '';
  const y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return '';
  return `${match[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function validateSave(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !Array.isArray(obj.pets)) {
    throw new Error('bad save');
  }
  // Parsed JSON can contain these own keys; Object.assign would otherwise invoke __proto__.
  const clean = JSON.parse(JSON.stringify(obj, (key, value) =>
    ['__proto__', 'prototype', 'constructor', '_img'].includes(key) ? undefined : value));
  const ids = new Set();
  if (!clean.pets.length || !clean.pets.every((pet) => {
    if (!pet || typeof pet !== 'object' || Array.isArray(pet)) return false;
    if ((typeof pet.id !== 'string' && !Number.isSafeInteger(pet.id)) || pet.id === '' || ids.has(pet.id)) return false;
    ids.add(pet.id);
    return ['alive', 'prereg', 'memorial'].includes(pet.status);
  })) throw new Error('invalid pet records');
  if (clean.pets.filter((p) => p.status === 'memorial').length > PLOTS.length) {
    throw new Error('not enough memorial plots');
  }
  const { COATPACKS, REG_SPECIES, OUTFIT_LIST } = require('./coats');
  const { FURN_ITEMS, OFF_NAMES } = require('./furniture');
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const species = new Set(REG_SPECIES.map((v) => v.key));
  const record = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const invSrc = record(clean.inv);
  clean.inv = {
    food: safeNonNegInt(invSrc.food !== undefined ? invSrc.food : 5),
    starLamp: safeNonNegInt(invSrc.starLamp !== undefined ? invSrc.starLamp : (invSrc.candle !== undefined ? invSrc.candle : 5)),
    flower: safeNonNegInt(invSrc.flower !== undefined ? invSrc.flower : 5),
    toy: safeNonNegInt(invSrc.toy !== undefined ? invSrc.toy : 3),
    clothes: safeNonNegInt(invSrc.clothes !== undefined ? invSrc.clothes : 2),
  };
  for (const key of ['playerTotal','creditToday','pickToday','disperseTotal','loginDays','blobSpawned','blobDrops','guardDays']) clean[key] = safeNonNegInt(clean[key]);
  clean.creditToday = Math.min(DAILY_CREDIT_CAP, clean.creditToday);
  const claimed = record(clean.claimed);
  clean.claimed = {loginSession:claimed.loginSession===true, pioneer:claimed.pioneer===true};
  if (clean.wishHouseDate === undefined) clean.wishHouseDate = clean.incenseDate;
  delete clean.incenseDate;
  for (const key of ['creditDate','pickDate','wishHouseDate','lastGiftDate','blobDate','lastGuardDate']) clean[key] = normalizeDay(clean[key]);
  ParkState.normalize(clean);
  const checkin = record(clean.checkin);
  clean.checkin = { total: safeNonNegInt(checkin.total), last: normalizeDay(checkin.last) };
  clean.avatar = ['a1', 'a2', 'a3', 'a4'].includes(clean.avatar) ? clean.avatar : 'a1';
  clean.avatarChosen = clean.avatarChosen === true;
  clean.muted = clean.muted === true;
  clean.musicOff = clean.musicOff === true;
  for (const key of ['milestonesHit', 'petMilestonesHit', 'titles']) {
    clean[key] = Array.isArray(clean[key]) ? [...new Set(clean[key].filter((v) => typeof v === 'string' || Number.isSafeInteger(v)))] : [];
  }
  clean.titles = [...new Set(clean.titles.filter(t=>typeof t==="string").map(t=>t==="守烛人"?"守灯人":t))];
  // Older browser saves use numeric milestone keys; normalize strings to avoid duplicate rewards.
  clean.milestonesHit = clean.milestonesHit.map((v) => Number.isSafeInteger(Number(v)) ? Number(v) : v);
  if (!ids.has(clean.myPetId)) clean.myPetId = null;
  clean.petMilestonesHit = [...new Set(clean.petMilestonesHit.map(k=>
    typeof k==='string' && !k.includes('@') ? k+'@'+(clean.myPetId || 'x') : k))];

  for (const pet of clean.pets) {
    const c = record(pet.counts);
    pet.counts = {
      ...c, // Keep legacy counters for a lossless browser backup round-trip.
      fed: safeNonNegInt(c.fed),
      starLamp: safeNonNegInt(c.starLamp !== undefined ? c.starLamp : c.candle),
      flower: safeNonNegInt(c.flower),
      wish: c.wish !== undefined ? safeNonNegInt(c.wish) : Math.min(Number.MAX_SAFE_INTEGER, safeNonNegInt(c.pray) + safeNonNegInt(c.bless)),
      interact: safeNonNegInt(c.interact),
      visits: safeNonNegInt(c.visits),
    };
    // RC1 仅有合计。旧合计与明确记载的祈愿次数相减，余量保留为历史祝福。
    pet.counts.pray = Math.min(pet.counts.wish, safeNonNegInt(c.pray));
    pet.counts.bless = pet.counts.wish - pet.counts.pray;
    pet.counts.incense = safeNonNegInt(c.incense);
    delete pet.counts.candle;
    const daily = record(pet.daily);
    pet.daily = {d:normalizeDay(daily.d),pray:Math.min(3,safeNonNegInt(daily.pray)),play:Math.min(3,safeNonNegInt(daily.play))};
    pet.bowlAt = pet.bowl ? safeNonNegInt(pet.bowlAt) : 0;
    for (const key of ['name', 'line', 'dates', 'birthday', 'species', 'breed', 'coat', 'outfit', 'blessWish']) {
      pet[key] = typeof pet[key] === 'string' ? pet[key].slice(0, 120) : '';
    }
    if (!pet.name) pet.name = '未命名的宝贝';
    if (!species.has(pet.species)) pet.species = 'cat';
    if (pet.status === 'alive') pet.status = 'prereg';
    if (!own(COATPACKS, pet.coat) || !pet.coat.startsWith(pet.species + '-')) pet.coat = '';
    if (!OUTFIT_LIST.includes(pet.outfit)) pet.outfit = '';
    pet.mine = pet.mine === true;
    pet.firstLightPending = pet.firstLightPending === true;
    pet.bowl = Math.min(3, safeNonNegInt(pet.bowl));
    pet.stoneTier = Math.min(4, safeNonNegInt(pet.stoneTier));
    pet.lastWishDate = normalizeDay(pet.lastWishDate || pet.lastBlessDate);
    delete pet.lastBlessDate;
    pet.x = Number.isFinite(Number(pet.x)) ? Math.max(0, Math.min(WORLD.w, Number(pet.x))) : 0;
    pet.y = Number.isFinite(Number(pet.y)) ? Math.max(0, Math.min(WORLD.h, Number(pet.y))) : 0;
    pet.plot = Number.isInteger(Number(pet.plot)) && Number(pet.plot) >= 1 && Number(pet.plot) <= PLOTS.length ? Number(pet.plot) : null;
    const furnish = record(pet.furnish);
    pet.furnish = {};
    for (const slot of ['A', 'B']) {
      const key = furnish[slot];
      if (key === 'none' || (typeof key === 'string' && own(FURN_ITEMS, key) && FURN_ITEMS[key].slot === slot)) pet.furnish[slot] = key;
    }
    if (!Object.keys(pet.furnish).length) pet.furnish = null;
    pet.offerings = Array.isArray(pet.offerings) ? pet.offerings
      .filter(o => o && typeof o === 'object' && !Array.isArray(o) && typeof o.kind === 'string' && own(OFF_NAMES, o.kind))
      .slice(0, 6).map(o => ({ ...o, x: Number.isFinite(Number(o.x)) ? Math.min(820,Math.max(60,Number(o.x))) : 120 })) : [];
    for (const key of ['decor', 'keepsakes','unlocks']) pet[key] = Array.isArray(pet[key]) ? [...new Set(pet[key].filter(v=>typeof v==='string'))] : [];
    if (pet.photoPath != null && typeof pet.photoPath !== 'string') pet.photoPath = null;
    if (pet.photo != null && pet.photo !== '' && (typeof pet.photo !== 'string' || !/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(pet.photo))) throw new Error('invalid pet photo');
  }
  clean.saveV = 37;
  clean.mapV = 3;
  return alignPlots(clean);
}

function parseSave(rawText) {
  if (typeof rawText !== 'string' || rawText.trim().length < 2) {
    throw new Error('empty save');
  }
  return validateSave(JSON.parse(rawText));
}

function saveSignature(state) {
  return JSON.stringify(state, (key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]]));
  });
}

function describeSave(state) {
  const own = state.pets.filter((p) => isMine(state, p)).map((p) => p.name);
  const lamps = state.pets.reduce((sum, p) => sum + ((p.counts && p.counts.starLamp) || 0), 0);
  return `${own.length ? own.join('、') : '暂未登记自家宝贝'} · ${state.pets.length} 位宝贝 · 星灯 ${lamps} 次 · 心意 ${state.playerTotal || 0}`;
}

module.exports = {
  WORLD,
  BRIDGE,
  POND,
  WISH_HOUSE,
  PLOTS,
  todayStr,
  mkPet,
  freshState,
  plotOf,
  normalizeState,
  grantCredit,
  onWishHouse,
  isMine,
  myHomePet,
  validateSave,
  parseSave,
  saveSignature,
  describeSave,
};
