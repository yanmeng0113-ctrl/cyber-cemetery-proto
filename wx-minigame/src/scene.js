/**
 * 《星星小园》微信小游戏核心场景渲染与纯 Canvas UI（零 DOM 依赖）
 * 支持：封面与角色选择、春樱园全景漫步、50 纪念石位、登记自家宝贝、点亮星灯、献花、
 * 进屋探望、照片相框、149 套花色与 6 种配饰换装、心愿小屋、全园缩略图、存档导出与安全导入。
 */

const wxAdapter = require('./wx-adapter');
const icons = require('./icons');
const { drawDirectory, wishShelf } = require('./directory');
const { openLayout, drawLayout } = require('./room-editor');
const {
  COAT_LABEL,
  wantsFirstCatCoat, sampleFirstCatCoat,
  COATPACKS,
  OUTFIT_LIST,
  SPECIES_LIST,
  REG_SPECIES,
  DEFAULT_COAT,
  getSpeciesCoats,
} = require('./coats');
const { drawHousePetInRoom, createRoomSoul, stepRoomSoul } = require('./pet-renderer');
const {
  ROOM_W,
  ROOM_H,
  FURN_ITEMS, OFF_NAMES, roomLayout, hitRoom, drawNearProps,
  furnishOf,
  syncSpeciesFurnish,
  cycleFurnishStyle,
  addFloorToy,
  drawRoomProps,
} = require('./furniture');
const {
  performDailyCheckin, TIER_NAMES, TIER_REQ,
  unlockedTier,
  createParkEcosystem,
} = require('./park-world');
const {
  createFxManager,
  createCeremony,
  stepCeremony,
  drawCeremonyOverlay,
} = require('./effects');
const { checkMilestones, PLAYER_MS } = require('./milestones');
const { claimReward } = require('./rewards');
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
const { clamp, buildPath, landPoint, isClear } = require('./pathfinding');

const PLAYR = {
  down_0: [0, 0, 45, 64, 58], down_1: [45, 0, 44, 64, 58], down_2: [89, 0, 45, 64, 58], down_3: [134, 0, 45, 64, 58],
  left_0: [179, 0, 40, 64, 58], left_1: [219, 0, 40, 64, 58], left_2: [259, 0, 40, 64, 58], left_3: [299, 0, 40, 64, 58],
  right_0: [339, 0, 40, 64, 58], right_1: [379, 0, 40, 64, 58], right_2: [419, 0, 40, 64, 58], right_3: [459, 0, 40, 64, 58],
  up_0: [499, 0, 41, 64, 58], up_1: [540, 0, 41, 64, 58], up_2: [581, 0, 41, 64, 58], up_3: [622, 0, 41, 64, 58],
};

// Rows at the foot of a side-facing cell contain the hat of the next
// direction in sheets a2–a4. Reassemble them at draw time, anchored at the feet.
function drawAvatarFrame(g, img, avatar, key, cx, baseline, height) {
  const r = PLAYR[key];
  const [direction, frame] = key.split('_');
  const layout = {a2:[51,48,2,6,5], a3:[50,46,3,8,2], a4:[47,41,6,10,0]}[avatar];
  const normal = !layout;
  const side = direction === 'left' || direction === 'right';
  const back = direction === 'up';
  const sy = normal ? 0 : back ? layout[4] : 0;
  const h = normal ? 64 : side ? layout[direction === 'left' ? 0 : 1] : 64 - sy;
  const capH = normal ? 0 : back ? layout[3] : direction === 'right' ? layout[2] : 0;
  const scale = normal ? height / 64 : (height * 52 / 64) / (h + capH);
  const w = r[2] * scale;
  const bottom = Math.round(baseline + (normal ? 6 * scale : 0));
  const y = bottom - Math.round(h * scale);
  const x = Math.round(cx - w / 2);
  if (capH) {
    const cap = PLAYR[(back ? 'right_' : 'left_') + frame];
    const capPixels = Math.max(1, Math.round(capH * scale));
    g.drawImage(img, cap[0], 64 - capH, cap[2], capH, x, y - capPixels, w, capPixels);
  }
  g.drawImage(img, r[0], sy, r[2], h, x, y, w, bottom - y);
}

const PROPR = {
  stone: [0, 0, 119, 104, 89],
  house: [119, 0, 123, 99, 84],
};

