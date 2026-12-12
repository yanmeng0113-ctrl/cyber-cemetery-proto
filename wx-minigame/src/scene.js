/**
 * 《星星小园》微信小游戏核心场景渲染与纯 Canvas UI（零 DOM 依赖）
 * 支持：封面与角色选择、春樱园全景漫步、50 纪念石位、登记自家宝贝、点亮星灯、献花、
 * 进屋探望、照片相框、149 套花色与 6 种配饰换装、心愿小屋、全园缩略图、存档导出与安全导入。
 */

const wxAdapter = require('./wx-adapter');
const icons = require('./icons');
const {
  COAT_LABEL,
  OUTFIT_LIST,
  SPECIES_LIST,
  DEFAULT_COAT,
  getSpeciesCoats,
} = require('./coats');
const { drawHousePetInRoom, createRoomSoul, stepRoomSoul } = require('./pet-renderer');
const {
  ROOM_W,
  ROOM_H,
  FURN_SLOTS,
  furnishOf,
  syncSpeciesFurnish,
  cycleFurnishStyle,
  addFloorToy,
  drawRoomProps,
} = require('./furniture');
const {
  performDailyCheckin,
  createParkEcosystem,
} = require('./park-world');
const {
  createFxManager,
  createCeremony,
  stepCeremony,
  drawCeremonyOverlay,
} = require('./effects');
const { checkMilestones } = require('./milestones');
const {
  WORLD,
  WISH_HOUSE,
  PLOTS,
  todayStr,
  mkPet,
  plotOf,
  grantCredit,
  onWishHouse,
  isMine,
  myHomePet,
  parseSave,
  saveSignature,
  describeSave,
} = require('./state');
const { clamp, buildPath } = require('./pathfinding');

const PLAYR = {
  down_0: [0, 0, 45, 64, 58], down_1: [45, 0, 44, 64, 58], down_2: [89, 0, 45, 64, 58], down_3: [134, 0, 45, 64, 58],
  left_0: [179, 0, 40, 64, 58], left_1: [219, 0, 40, 64, 58], left_2: [259, 0, 40, 64, 58], left_3: [299, 0, 40, 64, 58],
  right_0: [339, 0, 40, 64, 58], right_1: [379, 0, 40, 64, 58], right_2: [419, 0, 40, 64, 58], right_3: [459, 0, 40, 64, 58],
  up_0: [499, 0, 41, 64, 58], up_1: [540, 0, 41, 64, 58], up_2: [581, 0, 41, 64, 58], up_3: [622, 0, 41, 64, 58],
};

const PROPR = {
  stone: [0, 0, 119, 104, 89],
  house: [119, 0, 123, 99, 84],
};

const FLAMER = {
  flameL: [0, 0, 40, 64],
  flameR: [40, 0, 40, 64],
};

const AVATAR_LABELS = [
  { key: 'a1', label: '青围裙' },
  { key: 'a2', label: '蓝围裙' },
  { key: 'a3', label: '粉围裙' },
  { key: 'a4', label: '紫围裙' },
];

function drawRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function applyImportedState(target, imported) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, imported);
}

function shortName(name, limit) {
  const chars = Array.from(name);
  if (chars.length <= limit) return name;
  const tail = limit > 3 ? 2 : 1;
  return chars.slice(0, limit - tail - 1).join('') + '…' + chars.slice(-tail).join('');
}

