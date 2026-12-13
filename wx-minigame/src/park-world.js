/**
 * 园区动态生态模块：地面捡拾物、小团子驱散、每日自动签到与石位材质升级（石头→青铜→白银→黄金→钻石）
 */

const wxAdapter = require('./wx-adapter');
const { WORLD, todayStr, grantCredit, onWishHouse } = require('./state');
const { clamp, isClear, landPoint } = require('./pathfinding');
const ParkState = require('./park-state');

const ITEMR = {
  food: [0, 0, 86, 96],
  starLamp: [86, 0, 54, 96],
  flower: [140, 0, 77, 96],
  toy: [217, 0, 85, 96],
  clothes: [302, 0, 99, 96],
};

const PICK_TYPES = [
  { type: 'food', label: '小零食', w: 50 },
  { type: 'starLamp', label: '星灯', w: 30 },
  { type: 'flower', label: '鲜花', w: 30 },
  { type: 'toy', label: '小玩具', w: 14 },
  { type: 'clothes', label: '小配饰', w: 8 },
];

const BLOBR = {
  idle: [0, 0, 63, 96, 90],
  startled: [63, 0, 45, 96, 90],
  flat: [108, 0, 108, 96, 90],
};

const TIER_REQ = [0, 3, 7, 14, 30];
const TIER_NAMES = ['石头', '青铜', '白银', '黄金', '钻石'];

function unlockedTier(state) {
  const tot = (state.checkin && typeof state.checkin.total === 'number') ? state.checkin.total : 0;
  let t = 0;
  for (let i = 0; i < TIER_REQ.length; i++) {
    if (tot >= TIER_REQ[i]) t = i;
  }
  return t;
}

function performDailyCheckin(state) {
  const t = todayStr();
  if (!state.checkin || typeof state.checkin !== 'object') {
    state.checkin = { total: 0, last: '' };
  }
  if (state.checkin.last === t) return null;
  const previousTier = unlockedTier(state);
  state.checkin.last = t;
  state.checkin.total = (state.checkin.total || 0) + 1;
  const tier = unlockedTier(state);
  // 自家纪念石自动升级到当前已解锁石阶材质
  for (const p of state.pets) {
    if (tier > previousTier && (p.mine || p.id === state.myPetId)) {
      p.stoneTier = Math.max(p.stoneTier || 0, tier);
    }
  }
  grantCredit(state, 1);
  return { total: state.checkin.total, tier, tierName: TIER_NAMES[tier] };
}

