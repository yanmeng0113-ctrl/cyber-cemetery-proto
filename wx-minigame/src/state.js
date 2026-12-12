/**
 * 《星星小园》微信小游戏核心状态与世界数据（已完成合规去敏）
 */

const WORLD = { w: 4800, h: 3200, riverY: 1088, riverH: 960 };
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
    lastWishDate: '',
    counts: {
      fed: 0,
      starLamp: 0, // 原 candle -> 星灯
      flower: 0,
      wish: 0,     // 原 pray/bless -> 心愿祝福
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

function normalizeState(raw) {
  const s = (raw && typeof raw === 'object') ? raw : freshState();
  if (!Array.isArray(s.pets)) s.pets = freshState().pets;
  if (!['a1', 'a2', 'a3', 'a4'].includes(s.avatar)) s.avatar = 'a1';
  if (typeof s.avatarChosen !== 'boolean') s.avatarChosen = false;
  if (!s.inv || typeof s.inv !== 'object') s.inv = { food: 5, starLamp: 5, flower: 5, toy: 3, clothes: 2 };
  if (typeof s.inv.toy !== 'number') s.inv.toy = 3;
  if (typeof s.inv.clothes !== 'number') s.inv.clothes = 2;
  if (!s.checkin || typeof s.checkin !== 'object') s.checkin = { total: 0, last: '' };
  if (!Array.isArray(s.milestonesHit)) s.milestonesHit = [];
  if (!Array.isArray(s.petMilestonesHit)) s.petMilestonesHit = [];
  if (!Array.isArray(s.titles)) s.titles = [];
  s.playerTotal = Number(s.playerTotal) || 0;
  s.creditToday = Number(s.creditToday) || 0;
  s.creditDate = s.creditDate || '';
  s.pickDate = s.pickDate || '';
  s.pickToday = Number(s.pickToday) || 0;
  s.disperseTotal = Number(s.disperseTotal) || 0;
  s.wishHouseDate = s.wishHouseDate || '';

  // 将所有纪念宠物对齐到 50 纪念石位，避免重叠
  const used = new Set();
  for (const p of s.pets) {
    if (!p.counts || typeof p.counts !== 'object') {
      p.counts = { fed: 0, starLamp: 0, flower: 0, wish: 0, interact: 0, visits: 0 };
    }
    if (p.counts.candle && !p.counts.starLamp) p.counts.starLamp = p.counts.candle;
    if (typeof p.coat !== 'string') p.coat = '';
    if (typeof p.outfit !== 'string') p.outfit = '';
    if (typeof p.species !== 'string' || !p.species) p.species = 'cat';
    if (typeof p.bowl !== 'number' || p.bowl < 0) p.bowl = 0;
    if (!Array.isArray(p.offerings)) p.offerings = [];
    if (!Array.isArray(p.decor)) p.decor = [];
    if (!Array.isArray(p.keepsakes)) p.keepsakes = [];
    if (typeof p.stoneTier !== 'number' || p.stoneTier < 0 || p.stoneTier > 4) p.stoneTier = 0;
    if (p.status !== 'memorial') continue;
    if (p.plot && PLOTS[p.plot - 1] && !used.has(p.plot)) {
      const pl = PLOTS[p.plot - 1];
      p.x = pl.x;
      p.y = pl.y;
      used.add(p.plot);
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

function grantCredit(state, amount = 1) {
  const t = todayStr();
  if (state.creditDate !== t) {
    state.creditDate = t;
    state.creditToday = 0;
  }
  const remain = Math.max(0, DAILY_CREDIT_CAP - state.creditToday);
  const add = Math.min(remain, amount);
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
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function validateSave(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.pets)) {
    throw new Error('bad save');
  }
  const clean = JSON.parse(JSON.stringify(obj));
  if (clean.pets.some((pet) => !pet || typeof pet !== 'object')) throw new Error('invalid pet');
  const ids = new Set();
  if (!clean.pets.length || !clean.pets.every((pet) => {
    if ((typeof pet.id !== 'string' && !Number.isSafeInteger(pet.id)) || pet.id === '' || ids.has(pet.id)) return false;
    ids.add(pet.id);
    return ['alive', 'prereg', 'memorial'].includes(pet.status);
  })) {
    throw new Error('invalid pet records');
  }
  const invSrc = (clean.inv && typeof clean.inv === 'object' && !Array.isArray(clean.inv)) ? clean.inv : {};
  clean.inv = {
    food: safeNonNegInt(invSrc.food !== undefined ? invSrc.food : 5),
    starLamp: safeNonNegInt(invSrc.starLamp !== undefined ? invSrc.starLamp : invSrc.candle),
    flower: safeNonNegInt(invSrc.flower !== undefined ? invSrc.flower : 5),
    toy: safeNonNegInt(invSrc.toy !== undefined ? invSrc.toy : 3),
    clothes: safeNonNegInt(invSrc.clothes !== undefined ? invSrc.clothes : 2),
  };
  clean.playerTotal = safeNonNegInt(clean.playerTotal);
  clean.creditToday = safeNonNegInt(clean.creditToday);
  clean.pickToday = safeNonNegInt(clean.pickToday);
  clean.disperseTotal = safeNonNegInt(clean.disperseTotal);
  clean.creditDate = typeof clean.creditDate === 'string' ? clean.creditDate.slice(0, 20) : '';
  clean.wishHouseDate = typeof clean.wishHouseDate === 'string' ? clean.wishHouseDate.slice(0, 20) : '';
  clean.avatar = ['a1', 'a2', 'a3', 'a4'].includes(clean.avatar) ? clean.avatar : 'a1';
  clean.avatarChosen = !!clean.avatarChosen;
  clean.muted = !!clean.muted;

  for (const pet of clean.pets) {
    const c = (pet.counts && typeof pet.counts === 'object') ? pet.counts : {};
    pet.counts = {
      fed: safeNonNegInt(c.fed),
      starLamp: safeNonNegInt(c.starLamp !== undefined ? c.starLamp : c.candle),
      flower: safeNonNegInt(c.flower),
      wish: safeNonNegInt(c.wish !== undefined ? c.wish : (c.pray || c.bless)),
      interact: safeNonNegInt(c.interact),
      visits: safeNonNegInt(c.visits),
    };
    for (const key of ['name', 'line', 'dates', 'birthday', 'species', 'coat', 'outfit']) {
      pet[key] = String(pet[key] ?? '').slice(0, 120);
    }
    if (!pet.name) pet.name = '未命名的宝贝';
    if (!pet.species) pet.species = 'cat';
    if (pet.photoPath != null && typeof pet.photoPath !== 'string') pet.photoPath = null;
    if (pet.photo != null && (typeof pet.photo !== 'string' || !pet.photo.startsWith('data:image/'))) {
      pet.photo = null;
    }
    delete pet._img;
  }
  return normalizeState(clean);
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
