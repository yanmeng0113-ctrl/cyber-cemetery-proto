/**
 * 小屋家具、食盆、水盆、地板玩具与墙面信物系统
 * 逻辑坐标系固定 880x880，渲染时等比映射到屏幕小屋画布区域。
 */

const wxAdapter = require('./wx-adapter');

const ROOM_W = 880;
const ROOM_H = 880;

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
  A: { x: 151, y: 618, maxW: 224, maxH: 290 },
  B: { x: 648, y: 616, maxW: 212, maxH: 238 },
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
  if (species === 'other') return {A:'none',B:'none'};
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
  if (sp === 'other') {
    const before=furnishOf(pet);
    const occupied=[before.A,before.B].some(id=>id && id!=='none');
    pet.furnish=defaultFurnish(occupied?'other':'cat');
    return occupied?'空置布局':'基础家具套';
  }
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

// 所有落点采用底边中心。旧存档的 x 仍保留，显示、点击、寻路共用一套槽位。
const TOY_SLOTS = [[316, 696], [596, 708], [423, 783], [703, 821], [303, 838], [552, 835]];
const TOY_HEIGHT = { yarn: 59, mouse: 58, bell: 56, basket: 62 };
const PORTRAIT = {x:438, y:307, w:196, h:200};

// 兼容没有 roomSlot 的旧存档，重复、非法位置按空位顺序补齐。
function toyPositions(offerings) {
  const taken = new Set();
  return offerings.slice(0,6).map((toy,i) => {
    const k=toy && toy.roomSlot;
    const slot=Number.isInteger(k) && k>=0 && k<6 && !taken.has(k) ? k :
      (!taken.has(i) ? i : TOY_SLOTS.findIndex((_,j)=>!taken.has(j)));
    taken.add(slot);
    return slot;
  });
}

function moveToy(offerings, index, to) {
  if (!Number.isInteger(to) || to<0 || to>=TOY_SLOTS.length || !offerings[index]) return;
  const slots=toyPositions(offerings);
  const other=slots.indexOf(to);
  if (other>=0) slots[other]=slots[index];
  slots[index]=to;
  slots.forEach((slot,i)=>{
    offerings[i].roomSlot=slot;
    offerings[i].x=TOY_SLOTS[slot][0];
  });
}

function addFloorToy(pet) {
  if (!Array.isArray(pet.offerings)) pet.offerings = [];
  const idx = pet.offerings.length;
  if (idx >= TOY_SLOTS.length) return { ok:false, reason:'full' };
  const kind = ['yarn','mouse','bell','basket'][idx % 4];
  const taken=toyPositions(pet.offerings);
  const roomSlot=taken.includes(idx)?TOY_SLOTS.findIndex((_,i)=>!taken.includes(i)):idx;
  pet.offerings.push({ kind, x:TOY_SLOTS[roomSlot][0], roomSlot });
  return { ok:true, kind, label:OFF_NAMES[kind] };
}

function itemBox(id, x, y, height, maxWidth, rect = FURNR[id]) {
  const k = Math.min(height / rect[3], maxWidth / rect[2]);
  return { id, x, y, w:rect[2]*k, h:rect[3]*k };
}

function roomLayout(pet) {
  const f = furnishOf(pet);
  const piece = slot => {
    const id = f[slot], it = FURN_ITEMS[id], s = FURN_SLOTS[slot];
    if (!it || it.slot !== slot) return null;
    // 小件适当放大，宽件以墙角和通道为界。各物种保留原比例。
    const height = it.h >= 200 ? it.h : it.h * (it.h < 100 ? 1.44 : 1.22);
    return itemBox(id, s.x, s.y, Math.min(s.maxH, height), s.maxW);
  };
  const toys = [], slots=toyPositions(pet.offerings || []);
  (pet.offerings || []).slice(0, TOY_SLOTS.length).forEach((o, index) => {
    if (!o || !Object.prototype.hasOwnProperty.call(OFFR, o.kind)) return;
    const [x,y] = TOY_SLOTS[slots[index]];
    const t = itemBox(o.kind, x, y, TOY_HEIGHT[o.kind], 81, OFFR[o.kind]);
    t.index = index;
    t.slot = slots[index];
    toys.push(t);
  });
  const decor = pet.decor || [];
  return {
    A:piece('A'), B:piece('B'), toys,
    bowl:itemBox('bowl', 92, 802, 90, 106, BOWLR.full),
    water:itemBox('water', 209, 811, 64, 90),
    tree:decor.includes('decor_tree') ? itemBox('decor_tree',813,596,143,96) : null,
    lamp:decor.includes('decor_lamp') ? itemBox('decor_lamp',803,723,106,70) : null,
  };
}

