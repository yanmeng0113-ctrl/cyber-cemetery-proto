/**
 * 小屋家具、食盆、水盆、地板玩具与墙面信物系统（与原版 H5 1:1 对齐）
 * 逻辑坐标系固定 880x500，渲染时等比映射到屏幕小屋画布区域。
 */

const wxAdapter = require('./wx-adapter');

const ROOM_W = 880;
const ROOM_H = 500;

const BOWLR = {
  empty: [0, 0, 131, 110],
  full: [131, 0, 131, 110],
};

const OFFR = {
  yarn: [0, 0, 67, 64, 64],
  mouse: [67, 0, 68, 64, 64],
  bell: [135, 0, 72, 64, 64],
  basket: [207, 0, 88, 64, 64],
};

const OFF_NAMES = {
  yarn: '线团',
  mouse: '玩具鼠',
  bell: '金铃铛',
  basket: '小篮子',
};

const KEEPR = {
  '心愿祝福牌': [0, 0, 77, 160],
  '长寿结': [77, 0, 81, 160],
  '金铃铛': [158, 0, 101, 160],
};

const FRAMER = {
  blank: [0, 0, 194, 200],
  paw: [194, 0, 192, 200],
  ring: [386, 0, 194, 200],
};
const FRAME_WIN = { fx0: 0.1907, fy0: 0.19, fx1: 0.8093, fy1: 0.81 };

const FURNR = {
  cat_tree2: [10, 10, 291, 600], bird_stand2: [311, 130, 335, 480], cat_tree: [656, 140, 283, 470],
  bird_stand: [10, 620, 225, 430], bird_swing2: [245, 620, 295, 430], lamp_branch: [550, 650, 342, 400],
  bird_swing: [10, 1060, 282, 380], hay_rack: [302, 1140, 323, 300], wheel: [635, 1140, 239, 300],
  decor_tree: [884, 1200, 162, 240], grass_nest2: [10, 1450, 287, 220], hamster_nest2: [307, 1450, 187, 220],
  dog_basket2: [504, 1480, 186, 190], decor_lamp: [700, 1486, 110, 184], cat_nest2: [820, 1490, 227, 180],
  cave2: [10, 1680, 253, 170], cave: [273, 1690, 242, 160], dog_bed2: [525, 1690, 228, 160],
  dog_basket: [763, 1700, 175, 150], hamster_nest: [948, 1700, 164, 150], bask: [10, 1860, 193, 140],
  bask2: [213, 1860, 267, 140], grass_nest: [490, 1870, 202, 130], dog_bed: [702, 1876, 197, 124],
  cat_nest: [909, 1880, 188, 120], pool: [10, 2010, 176, 120], water: [196, 2066, 90, 64],
  chin_platform: [10, 2150, 246, 262], chin_bath: [266, 2150, 156, 140], gp_hayrack: [432, 2150, 314, 262],
  gp_tunnel: [756, 2150, 179, 122], hh_wheel: [10, 2422, 189, 245], hh_house: [209, 2422, 169, 131],
  fer_tunnel: [388, 2422, 248, 158], fer_hammock: [646, 2422, 369, 210], snk_branch: [10, 2677, 267, 280],
  snk_cave: [287, 2677, 169, 140], chin_tower: [10, 2977, 203, 262], chin_bathhouse: [223, 2977, 147, 140],
  gp_haybasket: [380, 2977, 243, 262], gp_tunnel2: [633, 2977, 147, 122], hh_wheel2: [790, 2977, 203, 245],
  hh_house2: [10, 3249, 134, 131], fer_tunnel2: [154, 3249, 248, 158], fer_hammock2: [412, 3249, 267, 210],
  snk_branch2: [689, 3249, 180, 280], snk_cave2: [879, 3249, 183, 140],
};