function createGameScene(canvas, state, audio) {
  const ctx = canvas.getContext('2d');
  const vp = wxAdapter.getViewport();
  canvas.width = Math.round(vp.width * vp.dpr);
  canvas.height = Math.round(vp.height * vp.dpr);

  const view = { w: vp.width, h: vp.height, dpr: vp.dpr, safeTop: vp.safeTop, safeBottom: vp.safeBottom };
  const ZOOM = clamp(view.w / 860, 0.44, 0.92);

  // 场景模式：title | park | house | wishHouse | map
  let mode = state.avatarChosen ? 'park' : 'title';
  let activePet = null;
  let selectedPlot = null;
  let selectedPet = null;
  let saveModalOpen = false;
  let importing = false;
  let coatModalOpen = false;
  let coatSpeciesTab = 'cat';
  let coatPage = 0;
  let regModalOpen = false;
  let regForm = { name: '', species: 'cat', birthday: '', line: '永远记得你的样子。', prereg: false, plot: null };
  let wishSelectedPetId = null;
  let ceremony = null;
  let pendingPickup = null;
  let pendingBlob = null;
  let roomSoul = createRoomSoul();
  let roomViewport = { x: 0, y: 0, w: 390, h: 221 };
  let buttons = [];

  const ecosystem = createParkEcosystem(state);
  const fx = createFxManager();

  const player = {
    x: 3050,
    y: 1990,
    speed: 340,
    face: 'down',
    moving: false,
    destQ: [],
  };

  function resetPlayerToHome() {
    const home = myHomePet(state);
    if (home) {
      player.x = home.x;
      player.y = home.y + 56;
    } else {
      player.x = 3050;
      player.y = 1990;
    }
    player.destQ = [];
    player.moving = false;
  }
  resetPlayerToHome();

  // 主包资源
  const imgCover = wxAdapter.loadImage('assets/v65/cover.webp');
  const imgPark = wxAdapter.loadImage('assets/v65/park.webp');
  const imgRoom = wxAdapter.loadImage('assets/v65/room.webp');
  const imgStoneHouse = wxAdapter.loadImage('assets/v65/stone-and-house.webp');
  const imgStoneTiers = wxAdapter.loadImage('assets/v65/stone-tiers.webp');
  const imgCandle = wxAdapter.loadImage('assets/v65/candle.webp');
  const imgPickups = wxAdapter.loadImage('assets/v65/pickups.webp');
  const imgBlob = wxAdapter.loadImage('assets/v65/park-spirit.webp');
  const imgCat = wxAdapter.loadImage('assets/v65/pets/cat.webp');
  const imgDog = wxAdapter.loadImage('assets/v65/pets/dog.webp');
  const imgBird = wxAdapter.loadImage('assets/v65/pets/bird.webp');
  const imgLegacy = wxAdapter.loadImage('assets/v65/pets/legacy.webp');
  const imgCatOutfit = wxAdapter.loadImage('assets/v65/pets/cat-outfit.webp');
  const imgOutfit = wxAdapter.loadImage('assets/v65/outfits.webp');
  const imgPhotoFrame = wxAdapter.loadImage('assets/v65/photo-frame.webp');
  const imgBowl = wxAdapter.loadImage('assets/v65/bowl.webp');
  const imgOfferings = wxAdapter.loadImage('assets/v65/offerings.webp');
  const imgKeepsakes = wxAdapter.loadImage('assets/v65/keepsakes.webp');

  const houseAssets = {
    imgRoom,
    imgCat,
    imgDog,
    imgBird,
    imgLegacy,
    imgCatOutfit,
    imgOutfit,
    imgPhotoFrame,
    imgBowl,
    imgOfferings,
    imgKeepsakes,
    imgFurn: null,
  };

  const avatarImgs = {
    a1: wxAdapter.loadImage('assets/v65/avatars/a1.webp'),
    a2: wxAdapter.loadImage('assets/v65/avatars/a2.webp'),
    a3: wxAdapter.loadImage('assets/v65/avatars/a3.webp'),
    a4: wxAdapter.loadImage('assets/v65/avatars/a4.webp'),
  };

  // 分包资源
  let imgWishExt = null;
  let imgWishRoom = null;
  function refreshExtraImages() {
    if (!wxAdapter.subpackageState.extras) return;
    imgWishExt = wxAdapter.loadImage('assets/v65/shrine-exterior.webp');
    imgWishRoom = wxAdapter.loadImage('assets/v65/shrine-room.webp');
    houseAssets.imgFurn = wxAdapter.loadImage('assets/v65/furniture.webp');
    if (!state.muted && mode !== 'title') audio.startBgm();
  }

  function persist(candidate = state) {
    const notices = checkMilestones(candidate);
    if (!wxAdapter.writeSave(candidate)) {
      wxAdapter.showToast(candidate === state ? '未能保存，进度仅在本次有效，请先导出' : '未能保存，登记未更改，请重试');
      return false;
    }
    if (candidate !== state) applyImportedState(state, candidate);
    if (notices.length) wxAdapter.showToast(notices[0]);
    return true;
  }

  function onShow() {
    if (!state.avatarChosen || importing) return;
    const ck = performDailyCheckin(state);
    if (ck && persist()) wxAdapter.showToast(`签到第 ${ck.total} 天 · ${ck.tierName}纪念石`);
  }

  function vw() { return view.w / ZOOM; }
  function vh() { return view.h / ZOOM; }

  function camera() {
    const focusX = (ceremony && !ceremony.done) ? ceremony.x : player.x;
    const focusY = (ceremony && !ceremony.done) ? ceremony.y : player.y;
    return {
      x: clamp(focusX - vw() / 2, 0, Math.max(0, WORLD.w - vw())),
      y: clamp(focusY - vh() / 2, 0, Math.max(0, WORLD.h - vh())),
    };
  }

  function addButton(x, y, w, h, label, onClick, opts = {}) {
    buttons.push({ x, y, w, h, onClick });
    ctx.save();
    drawRoundRect(ctx, x, y, w, h, opts.radius || 12);
    ctx.fillStyle = opts.bg || 'rgba(255, 250, 238, 0.94)';
    ctx.fill();
    ctx.lineWidth = opts.borderWidth || 1.5;
    ctx.strokeStyle = opts.border || '#c9be9e';
    ctx.stroke();
    if (typeof opts.drawIcon === 'function') {
      opts.drawIcon(ctx, x + w / 2, y + h / 2, opts.iconSize || 11, opts.color || '#3d4c34');
    } else if (label) {
      ctx.fillStyle = opts.color || '#3d4c34';
      ctx.font = `${opts.weight || '600'} ${opts.fontSize || 13}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
    }
    ctx.restore();
  }

  async function handleImportFromClipboard() {
    if (importing || !saveModalOpen) return;
    importing = true;
    try {
      const raw = await wxAdapter.readClipboard();
      let imported;
      try {
        imported = parseSave(raw);
      } catch (_) {
        wxAdapter.showToast('剪贴板里不是有效的园子存档');
        return;
      }

      if (saveSignature(imported) === saveSignature(state)) {
        wxAdapter.showToast('剪贴板和当前存档一样，无需导入');
        return;
      }

      const summary = shortName(describeSave(imported), 60);
      const ok = await wxAdapter.showConfirm(
        '确认替换当前存档？',
        `导入将覆盖当前进度。微信导出的照片路径仅在原机有效，请保留原档和照片。\n即将导入：${summary}`
      );
      if (!ok) return;

      checkMilestones(imported);
      const error = wxAdapter.commitImportedSave(imported, state);
      if (error) {
        wxAdapter.showToast(error);
        return;
      }

      pendingPickup = null;
      pendingBlob = null;
      wishSelectedPetId = null;
      buttons = [];
      applyImportedState(state, imported);
      selectedPet = myHomePet(state);
      selectedPlot = null;
      activePet = null;
      saveModalOpen = false;
      resetPlayerToHome();
      audio.setMuted(!!state.muted);
      mode = state.avatarChosen ? 'park' : 'title';
      wxAdapter.showToast('进度已成功恢复，请核对照片并保留原档');
    } catch (_) {
      wxAdapter.showToast('导入失败，请检查剪贴板和本地空间');
    } finally {
      importing = false;
    }
  }

  function update(dt) {
    const now = Date.now();
    if (mode === 'house') {
      const pet = activePet || state.pets[0];
      if (pet) {
        stepRoomSoul(roomSoul, pet, dt, now);
        fx.syncSleep(roomSoul.mode === 'sleep', roomSoul.x + 12, roomSoul.y - 78);
      }
      fx.step('house', dt);
      return;
    }
    if (mode !== 'park' || saveModalOpen || regModalOpen) return;

    fx.step('park', dt);
    if (ceremony && !ceremony.done) {
      stepCeremony(ceremony, dt);
      return;
    }

    ecosystem.update(dt, player);

    if (player.destQ.length > 0) {
      const target = player.destQ[0];
      const dx = target.x - player.x;
      const dy = target.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 8) {
        player.x = target.x;
        player.y = target.y;
        player.destQ.shift();
        if (player.destQ.length === 0) player.moving = false;
      } else {
        const step = Math.min(dist, player.speed * dt);
        player.x += (dx / dist) * step;
        player.y += (dy / dist) * step;
        player.moving = true;
        if (Math.abs(dx) > Math.abs(dy)) {
          player.face = dx > 0 ? 'right' : 'left';
        } else {
          player.face = dy > 0 ? 'down' : 'up';
        }
      }
    } else {
      player.moving = false;
    }

    // 抵近自动拾取捡拾物或驱散小团子
    if (pendingPickup && Math.hypot(player.x - pendingPickup.x, player.y - pendingPickup.y) < 62) {
      const res = ecosystem.tryCollectAt(player, pendingPickup);
      pendingPickup = null;
      if (res && res.capped) {
        wxAdapter.showToast('今天捡满 10 件啦，留些给园友吧');
      } else if (res && res.collected) {
        fx.spawn('collectBurst', player.x, player.y, 1.1, 'park');
        if (!persist()) return;
        wxAdapter.showToast(`捡到了 ${res.label}（心意 +1）`);
      }
    }
    if (pendingBlob) {
      if (pendingBlob.state !== 'drift') {
        pendingBlob = null;
      } else if (Math.hypot(player.x - pendingBlob.x, player.y - pendingBlob.y) < 82) {
        const bx = pendingBlob.x;
        const by = pendingBlob.y;
        const res = ecosystem.disperseBlob(pendingBlob);
        pendingBlob = null;
        if (res && res.dispersed) {
          fx.spawn('collectBurst', bx, by, 1.3, 'park');
          if (!persist()) return;
          wxAdapter.showToast('轻轻赶走了小团子，掉下一件礼物');
        }
      }
    }
  }

  function drawTitle() {
    ctx.fillStyle = '#f5eedc';
    ctx.fillRect(0, 0, view.w, view.h);

    if (wxAdapter.isImageReady(imgCover)) {
      const scale = Math.max(view.w / imgCover.width, (view.h * 0.52) / imgCover.height);
      const dw = imgCover.width * scale;
      const dh = imgCover.height * scale;
      ctx.drawImage(imgCover, (view.w - dw) / 2, 0, dw, dh);
    }

    const cardY = Math.max(view.safeTop + 180, view.h * 0.44);
    drawRoundRect(ctx, 20, cardY, view.w - 40, view.h - cardY - view.safeBottom - 24, 20);
    ctx.fillStyle = 'rgba(255, 251, 241, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#dfd5b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#364a2e';
    ctx.font = '700 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('星星小园', view.w / 2, cardY + 42);

    ctx.fillStyle = '#6c7761';
    ctx.font = '400 13px sans-serif';
    ctx.fillText('给思念的小动物留一座温暖花园', view.w / 2, cardY + 68);

    ctx.fillStyle = '#536249';
    ctx.font = '600 13px sans-serif';
    ctx.fillText('选择你的入园形象', view.w / 2, cardY + 104);

    const colW = (view.w - 84) / 4;
    AVATAR_LABELS.forEach((item, idx) => {
      const bx = 32 + idx * (colW + 6);
      const by = cardY + 120;
      const bh = 88;
      const selected = state.avatar === item.key;
      addButton(bx, by, colW, bh, '', () => {
        state.avatar = item.key;
        persist();
      }, {
        bg: selected ? '#eef6e5' : '#fbf7ec',
        border: selected ? '#6f9c54' : '#ddd5be',
        borderWidth: selected ? 2.5 : 1.2,
      });

      const aImg = avatarImgs[item.key];
      if (wxAdapter.isImageReady(aImg)) {
        const r = PLAYR.down_0;
        const dh = 46;
        const dw = (r[2] * dh) / r[3];
        ctx.drawImage(aImg, r[0], r[1], r[2], r[3], bx + (colW - dw) / 2, by + 10, dw, dh);
      }
      ctx.fillStyle = selected ? '#3f692b' : '#5e6855';
      ctx.font = '600 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(item.label, bx + colW / 2, by + 72);
    });

    addButton(40, cardY + 232, view.w - 80, 48, '进入星星小园', () => {
      state.avatarChosen = true;
      const ck = performDailyCheckin(state);
      mode = 'park';
      audio.startBgm();
      if (!persist()) return;
      wxAdapter.showToast(ck ? `签到第 ${ck.total} 天 · ${ck.tierName}纪念石` : '欢迎来到星星小园');
    }, {
      bg: '#6f9c54',
      border: '#5b8543',
      color: '#ffffff',
      fontSize: 16,
      radius: 24,
    });
  }

  function drawPark(now) {
    const cam = camera();
    ctx.fillStyle = '#a9c687';
    ctx.fillRect(0, 0, view.w, view.h);

    ctx.save();
    ctx.scale(ZOOM, ZOOM);
    ctx.translate(-cam.x, -cam.y);

    if (wxAdapter.isImageReady(imgPark)) {
      ctx.drawImage(imgPark, 0, 0, WORLD.w, WORLD.h);
    }

    const occ = new Map();
    for (const p of state.pets) {
      if (p.status !== 'memorial') continue;
      const pl = plotOf(p);
      if (pl) occ.set(pl.no, p);
    }

    const drawList = [];
    for (const pl of PLOTS) {
      if (!occ.has(pl.no)) drawList.push({ y: pl.y, pl });
    }
    for (const pet of state.pets) {
      if (pet.status === 'memorial') drawList.push({ y: pet.y, pet });
    }
    drawList.sort((a, b) => a.y - b.y);

    for (const item of drawList) {
      if (item.pl) {
        const pl = item.pl;
        if (wxAdapter.isImageReady(imgStoneHouse)) {
          const r = PROPR.stone;
          const K = 100 / r[3];
          const w = r[2] * K;
          const h = r[3] * K;
          ctx.save();
          ctx.globalAlpha = selectedPlot === pl ? 0.95 : 0.48;
          ctx.drawImage(imgStoneHouse, r[0], r[1], r[2], r[3], pl.x - w / 2, pl.y + 16 - r[4] * K, w, h);
          ctx.restore();
        }
        if (selectedPlot === pl) {
          ctx.beginPath();
          ctx.ellipse(pl.x, pl.y + 15, 46, 11, 0, 0, Math.PI * 2);
          ctx.strokeStyle = '#ffe391';
          ctx.lineWidth = 4;
          ctx.stroke();
        }
      } else if (item.pet) {
        const pet = item.pet;
        const tier = (pet.stoneTier | 0);
        const useTier = tier > 0 && wxAdapter.isImageReady(imgStoneTiers);
        if (useTier || wxAdapter.isImageReady(imgStoneHouse)) {
          const r = useTier ? [tier * 119, 0, 119, 104, 89] : PROPR.stone;
          const img = useTier ? imgStoneTiers : imgStoneHouse;
          const K = 118 / r[3];
          const w = r[2] * K;
          const h = r[3] * K;
          ctx.drawImage(img, r[0], r[1], r[2], r[3], pet.x - w / 2, pet.y + 16 - r[4] * K, w, h);
        }
        if (selectedPet === pet || Math.hypot(player.x - pet.x, player.y - pet.y) < 150) {
          ctx.strokeStyle = 'rgba(255, 214, 120, 0.88)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(pet.x, pet.y + 15, 44, 11, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        const lampCount = Math.min(5, (pet.counts && pet.counts.starLamp) || 0);
        if (lampCount > 0 && wxAdapter.isImageReady(imgCandle)) {
          for (let i = 0; i < lampCount; i++) {
            const cx = pet.x + (i - (lampCount - 1) / 2) * 18;
            const cy = pet.y + 20;
            const fr = FLAMER[(Math.floor(now / 340) + i) % 2 === 0 ? 'flameL' : 'flameR'];
            const dh = 26;
            const dw = (fr[2] * dh) / fr[3];
            ctx.drawImage(imgCandle, fr[0], fr[1], fr[2], fr[3], cx - dw / 2, cy - dh, dw, dh);
          }
        }
      }
    }

    ecosystem.drawWorldEntities(ctx, now, imgPickups, imgBlob);

    if (wxAdapter.isImageReady(imgWishExt)) {
      const w = 390;
      const h = (imgWishExt.height / imgWishExt.width) * w;
      ctx.drawImage(imgWishExt, WISH_HOUSE.x - w / 2, WISH_HOUSE.y - h + 30, w, h);
    } else {
      ctx.fillStyle = '#e7d7b3';
      ctx.fillRect(WISH_HOUSE.x - 120, WISH_HOUSE.y - 180, 240, 180);
    }

    ctx.fillStyle = 'rgba(60, 50, 20, 0.22)';
    ctx.beginPath();
    ctx.ellipse(player.x, player.y + 17, 15, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    const avKey = `${player.face}_${player.moving ? [0, 1, 0, 3][Math.floor(now / 140) % 4] : 0}`;
    const avImg = avatarImgs[state.avatar] || avatarImgs.a1;
    if (wxAdapter.isImageReady(avImg) && PLAYR[avKey]) {
      const r = PLAYR[avKey];
      const dh = 84;
      const dw = (r[2] * dh) / r[3];
      ctx.drawImage(avImg, r[0], r[1], r[2], r[3], player.x - dw / 2, player.y + 16 - (r[4] * dh) / r[3], dw, dh);
    }

    ctx.restore();

    // 粒子特效层（随园区视野缩放）
    ctx.save();
    ctx.scale(ZOOM, ZOOM);
    fx.draw(ctx, 'park', cam.x, cam.y);
    ctx.restore();

    if (ceremony && !ceremony.done) {
      drawCeremonyOverlay(ctx, ceremony, cam, ZOOM, view);
      return;
    }

    ctx.textAlign = 'center';
    ctx.font = '700 14px sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText('彩 虹 桥', (2880 - cam.x) * ZOOM, (WORLD.riverY + WORLD.riverH + 38 - cam.y) * ZOOM);
    ctx.fillText('心 愿 小 屋', (WISH_HOUSE.x - cam.x) * ZOOM, (WISH_HOUSE.y + 32 - cam.y) * ZOOM);

    for (const pet of state.pets) {
      if (pet.status !== 'memorial') continue;
      const sx = (pet.x - cam.x) * ZOOM;
      const sy = (pet.y - cam.y) * ZOOM;
      if (sx < -60 || sy < -60 || sx > view.w + 60 || sy > view.h + 60) continue;
      const lx = clamp(sx, 42, view.w - 42);
      ctx.font = '600 12px sans-serif';
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 3;
      ctx.strokeText(pet.name, lx, sy + 32);
      ctx.fillStyle = '#3c5231';
      ctx.fillText(pet.name, lx, sy + 32);
      if (isMine(state, pet)) {
        ctx.font = '600 11px sans-serif';
        ctx.strokeText('♥ 自家', lx, sy - 58);
        ctx.fillStyle = '#d6544e';
        ctx.fillText('♥ 自家', lx, sy - 58);
      }
    }

    // 顶部单排极简图标 HUD（避开右上角微信胶囊按钮，一排整齐排列）
    const topY = view.safeTop + 6;
    const pillH = 34;
    const badgeW = 62;
    addButton(12, topY, badgeW, pillH, '', () => {
      wxAdapter.showToast(`今日心意 ${state.creditToday}/36`);
    }, { radius: 17, bg: 'rgba(255, 250, 238, 0.9)' });
    icons.drawHeart(ctx, 29, topY + pillH / 2, 7.5, '#d95b55', true);
    ctx.fillStyle = '#3d4c34';
    ctx.font = '700 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(state.playerTotal), 42, topY + pillH / 2 + 0.5);

    const iconSize = 34;
    const gap = 8;
    let bx = 12 + badgeW + 10;

    addButton(bx, topY, iconSize, iconSize, '', () => {
      mode = 'map';
    }, {
      radius: 17,
      bg: 'rgba(255, 250, 238, 0.9)',
      drawIcon: (c, cx, cy, s, col) => icons.drawMapIcon(c, cx, cy, s, col),
    });
    bx += iconSize + gap;

    addButton(bx, topY, iconSize, iconSize, '', () => {
      const myPet = myHomePet(state);
      if (!myPet) {
        wxAdapter.showToast('点击空纪念石即可登记自家宝贝');
        return;
      }
      selectedPet = myPet;
      selectedPlot = null;
      player.destQ = buildPath(player.x, player.y, myPet.x, myPet.y + 56);
    }, {
      radius: 17,
      bg: 'rgba(255, 250, 238, 0.9)',
      drawIcon: (c, cx, cy, s, col) => icons.drawHomeIcon(c, cx, cy, s, col),
    });
    bx += iconSize + gap;

    addButton(bx, topY, iconSize, iconSize, '', () => {
      state.muted = !state.muted;
      audio.setMuted(state.muted);
      if (!persist()) return;
      wxAdapter.showToast(state.muted ? '已静音' : '已开启背景音乐');
    }, {
      radius: 17,
      bg: 'rgba(255, 250, 238, 0.9)',
      drawIcon: (c, cx, cy, s, col) => icons.drawMusicIcon(c, cx, cy, s, col, state.muted),
    });
    bx += iconSize + gap;

    addButton(bx, topY, iconSize, iconSize, '', () => {
      saveModalOpen = !saveModalOpen;
    }, {
      radius: 17,
      bg: saveModalOpen ? '#eef6e5' : 'rgba(255, 250, 238, 0.9)',
      border: saveModalOpen ? '#6f9c54' : '#c9be9e',
      drawIcon: (c, cx, cy, s, col) => icons.drawSaveIcon(c, cx, cy, s, col),
    });

    if (saveModalOpen) {
      drawSaveModal();
    } else if (regModalOpen) {
      drawRegModal();
    } else {
      drawBottomActionBar();
    }
  }

  function findFreePlot(preferred) {
    const used = new Set(state.pets.filter((p) => p.status === 'memorial').map((p) => p.plot));
    if (preferred && !used.has(preferred.no)) return preferred;
    return PLOTS.find((pl) => !used.has(pl.no));
  }

  function registerPet(source, plot, isNew) {
    if (!plot && !(isNew && source.status === 'prereg')) {
      wxAdapter.showToast('园内纪念石已满，暂时无法安家');
      return;
    }
    // Commit the registration before animation. Failed writes leave the form and old state intact.
    const candidate = JSON.parse(JSON.stringify(state));
    const pet = isNew ? source : candidate.pets.find(p => p.id === source.id && p.status === 'prereg');
    if (!pet || ceremony) return;
    if (isNew) {
      candidate.pets.push(pet);
      candidate.myPetId = pet.id;
    }
    if (plot) {
      pet.status = 'memorial';
      pet.plot = plot.no;
      pet.x = plot.x;
      pet.y = plot.y;
    }
    if (!persist(candidate)) return;
    buttons = [];
    regModalOpen = false;
    activePet = null;
    selectedPet = null;
    if (!plot) {
      wishSelectedPetId = pet.id;
      wxAdapter.showToast(`${pet.name} 已预登记进心愿小屋`);
      return;
    }
    mode = 'park';
    saveModalOpen = false;
    selectedPlot = null;
    ceremony = createCeremony(pet, plot, () => {
      selectedPet = pet;
      player.x = plot.x;
      player.y = plot.y + 56;
      player.destQ = [];
      fx.spawn('blessing', plot.x, plot.y, 1.5, 'park');
      ceremony = null;
      wxAdapter.showToast(`${pet.name} 已住进 ${plot.no} 号纪念石`);
    });
  }

  function drawRegModal() {
    ctx.fillStyle = 'rgba(28, 36, 26, 0.5)';
    ctx.fillRect(0, 0, view.w, view.h);
    buttons.push({ x: 0, y: 0, w: view.w, h: view.h, onClick: () => { regModalOpen = false; } });

    const mw = view.w - 28;
    const mh = 398;
    const mx = 14;
    const my = Math.max(view.safeTop + 48, (view.h - mh) / 2);

    buttons.push({ x: mx, y: my, w: mw, h: mh, onClick: () => {} });
    drawRoundRect(ctx, mx, my, mw, mh, 18);
    ctx.fillStyle = '#fffbf1';
    ctx.fill();
    ctx.strokeStyle = '#d7cda9';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    addButton(mx + mw - 42, my + 12, 30, 30, '', () => {
      regModalOpen = false;
    }, {
      radius: 15,
      iconSize: 9,
      drawIcon: (c, cx, cy, s, col) => icons.drawCloseIcon(c, cx, cy, s, col),
    });

    ctx.textAlign = 'left';
    ctx.fillStyle = '#33482b';
    ctx.font = '700 16px sans-serif';
    ctx.fillText(regForm.prereg ? '预登记我的宝贝' : `登记到 ${regForm.plot ? regForm.plot.no : '-'} 号纪念石`, mx + 16, my + 28);

    addButton(mx + 16, my + 48, mw - 32, 36, regForm.name ? `名字：${regForm.name}` : '点击输入宝贝名字 *', async () => {
      const val = await wxAdapter.promptText(regForm.name, 12);
      if (val !== null) regForm.name = val;
    }, { radius: 10, bg: '#f7f2e3', fontSize: 13 });

    const tabCols = 6;
    const tabW = (mw - 32 - (tabCols - 1) * 5) / tabCols;
    SPECIES_LIST.forEach((sp, idx) => {
      const col = idx % tabCols;
      const row = Math.floor(idx / tabCols);
      const active = regForm.species === sp.key;
      addButton(mx + 16 + col * (tabW + 5), my + 94 + row * 30, tabW, 25, sp.label, () => {
        regForm.species = sp.key;
      }, {
        radius: 8,
        fontSize: 11,
        bg: active ? '#6f9c54' : '#f4eedb',
        border: active ? '#598241' : '#dfd5b8',
        color: active ? '#ffffff' : '#4e5d44',
      });
    });

    addButton(mx + 16, my + 162, mw - 32, 34, regForm.birthday ? `生日：${regForm.birthday}` : '点击填写生日（可选，如 2020-05-01）', async () => {
      const val = await wxAdapter.promptText(regForm.birthday, 12);
      if (val !== null) regForm.birthday = val;
    }, { radius: 10, bg: '#f7f2e3', fontSize: 12 });

    addButton(mx + 16, my + 204, mw - 32, 34, `寄语：${regForm.line || '点击填写寄语'}`, async () => {
      const val = await wxAdapter.promptText(regForm.line, 24);
      if (val) regForm.line = val;
    }, { radius: 10, bg: '#f7f2e3', fontSize: 12 });

    const halfW = (mw - 40) / 2;
    addButton(mx + 16, my + 250, halfW, 34, '住进纪念石', () => {
      regForm.prereg = false;
    }, {
      radius: 10,
      fontSize: 12,
      bg: !regForm.prereg ? '#eef6e5' : '#fbf7ec',
      border: !regForm.prereg ? '#6f9c54' : '#dfd5b8',
    });
    addButton(mx + 24 + halfW, my + 250, halfW, 34, '预登记（还在身边）', () => {
      regForm.prereg = true;
    }, {
      radius: 10,
      fontSize: 12,
      bg: regForm.prereg ? '#eef6e5' : '#fbf7ec',
      border: regForm.prereg ? '#6f9c54' : '#dfd5b8',
    });

    addButton(mx + 16, my + 302, mw - 32, 44, regForm.prereg ? '完成预登记' : '过彩虹桥并安家', () => {
      const name = (regForm.name || '').trim();
      if (!name) {
        wxAdapter.showToast('请先输入宝贝的名字');
        return;
      }
      const pet = mkPet(
        name,
        regForm.species || 'cat',
        regForm.prereg ? 'prereg' : 'memorial',
        '#d9a45b',
        -999,
        -999,
        regForm.birthday ? `生日 ${regForm.birthday}` : '思念长存',
        regForm.line || '永远记得你的样子。',
        true
      );
      pet.birthday = regForm.birthday || '';
      pet.coat = DEFAULT_COAT[pet.species] || DEFAULT_COAT.cat;
      furnishOf(pet);
      registerPet(pet, regForm.prereg ? null : findFreePlot(regForm.plot), true);
    }, {
      bg: '#6f9c54',
      border: '#598241',
      color: '#ffffff',
      fontSize: 15,
      radius: 22,
    });
  }

  function drawSaveModal() {
    ctx.fillStyle = 'rgba(28, 36, 26, 0.48)';
    ctx.fillRect(0, 0, view.w, view.h);
    // 拦截点击透传到底层园区
    buttons.push({ x: 0, y: 0, w: view.w, h: view.h, onClick: () => { saveModalOpen = false; } });

    const mw = view.w - 40;
    const mh = 214;
    const mx = 20;
    const my = (view.h - mh) / 2;

    buttons.push({ x: mx, y: my, w: mw, h: mh, onClick: () => {} });
    drawRoundRect(ctx, mx, my, mw, mh, 18);
    ctx.fillStyle = '#fffbf1';
    ctx.fill();
    ctx.strokeStyle = '#d7cda9';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    addButton(mx + mw - 42, my + 12, 30, 30, '', () => {
      saveModalOpen = false;
    }, {
      radius: 15,
      iconSize: 9,
      drawIcon: (c, cx, cy, s, col) => icons.drawCloseIcon(c, cx, cy, s, col),
    });

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#33482b';
    ctx.font = '700 16px sans-serif';
    ctx.fillText('园子存档 · 剪贴板', mx + 18, my + 28);

    ctx.fillStyle = '#6c7660';
    ctx.font = '400 12px sans-serif';
    const summary = `${state.pets.length} 位宝贝 · 心意 ${state.playerTotal || 0}`;
    ctx.fillText(shortName(summary, 19), mx + 18, my + 55);
    ctx.fillStyle = '#765021';
    ctx.font = '600 13px sans-serif';
    ctx.fillText('导出仅含进度，不含照片原图。', mx + 18, my + 83);
    ctx.fillText('换机前请保留原档和照片，勿清缓存。', mx + 18, my + 106);

    const bw = (mw - 48) / 2;
    const by = my + 134;
    function labelledIcon(draw, label) {
      return (c, cx, cy, s, col) => {
        draw(c, cx, cy - 9, s, col);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = '600 12px sans-serif';
        c.fillStyle = col;
        c.fillText(label, cx, cy + 14);
      };
    }
    addButton(mx + 18, by, bw, 56, '', async () => {
      const ok = await wxAdapter.exportSaveToClipboard(state);
      wxAdapter.showToast(ok ? '进度已复制，不含照片原图' : '复制失败，请重试');
      if (ok) saveModalOpen = false;
    }, {
      bg: '#eef7e7',
      border: '#8cb76f',
      iconSize: 11,
      drawIcon: labelledIcon(icons.drawSaveIcon, '导出进度'),
    });

    addButton(mx + 30 + bw, by, bw, 56, '', () => {
      handleImportFromClipboard();
    }, {
      bg: '#fff4d6',
      border: '#dfb95e',
      iconSize: 11,
      drawIcon: labelledIcon(icons.drawImportIcon, '导入进度'),
    });
  }

  function drawBottomActionBar() {
    const barH = 104;
    const barY = view.h - view.safeBottom - barH - 12;

    if (selectedPet) {
      const pet = selectedPet;
      drawRoundRect(ctx, 14, barY, view.w - 28, barH, 16);
      ctx.fillStyle = 'rgba(255, 251, 241, 0.96)';
      ctx.fill();
      ctx.strokeStyle = '#d7cda9';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#33482b';
      ctx.font = '700 15px sans-serif';
      ctx.fillText(`${pet.name} · 一园 ${pet.plot || '-'} 号纪念石`, 28, barY + 26);

      ctx.fillStyle = '#6c7660';
      ctx.font = '400 12px sans-serif';
      ctx.fillText(`${pet.dates || ''}  星灯 ${pet.counts.starLamp} · 鲜花 ${pet.counts.flower}`, 28, barY + 46);

      const bw = (view.w - 68) / 3;
      const by = barY + 56;
      addButton(24, by, bw, 36, '', () => {
        pet.counts.starLamp += 1;
        grantCredit(state, 1);
        fx.spawn('blessing', pet.x, pet.y - 12, 1.2, 'park');
        if (!persist()) return;
        wxAdapter.showToast(`已为 ${pet.name} 点亮一盏星灯`);
      }, {
        bg: '#fff3cf',
        border: '#e0be66',
        iconSize: 12,
        drawIcon: (c, cx, cy, s, col) => icons.drawLampIcon(c, cx, cy, s, col),
      });

      addButton(34 + bw, by, bw, 36, '', () => {
        pet.counts.flower += 1;
        grantCredit(state, 1);
        if (!persist()) return;
        wxAdapter.showToast(`为 ${pet.name} 留下一束鲜花`);
      }, {
        bg: '#fceef2',
        border: '#e2b2c0',
        iconSize: 12,
        drawIcon: (c, cx, cy, s, col) => icons.drawFlowerIcon(c, cx, cy, s, col),
      });

      addButton(44 + bw * 2, by, bw, 36, '', () => {
        activePet = pet;
        furnishOf(pet);
        roomSoul = createRoomSoul();
        coatModalOpen = false;
        coatSpeciesTab = pet.species || 'cat';
        pet.counts.visits += 1;
        mode = 'house';
        persist();
      }, {
        bg: '#6f9c54',
        border: '#598241',
        color: '#ffffff',
        iconSize: 12,
        drawIcon: (c, cx, cy, s, col) => icons.drawDoorIcon(c, cx, cy, s, col),
      });
      return;
    }

    if (selectedPlot) {
      const pl = selectedPlot;
      drawRoundRect(ctx, 14, barY, view.w - 28, barH, 16);
      ctx.fillStyle = 'rgba(255, 251, 241, 0.96)';
      ctx.fill();
      ctx.strokeStyle = '#d7cda9';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#33482b';
      ctx.font = '700 15px sans-serif';
      ctx.fillText(`一园 · ${pl.no} 号空纪念石`, 28, barY + 28);
      ctx.fillStyle = '#6c7660';
      ctx.font = '400 12px sans-serif';
      ctx.fillText('这里安安静静的，点下方图标登记你的小动物', 28, barY + 48);

      addButton(view.w / 2 - 44, barY + 58, 88, 36, '', () => {
        regForm = {
          name: '',
          species: 'cat',
          birthday: '',
          line: '永远记得你的样子。',
          prereg: false,
          plot: pl,
        };
        regModalOpen = true;
      }, {
        bg: '#6f9c54',
        border: '#598241',
        color: '#ffffff',
        radius: 18,
        iconSize: 12,
        drawIcon: (c, cx, cy, s, col) => icons.drawPlusIcon(c, cx, cy, s, col),
      });
    }
  }

  function drawPager(y, page, pages, selectPage) {
    if (pages < 2) return;
    const mid = view.w / 2;
    if (page > 0) addButton(mid - 122, y, 80, 34, '上一页', () => selectPage(page - 1));
    if (page + 1 < pages) addButton(mid + 42, y, 80, 34, '下一页', () => selectPage(page + 1));
    ctx.fillStyle = '#33482b';
    ctx.font = '600 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${page + 1} / ${pages}`, mid, y + 17);
  }

  function drawCoatModal(pet) {
    ctx.fillStyle = 'rgba(28, 36, 26, 0.5)';
    ctx.fillRect(0, 0, view.w, view.h);
    buttons.push({ x: 0, y: 0, w: view.w, h: view.h, onClick: () => { coatModalOpen = false; } });

    const mw = view.w - 28;
    const mh = Math.min(430, view.h - view.safeTop - view.safeBottom - 100);
    const mx = 14;
    const my = Math.max(view.safeTop + 56, (view.h - mh) / 2);

    buttons.push({ x: mx, y: my, w: mw, h: mh, onClick: () => {} });
    drawRoundRect(ctx, mx, my, mw, mh, 18);
    ctx.fillStyle = '#fffbf1';
    ctx.fill();
    ctx.strokeStyle = '#d7cda9';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    addButton(mx + mw - 42, my + 12, 30, 30, '', () => {
      coatModalOpen = false;
    }, {
      radius: 15,
      iconSize: 9,
      drawIcon: (c, cx, cy, s, col) => icons.drawCloseIcon(c, cx, cy, s, col),
    });

    ctx.textAlign = 'left';
    ctx.fillStyle = '#33482b';
    ctx.font = '700 15px sans-serif';
    const curLabel = (pet.coat && COAT_LABEL[pet.coat]) ? ` · ${COAT_LABEL[pet.coat]}` : '';
    ctx.fillText(`品种与花色${curLabel}`, mx + 16, my + 28);

    // 12 物种双排标签切换（紧贴顶部）
    const tabCols = 6;
    const tabW = (mw - 32 - (tabCols - 1) * 6) / tabCols;
    const tabH = 26;
    SPECIES_LIST.forEach((sp, idx) => {
      const col = idx % tabCols;
      const row = Math.floor(idx / tabCols);
      const tx = mx + 16 + col * (tabW + 6);
      const ty = my + 48 + row * (tabH + 6);
      const active = coatSpeciesTab === sp.key;
      addButton(tx, ty, tabW, tabH, sp.label, () => {
        coatSpeciesTab = sp.key;
        coatPage = 0;
      }, {
        radius: 8,
        fontSize: 11,
        bg: active ? '#6f9c54' : '#f4eedb',
        border: active ? '#598241' : '#dfd5b8',
        color: active ? '#ffffff' : '#4e5d44',
      });
    });

    const coats = getSpeciesCoats(coatSpeciesTab);
    const cols = 6;
    const cellSize = Math.min(42, Math.floor((mw - 32 - 5 * (cols - 1)) / cols));
    const gapX = (mw - 32 - cols * cellSize) / (cols - 1);
    const gridY = my + 118;
    const rows = clamp(Math.floor((mh - 118 - 42) / (cellSize + 10)), 1, 4);
    const perPage = cols * rows;
    const pages = Math.ceil(coats.length / perPage);
    drawPager(my + mh - 46, coatPage, pages, page => { coatPage = page; });
    coats.slice(coatPage * perPage, (coatPage + 1) * perPage).forEach((item, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = mx + 16 + c * (cellSize + gapX);
      const cy = gridY + r * (cellSize + 10);
      if (cy + cellSize > my + mh - 14) return;
      const selected = pet.coat === item.key;

      addButton(cx, cy, cellSize, cellSize, '', () => {
        const prevSpecies = pet.species;
        pet.species = coatSpeciesTab;
        pet.coat = item.key;
        if (prevSpecies !== coatSpeciesTab) syncSpeciesFurnish(pet);
        if (!persist()) return;
        wxAdapter.showToast(`已换为：${item.label}`);
      }, {
        radius: 21,
        bg: item.hex,
        border: selected ? '#3f692b' : '#cfc5a7',
        borderWidth: selected ? 3 : 1.5,
      });

      if (selected) {
        ctx.fillStyle = '#3f692b';
        ctx.beginPath();
        ctx.arc(cx + cellSize - 6, cy + 6, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  function drawHouse(now) {
    ctx.fillStyle = '#f5ecd5';
    ctx.fillRect(0, 0, view.w, view.h);

    const pet = activePet || state.pets[0];
    const topY = view.safeTop + 8;
    addButton(12, topY, 36, 36, '', () => {
      coatModalOpen = false;
      mode = 'park';
    }, {
      radius: 18,
      iconSize: 11,
      drawIcon: (c, cx, cy, s, col) => icons.drawBackIcon(c, cx, cy, s, col),
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#3a4c30';
    ctx.font = '700 17px sans-serif';
    ctx.fillText(`${pet.name} 的小屋`, view.w / 2, topY + 22);

    // 1. 完整 880x500 小屋内景（双槽基础家具 + 装饰 + 相框照片 + 信物 + 食盆 + 水盆 + 地板玩具 + 自主 AI 宠物）
    const panelY = view.h - view.safeBottom - 178;
    const availH = Math.max(200, panelY - (topY + 50));
    const scale = Math.min(view.w / ROOM_W, availH / ROOM_H);
    const rw = ROOM_W * scale;
    const rh = ROOM_H * scale;
    const rx = (view.w - rw) / 2;
    const ry = topY + 46 + (availH - rh) / 2;
    roomViewport = { x: rx, y: ry, w: rw, h: rh };

    ctx.save();
    ctx.translate(rx, ry);
    ctx.scale(scale, scale);
    drawRoomProps(ctx, pet, now, houseAssets);
    drawHousePetInRoom(ctx, pet, roomSoul, now, houseAssets);
    fx.draw(ctx, 'house', 0, 0);
    ctx.restore();

    // 2. 底部互动与换装面板
    drawRoundRect(ctx, 16, panelY, view.w - 32, 160, 18);
    ctx.fillStyle = 'rgba(255, 251, 241, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#dfd5b8';
    ctx.stroke();

    ctx.fillStyle = '#4e5d44';
    ctx.font = '400 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`“${pet.line || '一直在花园里等你来看我。'}”`, view.w / 2, panelY + 32);

    const coatName = pet.coat && COAT_LABEL[pet.coat] ? COAT_LABEL[pet.coat] : '';
    const outfitText = pet.outfit ? ` · ${pet.outfit}` : '';
    const toyCount = Array.isArray(pet.offerings) ? pet.offerings.length : 0;
    ctx.fillStyle = '#7b856f';
    ctx.font = '400 12px sans-serif';
    ctx.fillText(
      `喂食 ${pet.counts.fed} · 玩具 ${toyCount}/6 · 探望 ${pet.counts.visits}${coatName ? ' · ' + coatName : ''}${outfitText}`,
      view.w / 2,
      panelY + 56
    );

    const mine = isMine(state, pet);
    const btnCount = mine ? 6 : 3;
    const gap = 6;
    const bw = (view.w - 48 - (btnCount - 1) * gap) / btnCount;
    const by = panelY + 86;
    let bx = 24;

    // [1] 放一份粮（填满食盆并唤宠物去吃）
    addButton(bx, by, bw, 44, '', () => {
      pet.counts.fed += 1;
      pet.bowl = Math.min(3, (pet.bowl || 0) + 1);
      roomSoul.mode = 'toBowl';
      grantCredit(state, 1);
      if (!persist()) return;
      wxAdapter.showToast(`${pet.name} 跑去食盆开心地吃小零食`);
    }, {
      bg: '#fff4d6',
      border: '#dfb95e',
      iconSize: 11,
      drawIcon: (c, cx, cy, s, col) => icons.drawBowlIcon(c, cx, cy, s, col),
    });
    bx += bw + gap;

    // [2] 放玩具（线团/玩具鼠/金铃铛/小篮子摆在地板上）
    addButton(bx, by, bw, 44, '', () => {
      const res = addFloorToy(pet);
      pet.counts.interact += 1;
      grantCredit(state, 1);
      roomSoul.mode = 'toFurn';
      if (!persist()) return;
      wxAdapter.showToast(res.ok ? `在地板摆上了${res.label}` : '地板摆满 6 件玩具啦，先陪它玩会儿');
    }, {
      bg: '#eef7e7',
      border: '#8cb76f',
      iconSize: 11,
      drawIcon: (c, cx, cy, s, col) => icons.drawToyIcon(c, cx, cy, s, col),
    });
    bx += bw + gap;

    if (mine) {
      // [3] 品种与花色
      addButton(bx, by, bw, 44, '', () => {
        coatSpeciesTab = pet.species || 'cat';
        coatPage = 0;
        coatModalOpen = true;
      }, {
        bg: '#e9f3fb',
        border: '#9cc1df',
        iconSize: 11,
        drawIcon: (c, cx, cy, s, col) => icons.drawPaletteIcon(c, cx, cy, s, col),
      });
      bx += bw + gap;

      // [4] 配饰换装
      addButton(bx, by, bw, 44, '', () => {
        const curIdx = OUTFIT_LIST.indexOf(pet.outfit || '');
        const nextOutfit = OUTFIT_LIST[(curIdx + 1) % OUTFIT_LIST.length];
        pet.outfit = nextOutfit;
        if (!persist()) return;
        wxAdapter.showToast(nextOutfit ? `已戴上：${nextOutfit}` : '已取下配饰');
      }, {
        bg: '#fdf0f4',
        border: '#e2b2c0',
        iconSize: 11,
        drawIcon: (c, cx, cy, s, col) => icons.drawBowIcon(c, cx, cy, s, col),
      });
      bx += bw + gap;

      // [5] 切换基础 / 进阶家具套
      addButton(bx, by, bw, 44, '', () => {
        const styleName = cycleFurnishStyle(pet);
        if (!persist()) return;
        wxAdapter.showToast(`小屋已换上${styleName}`);
      }, {
        bg: '#f7f1e1',
        border: '#cfb787',
        iconSize: 11,
        drawIcon: (c, cx, cy, s, col) => icons.drawFurnIcon(c, cx, cy, s, col),
      });
      bx += bw + gap;
    }

    // [6] 墙面相框上传照片
    addButton(bx, by, bw, 44, '', async () => {
      try {
        const savedPath = await wxAdapter.pickAndSavePhoto();
        pet.photoPath = savedPath;
        if (!persist()) return;
        wxAdapter.showToast('照片已挂进小屋墙面相框');
      } catch (_) {
        wxAdapter.showToast('已取消选图');
      }
    }, {
      bg: '#f4eefc',
      border: '#b8a0d9',
      iconSize: 11,
      drawIcon: (c, cx, cy, s, col) => icons.drawCameraIcon(c, cx, cy, s, col),
    });

    if (coatModalOpen) {
      drawCoatModal(pet);
    }
  }

  function drawWishHouse() {
    ctx.fillStyle = '#f4ead2';
    ctx.fillRect(0, 0, view.w, view.h);

    const panelY = view.h - view.safeBottom - 166;
    const imgTop = view.safeTop + 50;
    const artLimit = Math.max(0, panelY - imgTop - 196);
    let imgH = Math.min(view.h * 0.34, artLimit);
    if (wxAdapter.isImageReady(imgWishRoom)) {
      const scale = Math.min(view.w / imgWishRoom.width, Math.min(view.h * 0.38, artLimit) / imgWishRoom.height);
      const dw = imgWishRoom.width * scale;
      const dh = imgWishRoom.height * scale;
      imgH = dh;
      ctx.drawImage(imgWishRoom, (view.w - dw) / 2, imgTop, dw, dh);
    }

    const topY = view.safeTop + 8;
    addButton(12, topY, 36, 36, '', () => {
      mode = 'park';
    }, {
      radius: 18,
      iconSize: 11,
      drawIcon: (c, cx, cy, s, col) => icons.drawBackIcon(c, cx, cy, s, col),
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#3a4c30';
    ctx.font = '700 17px sans-serif';
    ctx.fillText('心愿小屋', view.w / 2, topY + 22);

    const wallY = imgTop + imgH + 12;
    const cols = 4;
    const gap = 8;
    const cardW = (view.w - 32 - (cols - 1) * gap) / cols;
    const cardH = 38;
    const perPage = cols * 3;
    const selected = Math.max(0, state.pets.findIndex(p => p.id === wishSelectedPetId));
    const selWishPet = state.pets[selected];
    const page = Math.floor(selected / perPage);
    const shownPets = state.pets.slice(page * perPage, (page + 1) * perPage);
    drawPager(panelY - 44, page, Math.ceil(state.pets.length / perPage), next => {
      wishSelectedPetId = state.pets[next * perPage].id;
    });

    shownPets.forEach((p, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = 16 + c * (cardW + gap);
      const cy = wallY + r * (cardH + 6);
      const active = selWishPet && selWishPet.id === p.id;
      const tag = p.status === 'prereg' ? '·预' : '';
      const name = shortName(p.name, tag ? 3 : 5);
      addButton(cx, cy, cardW, cardH, name + tag, () => {
        wishSelectedPetId = p.id;
      }, {
        radius: 10,
        fontSize: 12,
        bg: active ? '#eef6e5' : '#fffbf1',
        border: active ? '#6f9c54' : '#d7cda9',
        borderWidth: active ? 2 : 1.2,
      });
    });

    drawRoundRect(ctx, 16, panelY, view.w - 32, 148, 18);
    ctx.fillStyle = 'rgba(255, 251, 241, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#dfd5b8';
    ctx.stroke();

    if (selWishPet) {
      const statusText = selWishPet.status === 'prereg' ? '还在身边陪伴（预登记）' : '住在星星小园';
      ctx.fillStyle = '#3a4c30';
      ctx.font = '700 14px sans-serif';
      const nameLimit = Math.max(4, Math.floor((view.w - 52) / 14) - statusText.length - 2);
      ctx.fillText(`${shortName(selWishPet.name, nameLimit)} · ${statusText}`, view.w / 2, panelY + 32);
      ctx.fillStyle = '#7b856f';
      ctx.font = '400 12px sans-serif';
      ctx.fillText(
        `已收祝福 ${(selWishPet.counts && selWishPet.counts.wish) || 0} 句 · 墙上信物 ${(selWishPet.keepsakes || []).length} 件`,
        view.w / 2,
        panelY + 56
      );
    }

    const isPrereg = selWishPet && selWishPet.status === 'prereg';
    const bCount = isPrereg ? 3 : 2;
    const bw = (view.w - 64 - (bCount - 1) * 10) / bCount;
    const by = panelY + 84;
    let bx = 32;

    addButton(bx, by, bw, 44, '', () => {
      if (!selWishPet) return;
      selWishPet.counts.wish = (selWishPet.counts.wish || 0) + 1;
      grantCredit(state, 1);
      if (!persist()) return;
      wxAdapter.showToast(`已为 ${selWishPet.name} 送出一句暖心祝福`);
    }, {
      bg: '#fceef2',
      border: '#e2b2c0',
      radius: 22,
      iconSize: 13,
      drawIcon: (c, cx, cy, s, col) => icons.drawHeart(c, cx, cy, s * 0.85, '#d95b55', true),
    });
    bx += bw + 10;

    addButton(bx, by, bw, 44, '', () => {
      const t = todayStr();
      if (state.wishHouseDate === t) {
        wxAdapter.showToast('今天的星灯已经点亮啦，满屋暖光正亮，明天再来');
        return;
      }
      state.wishHouseDate = t;
      for (const p of state.pets) {
        p.counts.wish = (p.counts.wish || 0) + 1;
      }
      grantCredit(state, 3);
      if (!persist()) return;
      wxAdapter.showToast(`星灯已点亮，全园 ${state.pets.length} 位宝贝都收到了祝福`);
    }, {
      bg: '#6f9c54',
      border: '#598241',
      color: '#ffffff',
      radius: 22,
      iconSize: 14,
      drawIcon: (c, cx, cy, s, col) => icons.drawSparkleIcon(c, cx, cy, s, col),
    });
    bx += bw + 10;

    if (isPrereg) {
      addButton(bx, by, bw, 44, '过彩虹桥', async () => {
        const ok = await wxAdapter.showConfirm(
          '送它过彩虹桥',
          `要为 ${selWishPet.name} 举行过彩虹桥仪式，并在园里留下一块纪念石吗？`
        );
        if (ok && mode === 'wishHouse') registerPet(selWishPet, findFreePlot(), false);
      }, {
        bg: '#fff3cf',
        border: '#e0be66',
        radius: 22,
        fontSize: 12,
      });
    }
  }

  function drawMiniMap() {
    ctx.fillStyle = 'rgba(28, 36, 26, 0.84)';
    ctx.fillRect(0, 0, view.w, view.h);

    const mapW = view.w - 32;
    const mapH = (mapW * WORLD.h) / WORLD.w;
    const mapX = 16;
    const mapY = Math.max(view.safeTop + 66, (view.h - mapH) / 2);

    addButton(16, view.safeTop + 8, 36, 36, '', () => {
      mode = 'park';
    }, {
      radius: 18,
      iconSize: 11,
      drawIcon: (c, cx, cy, s, col) => icons.drawCloseIcon(c, cx, cy, s, col),
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px sans-serif';
    ctx.fillText('全园地图（点击任意位置前往）', view.w / 2, mapY - 16);

    if (wxAdapter.isImageReady(imgPark)) {
      ctx.drawImage(imgPark, mapX, mapY, mapW, mapH);
    } else {
      ctx.fillStyle = '#9cc184';
      ctx.fillRect(mapX, mapY, mapW, mapH);
    }

    for (const pet of state.pets) {
      if (pet.status !== 'memorial') continue;
      const px = mapX + (pet.x / WORLD.w) * mapW;
      const py = mapY + (pet.y / WORLD.h) * mapH;
      ctx.fillStyle = isMine(state, pet) ? '#e85d56' : '#ffd86b';
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    const wxX = mapX + (WISH_HOUSE.x / WORLD.w) * mapW;
    const wxY = mapY + (WISH_HOUSE.y / WORLD.h) * mapH;
    ctx.fillStyle = '#ff9f43';
    ctx.fillRect(wxX - 5, wxY - 5, 10, 10);

    const meX = mapX + (player.x / WORLD.w) * mapW;
    const meY = mapY + (player.y / WORLD.h) * mapH;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(meX, meY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2d4a26';
    ctx.lineWidth = 2;
    ctx.stroke();

    buttons.push({
      x: mapX,
      y: mapY,
      w: mapW,
      h: mapH,
      onClick: (tx, ty) => {
        const gx = ((tx - mapX) / mapW) * WORLD.w;
        const gy = ((ty - mapY) / mapH) * WORLD.h;
        player.destQ = buildPath(player.x, player.y, gx, gy);
        mode = 'park';
      },
    });
  }

  function render(now) {
    buttons = [];
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;

    if (mode === 'title') drawTitle();
    else if (mode === 'park') drawPark(now);
    else if (mode === 'house') drawHouse(now);
    else if (mode === 'wishHouse') drawWishHouse();
    else if (mode === 'map') drawMiniMap();
  }

  function handleTap(x, y) {
    if (importing) return;
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        b.onClick(x, y);
        return;
      }
    }

    // 小屋内点击食盆、水盆、A/B 家具直接唤宠物过去互动
    if (mode === 'house' && !coatModalOpen) {
      const rv = roomViewport;
      if (x >= rv.x && x <= rv.x + rv.w && y >= rv.y && y <= rv.y + rv.h) {
        const lx = ((x - rv.x) / rv.w) * ROOM_W;
        const ly = ((y - rv.y) / rv.h) * ROOM_H;
        const pet = activePet || state.pets[0];
        if (Math.abs(lx - 400) < 60 && ly > ROOM_H - 110) {
          if (pet.bowl > 0) roomSoul.mode = 'toBowl';
          else wxAdapter.showToast('食盆空啦，点下方食盆图标放粮吧');
          return;
        }
        if (Math.abs(lx - 478) < 48 && ly > ROOM_H - 100) {
          roomSoul.mode = 'toDrink';
          return;
        }
        if (Math.abs(lx - FURN_SLOTS.A.x) < 110 && ly > 160) {
          roomSoul.mode = 'toFurn';
          return;
        }
        if (Math.abs(lx - FURN_SLOTS.B.x) < 110 && ly > 240) {
          roomSoul.mode = 'toBed';
          return;
        }
        roomSoul.tx = clamp(lx, 200, 740);
        roomSoul.mode = 'walk';
      }
      return;
    }

    if (mode !== 'park' || saveModalOpen || regModalOpen || (ceremony && !ceremony.done)) return;
    const cam = camera();
    const wx = cam.x + x / ZOOM;
    const wy = cam.y + y / ZOOM;

    // 1. 优先点击小团子驱散
    const hitBlob = ecosystem.findBlobNear(wx, wy);
    if (hitBlob) {
      pendingBlob = hitBlob;
      pendingPickup = null;
      selectedPet = null;
      selectedPlot = null;
      player.destQ = buildPath(player.x, player.y, hitBlob.x, hitBlob.y);
      return;
    }

    // 2. 点击园区捡拾物
    const hitPick = ecosystem.findPickupNear(wx, wy);
    if (hitPick) {
      pendingPickup = hitPick;
      pendingBlob = null;
      selectedPet = null;
      selectedPlot = null;
      player.destQ = buildPath(player.x, player.y, hitPick.x, hitPick.y);
      return;
    }

    pendingPickup = null;
    pendingBlob = null;

    if (onWishHouse(wx, wy)) {
      if (Math.hypot(player.x - WISH_HOUSE.x, player.y - WISH_HOUSE.y) < 360) {
        mode = 'wishHouse';
        return;
      }
      selectedPet = null;
      selectedPlot = null;
      player.destQ = buildPath(player.x, player.y, WISH_HOUSE.x, WISH_HOUSE.y + 76);
      wxAdapter.showToast('那是心愿小屋，走近了再点它进去');
      return;
    }

    const hitPet = state.pets.find((p) => p.status === 'memorial' && Math.hypot(p.x - wx, p.y - wy) < 68);
    if (hitPet) {
      selectedPet = hitPet;
      selectedPlot = null;
      player.destQ = buildPath(player.x, player.y, hitPet.x, hitPet.y + 56);
      return;
    }

    const occNos = new Set(state.pets.filter((p) => p.status === 'memorial').map((p) => p.plot));
    const hitPlot = PLOTS.find((pl) => !occNos.has(pl.no) && Math.hypot(pl.x - wx, pl.y - wy) < 58);
    if (hitPlot) {
      selectedPlot = hitPlot;
      selectedPet = null;
      player.destQ = buildPath(player.x, player.y, hitPlot.x, hitPlot.y + 52);
      return;
    }

    selectedPet = null;
    selectedPlot = null;
    player.destQ = buildPath(player.x, player.y, wx, wy);
  }

  return {
    onShow,
    update,
    render,
    handleTap,
    refreshExtraImages,
  };
}

module.exports = {
  createGameScene,
};