// 扩大细小玩具的点击范围；两个热区相接时，优先命中真实图案，之后比较中心距离。
function hitRoom(layout, x, y, minimum = 90) {
  let best = null, distance = Infinity;
  function test(entry, mode) {
    if (!entry) return;
    const dx = Math.abs(x-entry.x), dy = Math.abs(y-entry.y+entry.h/2);
    if (dx > Math.max(entry.w+8,minimum)/2 || dy > Math.max(entry.h+8,minimum)/2) return;
    const d = Math.hypot(dx,dy) + (dx>entry.w/2 || dy>entry.h/2 ? 1000 : 0);
    if (d < distance) { best = { mode, entry }; distance = d; }
  }
  test(layout.A,'toFurn'); test(layout.B,'toBed');
  test(layout.bowl,'toBowl'); test(layout.water,'toDrink');
  for (const t of layout.toys) test(t,'toToy');
  return best;
}

function shadow(ctx, item) {
  ctx.fillStyle = 'rgba(100,56,26,0.14)';
  ctx.beginPath();
  ctx.ellipse(item.x,item.y-3,item.w*0.46,Math.min(12,item.w*0.085),0,0,Math.PI*2);
  ctx.fill();
}

function paint(ctx, image, rect, box) {
  ctx.drawImage(image, rect[0],rect[1],rect[2],rect[3], box.x-box.w/2,box.y-box.h,box.w,box.h);
}

