/**
 * 宠物小屋精绘渲染器 + 室内自主 AI 状态机（支持 149 套花色分包图集 + 6 种纸娃娃配饰 + 吃喝睡玩交互）
 */

const wxAdapter = require('./wx-adapter');
const { COATPACKS, OUTR, OUTFIT_ANCH, DEFAULT_COAT } = require('./coats');
const { ROOM_W, ROOM_H, FURN_SLOTS, furnishOf } = require('./furniture');

const CATR = {
  stand: [0, 0, 86, 96, 90], walk1: [86, 0, 105, 96, 90], walk2: [191, 0, 104, 96, 90],
  standUp: [295, 0, 84, 96, 90], lie: [379, 0, 137, 96, 90], eat: [516, 0, 151, 96, 90], sit: [667, 0, 94, 96, 90],
};

const DOGR = {
  stand: [0, 0, 80, 96, 90], walk1: [80, 0, 86, 96, 90], walk2: [166, 0, 86, 96, 90],
  standUp: [252, 0, 80, 96, 90], lie: [332, 0, 124, 96, 90], eat: [456, 0, 129, 96, 90], sit: [585, 0, 100, 96, 90],
};

const BIRDR = {
  side0: [0, 0, 70, 80, 74], hop: [70, 0, 72, 80, 74], peck: [142, 0, 74, 80, 74],
  front: [216, 0, 66, 80, 74], puff: [282, 0, 100, 80, 74], sit: [382, 0, 85, 80, 74],
};

function createRoomSoul() {
  return {
    x: 440,
    y: ROOM_H - 68,
    tx: 440,
    dir: 1,
    mode: 'idle', // idle | walk | toBowl | eat | toDrink | drink | toBed | sleep | toFurn | play
    until: Date.now() + 1800,
  };
}

function stepRoomSoul(soul, pet, dt, now) {
  const speed = (pet.species === 'bird') ? ((now % 460) < 210 ? 150 : 0) : 92;

  const moveToward = (targetX, arriveMode, durMs) => {
    const dx = targetX - soul.x;
    soul.dir = dx >= 0 ? 1 : -1;
    if (Math.abs(dx) < 8) {
      soul.x = targetX;
      soul.mode = arriveMode;
      soul.until = now + durMs;
      return true;
    }
    soul.x += soul.dir * Math.min(Math.abs(dx), speed * dt);
    return false;
  };

  if (soul.mode === 'toBowl') {
    if (moveToward(394, 'eat', 2400)) {
      if (pet.bowl > 0) pet.bowl = Math.max(0, pet.bowl - 1);
    }
    return;
  }
  if (soul.mode === 'toDrink') {
    moveToward(478, 'drink', 2000);
    return;
  }
  if (soul.mode === 'toBed') {
    moveToward(FURN_SLOTS.B.x - 10, 'sleep', 3800);
    return;
  }
  if (soul.mode === 'toFurn') {
    moveToward(FURN_SLOTS.A.x + 16, 'play', 2800);
    return;
  }
  if (soul.mode === 'walk') {
    moveToward(soul.tx, 'idle', 1600 + Math.random() * 1400);
    return;
  }

  // 停留状态到期后自动挑选下一个室内活动
  if (now >= soul.until) {
    const roll = Math.random();
    const f = furnishOf(pet);
    if (pet.bowl > 0 && roll < 0.28) {
      soul.mode = 'toBowl';
    } else if (roll < 0.44) {
      soul.mode = 'toDrink';
    } else if (f.B && f.B !== 'none' && roll < 0.62) {
      soul.mode = 'toBed';
    } else if (f.A && f.A !== 'none' && roll < 0.78) {
      soul.mode = 'toFurn';
    } else if (Array.isArray(pet.offerings) && pet.offerings.length && roll < 0.9) {
      const toy = pet.offerings[Math.floor(Math.random() * pet.offerings.length)];
      soul.tx = Math.max(220, Math.min(720, toy.x));
      soul.mode = 'walk';
    } else {
      soul.tx = 250 + Math.random() * 440;
      soul.mode = 'walk';
    }
  }
}

function drawOutfit(ctx, pet, table, group, imgOutfit, only) {
  if (!pet.outfit || !table || !wxAdapter.isImageReady(imgOutfit)) return;
  const T = table[group] || table.side;
  if (!T) return;
  const o = pet.outfit;

  const drawOne = (key, a) => {
    const r = OUTR[key];
    if (!r) return;
    ctx.save();
    ctx.translate(a[0], a[1]);
    if (a[3]) ctx.rotate(a[3]);
    const h = r[3] * (a[2] / r[2]);
    const dy = key === 'star' ? h * 0.16 : 0;
    ctx.drawImage(imgOutfit, r[0], r[1], r[2], r[3], -a[2] / 2, -h / 2 + dy, a[2], h);
    ctx.restore();
  };

  const drawKey = (key) => {
    if (only && only.indexOf(key) < 0) return;
    const a = T[key];
    if (!a) return;
    if (Array.isArray(a[0])) {
      for (const one of a) drawOne(key, one);
    } else {
      drawOne(key, a);
    }
  };

  if (o.indexOf('袜') >= 0) drawKey('socks');
  if (o.indexOf('项圈') >= 0 || o.indexOf('毛衣') >= 0) drawKey('collar');
  if (o.indexOf('围巾') >= 0) drawKey('scarf');
  if (o.indexOf('蝴蝶结') >= 0) drawKey('bow');
  if (o.indexOf('帽') >= 0) drawKey('hat');
  if (o.indexOf('星星') >= 0) drawKey('star');
}