function createParkEcosystem(state) {
  const pickups = [];
  const blobs = [];
  ParkState.normalize(state);
  let spawnTimer = 0;
  let blobTimer = 2;

  function randomLandPos(player) {
    for (let tries = 0; tries < 40; tries++) {
      let x;
      let y;
      if (player && Math.random() < 0.5) {
        x = clamp(player.x + (Math.random() * 2 - 1) * 620, 80, WORLD.w - 80);
        y = clamp(player.y + (Math.random() * 2 - 1) * 460, 100, WORLD.h - 80);
      } else {
        x = 80 + Math.random() * (WORLD.w - 160);
        y = 100 + Math.random() * (WORLD.h - 180);
      }
      const inRiver = y > WORLD.riverY - 50 && y < WORLD.riverY + WORLD.riverH + 50;
      const inPond = x > 2200 && x < 3650 && y > 2140 && y < 2900;
      if (!inRiver && !inPond && !onWishHouse(x, y - 10, 50) && isClear({x, y}, {x, y}, state.pets)) {
        return { x, y };
      }
    }
    return landPoint(340 + Math.random() * 320, 2450 + Math.random() * 260, state.pets);
  }

  function spawnPickup(player, fromBlobPos = null) {
    const totalW = PICK_TYPES.reduce((a, t) => a + t.w, 0);
    let r = Math.random() * totalW;
    let kind = PICK_TYPES[0];
    for (const t of PICK_TYPES) {
      r -= t.w;
      if (r <= 0) {
        kind = t;
        break;
      }
    }
    const pos = fromBlobPos || randomLandPos(player);
    pickups.push({
      id: 'pk_' + Math.random().toString(36).slice(2, 8),
      x: pos.x,
      y: pos.y,
      type: kind.type,
      label: kind.label,
      fromBlob: !!fromBlobPos,
    });
  }

  function rollDay() {
    const today=todayStr();
    if (state.pickDate!==today) {state.pickDate=today; state.pickToday=0;}
    if (ParkState.rollDay(state,today,'starLamp')) {
      blobs.length=0;
      for (let i=pickups.length-1;i>=0;i--) if (pickups[i].fromBlob) pickups.splice(i,1);
    }
  }
  function spawnBlob(player) {
    if (state.blobSpawned>=5) return;
    state.blobSpawned++;
    const pos = randomLandPos(player);
    blobs.push({
      id: 'bl_' + state.blobDate + '_' + state.blobSpawned,
      x: pos.x,
      y: pos.y,
      vx: (Math.random() - 0.5) * 32,
      vy: (Math.random() - 0.5) * 24,
      dir: Math.random() < 0.5 ? -1 : 1,
      state: 'drift',
      t: 0,
    });
    syncWorld();
  }

  function syncWorld() {
    ParkState.snapshot(state,blobs.filter(b=>b.state==='drift'),pickups.filter(p=>p.fromBlob));
  }
  function repairWorld() {
    for (const item of [...pickups,...blobs]) {
      if (!isClear(item,item,state.pets)) Object.assign(item,landPoint(item.x,item.y,state.pets));
    }
  }
  // Restore unfinished encounters before creating any new ones. A completed
  // blob is excluded from this queue in the same transaction as its reward.
  function reset() {
    pickups.length=blobs.length=0;
    spawnTimer=0; blobTimer=2;
    ParkState.normalize(state);
    if (state.avatarChosen) rollDay();
    const saved=state.parkState;
    for (let i=0;i<32;i++) spawnPickup(null);
    for (const p of saved.drops) {
      const kind=PICK_TYPES.find(v=>v.type===p.type);
      pickups.push({...p,label:kind.label,fromBlob:true});
    }
    for (const b of saved.blobs) blobs.push({...b,vx:0,vy:0,dir:1,state:'drift',t:0});
    repairWorld();
    if (state.avatarChosen) for(let i=blobs.length;i<2;i++) spawnBlob(null);
    syncWorld();
  }
  reset();

  function update(dt, player) {
    repairWorld();
    if (state.blobDate!==todayStr()) {rollDay();spawnBlob(player);spawnBlob(player);}
    spawnTimer += dt;
    if (spawnTimer > 3) {
      spawnTimer = 0;
      if (pickups.length < 32) spawnPickup(player);
    }
    blobTimer += dt;
    if (blobTimer > 7) {
      blobTimer = 0;
      if (blobs.length < 3) spawnBlob(player);
    }

    for (let i = blobs.length - 1; i >= 0; i--) {
      const b = blobs[i];
      if (b.state === 'drift') {
        const oldX = b.x, oldY = b.y;
        b.x = clamp(b.x + b.vx * dt, 90, WORLD.w - 90);
        b.y = clamp(b.y + b.vy * dt, 110, WORLD.h - 90);
        if (!isClear({x:oldX,y:oldY}, b, state.pets)) {
          b.x = oldX; b.y = oldY;
          b.vx *= -1; b.vy *= -1;
        }
        if (Math.random() < 0.01) {
          b.vx = (Math.random() - 0.5) * 34;
          b.vy = (Math.random() - 0.5) * 26;
          b.dir = b.vx >= 0 ? 1 : -1;
        }
      } else if (b.state === 'dissolve') {
        b.t += dt;
        if (b.t > 0.7) blobs.splice(i, 1);
      }
    }
    syncWorld();
  }

  function tryCollectAt(player, targetPickup) {
    const idx = pickups.indexOf(targetPickup);
    if (idx < 0) return null;
    const t = todayStr();
    if (state.pickDate !== t) {
      state.pickDate = t;
      state.pickToday = 0;
    }
    if (!targetPickup.fromBlob && state.pickToday >= 10) {
      return { capped: true };
    }
    pickups.splice(idx, 1);
    if (!targetPickup.fromBlob) state.pickToday += 1;
    state.inv[targetPickup.type] = (state.inv[targetPickup.type] || 0) + 1;
    syncWorld();
    return { collected: true, credit: 0, type: targetPickup.type, label: targetPickup.label };
  }

  function disperseBlob(blob) {
    if (!blob || !blobs.includes(blob) || blob.state !== 'drift') return null;
    blob.state = 'dissolve';
    blob.t = 0;
    state.disperseTotal = (state.disperseTotal || 0) + 1;
    const day=todayStr();
    if (state.lastGuardDate!==day) {state.lastGuardDate=day;state.guardDays=(state.guardDays||0)+1;}
    let dropped=false;
    if (state.blobDrops<3) {
      const r=Math.random();
      const type=r<.50 ? ['starLamp','flower','food'][Math.floor(Math.random()*3)] : r<.62 ? 'toy' : r<.65 ? 'starLamp' : null;
      if (type) {
        const kind=PICK_TYPES.find(item=>item.type===type);
        pickups.push({id:'drop_'+blob.id,x:blob.x,y:blob.y,type,label:kind.label,fromBlob:true});
        state.blobDrops++; dropped=true;
      }
    }
    syncWorld();
    return { dispersed: true, dropped, total: state.disperseTotal };
  }

  // Keep entity identities and ordering when a save rejects a world action.
  // The scene transaction restores persistent counters/inventory separately.
  function checkpoint() {
    const snapshots = [pickups, blobs].map(items => items.map(item => [item, { ...item }]));
    return () => {
      [pickups, blobs].forEach((items, i) => {
        items.length = 0;
        for (const [item, data] of snapshots[i]) {
          for (const key of Object.keys(item)) if (!(key in data)) delete item[key];
          Object.assign(item, data);
          items.push(item);
        }
      });
    };
  }

  function findPickupNear(wx, wy) {
    return pickups.find((q) => Math.hypot(q.x - wx, q.y - 10 - wy) < 52) || null;
  }

  function findBlobNear(wx, wy) {
    return blobs.find((q) => q.state === 'drift' && Math.abs(q.x - wx) < 38 && wy > q.y - 60 && wy < q.y + 18) || null;
  }

  function drawWorldEntities(ctx, now, imgPickups, imgBlob, visible = () => true) {
    // 1. 捡拾物光晕与贴图
    for (const p of pickups) {
      if (!visible(p)) continue;
      const bob = Math.sin(now / 420 + p.x) * 3;
      ctx.fillStyle = 'rgba(255, 232, 150, 0.5)';
      ctx.beginPath();
      ctx.arc(p.x, p.y + bob, 17, 0, Math.PI * 2);
      ctx.fill();
      const ir = ITEMR[p.type];
      if (ir && wxAdapter.isImageReady(imgPickups)) {
        const dh = 32;
        const dw = (ir[2] * dh) / ir[3];
        ctx.drawImage(imgPickups, ir[0], ir[1], ir[2], ir[3], p.x - dw / 2, p.y - dh + 8 + bob, dw, dh);
      }
    }

    // 2. 小团子
    for (const b of blobs) {
      if (!visible(b)) continue;
      const bob = b.state === 'drift' ? Math.sin(now / 380 + b.x) * 2.5 : 0;
      ctx.fillStyle = 'rgba(60, 50, 20, 0.18)';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y + 6, 26, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      if (wxAdapter.isImageReady(imgBlob)) {
        const pose = b.state === 'dissolve' ? 'flat' : 'idle';
        const r = BLOBR[pose];
        const K = 1.15;
        const w = r[2] * K;
        const h = r[3] * K;
        ctx.save();
        if (b.state === 'dissolve') ctx.globalAlpha = Math.max(0, 1 - b.t / 0.7);
        if (b.dir < 0) {
          ctx.translate(b.x, 0);
          ctx.scale(-1, 1);
          ctx.translate(-b.x, 0);
        }
        ctx.drawImage(imgBlob, r[0], r[1], r[2], r[3], Math.round(b.x - w / 2), Math.round(b.y + 8 - r[4] * K + bob), w, h);
        ctx.restore();
      }
    }
  }

  return {
    pickups,
    blobs,
    reset,
    update,
    tryCollectAt,
    disperseBlob,
    checkpoint,
    syncWorld,
    findPickupNear,
    findBlobNear,
    drawWorldEntities,
  };
}

module.exports = {
  TIER_NAMES, TIER_REQ,
  unlockedTier,
  performDailyCheckin,
  createParkEcosystem,
};