function drawWall(ctx, pet, assets) {
  if (wxAdapter.isImageReady(assets.imgPhotoFrame)) {
    const f = PORTRAIT;
    const img = pet.photoPath && wxAdapter.loadImage(pet.photoPath);
    const ready = !!img && wxAdapter.isImageReady(img);
    ctx.save();
    ctx.strokeStyle = '#8d582d'; ctx.lineWidth = 3;
    ctx.beginPath();ctx.moveTo(f.x-58,f.y-f.h+8);ctx.lineTo(f.x,f.y-f.h-27);ctx.lineTo(f.x+58,f.y-f.h+8);ctx.stroke();
    ctx.fillStyle = '#714425';ctx.beginPath();ctx.arc(f.x,f.y-f.h-27,5,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='rgba(86,46,17,.12)';ctx.fillRect(f.x-f.w/2+6,f.y-f.h+7,f.w-2,f.h-1);
    if (ready) {
      const edge = Math.min(img.width,img.height);
      const side = f.h*(FRAME_WIN.fy1-FRAME_WIN.fy0)+2;
      ctx.drawImage(img,(img.width-edge)/2,(img.height-edge)/2,edge,edge,
        f.x-side/2,f.y-f.h/2-side/2,side,side);
    }
    paint(ctx,assets.imgPhotoFrame,ready?FRAMER.ring:FRAMER.paw,f);
    ctx.restore();
  }
  const keeps = (pet.keepsakes || []).filter(k=>Object.prototype.hasOwnProperty.call(KEEPR,k)).slice(0,3);
  if (keeps.length && wxAdapter.isImageReady(assets.imgKeepsakes)) {
    // 祝福信物集中挂在木架上，数量改变时整组自动居中。
    const rail = 642, half = 20 + 32*(keeps.length-1);
    ctx.fillStyle='#916035';ctx.fillRect(rail-half,154,2*half,8);
    ctx.fillStyle='#e5ae64';ctx.fillRect(rail-half,154,2*half,3);
    keeps.forEach((name,i) => {
      const r=KEEPR[name], x=rail+64*(i-(keeps.length-1)/2);
      ctx.fillStyle='#673c25';ctx.beginPath();ctx.arc(x,159,4,0,2*Math.PI);ctx.fill();
      paint(ctx,assets.imgKeepsakes,r,itemBox(name,x,251,94,58,r));
    });
  }
}

function drawRoomProps(ctx, pet, now, assets, soul) {
  if (wxAdapter.isImageReady(assets.imgRoom)) ctx.drawImage(assets.imgRoom,0,0,ROOM_W,ROOM_H);
  else { ctx.fillStyle='#f7e8c3';ctx.fillRect(0,0,ROOM_W,ROOM_H); }
  drawWall(ctx,pet,assets);
  const plan=roomLayout(pet);
  const furnitureReady=wxAdapter.isImageReady(assets.imgFurn);
  if (furnitureReady) {
    for (const it of [plan.tree,plan.A,plan.B,plan.lamp]) {
      if (!it) continue;
      if (it===plan.lamp) {
        const glow=ctx.createRadialGradient(it.x,it.y-65,0,it.x,it.y-65,92);
        glow.addColorStop(0,'rgba(255,247,169,0.55)');glow.addColorStop(1,'rgba(255,233,112,0)');
        ctx.fillStyle=glow;ctx.fillRect(it.x-92,it.y-157,184,184);
      }
      shadow(ctx,it);
      paint(ctx,assets.imgFurn,FURNR[it.id],it);
    }
  }
  if (wxAdapter.isImageReady(assets.imgBowl)) {
    shadow(ctx,plan.bowl);
    paint(ctx,assets.imgBowl,pet.bowl>0?BOWLR.full:BOWLR.empty,plan.bowl);
  }
  if (furnitureReady) {
    shadow(ctx,plan.water);
    paint(ctx,assets.imgFurn,FURNR.water,plan.water);
  }
  if (wxAdapter.isImageReady(assets.imgOfferings)) {
    for (const t of plan.toys) {
      shadow(ctx,t);
      if (!soul || soul.mode!=='toy' || t.index!==soul.toyIndex)
        paint(ctx,assets.imgOfferings,OFFR[t.id],t);
    }
  }
  return plan;
}

// 宠物从后面接近地面物件时，遮住脚边而非脸部。其他区域无需重绘。
function drawNearProps(ctx, pet, soul, now, assets, plan) {
  const near = it => soul.y < it.y && soul.y > it.y-it.h-12 && Math.abs(soul.x-it.x) < it.w/2+116;
  function bowlFront(item, image, rect, drinking) {
    if (!near(item) || !wxAdapter.isImageReady(image)) return;
    // 下巴伸进碗口时只盖住碗沿以下的部分，避免整个食盆挡住脸。
    if (drinking) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(item.x-item.w/2,item.y-item.h*.47,item.w,item.h*.47);
      ctx.clip();
      paint(ctx,image,rect,item);
      ctx.restore();
    } else paint(ctx,image,rect,item);
  }
  bowlFront(plan.bowl,assets.imgBowl,pet.bowl>0?BOWLR.full:BOWLR.empty,soul.mode==='eat');
  bowlFront(plan.water,assets.imgFurn,FURNR.water,soul.mode==='drink');
  if (wxAdapter.isImageReady(assets.imgOfferings)) for (const t of plan.toys) {
    const playing=soul.mode==='toy' && t.index===soul.toyIndex;
    if (playing) {
      // 与宠物前爪同拍。动幅限制在单个槽位内，结束后归回原位。
      const elapsed=2400-Math.max(0,soul.until-now);
      const pulse=Math.sin(Math.PI*elapsed/2400);
      const wave=Math.sin(elapsed/125)*pulse;
      const lift=Math.abs(wave);
      ctx.save();
      ctx.translate(t.x,t.y-t.h/2);
      if (t.id==='yarn') { ctx.translate(13*wave,-8*lift);ctx.rotate(.58*wave); }
      if (t.id==='mouse') { ctx.translate(15*wave,-4*lift);ctx.rotate(.1*wave); }
      if (t.id==='bell') { ctx.translate(0,-13*lift);ctx.rotate(.44*wave); }
      if (t.id==='basket') { ctx.translate(0,-6*lift);ctx.rotate(.14*wave); }
      ctx.translate(-t.x,-t.y+t.h/2);
      paint(ctx,assets.imgOfferings,OFFR[t.id],t);
      ctx.restore();
    } else if (near(t)) paint(ctx,assets.imgOfferings,OFFR[t.id],t);
  }
}

module.exports = {
  ROOM_W, ROOM_H, FURN_SLOTS, FURN_ITEMS, OFF_NAMES,
  furnishOf, syncSpeciesFurnish, cycleFurnishStyle, addFloorToy,
  roomLayout, hitRoom, drawRoomProps, drawNearProps,
  FURN_KITS, FURN_ALTS, FURNR, OFFR, KEEPR, TOY_SLOTS, toyPositions, moveToy,
};