function drawHousePetInRoom(ctx, pet, soul, now, assets) {
  const species = pet.species || 'cat';
  const isBird = species === 'bird';
  const m = soul.mode;
  let pose = isBird ? 'front' : 'stand';
  if (m === 'sleep') pose = isBird ? 'puff' : 'lie';
  else if (m === 'eat' || m === 'drink') pose = isBird ? 'peck' : 'eat';
  else if (m === 'walk' || m.indexOf('to') === 0) {
    pose = isBird ? ((now % 460) < 210 ? 'hop' : 'side0') : ['stand', 'walk1', 'stand', 'walk2'][Math.floor(now / 170) % 4];
  } else if (Math.floor(now / 4200) % 2 === 1) {
    pose = isBird ? 'sit' : 'standUp';
  }

  const coatKey = (pet.coat && COATPACKS[pet.coat]) ? pet.coat : (DEFAULT_COAT[species] || 'cat-short-tabby');
  const packRects = COATPACKS[coatKey];
  const rCoat = packRects && (packRects[pose] || packRects.stand || packRects.front || Object.values(packRects)[0]);
  const coatImg = wxAdapter.subpackageState.coats
    ? wxAdapter.loadImage(`assets/v65/coats/${coatKey}.webp`)
    : null;

  ctx.save();
  ctx.translate(soul.x, soul.y + (m === 'sleep' ? 8 : 0));
  if (soul.dir < 0 && (!isBird || pose === 'side0' || pose === 'hop' || pose === 'peck')) {
    ctx.scale(-1, 1);
  }
  if (m === 'eat' || m === 'drink') {
    ctx.translate(0, Math.sin(now / 220) > 0 ? 3 : 0);
  }
  if (isBird && pose === 'hop') {
    const ph = now % 460;
    if (ph < 210) ctx.translate(0, -Math.sin((ph / 210) * Math.PI) * 11);
  }

  // 地板柔和阴影
  ctx.fillStyle = 'rgba(80, 62, 34, 0.16)';
  ctx.beginPath();
  ctx.ellipse(0, 2, 36, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  const wornCatSocks = species === 'cat' && !pet.coat && pet.outfit && pet.outfit.indexOf('袜') >= 0 && wxAdapter.isImageReady(assets.imgCatOutfit);

  if (!wornCatSocks && coatImg && wxAdapter.isImageReady(coatImg) && rCoat) {
    const K = isBird ? 96 / 80 : 120 / 96;
    ctx.drawImage(coatImg, rCoat[0], rCoat[1], rCoat[2], rCoat[3], (-rCoat[2] * K) / 2, -rCoat[4] * K, rCoat[2] * K, rCoat[3] * K);
  } else if (wornCatSocks && CATR[pose]) {
    const r = CATR[pose];
    const K = 120 / 96;
    ctx.drawImage(assets.imgCatOutfit, r[0], r[1], r[2], r[3], (-r[2] * K) / 2, -r[4] * K, r[2] * K, r[3] * K);
  } else {
    const spImg = species === 'dog' ? assets.imgDog : species === 'bird' ? assets.imgBird : species === 'cat' ? assets.imgCat : assets.imgLegacy;
    const rectMap = species === 'dog' ? DOGR : species === 'bird' ? BIRDR : species === 'cat' ? CATR : null;
    if (wxAdapter.isImageReady(spImg)) {
      if (rectMap) {
        const r = rectMap[pose] || rectMap.stand || rectMap.front;
        const K = isBird ? 96 / 80 : 120 / 96;
        ctx.drawImage(spImg, r[0], r[1], r[2], r[3], (-r[2] * K) / 2, -r[4] * K, r[2] * K, r[3] * K);
      } else {
        ctx.drawImage(spImg, 0, 0, 32, 32, -48, -96, 96, 96);
      }
    }
  }

  const anchTable = (species === 'cat' || species === 'dog')
    ? OUTFIT_ANCH.quad
    : (species === 'bird' ? OUTFIT_ANCH.bird : (OUTFIT_ANCH[species] || OUTFIT_ANCH.newp));
  const anchGroup = isBird
    ? (pose === 'puff' ? 'puff' : pose === 'front' ? 'front' : 'side')
    : (pose === 'lie' ? 'lie' : pose === 'eat' ? 'eat' : pose === 'standUp' ? 'standUp' : 'side');
  drawOutfit(ctx, pet, anchTable, anchGroup, assets.imgOutfit, wornCatSocks ? ['collar', 'scarf', 'bow', 'hat', 'star'] : null);

  ctx.restore();
}

module.exports = {
  createRoomSoul,
  stepRoomSoul,
  drawHousePetInRoom,
};