const FURN_ITEMS = {
  cat_tree: { name: '基础猫爬架', slot: 'A', h: 265 }, cat_nest: { name: '布猫窝', slot: 'B', h: 84 },
  dog_basket: { name: '玩具篮', slot: 'A', h: 82 }, dog_bed: { name: '狗窝垫', slot: 'B', h: 82 },
  bird_stand: { name: '站架', slot: 'A', h: 240 }, bird_swing: { name: '秋千架', slot: 'B', h: 215 },
  hay_rack: { name: '草架', slot: 'A', h: 150 }, grass_nest: { name: '草窝', slot: 'B', h: 65 },
  wheel: { name: '跑轮', slot: 'A', h: 150 }, hamster_nest: { name: '小木屋', slot: 'B', h: 75 },
  pool: { name: '浅水池', slot: 'A', h: 60 }, bask: { name: '晒台', slot: 'B', h: 70 },
  lamp_branch: { name: '晒灯栖木', slot: 'A', h: 200 }, cave: { name: '躲避洞', slot: 'B', h: 80 },
  cat_tree2: { name: '双层猫爬架', slot: 'A', h: 300 }, cat_nest2: { name: '豪华圆床猫窝', slot: 'B', h: 90 },
  dog_basket2: { name: '玩具箱', slot: 'A', h: 95 }, dog_bed2: { name: '云朵狗窝', slot: 'B', h: 80 },
  bird_stand2: { name: '梯子站架', slot: 'A', h: 240 }, bird_swing2: { name: '花藤秋千', slot: 'B', h: 215 },
  grass_nest2: { name: '棉花小屋', slot: 'B', h: 110 }, hamster_nest2: { name: '陶瓷蘑菇屋', slot: 'B', h: 110 },
  bask2: { name: '苔藓晒台', slot: 'B', h: 70 }, cave2: { name: '暖石洞', slot: 'B', h: 85 },
  chin_platform: { name: '原木跳台', slot: 'A', h: 150 }, chin_bath: { name: '砂浴屋', slot: 'B', h: 80 },
  gp_hayrack: { name: '干草架', slot: 'A', h: 150 }, gp_tunnel: { name: '草编隧道', slot: 'B', h: 70 },
  hh_wheel: { name: '静音跑轮', slot: 'A', h: 140 }, hh_house: { name: '躲避小屋', slot: 'B', h: 75 },
  fer_tunnel: { name: '布隧道', slot: 'A', h: 90 }, fer_hammock: { name: '吊床', slot: 'B', h: 120 },
  snk_branch: { name: '盘栖原木', slot: 'A', h: 160 }, snk_cave: { name: '躲避洞', slot: 'B', h: 80 },
  chin_tower: { name: '多层瞭望台', slot: 'A', h: 150 }, chin_bathhouse: { name: '陶土浴房', slot: 'B', h: 80 },
  gp_haybasket: { name: '双层干草篮', slot: 'A', h: 150 }, gp_tunnel2: { name: '花环隧道', slot: 'B', h: 70 },
  hh_wheel2: { name: '木纹跑轮', slot: 'A', h: 140 }, hh_house2: { name: '蘑菇小屋', slot: 'B', h: 75 },
  fer_tunnel2: { name: '彩虹布隧道', slot: 'A', h: 90 }, fer_hammock2: { name: '星星吊床', slot: 'B', h: 120 },
  snk_branch2: { name: '开花盘枝', slot: 'A', h: 160 }, snk_cave2: { name: '苔藓石洞', slot: 'B', h: 80 },
  decor_tree: { name: '纪念小树', slot: 'D', h: 0 }, decor_lamp: { name: '长明小灯', slot: 'D', h: 0 },
};

const FURN_SLOTS = {
  A: { x: 262, base: 66 },
  B: { x: 690, base: 62 },
};

const FURN_KITS = {
  cat: ['cat_tree', 'cat_nest'],
  dog: ['dog_basket', 'dog_bed'],
  bird: ['bird_stand', 'bird_swing'],
  rabbit: ['hay_rack', 'grass_nest'],
  hamster: ['wheel', 'hamster_nest'],
  turtle: ['pool', 'bask'],
  lizard: ['lamp_branch', 'cave'],
  chinchilla: ['chin_platform', 'chin_bath'],
  guineapig: ['gp_hayrack', 'gp_tunnel'],
  hedgehog: ['hh_wheel', 'hh_house'],
  ferret: ['fer_tunnel', 'fer_hammock'],
  snake: ['snk_branch', 'snk_cave'],
};