const FLAMER = {
  flameL: [0, 0, 71, 120],
  flameR: [71, 0, 70, 120],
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

function createGameScene(canvas, state, audio) {
  const ctx = canvas.getContext('2d');
  const view = {};
  let ZOOM, frameReady=false;
  function resize() {
    frameReady=false;
    const vp = wxAdapter.getViewport();
    const cap = wxAdapter.menuRect();
    Object.assign(view, { w: vp.width, h: vp.height, dpr: vp.dpr, safeTop: vp.safeTop, safeBottom: vp.safeBottom,
      menuLeft: cap ? cap.left : vp.width - 100,
      menuBottom: cap ? cap.bottom : vp.safeTop + 38 });
    canvas.width = Math.round(vp.width * vp.dpr);
    canvas.height = Math.round(vp.height * vp.dpr);
    ZOOM = clamp(view.w / 810, 0.44, 0.92);
  }
  resize();

  // 场景模式：title | park | house | wishHouse | map
  let mode = state.avatarChosen ? 'park' : 'title';
  let activePet = null;
  let directory = null;
  let selectedPlot = null;
  let selectedPet = null;
  let rewardsOpen = false, rewardsPage = 0;
  let saveModalOpen = false;
  let coatModalOpen = false;
  let coatSpeciesTab = 'cat';
  let regModalOpen = false;
  let regForm = { name: '', species: 'cat', birthday: '', line: '永远记得你的样子。', prereg: false, plot: null };
  let wishSelectedPetId = null;
  let ceremony = null;
  let busy = false, nextDayCheck = 0, wishPage = 0, coatPage = 0;
  let pendingHouse = false;
  let guide = !state.pets.some(p => isMine(state, p));
  let hint = '';
  let hintUntil = 0;
  const compactName = (s, n) => Array.from(s || '').length > n ? Array.from(s).slice(0, n - 1).join('') + '…' : s;
  function fit(text, width) {
    const chars = Array.from(String(text));
    if (ctx.measureText(text).width <= width) return text;
    while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop();
    return chars.join('') + '…';
  }
  function cancelRoute() {
    pendingPickup = pendingBlob = null;
    pendingHouse = false;
    player.destQ = [];
    player.moving = false;
  }
  function route(x, y) {
    cancelRoute();
    selectedPet = selectedPlot = null;
    guide = false;
    const path = buildPath(player.x, player.y, x, y, state.pets);
    if (!path.length && Math.hypot(player.x - x, player.y - y) > 24) {
      wxAdapter.showToast('那边暂时走不过去');
      return false;
    }
    player.destQ = path;
    return true;
  }
  function goToWish() {
    if (!route(WISH_HOUSE.x, WISH_HOUSE.y + 76)) return;
    pendingHouse = true;
    hint = '正在前往心愿小屋 · 点击地面可改道';
    hintUntil = Date.now() + 3500;
  }
  function nearestPlot() {
    const used = new Set(state.pets.filter(p => p.status === 'memorial').map(p => p.plot));
    const dist = p => Math.hypot(p.x - player.x, p.y - player.y);
    return PLOTS.filter(p => !used.has(p.no)).sort((a, b) => dist(a) - dist(b))[0];
  }
  function goToPlot(pl) {
    if (!pl) { wxAdapter.showToast('纪念石已满，暂时无法安家'); return; }
    if (route(pl.x, pl.y + 52)) selectedPlot = pl;
  }
  function goToPet(pet) {
    if (route(pet.x, pet.y + 56)) selectedPet = pet;
  }
  let pendingPickup = null;
  let pendingBlob = null;
  let roomSoul = createRoomSoul();
  let roomViewport = { x: 0, y: 0, w: 0, h: 0 };
  let buttons = [];
  let layoutDraft=null, layoutTap=null;

  let ecosystem = createParkEcosystem(state);
  let detail = null;
  let fx;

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
      // First view shows usable plots instead of the empty bridge and pond.
      player.x = 1650;
      player.y = 2400;
    }
    player.destQ = [];
    player.moving = false;
  }
  resetPlayerToHome();

  // 首次只准备当前场景。进入园区时同步建立特效管理器，保留后续切换的缓存。
  let imgCover, imgPark, imgStoneHouse, imgStoneTiers, imgCandle, imgPickups, imgBlob;
  const avatarImgs = {
    a1: wxAdapter.loadImage('assets/v65/avatars/a1.webp'),
    a2: wxAdapter.loadImage('assets/v65/avatars/a2.webp'),
    a3: wxAdapter.loadImage('assets/v65/avatars/a3.webp'),
    a4: wxAdapter.loadImage('assets/v65/avatars/a4.webp'),
  };
  function preparePark() {
    if (imgPark) return;
    imgPark = wxAdapter.loadImage('assets/v65/park.webp');
    imgStoneHouse = wxAdapter.loadImage('assets/v65/stone-and-house.webp');
    imgStoneTiers = wxAdapter.loadImage('assets/v65/stone-tiers.webp');
    imgCandle = wxAdapter.loadImage('assets/v65/candle.webp');
    imgPickups = wxAdapter.loadImage('assets/v65/pickups.webp');
    imgBlob = wxAdapter.loadImage('assets/v65/park-spirit.webp');
    fx = createFxManager();
  }
  if (mode === 'park') preparePark();

  let houseAssets, imgWishExt, imgWishRoom;
  let musicPending = true;
  function refreshExtraImages() {
    // 分包完成时只更新就绪状态。按当前场景和静音设置取图或播放，离开后不执行旧请求。
    if (musicPending && mode !== 'title' && !state.muted && !state.musicOff &&
        audio.supportsMusic && wxAdapter.ensureSubpackage('extras')) {
      musicPending = false;
      audio.startBgm();
    }
    if (mode === 'house') {
      if (!houseAssets) houseAssets = {
        imgRoom: wxAdapter.loadImage('assets/v65/room-spring.webp'),
        imgRoomActions: wxAdapter.loadImage('assets/v65/room-actions.webp'),
        imgCat: wxAdapter.loadImage('assets/v65/pets/cat.webp'),
        imgDog: wxAdapter.loadImage('assets/v65/pets/dog.webp'),
        imgBird: wxAdapter.loadImage('assets/v65/pets/bird.webp'),
        imgCatOutfit: wxAdapter.loadImage('assets/v65/pets/cat-outfit.webp'),
        imgOutfit: wxAdapter.loadImage('assets/v65/outfits.webp'),
        imgPhotoFrame: wxAdapter.loadImage('assets/v65/photo-frame.webp'),
        imgBowl: wxAdapter.loadImage('assets/v65/bowl.webp'),
        imgOfferings: wxAdapter.loadImage('assets/v65/offerings.webp'),
        imgKeepsakes: wxAdapter.loadImage('assets/v65/keepsakes.webp'),
        imgFurn: null,
      };
      if (!houseAssets.imgFurn && wxAdapter.ensureSubpackage('extras')) {
        houseAssets.imgFurn = wxAdapter.loadImage('assets/v65/furniture.webp');
      }
    }
    if (mode === 'wishHouse' && !imgWishRoom && wxAdapter.ensureSubpackage('extras')) {
      imgWishRoom = wxAdapter.loadImage('assets/v65/shrine-room.webp');
    }
  }

  function persist() {
    const notices = checkMilestones(state);
    if (!wxAdapter.writeSave(state)) return false;
    if (notices.length) {
      hint = notices[0];
      hintUntil = Date.now() + 3600;
    }
    return true;
  }

  // 签到、入园礼和计分都以写入成功为准，失败后按钮可以原地重试。
  function commitAction(change, rollbackWorld = null) {
    const backup=JSON.parse(JSON.stringify(state));
    const valid=change()!==false;
    if (valid && persist()) return true;
    // Keep object identities used by the current view and the park.
    const pets=state.pets;
    for (let i=0;i<backup.pets.length;i++) {
      const pet=pets[i];
      for (const key of Object.keys(pet)) if (!(key in backup.pets[i])) delete pet[key];
      Object.assign(pet,backup.pets[i]);
    }
    pets.length=backup.pets.length;
    for (const key of Object.keys(state)) if (!(key in backup)) delete state[key];
    Object.assign(state,backup,{pets});
    if (rollbackWorld) rollbackWorld();
    if (valid) wxAdapter.showToast('未能保存，请稍后重试');
    return false;
  }

  function checkIn(entering) {
    if (!entering && state.checkin.last===todayStr()) return true;
    let ck;
    if (!commitAction(()=>{
      if (entering) state.avatarChosen=true;
      ck=performDailyCheckin(state);
    })) return false;
    if (ck) wxAdapter.showToast('签到第 '+ck.total+' 天 · '+ck.tierName+'纪念石');
    return true;
  }

  function resume() {
    nextDayCheck = Date.now() + 15000;
    if (!state.avatarChosen || busy || ceremony) return;
    checkIn(false);
  }
  resume();

  function consume(key, label) {
    if (!(state.inv[key] > 0)) {
      wxAdapter.showToast(label + '用完了，去园里捡拾补充吧');
      return false;
    }
    state.inv[key]--;
    return true;
  }

  function vw() { return view.w / ZOOM; }
  function vh() { return view.h / ZOOM; }

  function camera() {
    const focusX = (ceremony && !ceremony.done) ? ceremony.x : player.x;
    const focusY = (ceremony && !ceremony.done) ? ceremony.y : player.y;
    const bottomInset = (selectedPet || selectedPlot) && !ceremony && !player.destQ.length ?
      (view.safeBottom + 108) / ZOOM : 0;
    return {
      x: clamp(focusX - vw() / 2, 0, Math.max(0, WORLD.w - vw())),
      y: clamp(focusY - vh() / 2, 0, Math.max(0, WORLD.h - vh() + bottomInset)),
    };
  }

  function addButton(x, y, w, h, label, onClick, opts = {}) {
    // Small circular controls keep their artwork and centre; the clear space
    // around them belongs to the control too. Stacked HUD neighbours are 42px
    // apart, so their horizontal targets meet without overlapping.
    const circle = !label && !opts.caption && typeof opts.drawIcon === 'function';
    const padX = circle ? Math.max(0, (44 - w) / 2) : opts.stacked ? Math.max(0, (42 - w) / 2) : 0;
    const padY = circle ? Math.max(0, (44 - h) / 2) : 0;
    buttons.push({ x: x-padX, y: y-padY, w: w+padX*2, h: h+padY*2, onClick });
    ctx.save();
    drawRoundRect(ctx, x, y, w, h, opts.radius || 12);
    ctx.fillStyle = opts.bg || 'rgba(255, 250, 238, 0.94)';
    ctx.fill();
    ctx.lineWidth = opts.borderWidth || 1.5;
    ctx.strokeStyle = opts.border || '#c9be9e';
    ctx.stroke();
    if (typeof opts.drawIcon === 'function') {
      const caption = opts.caption;
      const stacked = caption && (w < 74 || opts.stacked);
      const shift = caption && !stacked ? (Array.from(caption).length * 5.5 + 4) : 0;
      if (caption) {
        ctx.fillStyle = opts.color || '#3d4c34';
        ctx.font = '600 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(fit(caption, w - 5), x + w / 2 + (stacked ? 0 : 12), stacked ? y + h - 10 : y + h / 2 + 0.5);
      }
      opts.drawIcon(ctx, x + w / 2 - (caption && !stacked ? Math.min(w/2-14, shift) : 0), y + h / 2 - (stacked ? 8 : 0), opts.iconSize || 11, opts.color || '#3d4c34');
    } else if (label) {
      ctx.fillStyle = opts.color || '#3d4c34';
      ctx.font = `${opts.weight || '600'} ${opts.fontSize || 13}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fit(label, w - 8), x + w / 2, y + h / 2 + 0.5);
    }
    ctx.restore();
  }

  async function handleImportFromClipboard(restore = false) {
    let imported;
    try {
      if (restore) imported = wxAdapter.readBeforeImport();
      else {
        const raw = await wxAdapter.readClipboard();
        if (raw.length > 8 * 1024 * 1024) throw Error('Oversized backup');
        imported = parseSave(raw);
      }
      if (!imported) throw Error('Missing backup');
    } catch (_) {
      wxAdapter.showToast(restore ? '暂无可恢复的本机备份' : '读取失败或存档不完整，请重新复制');
      return;
    }
    if (!restore && imported.pets.some(p => p.photoPath && !p.photo)) {
      wxAdapter.showToast('旧备份仅含照片路径，请在原机重新导出');
      return;
    }
    let identical = saveSignature(imported) === saveSignature(state);
    if (!restore && !identical) {
      // Exported photos contain image data; live saves use a device-local path.
      // Compare the same portable representation before creating files/backups.
      try {
        const portable = parseSave(JSON.stringify(wxAdapter.portableSave(state)));
        identical = saveSignature(imported) === saveSignature(portable);
      } catch (_) { /* Unreadable local photos must not block a valid replacement. */ }
    }
    if (identical) {
      wxAdapter.showToast('这份存档与当前园子相同');
      return;
    }
    const ok = await wxAdapter.showConfirm(restore ? '恢复导入前的园子？' : '确认替换当前园子？',
      `${describeSave(imported).slice(0, 110)}\n当前园子将保留为本机备份。`);
    if (!ok) return;
    let created = [];
    try {
      if (!restore) created = await wxAdapter.stagePhotos(imported);
      if (!wxAdapter.writeSave(imported, state)) throw Error('Storage failure');
    } catch (_) {
      created.forEach(wxAdapter.discardNewPhoto);
      wxAdapter.showToast('照片或存档写入失败，未替换原园子');
      return;
    }
    cancelRoute();
    applyImportedState(state, imported);
    ecosystem=createParkEcosystem(state);
    detail=null;
    selectedPet = selectedPlot = activePet = wishSelectedPetId = null;
    saveModalOpen = false;
    guide = !state.pets.some(p => isMine(state, p));
    fx.clear('park');
    resetPlayerToHome();
    audio.setMuted(!!(state.muted || state.musicOff));
    mode = state.avatarChosen ? 'park' : 'title';
    musicPending = true;
    nextDayCheck = 0;
    wxAdapter.showToast('园子存档已恢复');
  }

  function update(dt) {
    const now = Date.now();
    if (busy) return;
    if (now >= nextDayCheck) resume();
    if (detail || rewardsOpen) return;
    if (mode === 'house') {
      if (layoutDraft || coatModalOpen) return;
      const pet = activePet || state.pets[0];
      if (pet) {
        const beforeBowl = pet.bowl;
        stepRoomSoul(roomSoul, pet, dt, now);
        if (beforeBowl !== pet.bowl) {
          const nextBowl = pet.bowl;
          pet.bowl = beforeBowl;
          if (!wxAdapter.saveFailed()) {
            commitAction(() => { pet.bowl = nextBowl; });
          }
        }
        fx.syncSleep(roomSoul.mode === 'sleep', roomSoul.x + 12, roomSoul.y - 78);
      }
      fx.step('house', dt);
      return;
    }
    if (rewardsOpen || mode !== 'park' || saveModalOpen || regModalOpen) return;

    fx.step('park', dt);
    if (ceremony && !ceremony.done) {
      stepCeremony(ceremony, dt);
      return;
    }

    ecosystem.update(dt, player);
    const safe=landPoint(player.x,player.y,state.pets);
    if (safe.x!==player.x || safe.y!==player.y) {
      const target=player.destQ.at(-1);
      player.x=safe.x;player.y=safe.y;
      player.destQ=target?buildPath(safe.x,safe.y,target.x,target.y,state.pets):[];
    }

    if (player.destQ.length && !isClear(player,player.destQ[0],state.pets)) {
      const goal=player.destQ.at(-1);
      player.destQ=buildPath(player.x,player.y,goal.x,goal.y,state.pets);
    }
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

    if (pendingHouse && !player.destQ.length) {
      pendingHouse = false;
      if (Math.hypot(player.x - WISH_HOUSE.x, player.y - WISH_HOUSE.y) < 140) {
        mode = 'wishHouse';
        hintUntil = 0;
        return;
      }
    }

    // 抵近自动拾取捡拾物或驱散小团子
    if (pendingPickup && Math.hypot(player.x - pendingPickup.x, player.y - pendingPickup.y) < 62) {
      let res;
      const saved = commitAction(() => {
        res = ecosystem.tryCollectAt(player, pendingPickup);
        return !!(res && res.collected);
      }, ecosystem.checkpoint());
      pendingPickup = null;
      if (res && res.capped) {
        wxAdapter.showToast('今天捡满 10 件啦，留些给园友吧');
      } else if (saved) {
        fx.spawn('collectBurst', player.x, player.y, 1.1, 'park');
        wxAdapter.showToast(`捡到了 ${res.label}${res.credit ? '（心意 +1）' : ''}`);
      }
    }
    if (pendingBlob) {
      if (pendingBlob.state !== 'drift') {
        pendingBlob = null;
      } else if (Math.hypot(player.x - pendingBlob.x, player.y - pendingBlob.y) < 82) {
        const bx = pendingBlob.x;
        const by = pendingBlob.y;
        let res;
        const saved = commitAction(() => {
          res = ecosystem.disperseBlob(pendingBlob);
          return !!(res && res.dispersed);
        }, ecosystem.checkpoint());
        pendingBlob = null;
        if (saved) {
          fx.spawn('collectBurst', bx, by, 1.3, 'park');
          wxAdapter.showToast(res.dropped?'小团子散开了，礼物掉在原地':'小团子散开了，园子安静了一点');
        }
      }
    }
  }

  function drawTitle() {
    if (!imgCover) imgCover = wxAdapter.loadImage('assets/v65/cover.webp');
    ctx.fillStyle = '#f5eedc';
    ctx.fillRect(0, 0, view.w, view.h);

    if (wxAdapter.isImageReady(imgCover)) {
      const scale = Math.max(view.w / imgCover.width, (view.h * 0.52) / imgCover.height);
      const dw = imgCover.width * scale;
      const dh = imgCover.height * scale;
      ctx.drawImage(imgCover, (view.w - dw) / 2, 0, dw, dh);
    }

    const cardH = Math.min(316, view.h - view.safeBottom - view.menuBottom - 20);
    const cardY = Math.max(view.menuBottom + 4, view.h - view.safeBottom - cardH - 20);
    drawRoundRect(ctx, 20, cardY, view.w - 40, cardH, 20);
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
        if (state.avatar === item.key) return;
        commitAction(() => { state.avatar = item.key; });
      }, {
        bg: selected ? '#eef6e5' : '#fbf7ec',
        border: selected ? '#6f9c54' : '#ddd5be',
        borderWidth: selected ? 2.5 : 1.2,
      });

      const aImg = avatarImgs[item.key];
      if (wxAdapter.isImageReady(aImg)) {
        drawAvatarFrame(ctx, aImg, item.key, 'down_0', bx + colW / 2, by + 54, 48);
      }
      ctx.fillStyle = selected ? '#3f692b' : '#5e6855';
      ctx.font = '600 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(item.label, bx + colW / 2, by + 72);
    });

    addButton(40, cardY + 232, view.w - 80, 48, '进入星星小园', () => {
      if (!checkIn(true)) return;
      mode = 'park';
      preparePark();
      refreshExtraImages();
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
    ctx.fillStyle = '#c8d0aa';
    ctx.fillRect(0, 0, view.w, view.h);

    ctx.save();
    ctx.scale(ZOOM, ZOOM);
    ctx.translate(-cam.x, -cam.y);

    if (wxAdapter.isImageReady(imgPark)) {
      ctx.drawImage(imgPark, 0, 0, WORLD.w, WORLD.h);
    }

    const visible = p => p.x >= cam.x - 120 && p.x <= cam.x + vw() + 120 &&
      p.y >= cam.y - 100 && p.y <= cam.y + vh() + 160;
    const occ = new Map();
    for (const p of state.pets) {
      if (p.status !== 'memorial') continue;
      const pl = plotOf(p);
      if (pl) occ.set(pl.no, p);
    }

    const drawList = [];
    for (const pl of PLOTS) {
      if (visible(pl) && !occ.has(pl.no)) drawList.push({ y: pl.y, pl });
    }
    for (const pet of state.pets) {
      if (pet.status === 'memorial' && visible(pet)) drawList.push({ y: pet.y, pet });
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
          ctx.globalAlpha = selectedPlot === pl ? 1 : 0.68;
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

    ecosystem.drawWorldEntities(ctx, now, imgPickups, imgBlob, visible);

    // Cover the full exterior, including its roof, when it reaches the viewport.
    if (!imgWishExt && WISH_HOUSE.x + 195 >= cam.x && WISH_HOUSE.x - 195 <= cam.x + vw() &&
        WISH_HOUSE.y + 30 >= cam.y && WISH_HOUSE.y - 385 <= cam.y + vh() &&
        wxAdapter.ensureSubpackage('extras')) {
      imgWishExt = wxAdapter.loadImage('assets/v65/shrine-exterior.webp');
    }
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
      drawAvatarFrame(ctx, avImg, state.avatar, avKey, player.x, player.y + 16, 88);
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
      const nearPlayer = Math.abs(pet.x - player.x) < 80 && Math.abs(pet.y - player.y) < 120;
      const labelY = nearPlayer ? sy - 56 : sy + 32;
      ctx.font = '600 12px sans-serif';
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 3;
      ctx.strokeText(compactName(pet.name, 6), lx, labelY);
      ctx.fillStyle = '#3c5231';
      ctx.fillText(compactName(pet.name, 6), lx, labelY);
      if (isMine(state, pet)) {
        ctx.font = '600 11px sans-serif';
        ctx.strokeText('♥ 自家', lx, nearPlayer ? sy - 74 : sy - 58);
        ctx.fillStyle = '#d6544e';
        ctx.fillText('♥ 自家', lx, nearPlayer ? sy - 74 : sy - 58);
      }
    }

    // 顶部单排极简图标 HUD（避开右上角微信胶囊按钮，一排整齐排列）
    const topY = view.menuLeft < 252 ? view.menuBottom + 8 : view.safeTop + 6;
    const pillH = 34;
    const badgeW = 62;
    addButton(12, topY, badgeW, 48, '', () => { rewardsOpen = true; rewardsPage = 0; }, { radius: 17, bg: 'rgba(255, 250, 238, 0.9)' });
    icons.drawHeart(ctx, 29, topY + pillH / 2, 7.5, '#d95b55', true);
    ctx.fillStyle = '#3d4c34';
    ctx.font = '700 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.playerTotal >= 1000 ? Math.floor(state.playerTotal / 1000) + 'k' : String(state.playerTotal), 42, topY + pillH / 2 + 0.5);

    ctx.font = '600 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('背包', 43, topY + 40);

    const iconSize = 34;
    const gap = 8;
    let bx = 12 + badgeW + 10;

    addButton(bx-2, topY, iconSize+4, 48, '', () => {
      mode = 'map';
    }, {
      radius: 14,
      bg: 'rgba(255, 250, 238, 0.9)',
      caption: '地图', stacked:true, iconSize:10,
      drawIcon: (c, cx, cy, s, col) => icons.drawMapIcon(c, cx, cy, s, col),
    });
    bx += iconSize + gap;

    addButton(bx-2, topY, iconSize+4, 48, '', () => {
      const myPet = myHomePet(state);
      if (myPet) goToPet(myPet);
      else if (state.pets.some(p => isMine(state, p))) goToWish();
      else goToPlot(nearestPlot());
    }, {
      radius: 14,
      bg: 'rgba(255, 250, 238, 0.9)',
      caption: '小屋', stacked:true, iconSize:10,
      drawIcon: (c, cx, cy, s, col) => icons.drawHomeIcon(c, cx, cy, s, col),
    });
    bx += iconSize + gap;

    addButton(bx-2, topY, iconSize+4, 48, '', () => {
      const nextMuted = !(state.muted || state.musicOff);
      if (!commitAction(() => {
        state.muted = nextMuted;
        state.musicOff = false;
      })) return;
      audio.setMuted(state.muted);
      musicPending = !state.muted;
      refreshExtraImages();
      wxAdapter.showToast(state.muted ? '已静音' : '已开启背景音乐');
    }, {
      radius: 14,
      bg: 'rgba(255, 250, 238, 0.9)',
      caption: '音乐', stacked:true, iconSize:10,
      drawIcon: (c, cx, cy, s, col) => icons.drawMusicIcon(c, cx, cy, s, col, state.muted || state.musicOff),
    });
    bx += iconSize + gap;

    addButton(bx-2, topY, iconSize+4, 48, '', () => {
      saveModalOpen = !saveModalOpen;
    }, {
      radius: 14,
      bg: saveModalOpen ? '#eef6e5' : 'rgba(255, 250, 238, 0.9)',
      border: saveModalOpen ? '#6f9c54' : '#c9be9e',
      caption: '存档', stacked:true, iconSize:10,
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

  function findFirstFreePlot() {
    const used = new Set(state.pets.filter((p) => p.status === 'memorial').map((p) => p.plot));
    return PLOTS.find((pl) => !used.has(pl.no));
  }

  function triggerRainbowCeremony(pet, targetPlot) {
    const plot = targetPlot || findFirstFreePlot();
    if (!plot) { wxAdapter.showToast('园内没有空位，已保留预登记'); return; }
    // 转纪念先提交；写入失败时保留原界面，动画中退出也不会丢失登记。
    if (pet.status === 'prereg' && !commitAction(() => {
      pet.firstLightPending = true;
      pet.status = 'memorial';
      pet.stoneTier = Math.max(pet.stoneTier || 0, unlockedTier(state));
      pet.plot = plot.no;
      pet.x = plot.x;
      pet.y = plot.y;
    })) return;
    cancelRoute();
    guide = false;
    mode = 'park';
    saveModalOpen = false;
    regModalOpen = false;
    selectedPlot = null;
    ceremony = createCeremony(pet, plot, () => {
      ceremony = null;
      selectedPet = pet;
      player.x = plot.x;
      player.y = plot.y + 56;
      player.destQ = [];
      fx.spawn('blessing', plot.x, plot.y, 1.5, 'park');
      wxAdapter.showToast(`${pet.name} 已住进 ${plot.no} 号纪念石`);
    });
  }

  function drawRegModal() {
    ctx.fillStyle = 'rgba(28, 36, 26, 0.5)';
    ctx.fillRect(0, 0, view.w, view.h);
    buttons.push({ x: 0, y: 0, w: view.w, h: view.h, onClick: () => { regModalOpen = false; } });

    const mw = view.w - 28;
    const mh = 374;
    const mx = 14;
    const my = Math.max(view.menuBottom + 8, (view.h - mh) / 2);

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

    REG_SPECIES.forEach((sp, idx) => {
      const row = idx < 6 ? 0 : 1;
      const col = idx - row*6;
      const tabCols = row ? REG_SPECIES.length-6 : 6;
      const tabW = (mw - 32 - (tabCols - 1)*5) / tabCols;
      const active = regForm.species === sp.key;
      addButton(mx + 16 + col * (tabW + 5), my + 94 + row * 30, tabW, 29, sp.label, () => {
        regForm.species = sp.key;
      }, {
        radius: 8,
        fontSize: 12,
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
      if (val !== null) regForm.line = val;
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
      if (state.pets.filter(p=>isMine(state,p)).length>=2) {
        wxAdapter.showToast('每位玩家可登记两位宝贝，两个名额已用完');
        return;
      }
      const name = (regForm.name || '').trim();
      if (!name) {
        wxAdapter.showToast('请先输入宝贝的名字');
        return;
      }
      const pl = regForm.plot || findFirstFreePlot();
      if (!regForm.prereg && (!pl || state.pets.some(p => p.status === 'memorial' && p.plot === pl.no))) {
        wxAdapter.showToast('这个位置已被使用，请重新选择');
        return;
      }
      if (regForm.birthday) {
        const date = new Date(regForm.birthday + 'T00:00:00Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(regForm.birthday) || !Number.isFinite(date.getTime()) ||
            date.toISOString().slice(0, 10) !== regForm.birthday || regForm.birthday > todayStr()) {
          wxAdapter.showToast('请填写有效生日，如 2020-05-01');
          return;
        }
      }
      const pet = mkPet(
        name,
        regForm.species || 'cat',
        regForm.prereg ? 'prereg' : 'memorial',
        '#d9a45b',
        regForm.prereg ? -999 : pl.x,
        regForm.prereg ? -999 : pl.y,
        regForm.birthday ? `生日 ${regForm.birthday}` : '思念长存',
        regForm.line || '永远记得你的样子。',
        true
      );
      pet.birthday = regForm.birthday || '';
      pet.coat = pet.species==='other' ? '' : DEFAULT_COAT[pet.species] || DEFAULT_COAT.cat;
      // Only new registrations opt in. Never infer eligibility for legacy saves.
      if (pet.species === 'cat') pet.firstPhotoCoatPending = true;
      furnishOf(pet);
      if (!commitAction(()=>{
        state.pets.push(pet);
        state.myPetId=pet.id;
        state.inv.toy+=1;
        pet.firstLightPending=!regForm.prereg;
        if (!regForm.prereg) {
          pet.plot=pl.no;
          pet.stoneTier=unlockedTier(state);
        }
      })) return;
      regModalOpen = false;
      guide = false;
      if (regForm.prereg) {
        wishSelectedPetId = pet.id;
        selectedPlot = null;
        mode = 'wishHouse';
        wxAdapter.showToast(`${name} 已预登记进心愿小屋`);
      } else {
        triggerRainbowCeremony(pet, pl);
      }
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
    const mh = 246;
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
    ctx.fillStyle = '#33482b';
    ctx.font = '700 16px sans-serif';
    ctx.fillText('园子存档', mx + 18, my + 30);

    ctx.fillStyle = '#6c7660';
    ctx.font = '400 12px sans-serif';
    ctx.fillText(fit(describeSave(state), mw - 36), mx + 18, my + 58);
    ctx.fillText(fit('备份含照片和寄语，请妥善保管剪贴板', mw - 36), mx + 18, my + 78);

    const bw = (mw - 48) / 2;
    const by = my + 106;
    addButton(mx + 18, by, bw, 56, '', async () => {
      if (state.pets.some(p => p.photoPath || p.photo) &&
          !await wxAdapter.showConfirm('复制含照片的存档？', '本机照片和寄语将一并复制到剪贴板。请只粘贴到你信任的地方。')) return;
      const ok = await wxAdapter.exportSaveToClipboard(state).catch(() => false);
      wxAdapter.showToast(ok ? '存档已复制到剪贴板' : '复制失败，请检查照片和剪贴板权限');
      if (ok) saveModalOpen = false;
    }, {
      bg: '#eef7e7',
      border: '#8cb76f',
      iconSize: 12, caption: '导出',
      drawIcon: (c, cx, cy, s, col) => icons.drawSaveIcon(c, cx, cy, s, col),
    });

    addButton(mx + 30 + bw, by, bw, 56, '', () => {
      return handleImportFromClipboard();
    }, {
      bg: '#fff4d6',
      border: '#dfb95e',
      iconSize: 12, caption: '导入',
      drawIcon: (c, cx, cy, s, col) => icons.drawImportIcon(c, cx, cy, s, col),
    });
    addButton(mx + 18, my + 178, mw - 36, 42, '恢复上一次导入前的园子', () =>
      handleImportFromClipboard(true), { bg: '#f4eedb', fontSize: 12 });
  }

  function enterHouse(pet) {
    if (!commitAction(() => {
      furnishOf(pet);
      pet.counts.visits += 1;
    })) return false;
    activePet = pet;
    roomSoul = createRoomSoul();
    coatModalOpen = false;
    coatSpeciesTab = pet.species === 'other' ? 'rabbit' : pet.species || 'cat';
    mode = 'house';
    return true;
  }

  function drawBottomActionBar() {
    const barH = 104;
    const barY = view.h - view.safeBottom - barH - 12;

    if ((selectedPet || selectedPlot) && player.destQ.length) {
      const dest = selectedPet ? compactName(selectedPet.name, 8) : selectedPlot.no + ' 号空位';
      addButton(24, barY + 46, view.w - 48, 44, '正前往 ' + dest + '  ·  取消', () => {
        cancelRoute();
        selectedPet = selectedPlot = null;
      }, { radius: 22 });
      return;
    }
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
      ctx.fillText(fit(`${pet.name} · 一园 ${pet.plot || '-'} 号纪念石`, view.w - (isMine(state,pet)?128:62)), 28, barY + 26);

      ctx.fillStyle = '#6c7660';
      ctx.font = '400 12px sans-serif';
      ctx.fillText(fit(`星灯 ${pet.counts.starLamp} · 鲜花 ${pet.counts.flower}   ${pet.dates || ''}`, view.w - 62), 28, barY + 46);

      if (isMine(state,pet)) addButton(view.w-92,barY+8,64,37,'石材',()=>{
        detail={type:'tier',pet};
      },{radius:17,bg:'#f3ecd7',fontSize:12});
      const bw = (view.w - 68) / 3;
      const by = barY + 56;
      addButton(24, by, bw, 36, '', () => {
        if (!lightOrFlower(pet,'starLamp')) return;
        fx.spawn('blessing', pet.x, pet.y - 12, 1.2, 'park');
        wxAdapter.showToast(`已为 ${pet.name} 点亮一盏星灯`);
      }, {
        bg: '#fff3cf',
        border: '#e0be66',
        iconSize: 12,
        caption: pet.firstLightPending?'首灯免费':'点灯', drawIcon: (c, cx, cy, s, col) => icons.drawLampIcon(c, cx, cy, s, col),
      });

      addButton(34 + bw, by, bw, 36, '', () => {
        if (!lightOrFlower(pet,'flower')) return;
        wxAdapter.showToast(`为 ${pet.name} 留下一束鲜花`);
      }, {
        bg: '#fceef2',
        border: '#e2b2c0',
        iconSize: 12,
        caption: '献花', drawIcon: (c, cx, cy, s, col) => icons.drawFlowerIcon(c, cx, cy, s, col),
      });

      addButton(44 + bw * 2, by, bw, 36, '', () => {
        enterHouse(pet);
      }, {
        bg: '#6f9c54',
        border: '#598241',
        color: '#ffffff',
        iconSize: 12,
        caption: '进屋', drawIcon: (c, cx, cy, s, col) => icons.drawDoorIcon(c, cx, cy, s, col),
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
      ctx.fillText('登记后可以进屋探望，也可以先预登记。', 28, barY + 48);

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
        caption: '登记', drawIcon: (c, cx, cy, s, col) => icons.drawPlusIcon(c, cx, cy, s, col),
      });
      return;
    }
    if (guide) {
      const y = view.h - view.safeBottom - 108;
      drawRoundRect(ctx, 16, y, view.w - 32, 94, 18);
      ctx.fillStyle = 'rgba(255, 251, 241, .96)';
      ctx.fill();
      ctx.fillStyle = '#354f31';
      ctx.font = '600 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('点地面散步，或给小动物找个家', view.w / 2, y + 23);
      const width = (view.w - 66) / 2;
      addButton(28, y + 40, width, 42, '选个空位', () => goToPlot(nearestPlot()),
        {bg: '#507945', border: '#456a3b', color: '#fff', radius: 21});
      addButton(38 + width, y + 40, width, 42, '去心愿小屋', goToWish, {radius: 21});
    }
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

    const all = getSpeciesCoats(coatSpeciesTab);
    const cols = view.w < 360 ? 5 : 6;
    const pageSize = cols * 4;
    const pages = Math.ceil(all.length / pageSize);
    coatPage = clamp(coatPage, 0, pages - 1);
    const coats = all.slice(coatPage * pageSize, (coatPage + 1) * pageSize);
    const step = (mw - 26) / cols;
    const rowsH = (mh - 174) / 4;
    const cell = Math.min(54, step - 5, rowsH - 4);
    const gridY = my + 114;
    coats.forEach((item, idx) => {
      const cx = mx + 13 + (idx % cols + 0.5) * step - cell / 2;
      const cy = gridY + Math.floor(idx / cols) * rowsH;
      const selected = pet.coat === item.key;
      addButton(cx, cy, cell, cell, '', () => {
        if (!roomAsset(img)) return;
        const oldSpecies = pet.species;
        if (!commitAction(() => {
          pet.species = coatSpeciesTab;
          pet.coat = item.key;
          pet.pack = '';
          pet.customCoat = true;
          delete pet.firstPhotoCoatPending;
          if (oldSpecies !== pet.species) { pet.breed=''; syncSpeciesFurnish(pet); }
        })) return;
        if (oldSpecies !== pet.species) roomSoul=createRoomSoul();
        wxAdapter.showToast('已换为' + item.label);
      }, { radius: 12, bg: selected ? '#e4f1d7' : '#f6f0e3',
        border: selected ? '#49783f' : '#e2d8c2', borderWidth: selected ? 2.5 : 1 });
      const img = wxAdapter.ensureSubpackage('coats') && wxAdapter.loadImage('assets/v65/coats/' + item.key + '.webp');
      const pack = COATPACKS[item.key];
      const rect = pack.stand || pack.front || pack.side0;
      if (wxAdapter.isImageReady(img) && rect) {
        const [x, y, w, h] = rect;
        const scale = (cell - 7) / Math.max(w, h);
        ctx.drawImage(img, x, y, w, h, cx + (cell - w * scale) / 2, cy + (cell - h * scale) / 2, w * scale, h * scale);
      } else {
        ctx.fillStyle = item.hex;
        ctx.beginPath();
        ctx.arc(cx + cell / 2, cy + cell / 2, cell / 4, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    const bottom = my + mh - 52;
    if (pages > 1) {
      addButton(mx + 14, bottom, 70, 38, '上一页', () => { coatPage = (coatPage + pages - 1) % pages; });
      addButton(mx + mw - 84, bottom, 70, 38, '下一页', () => { coatPage = (coatPage + 1) % pages; });
    }
    ctx.textAlign = 'center';
    ctx.font = '600 12px sans-serif';
    ctx.fillStyle = '#405736';
    ctx.fillText(`${coatPage + 1} / ${pages}  ·  ${all.length} 种`, view.w / 2, bottom + 20);
  }

  function roomAsset(img) {
    if (wxAdapter.isImageReady(img)) return true;
    wxAdapter.retryImage(img);
    wxAdapter.showToast('素材正在加载，请稍后再试');
    return false;
  }

  function lightOrFlower(pet,key) {
    const free=key==='starLamp' && pet.firstLightPending===true;
    if (!free && !state.inv[key]) {
      wxAdapter.showToast((key==='flower'?'鲜花':'星灯')+'用完了，去背包领取物资吧');
      return false;
    }
    return commitAction(()=>{
      if (free) pet.firstLightPending=false; else state.inv[key]--;
      pet.counts[key]++;grantCredit(state,1);
    });
  }

  function care(pet,kind) {
    if (kind==='play' && !pet.offerings.length && !state.inv.toy) {
      wxAdapter.showToast('还没有玩具，去园子里捡一件吧');return;
    }
    const day=todayStr(), d=pet.daily;
    const counted=d.d!==day || d[kind]<3;
    if (counted && !commitAction(()=>{
      if (pet.daily.d!==day) pet.daily={d:day,play:0,pray:0};
      pet.daily[kind]++;
      if (kind==='pray') {pet.counts.pray++;pet.counts.wish++;}
      else pet.counts.interact++;
      grantCredit(state,1);
    })) return;
    detail=null;
    if (kind==='play' && pet.offerings.length) {
      roomSoul.toyIndex=(roomSoul.toyIndex+1)%pet.offerings.length;
      roomSoul.mode='toToy';
    } else fx.spawn('blessing',roomSoul.x,roomSoul.y-60,1.25,'house');
    wxAdapter.showToast(counted?(kind==='play'?'陪它玩了一会儿':'送出一份心愿'):'今天已记满 3 次，还可以继续陪伴');
  }

  function wishOptions(pet) {
    return pet && pet.status === 'memorial'
      ? ['想你了','愿你安宁','愿你有光','谢谢陪伴']
      : ['健健康康','平平安安','长命百岁','天天开心'];
  }
  function wishMessage(pet,wish) {
    return pet.status === 'memorial' ? '对'+pet.name+'说：「'+wish+'」' : '愿'+pet.name+wish;
  }

  function drawDetail() {
    const {type,pet}=detail;
    const tier=type==='tier', blessing=type==='blessing';
    const day=pet.daily.d===todayStr()?pet.daily:{play:0,pray:0};
    const title=tier?'纪念石材质':blessing?'选一句祝福':'陪伴'+pet.name;
    const desc=tier?'已签到 '+state.checkin.total+' 天 · 选中后自动保存':
      blessing?'每天可以送一句祝福':'今日陪玩 '+day.play+'/3  ·  心愿 '+day.pray+'/3';
    const dismiss=()=>{detail=null;};
    const entries=tier?TIER_NAMES.map((name,i)=>{
      const locked=i>unlockedTier(state);
      return {label:locked?name+' · '+TIER_REQ[i]+'天':name,active:i===pet.stoneTier,locked,click:()=>{
        if (locked) {wxAdapter.showToast('签到满 '+TIER_REQ[i]+' 天解锁');return;}
        if (commitAction(()=>{pet.stoneTier=i;})) dismiss();
      }};
    }):blessing?wishOptions(pet).map(wish=>({label:wish,click:()=>{
      if (!wishOptions(pet).includes(wish)) return;
      if (pet.lastWishDate===todayStr()) {dismiss();return;}
      if (!commitAction(()=>{
        pet.lastWishDate=todayStr();pet.blessWish=wish;
        pet.counts.bless++;pet.counts.wish++;grantCredit(state,1);
      })) return;
      dismiss();wxAdapter.showToast(wishMessage(pet,wish));
    }})):[
      {label:'陪它玩',click:()=>care(pet,'play')},
      {label:'心愿祝福',click:()=>care(pet,'pray')},
      {label:pet.firstLightPending?'首灯免费':'点灯',click:()=>{if(lightOrFlower(pet,'starLamp')) {dismiss();wxAdapter.showToast('为它点亮了星灯');}}},
      {label:'献花',click:()=>{if(lightOrFlower(pet,'flower')) {dismiss();wxAdapter.showToast('为它留了一束花');}}}
    ];
    const w=Math.min(view.w-32,376), h=145+Math.ceil(entries.length/2)*54;
    const x=(view.w-w)/2,y=(view.h+view.menuBottom-view.safeBottom-h)/2;
    buttons=[{x:0,y:0,w:view.w,h:view.h,onClick:dismiss},{x,y,w,h,onClick:()=>{}}];
    ctx.fillStyle='rgba(33,48,32,.52)';ctx.fillRect(0,0,view.w,view.h);
    drawRoundRect(ctx,x,y,w,h,20);ctx.fillStyle='#fffaee';ctx.fill();
    ctx.textAlign='center';ctx.fillStyle='#394e35';ctx.font='700 19px sans-serif';
    ctx.fillText(fit(title,w-32),view.w/2,y+32);
    ctx.fillStyle='#746347';ctx.font='13px sans-serif';ctx.fillText(desc,view.w/2,y+61);
    const bw=(w-46)/2;
    entries.forEach((item,i)=>addButton(x+18+i%2*(bw+10),y+82+Math.floor(i/2)*54,bw,44,item.label,item.click,
      {radius:13,bg:item.active?'#527643':item.locked?'#efeada':i%2?'#fff1d4':'#eaf1da',color:item.active?'#fff':item.locked?'#807962':'#354b32'}));
    addButton(x+18,y+h-55,w-36,40,'返回',dismiss,{radius:18,bg:'#fffdf6'});
  }

  function closeLayout(save) {
    if (!layoutDraft || !activePet || !isMine(state,activePet)) return;
    if (save) {
      const old={furnish:activePet.furnish,offerings:activePet.offerings};
      activePet.furnish=layoutDraft.pet.furnish;
      activePet.offerings=layoutDraft.pet.offerings;
      if (!wxAdapter.writeSave(state)) {
        Object.assign(activePet,old);
        wxAdapter.showToast('未能保存，已保留布置预览');
        return;
      }
      roomSoul=createRoomSoul();
      wxAdapter.showToast('小屋已重新布置');
    }
    layoutDraft=layoutTap=null;
  }

  function drawHouse(now) {
    const { imgRoomActions, imgBowl, imgOfferings, imgOutfit } = houseAssets;
    if (layoutDraft) {
      layoutTap=drawLayout(ctx,view,houseAssets,layoutDraft,now,addButton,closeLayout,drawRoundRect);
      return;
    }
    const pet = activePet || state.pets[0];
    const mid = view.w / 2;
    const topY = view.menuBottom + 6;
    const bottom = view.h - view.safeBottom;
    const span = bottom - topY;
    const tall = span >= view.w + 254;
    const header = tall ? 68 : 46;
    const side = Math.min(view.w - (tall ? 18 : 10), Math.max(90, span - header - (tall ? 191 : 138)));
    const ry = topY + header, rx = mid - side / 2;
    const roomBase = ry + side;
    const footer = bottom - roomBase;
    const paper=ctx.createLinearGradient(0,0,0,view.h);
    paper.addColorStop(0,'#e6edda'); paper.addColorStop(.42,'#fbf2db'); paper.addColorStop(1,'#fff9eb');
    ctx.fillStyle=paper; ctx.fillRect(0,0,view.w,view.h);
    const text = (label,x,y,font,color,width) => {
      ctx.font=font; ctx.textAlign='center';ctx.fillStyle=color;
      ctx.fillText(width?fit(label,width):label,x,y);
    };
    addButton(11, topY, 39, 39, '', () => {
      coatModalOpen = false;
      mode = 'park';
    }, {
      radius: 20, border:'#b9c7a3', bg:'#fffcf0', iconSize: 11,
      drawIcon: (c, cx, cy, s, col) => icons.drawBackIcon(c, cx, cy, s, col),
    });

    const sp = REG_SPECIES.find(s => s.key === pet.species);
    const identity = [sp && sp.label, pet.species==='other' ? '通用形象' : COAT_LABEL[pet.coat || DEFAULT_COAT[pet.species]], pet.outfit,
      pet.birthday && pet.birthday+' 生日'].filter(Boolean).join('  ·  ');
    const ownRoom=isMine(state,pet);
    addButton(56,topY,49,38,'互动',()=>{ detail={type:'care',pet}; },
      {radius:19,bg:'#fff9eb',border:'#c1bd9d',fontSize:12});
    text(pet.name+'的小屋',ownRoom?mid+18:mid+43,topY+(tall?16:20),tall?'700 19px sans-serif':'700 17px sans-serif','#384f34',view.w-(ownRoom?188:132));
    if (isMine(state,pet)) {
      addButton(view.w-67,topY,56,38,'布置',()=>{
        if (!roomAsset(houseAssets.imgFurn) || !roomAsset(imgOfferings)) return;
        layoutDraft=openLayout(pet);
      },{radius:19,bg:'#fffbee',border:'#bac8a6',fontSize:13});
    }
    if (tall) text(identity || '花园里的家',mid,topY+43,'500 12px sans-serif','#536846',view.w-60);

    // 画框内完整展示正方形插画；短屏只收起次级说明，不裁掉餐区和前排玩具。
    drawRoundRect(ctx,rx-1,ry+3,side+2,side+2,19);
    ctx.fillStyle='rgba(130,84,29,.15)';ctx.fill();
    roomViewport = {x:rx,y:ry,w:side,h:side};
    ctx.save();
    drawRoundRect(ctx,rx,ry,side,side,18);ctx.clip();
    ctx.translate(rx,ry);
    ctx.scale(side/ROOM_W,side/ROOM_H);
    const plan=drawRoomProps(ctx,pet,now,houseAssets,roomSoul);
    drawHousePetInRoom(ctx,pet,roomSoul,now,houseAssets);
    drawNearProps(ctx,pet,roomSoul,now,houseAssets,plan);
    fx.draw(ctx, 'house', 0, 0);
    ctx.restore();
    drawRoundRect(ctx,rx,ry,side,side,18);
    ctx.lineWidth=1.2;ctx.strokeStyle='#cbab73';ctx.stroke();

    const toy = plan.toys.find(t=>t.index===roomSoul.toyIndex);
    const activeToy = toy ? OFF_NAMES[toy.id] : '玩具';
    const actions = {toBowl:'正跑向食盆', eat:'在吃小零食', toDrink:'去喝水了', drink:'在喝水',
      sleep:'睡着了，做个好梦', play:'在玩'+(plan.A?FURN_ITEMS[plan.A.id].name:'玩具'),
      toBed:'准备休息', toFurn:'去玩耍了', toy:'在玩'+activeToy, toToy:'正跑向'+activeToy, walk:'在小屋里散步'};
    const status = actions[roomSoul.mode] || (plan.toys.length?'点点玩具，陪它玩一会儿':'点点食盆、水盆或家具，陪它玩一会儿');
    const mine = isMine(state, pet);
    const btnCount=mine?6:2;
    const roomy = footer>=207;
    const gap=view.w<350?4:6;
    const margin=roomy?13:8;
    const bw=(view.w-2*margin-(btnCount-1)*gap)/btnCount;
    const bh=roomy?Math.min(82,footer*.32):Math.min(64,footer*.385);
    const by=bottom-bh-(roomy?18:8);
    let bx=margin;
    const toyCount=pet.offerings.length;
    const space=by-roomBase;
    const statusY=roomBase+(roomy?space*.18:space*.2);
    text(status,mid,statusY,roomy?'600 14px sans-serif':'600 12px sans-serif','#455f39',view.w-60);
    const accent = Math.min(mid-17,ctx.measureText(status).width/2+16);
    for(const sign of [-1,1]) icons.drawSparkleIcon(ctx,mid+sign*accent,statusY,5,'#b88135');
    text('“'+(pet.line||'一直在花园里等你来看我。')+'”',mid,roomBase+space*(roomy?.42:.46),
      roomy?'500 14px sans-serif':'400 12px sans-serif','#705437',view.w-38);
    const inventory='粮食 '+state.inv.food+'   ·   玩具 '+state.inv.toy;
    const stats='喂食 '+pet.counts.fed+'   ·   玩具 '+toyCount+'/6   ·   探望 '+pet.counts.visits;
    if (roomy) {
      const barY=roomBase+space*.66;
      text(stats,mid,barY,'500 13px sans-serif','#536046',view.w-44);
      const y=roomBase+space*.87;
      ctx.strokeStyle='#dac8a1';ctx.lineWidth=1;
      const length=Math.max(0,mid-110);
      for (const x of [20,view.w-20-length]) {ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+length,y);ctx.stroke();}
      text('背包剩余   '+inventory,mid,y,'500 12px sans-serif','#746446',view.w-48);
    } else {
      text(stats,mid,roomBase+space*.69,'500 11px sans-serif','#55694c',view.w-24);
      text('背包剩余   '+inventory,mid,roomBase+space*.885,'500 11px sans-serif','#6e5d40',view.w-24);
    }
    function action(i,onClick,opts) {
      const x=bx;
      const art=wxAdapter.isImageReady(imgRoomActions);
      const sideIcon=Math.min(bw-4,bh*.68,55);
      addButton(x,by,bw,bh,'',onClick,{bg:i===0?'#faedcb':i===1?'#eef3db':'#fffcf2',
        border:i===0?'#d3ab61':i===1?'#a6b980':'#dfcdab', borderWidth:1.15,radius:Math.min(bw*.3,15)});
      const cx=x+bw/2, cy=by+bh*.365;
      if (art) ctx.drawImage(imgRoomActions,(i%3)*128,Math.floor(i/3)*128,128,128,cx-sideIcon/2,cy-sideIcon/2,sideIcon,sideIcon);
      else opts.drawIcon(ctx,cx,cy,11,'#435439');
      text(opts.caption,cx,by+bh*.806,roomy?'600 13px sans-serif':'600 11px sans-serif','#494931');
      bx+=bw+gap;
    }

    // [1] 放一份粮（填满食盆并唤宠物去吃）
    action(0, () => {
      if (!roomAsset(imgBowl)) return;
      if (pet.bowl >= 3) { wxAdapter.showToast('食盆已满，让它先吃一点吧'); return; }
      if (!state.inv.food) {wxAdapter.showToast('粮食用完了，去园里捡拾补充吧');return;}
      if (!commitAction(()=>{
        state.inv.food--;pet.counts.fed++;pet.bowl++;
        grantCredit(state,1);
      })) return;
      roomSoul.mode = 'toBowl';
      wxAdapter.showToast(`${pet.name} 跑去食盆开心地吃小零食`);
    }, {
      caption: '喂食', drawIcon: (c, cx, cy, s, col) => icons.drawBowlIcon(c, cx, cy, s, col),
    });

    // [2] 放玩具（线团/玩具鼠/金铃铛/小篮子摆在地板上）
    action(1, () => {
      if (!roomAsset(imgOfferings)) return;
      // 地板摆满或背包空时，轮流玩现有摆件，不再扣库存或增加摆放奖励。
      if (toyCount >= 6 || (toyCount > 0 && !state.inv.toy)) {
        roomSoul.toyIndex = (roomSoul.toyIndex + 1) % toyCount;
        roomSoul.mode = 'toToy';
        wxAdapter.showToast('一起玩' + OFF_NAMES[pet.offerings[roomSoul.toyIndex].kind] + '吧');
        return;
      }
      if (!state.inv.toy) {wxAdapter.showToast('玩具用完了，去园里捡拾补充吧');return;}
      let res;
      if (!commitAction(()=>{
        state.inv.toy--;res=addFloorToy(pet);pet.counts.interact++;grantCredit(state,1);
      })) return;
      roomSoul.toyIndex = pet.offerings.length-1;
      roomSoul.mode = 'toToy';
      wxAdapter.showToast('在地板摆上了'+res.label);
    }, {
      caption: '玩具', drawIcon: (c, cx, cy, s, col) => icons.drawToyIcon(c, cx, cy, s, col),
    });

    if (mine) {
      // [3] 品种与花色
      action(2, () => {
        coatSpeciesTab = pet.species==='other' ? 'rabbit' : pet.species || 'cat';
        const i = getSpeciesCoats(coatSpeciesTab).findIndex(q => q.key === pet.coat);
        coatPage = Math.floor(Math.max(i, 0) / (view.w < 360 ? 20 : 24));
        coatModalOpen = true;
      }, {
        caption: '花色', drawIcon: (c, cx, cy, s, col) => icons.drawPaletteIcon(c, cx, cy, s, col),
      });

      // [4] 配饰换装
      action(3, () => {
        if (!roomAsset(imgOutfit)) return;
        if (!state.inv.clothes && !pet.outfit) { wxAdapter.showToast('还没有配饰，去园里捡拾吧'); return; }
        const curIdx = OUTFIT_LIST.indexOf(pet.outfit || '');
        const nextOutfit = OUTFIT_LIST[(curIdx + 1) % OUTFIT_LIST.length];
        if (!commitAction(()=>{pet.outfit=nextOutfit;})) return;
        wxAdapter.showToast(nextOutfit ? `已戴上：${nextOutfit}（可重复使用）` : '已取下配饰');
      }, {
        caption: '配饰', drawIcon: (c, cx, cy, s, col) => icons.drawBowIcon(c, cx, cy, s, col),
      });

      // [5] 切换基础 / 进阶家具套
      action(4, () => {
        if (!roomAsset(houseAssets.imgFurn)) return;
        let styleName;
        if (!commitAction(()=>{styleName=cycleFurnishStyle(pet);})) return;
        if (['sleep','play','toFurn','toBed'].includes(roomSoul.mode)) roomSoul=createRoomSoul();
        wxAdapter.showToast(`小屋已换上${styleName}`);
      }, {
        caption: '家具', drawIcon: (c, cx, cy, s, col) => icons.drawFurnIcon(c, cx, cy, s, col),
      });


    }

    // Only the owner can change the photo.
    if (mine) action(5, async () => {
      try {
        let suggestion = null;
        const savedPath = await wxAdapter.pickAndSavePhoto(wantsFirstCatCoat(pet)
          ? (ctx, w, h) => { suggestion = sampleFirstCatCoat(ctx, w, h); } : null);
        if (!state.pets.includes(pet)) { wxAdapter.discardNewPhoto(savedPath); return; }
        const apply = suggestion && wantsFirstCatCoat(pet);
        if (!commitAction(() => {
          pet.photoPath = savedPath;
          if (apply) pet.coat = suggestion;
          delete pet.firstPhotoCoatPending;
        })) {
          wxAdapter.discardNewPhoto(savedPath);
          wxAdapter.showToast('照片保存失败，已保留原照片');
          return;
        }
        wxAdapter.showToast(apply ? '已按照片主色预选，可在花色里改' : '照片已挂进小屋墙面相框');
      } catch (e) {
        wxAdapter.showToast(/cancel/i.test(String(e && e.errMsg)) ? '已取消选图' : '读取或保存照片失败，请检查权限和空间');
      }
    }, {
      caption: '照片', drawIcon: (c, cx, cy, s, col) => icons.drawCameraIcon(c, cx, cy, s, col),
    });

    if (coatModalOpen) {
      drawCoatModal(pet);
    }
  }

  function drawWishHouse(now) {
    ctx.fillStyle = '#f4ead2';
    ctx.fillRect(0, 0, view.w, view.h);

    const compact=view.h-view.safeBottom-view.menuBottom<560;
    const panelY = view.h - view.safeBottom - (compact?124:166);
    const imgTop = view.menuBottom + 54;
    const roomSpace=panelY-imgTop;
    let imgH = Math.max(34,Math.min(view.h*.36,roomSpace-(compact?171:185)));
    let picture=null;
    if (wxAdapter.isImageReady(imgWishRoom)) {
      const scale = Math.min(view.w / imgWishRoom.width, imgH / imgWishRoom.height);
      const dw = imgWishRoom.width * scale;
      const dh = imgWishRoom.height * scale;
      imgH = dh;
      picture={x:(view.w-dw)/2,w:dw};
      ctx.save();
      drawRoundRect(ctx,picture.x,imgTop,dw,dh,14);ctx.clip();
      ctx.drawImage(imgWishRoom,picture.x,imgTop,dw,dh);
      ctx.restore();
    }

    const topY = view.menuBottom + 6;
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

    const gapBelow=panelY-imgTop-imgH;
    const wallY = imgTop + imgH + (gapBelow>=222?42:9);
    const cols = 4;
    const gap = 8;
    const cardW = (view.w - 32 - (cols - 1) * gap) / cols;
    const cardH = compact ? Math.max(28,Math.min(34,Math.floor((gapBelow-66)/3))) : 38;
    const ordered = state.pets.filter(p => isMine(state,p)).concat(state.pets.filter(p => !isMine(state,p)));
    const pages = Math.ceil(ordered.length / 12);
    const selected = ordered.findIndex(p => p.id === wishSelectedPetId);
    wishPage = selected >= 0 ? Math.floor(selected / 12) : 0;
    const shownPets = ordered.slice(wishPage * 12, wishPage * 12 + 12);
    if (selected < 0 && shownPets.length) wishSelectedPetId = shownPets[0].id;
    const selWishPet = shownPets.find((p) => p.id === wishSelectedPetId) || shownPets[0];

    const lit=state.wishHouseDate===todayStr();
    if (picture) wishShelf(ctx,shownPets,selWishPet,picture.x,imgTop,picture.w,imgH,
      buttons,id=>{wishSelectedPetId=id;},lit,now);
    if (gapBelow>=222) {
      ctx.font='600 13px sans-serif';ctx.fillStyle=lit?'#8b561f':'#586743';
      ctx.fillText(lit?'今日星灯已点亮，祝福送到了每一间小屋':'点点架上的小伙伴，送它一句祝福',view.w/2,wallY-21);
    }
    if (shownPets.length===0) {
      ctx.font='500 14px sans-serif';ctx.fillStyle='#586743';
      ctx.fillText('去园子里为小伙伴安个家吧',view.w/2,wallY+40);
    }
    shownPets.forEach((p, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = 16 + c * (cardW + gap);
      const cy = wallY + r * (cardH + 6);
      const active = selWishPet && selWishPet.id === p.id;
      // 保留名字尾部的编号或昵称差异。登记状态在下方完整显示。
      const letters=Array.from(p.name);
      const limit=cardW<72?4:6;
      const title = letters.length<=limit ? p.name :
        letters.slice(0,limit-3).join('')+'…'+letters.slice(-2).join('');
      addButton(cx, cy, cardW, cardH, title, () => {
        wishSelectedPetId = p.id;
      }, {
        radius: 10,
        fontSize: cardW<72?11:12,
        bg: active ? '#eef6e5' : '#fffbf1',
        border: active ? '#6f9c54' : '#d7cda9',
        borderWidth: active ? 2 : 1.2,
      });
      if (p.status==='prereg') {
        ctx.fillStyle='#b47939';ctx.beginPath();ctx.arc(cx+cardW-7,cy+7,2.5,0,Math.PI*2);ctx.fill();
      }
    });

    if (pages > 1) {
      const py = wallY + 3*cardH + (compact?16:20);
      ctx.fillStyle='#435834';
      addButton(16, py, 80, 38, '上一页', () => { wishSelectedPetId = ordered[((wishPage + pages - 1) % pages) * 12].id; });
      addButton(view.w - 96, py, 80, 38, '下一页', () => { wishSelectedPetId = ordered[((wishPage + 1) % pages) * 12].id; });
      ctx.font = '600 13px sans-serif';
      ctx.fillText(`${wishPage + 1} / ${pages}`, view.w / 2, py + 19);
    }
    drawRoundRect(ctx, 16, panelY, view.w - 32, compact?114:148, 18);
    ctx.fillStyle = 'rgba(255, 251, 241, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#dfd5b8';
    ctx.stroke();

    if (selWishPet) {
      const statusText = selWishPet.status === 'prereg' ? '还在身边陪伴（预登记）' : '住在星星小园';
      ctx.fillStyle = '#3a4c30';
      ctx.font = '700 14px sans-serif';
      ctx.fillText(fit(`${selWishPet.name} · ${statusText}`, view.w - 58), view.w / 2, panelY + (compact?19:32));
      ctx.fillStyle = '#5d6b50';
      ctx.font = '400 12px sans-serif';
      ctx.fillText(
        fit('祝福 '+(selWishPet.counts.bless||0)+' 句 · 暖光 '+(selWishPet.counts.incense||0)+' 次 · 信物 '+selWishPet.keepsakes.length+' 件',view.w-52),
        view.w / 2,
        panelY + (compact?40:56)
      );
    }

    if (!selWishPet) {
      addButton(32,panelY+51,view.w-64,46,'回到园子',()=>{mode='park';guide=true;});
      return;
    }
    const isPrereg = selWishPet && isMine(state, selWishPet) && selWishPet.status === 'prereg';
    const bCount = isPrereg || selWishPet.status==='memorial' ? 3 : 2;
    const bw = (view.w - 64 - (bCount - 1) * 10) / bCount;
    const by = panelY + (compact?58:84);
    let bx = 32;

    addButton(bx, by, bw, 44, '', () => {
      if (!selWishPet) return;
      if (selWishPet.lastWishDate===todayStr()) {wxAdapter.showToast('今天已送过祝福，明天再来吧');return;}
      detail={type:'blessing',pet:selWishPet};
    }, {
      bg: '#fceef2',
      border: '#e2b2c0',
      radius: 22,
      iconSize: 13,
      caption: '祝福', drawIcon: (c, cx, cy, s, col) => icons.drawHeart(c, cx, cy, s * 0.85, '#d95b55', true),
    });
    bx += bw + 10;

    addButton(bx, by, bw, 44, '', () => {
      const t = todayStr();
      if (state.wishHouseDate === t) {
        wxAdapter.showToast('今天的星灯已经点亮啦，满屋暖光正亮，明天再来');
        return;
      }
      if (!commitAction(()=>{
        state.wishHouseDate=t;
        for (const p of state.pets) p.counts.incense=(p.counts.incense||0)+1;
        grantCredit(state,1);
      })) return;
      wxAdapter.showToast(`星灯已点亮，全园 ${state.pets.length} 位宝贝都收到了祝福`);
    }, {
      bg: '#6f9c54',
      border: '#598241',
      color: '#ffffff',
      radius: 22,
      iconSize: 14,
      caption: '全园点灯', drawIcon: (c, cx, cy, s, col) => icons.drawSparkleIcon(c, cx, cy, s, col),
    });
    bx += bw + 10;

    if (selWishPet.status==='memorial') {
      addButton(bx,by,bw,44,'进屋',()=>{
        enterHouse(selWishPet);
      },{radius:20});
    }
    if (isPrereg) {
      addButton(bx, by, bw, 44, '过彩虹桥', async () => {
        if (!findFirstFreePlot()) { wxAdapter.showToast('纪念石已满，已保留预登记'); return; }
        const ok = await wxAdapter.showConfirm(
          '送它过彩虹桥',
          `要为 ${selWishPet.name} 举行过彩虹桥仪式，并在园里留下一块纪念石吗？`
        );
        if (ok) triggerRainbowCeremony(selWishPet, null);
      }, {
        bg: '#fff3cf',
        border: '#e0be66',
        radius: 22,
        fontSize: 12,
      });
    }
  }

  function drawMiniMap() {
    if (directory) {
      drawDirectory(ctx,view,state,directory,addButton,fit,()=>{directory=null;},pet=>{
        directory=null;
        mode='park';
        goToPet(pet);
      });
      return;
    }
    ctx.fillStyle = '#243627';
    ctx.fillRect(0, 0, view.w, view.h);
    if (wxAdapter.isImageReady(imgPark)) {
      ctx.save();
      ctx.globalAlpha = .16;
      const width = view.h * WORLD.w / WORLD.h;
      ctx.drawImage(imgPark, (view.w - width) / 2, 0, width, view.h);
      ctx.restore();
    }

    const mapW = Math.min(view.w - 32, (view.h - view.menuBottom - view.safeBottom - 180) * WORLD.w / WORLD.h);
    const mapH = (mapW * WORLD.h) / WORLD.w;
    const mapX = (view.w - mapW) / 2;
    const mapY = Math.max(view.menuBottom + 50, (view.h - mapH) / 2 - 16);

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
    ctx.fillText('全园地图',view.w/2,mapY-23);
    if (mapY>view.menuBottom+88) {
      ctx.font='500 13px sans-serif';ctx.fillStyle='#eee8cf';
      ctx.fillText('点地图前往，或在名录中按名字查找',view.w/2,mapY-52);
    }

    if (wxAdapter.isImageReady(imgPark)) {
      ctx.drawImage(imgPark, mapX, mapY, mapW, mapH);
    } else {
      ctx.fillStyle = '#9cc184';
      ctx.fillRect(mapX, mapY, mapW, mapH);
    }

    for (const pl of PLOTS) {
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,255,243,0.9)';
      ctx.arc(mapX + pl.x * mapW / WORLD.w, mapY + pl.y * mapH / WORLD.h, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const pet of state.pets) {
      if (pet.status !== 'memorial') continue;
      const px = mapX + (pet.x / WORLD.w) * mapW;
      const py = mapY + (pet.y / WORLD.h) * mapH;
      ctx.fillStyle = isMine(state, pet) ? '#c9443c' : '#ffda75';
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth=1.1;ctx.strokeStyle='#825529';ctx.stroke();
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
        mode = 'park';
        if (Math.hypot(tx - wxX, ty - wxY) < 17) { goToWish(); return; }
        const distance = p => Math.hypot(p.x - gx, p.y - gy);
        const pl = PLOTS.slice().sort((a,b) => distance(a) - distance(b))[0];
        if (distance(pl) * mapW / WORLD.w < 10) {
          const pet = state.pets.find(p => p.status === 'memorial' && p.plot === pl.no);
          if (pet) goToPet(pet); else goToPlot(pl);
        } else route(gx, gy);
      },
    });
    const y = mapY + mapH;
    ctx.fillStyle = '#fff9e9';
    ctx.font = '500 12px sans-serif';
    ctx.fillText('白点为空位 · 金色为园友 · 红色为自家', view.w/2, y + 23);
    const bw = (view.w - 44) / 2;
    const available=state.pets.filter(p=>p.status==='memorial').length<PLOTS.length;
    addButton(16,y+44,bw,44,available?'找空位':'已满园',()=>{
      if (!available) { wxAdapter.showToast('50 个位置都已安家');return; }
      mode='park';goToPlot(nearestPlot());
    },available?{}:{color:'#606b59',bg:'#e1e4d4'});
    addButton(28 + bw, y + 44, bw, 44, '去心愿小屋', () => { mode = 'park'; goToWish(); });
    const searchY=y+98;
    if (searchY+43<=view.h-view.safeBottom-5) {
      addButton(16,searchY,view.w-32,43,'园友名录',()=>{directory={term:'',page:0};},
        {bg:'#dbe9c9',border:'#a6c789',color:'#324f2c',fontSize:14});
    } else {
      addButton(65,view.safeTop+8,92,36,'园友名录',()=>{directory={term:'',page:0};});
    }
  }

  // Kept as a small integration hook for the shared character picker.
  function changeAvatar() { cancelRoute();rewardsOpen=false;mode='title'; }

  function drawRewards() {
    ctx.fillStyle = 'rgba(28,36,26,.58)';
    ctx.fillRect(0, 0, view.w, view.h);
    buttons = [{ x: 0, y: 0, w: view.w, h: view.h, onClick: () => { rewardsOpen = false; } }];
    const x = 14, w = view.w - 28;
    const h = Math.min(468, view.h - view.menuBottom - view.safeBottom - 24);
    const y = Math.max(view.menuBottom + 8, (view.h - h) / 2);
    buttons.push({ x, y, w, h, onClick: () => {} });
    drawRoundRect(ctx,x,y,w,h,18); ctx.fillStyle='#fffbf1';ctx.fill();
    ctx.textAlign='left';ctx.fillStyle='#33482b';ctx.font='700 17px sans-serif';
    ctx.fillText('背包 · 任务与奖励',x+16,y+26);
    addButton(x+w-42,y+10,30,30,'×',()=>{rewardsOpen=false;},{radius:15,fontSize:20});
    const bw=(w-42)/2;
    addButton(x+16,y+50,bw,34,'物资与奖励',()=>{rewardsPage=0;},{bg:rewardsPage===0?'#e3efd7':'#f6f0e3',fontSize:12});
    addButton(x+26+bw,y+50,bw,34,'陪伴任务',()=>{rewardsPage=1;},{bg:rewardsPage===1?'#e3efd7':'#f6f0e3',fontSize:12});
    const line=(text,offset,size=12)=>{
      ctx.textAlign='left';ctx.fillStyle='#5a6950';ctx.font=`500 ${size}px sans-serif`;
      ctx.fillText(fit(text,w-32),x+16,y+offset);
    };
    if(rewardsPage===0) {
      line(`粮 ${state.inv.food} · 星灯 ${state.inv.starLamp} · 花 ${state.inv.flower} · 玩具 ${state.inv.toy}`,108);
      line(`衣服 ${state.inv.clothes} · 心意 ${state.playerTotal} · 今日 ${state.creditToday || 0}/36`,131);
      const total=(state.checkin && state.checkin.total)||0;
      line(`自动签到 ${total} 天 · ${['石头','青铜','白银','黄金','钻石'][unlockedTier(state)]}`,155);
      addButton(x+16,y+176,w-32,40,state.lastGiftDate===todayStr()?'今日物资已领':'领今日物资 · 粮2 灯2 花1',()=>{
        const result=claimReward(state,'daily',wxAdapter.writeSave);
        wxAdapter.showToast(result.ok?'今日物资已放入背包':result.reason==='claimed'?'今天已领过，明天再来':'保存失败，物资未领取，请重试');
      },{fontSize:12,bg:'#e3efd7'});
      addButton(x+16,y+226,w-32,40,state.claimed&&state.claimed.pioneer?'入园礼包已领':'领入园礼包 · 粮20 灯20 衣3 玩具1',()=>{
        const result=claimReward(state,'pioneer',wxAdapter.writeSave);
        wxAdapter.showToast(result.ok?'入园礼包已放入背包':result.reason==='claimed'?'入园礼包已经领过啦':'保存失败，礼包未领取，请重试');
      },{fontSize:11,bg:'#fff0cc'});
      const next=PLAYER_MS.find(m=>(state.playerTotal||0)<m.n);
      line(next?`下个里程碑：${state.playerTotal || 0}/${next.n} 次`:'心意里程碑已全部点亮',291);
      line(next?next.label:'谢谢你一直来陪伴',312,11);
      line(`称号：${(state.titles||[]).join('、')||'继续陪伴，慢慢收集'}`,335,11);
      addButton(x+16,y+h-49,w-32,36,'换造型',changeAvatar,{fontSize:12});
    } else {
      line('陪伴照常进行 · 心意每日最多入账36点',108,11);
      line(`今日捡拾 ${state.pickDate===todayStr()?state.pickToday||0:0} 件 · 散步捡拾补充物资`,134,11);
      line('喂食、点灯、献花、陪玩都能积累心意',157,11);
      addButton(x+16,y+180,w-32,40,'探望自家宝贝',()=>{
        rewardsOpen=false;mode='park';
        const p=myHomePet(state); if(p)goToPet(p);else goToWish();
      },{fontSize:13,bg:'#e3efd7'});
      addButton(x+16,y+230,w-32,40,'去心愿小屋 · 送祝福/点灯',()=>{rewardsOpen=false;mode='park';goToWish();},{fontSize:12});
      addButton(x+16,y+280,w-32,40,'找空位 · 登记宝贝',()=>{rewardsOpen=false;mode='park';goToPlot(nearestPlot());},{fontSize:12});
      line('任务进度随陪伴累积，里程碑自动发放',342,11);
      line('今日物资与入园礼包在「物资与奖励」领取',364,11);
    }
  }

  function fitBanner(message,width) {
    if (width>=206) return message;
    return message.replace('未能保存 · 请检查本机空间','保存失败 · 重试')
      .replace('部分素材未加载 · 点击重试','素材未加载 · 重试')
      .replace('画面加载失败 · 点击重试','画面加载失败 · 重试')
      .replace(' 次，获得称号',' · ');
  }

  function render(now) {
    buttons = [];
    wxAdapter.frameFailures.clear();
    frameReady = true;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.textBaseline = 'middle';

    refreshExtraImages();
    if (mode === 'title') drawTitle();
    else if (mode === 'park') drawPark(now);
    else if (mode === 'house') drawHouse(now);
    else if (mode === 'wishHouse') drawWishHouse(now);
    else if (mode === 'map') drawMiniMap();
    if (ceremony) addButton(view.w-85,view.menuBottom+6,72,40,'跳过',()=>{}, {radius:20});
    if (detail) drawDetail();
    if (mode === 'house' && !detail && !coatModalOpen && !layoutDraft) {
      addButton(12,view.safeTop+6,55,32,'背包',()=>{rewardsOpen=true;rewardsPage=0;},{fontSize:12});
    }
    if (rewardsOpen) { drawRewards(); return; }
    const error = wxAdapter.saveFailed();
    const artError = wxAdapter.frameFailures.size>0;
    if (error || artError || wxAdapter.failedPackages.size || (hint && !detail && now < hintUntil && !saveModalOpen && !regModalOpen && !coatModalOpen && !layoutDraft)) {
      const msg = error ? '未能保存 · 请检查本机空间' : artError ? '画面加载失败 · 点击重试' :
        wxAdapter.failedPackages.size ? '部分素材未加载 · 点击重试' : hint;
      const modal=detail||coatModalOpen||regModalOpen||saveModalOpen;
      const inHeader=!modal && (mode==='wishHouse'||mode==='house'||mode==='map');
      const inset=inHeader && mode!=='house' ? (mode==='map'?75:59) : 24;
      const y=modal ? view.menuBottom+2 : mode==='house' ? view.menuBottom+56 : inHeader ? view.menuBottom+9 :
        mode==='park' ? (view.menuLeft < 252 ? view.menuBottom+63 : view.safeTop+61) : view.menuBottom+50;
      addButton(inset, y, view.w - inset*2, 34, fitBanner(msg,view.w-inset*2), () => {
        if (error) { if (layoutDraft) closeLayout(true); else if (state.avatarChosen && state.checkin.last!==todayStr()) checkIn(false); else persist(); }
        if (artError) {
          for (const img of wxAdapter.frameFailures) wxAdapter.retryImage(img);
        }
        if (wxAdapter.failedPackages.size) wxAdapter.loadSubpackages(null, true);
        hintUntil = 0;
      }, {bg: '#354c36', color: '#fffbea', border: '#728568', fontSize: 12, radius: 17});
    }
  }

  function handleTap(x, y) {
    if (busy || !frameReady) return;
    if (ceremony) {
      if (x>=view.w-85 && x<=view.w-13 && y>=view.menuBottom+6 && y<=view.menuBottom+46) stepCeremony(ceremony,ceremony.duration);
      return;
    }
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        // A second tap before the next frame must not reuse a closed dialog's controls.
        frameReady = false;
        buttons = [];
        const task = b.onClick(x, y);
        if (task && typeof task.then === 'function') {
          busy = true;
          task.catch(() => wxAdapter.showToast('操作未完成，请稍后重试')).then(() => { busy = false; });
        }
        return;
      }
    }

    if (rewardsOpen || detail) return;

    // 小屋内点击食盆、水盆、A/B 家具直接唤宠物过去互动
    if (mode==='house' && layoutDraft) {
      if (layoutTap) layoutTap(x,y);
      return;
    }
    if (mode === 'house' && !coatModalOpen) {
      const rv = roomViewport;
      if (x >= rv.x && x <= rv.x + rv.w && y >= rv.y && y <= rv.y + rv.h) {
        const lx = ((x - rv.x) / rv.w) * ROOM_W;
        const ly = ((y - rv.y) / rv.h) * ROOM_H;
        const pet = activePet || state.pets[0];
        const plan=roomLayout(pet);
        const hit=hitRoom(plan,lx,ly,Math.min(112,38*ROOM_W/rv.w));
        if (hit) {
          const visibleAsset=hit.mode==='toBowl'?houseAssets.imgBowl:hit.mode==='toToy'?houseAssets.imgOfferings:houseAssets.imgFurn;
          if (!roomAsset(visibleAsset)) return;
          if (hit.mode==='toBowl' && !pet.bowl) {
            wxAdapter.showToast('食盆空啦，点下方「喂食」放粮吧');
            return;
          }
          if (hit.mode==='toToy') roomSoul.toyIndex=hit.entry.index;
          roomSoul.mode=hit.mode;
          return;
        }
        if (ly<478) return;
        roomSoul.tx=clamp(lx,115,756);
        roomSoul.ty=clamp(ly,590,783);
        roomSoul.mode='walk';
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
      route(hitBlob.x, hitBlob.y);
      pendingBlob = hitBlob;
      pendingPickup = null;
      selectedPet = null;
      selectedPlot = null;
      return;
    }

    // 2. 点击园区捡拾物
    const hitPick = ecosystem.findPickupNear(wx, wy);
    if (hitPick) {
      route(hitPick.x, hitPick.y);
      pendingPickup = hitPick;
      pendingBlob = null;
      selectedPet = null;
      selectedPlot = null;
      return;
    }

    pendingPickup = null;
    pendingBlob = null;

    if (onWishHouse(wx, wy)) {
      if (Math.hypot(player.x - WISH_HOUSE.x, player.y - WISH_HOUSE.y) < 260) {
        cancelRoute();
        selectedPet = selectedPlot = null;
        mode = 'wishHouse';
      } else goToWish();
      return;
    }

    const hit = p => Math.abs(p.x - wx) < 70 && wy >= p.y - 100 && wy <= p.y + 44;
    const hitPet = state.pets.find(p => p.status === 'memorial' && hit(p));
    if (hitPet) { goToPet(hitPet); return; }
    const hitPlot = PLOTS.find(hit);
    if (hitPlot) { goToPlot(hitPlot); return; }
    route(wx, wy);
  }

  return {
    update,
    resize,
    resume,
    render,
    handleTap,
    refreshExtraImages,
  };
}

module.exports = {
  createGameScene,
  drawAvatarFrame,
};