const FURN_ALTS = {
  cat: { A: 'cat_tree2', B: 'cat_nest2' },
  dog: { A: 'dog_basket2', B: 'dog_bed2' },
  bird: { A: 'bird_stand2', B: 'bird_swing2' },
  rabbit: { B: 'grass_nest2' },
  hamster: { B: 'hamster_nest2' },
  turtle: { B: 'bask2' },
  lizard: { B: 'cave2' },
  chinchilla: { A: 'chin_tower', B: 'chin_bathhouse' },
  guineapig: { A: 'gp_haybasket', B: 'gp_tunnel2' },
  hedgehog: { A: 'hh_wheel2', B: 'hh_house2' },
  ferret: { A: 'fer_tunnel2', B: 'fer_hammock2' },
  snake: { A: 'snk_branch2', B: 'snk_cave2' },
};

function defaultFurnish(species) {
  const f = {};
  for (const id of (FURN_KITS[species] || FURN_KITS.cat)) {
    f[FURN_ITEMS[id].slot] = id;
  }
  return f;
}

function furnishOf(pet) {
  if (!pet.furnish || typeof pet.furnish !== 'object') {
    pet.furnish = defaultFurnish(pet.species || 'cat');
  } else {
    for (const k of Object.keys(pet.furnish)) {
      if (pet.furnish[k] !== 'none' && !FURN_ITEMS[pet.furnish[k]]) delete pet.furnish[k];
    }
    if (!pet.furnish.A && !pet.furnish.B) {
      pet.furnish = defaultFurnish(pet.species || 'cat');
    }
  }
  return pet.furnish;
}

// 切换物种时同步更新基础套件，避免猫爬架留在狗屋里
function syncSpeciesFurnish(pet) {
  pet.furnish = defaultFurnish(pet.species || 'cat');
}

// 一键切换基础套 / 进阶豪华套家具
function cycleFurnishStyle(pet) {
  const sp = pet.species || 'cat';
  const base = defaultFurnish(sp);
  const alt = FURN_ALTS[sp] || {};
  const cur = furnishOf(pet);
  const isAlt = (alt.A && cur.A === alt.A) || (alt.B && cur.B === alt.B);
  if (isAlt) {
    pet.furnish = { ...base };
    return '基础家具套';
  }
  pet.furnish = {
    A: alt.A || base.A,
    B: alt.B || base.B,
  };
  return '温馨进阶家具套';
}

function addFloorToy(pet) {
  if (!Array.isArray(pet.offerings)) pet.offerings = [];
  if (pet.offerings.length >= 6) return { ok: false, reason: 'full' };
  const kinds = ['yarn', 'mouse', 'bell', 'basket'];
  const slots = [330, 560, 430, 650, 380, 600];
  const idx = pet.offerings.length;
  const kind = kinds[idx % kinds.length];
  pet.offerings.push({ kind, x: slots[idx] });
  return { ok: true, kind, label: OFF_NAMES[kind] };
}

function drawRoomProps(ctx, pet, now, assets) {
  // 在 880x500 逻辑坐标系内绘制：底图、A/B 家具、相框、信物、食盆、水盆、地板玩具
  if (wxAdapter.isImageReady(assets.imgRoom)) {
    ctx.drawImage(assets.imgRoom, 0, 0, ROOM_W, ROOM_H);
  } else {
    ctx.fillStyle = '#f7e8c3';
    ctx.fillRect(0, 0, ROOM_W, ROOM_H);
  }

  // 1. A/B 双槽基础或进阶家具
  const f = furnishOf(pet);
  if (assets.imgFurn && wxAdapter.isImageReady(assets.imgFurn)) {
    for (const slot of ['A', 'B']) {
      const id = f[slot];
      if (!id || id === 'none') continue;
      const it = FURN_ITEMS[id];
      const r = FURNR[id];
      if (!it || !r) continue;
      const s = FURN_SLOTS[slot];
      const dh = it.h;
      const dw = (r[2] * dh) / r[3];
      ctx.drawImage(assets.imgFurn, r[0], r[1], r[2], r[3], s.x - dw / 2, ROOM_H - s.base - dh, dw, dh);
    }
    // 装饰小树与小灯
    if (Array.isArray(pet.decor)) {
      if (pet.decor.includes('decor_tree') && FURNR.decor_tree) {
        const r = FURNR.decor_tree;
        const dh = 118;
        const dw = (r[2] * dh) / r[3];
        ctx.drawImage(assets.imgFurn, r[0], r[1], r[2], r[3], 812 - dw / 2, ROOM_H - 62 - dh, dw, dh);
      }
      if (pet.decor.includes('decor_lamp') && FURNR.decor_lamp) {
        const r = FURNR.decor_lamp;
        const dh = 92;
        const dw = (r[2] * dh) / r[3];
        ctx.drawImage(assets.imgFurn, r[0], r[1], r[2], r[3], 716 - dw / 2, ROOM_H - 62 - dh, dw, dh);
      }
    }
  }

  // 2. 墙面中央相框（有照片用相框环，无照片用爪印画框）
  const FRX = 364;
  const FRY = 34;
  const FRS = 152;
  if (wxAdapter.isImageReady(assets.imgPhotoFrame)) {
    if (pet.photoPath) {
      const pImg = wxAdapter.loadImage(pet.photoPath);
      if (wxAdapter.isImageReady(pImg)) {
        const wx = FRX + FRS * FRAME_WIN.fx0;
        const wy = FRY + FRS * FRAME_WIN.fy0;
        const ww = FRS * (FRAME_WIN.fx1 - FRAME_WIN.fx0);
        const wh = FRS * (FRAME_WIN.fy1 - FRAME_WIN.fy0);
        ctx.drawImage(pImg, wx, wy, ww, wh);
      }
      const fr = FRAMER.ring;
      ctx.drawImage(assets.imgPhotoFrame, fr[0], fr[1], fr[2], fr[3], FRX, FRY, FRS, FRS);
    } else {
      const fp = FRAMER.paw;
      ctx.drawImage(assets.imgPhotoFrame, fp[0], fp[1], fp[2], fp[3], FRX, FRY, FRS, FRS);
    }
  }

  // 3. 墙面信物（满祝福/探望展示）
  if (Array.isArray(pet.keepsakes) && pet.keepsakes.length && wxAdapter.isImageReady(assets.imgKeepsakes)) {
    const kSlots = [592, 666, 740];
    const kTop = 70;
    const KK = 76 / 160;
    pet.keepsakes.slice(0, 3).forEach((kname, ki) => {
      const r = KEEPR[kname];
      if (!r) return;
      const kx = kSlots[ki];
      const dw = r[2] * KK;
      const dh = r[3] * KK;
      ctx.drawImage(assets.imgKeepsakes, r[0], r[1], r[2], r[3], kx - dw / 2, kTop - 14, dw, dh);
    });
  }

  // 4. 食盆（空/满两态）
  const bowlRect = BOWLR[pet.bowl > 0 ? 'full' : 'empty'];
  if (bowlRect && wxAdapter.isImageReady(assets.imgBowl)) {
    const dw = 88;
    const dh = (bowlRect[3] * dw) / bowlRect[2];
    ctx.drawImage(assets.imgBowl, bowlRect[0], bowlRect[1], bowlRect[2], bowlRect[3], 400 - dw / 2, ROOM_H - 44 - dh, dw, dh);
  }

  // 5. 水盆（常备清水）
  if (assets.imgFurn && wxAdapter.isImageReady(assets.imgFurn) && FURNR.water) {
    const wr = FURNR.water;
    const dh = 30;
    const dw = (wr[2] * dh) / wr[3];
    ctx.drawImage(assets.imgFurn, wr[0], wr[1], wr[2], wr[3], 478 - dw / 2, ROOM_H - 44 - dh, dw, dh);
  }

  // 6. 地板玩具（线团/玩具鼠/金铃铛/小篮子，最多 6 件）
  if (Array.isArray(pet.offerings) && pet.offerings.length && wxAdapter.isImageReady(assets.imgOfferings)) {
    for (const o of pet.offerings) {
      const r = OFFR[o.kind];
      if (!r) continue;
      const dh = 46;
      const dw = (r[2] * dh) / r[3];
      ctx.drawImage(assets.imgOfferings, r[0], r[1], r[2], r[3], o.x - dw / 2, ROOM_H - 90 - dh, dw, dh);
    }
  }
}

module.exports = {
  ROOM_W,
  ROOM_H,
  FURN_SLOTS,
  FURN_ITEMS,
  furnishOf,
  syncSpeciesFurnish,
  cycleFurnishStyle,
  addFloorToy,
  drawRoomProps,
};
