/**
 * 粒子特效系统（blessing / sleep / collectBurst）与过彩虹桥转纪念仪式动画
 */

const wxAdapter = require('./wx-adapter');
const { WORLD } = require('./state');

const FXSHEETS = {
  blessing: { imgKey: 'B', fw: 80, fh: 128, n: 30, ox: 40, oy: 108, fps: 10, loop: false },
  sleep: { imgKey: 'S', fw: 60, fh: 82, n: 24, ox: 26, oy: 74, fps: 10, loop: true },
  collectBurst: { imgKey: 'C', fw: 112, fh: 108, n: 16, ox: 56, oy: 94, fps: 12, loop: false },
};

function createFxManager() {
  const imgB = wxAdapter.loadImage('assets/v65/effects/blessing.webp');
  const imgS = wxAdapter.loadImage('assets/v65/effects/sleep.webp');
  const imgC = wxAdapter.loadImage('assets/v65/effects/collect.webp');
  let patches = [];
  let sleepPatch = null;

  function spawn(name, x, y, scale = 1.4, space = 'park', ttl = 0) {
    const sh = FXSHEETS[name];
    if (!sh) return null;
    const p = { name, sh, x, y, scale, space, ttl, age: 0, dead: false };
    patches.push(p);
    return p;
  }

  function step(space, dt) {
    for (const p of patches) {
      if (p.space !== space || p.dead) continue;
      p.age += dt;
      if (p.ttl && p.age > p.ttl) p.dead = true;
      else if (!p.sh.loop && p.age >= p.sh.n / p.sh.fps) p.dead = true;
    }
    patches = patches.filter((q) => !q.dead);
  }

  function syncSleep(on, x, y) {
    if (on) {
      if (!sleepPatch || sleepPatch.dead) {
        sleepPatch = spawn('sleep', x, y, 1.5, 'house', 0);
      }
      if (sleepPatch) {
        sleepPatch.x = x;
        sleepPatch.y = y;
      }
    } else if (sleepPatch) {
      sleepPatch.dead = true;
      sleepPatch = null;
      patches = patches.filter((q) => !q.dead);
    }
  }

  function draw(ctx, space, camX = 0, camY = 0) {
    for (const p of patches) {
      if (p.space !== space || p.dead) continue;
      const sh = p.sh;
      const img = sh.imgKey === 'B' ? imgB : sh.imgKey === 'S' ? imgS : imgC;
      if (!wxAdapter.isImageReady(img)) continue;
      let f = Math.floor(p.age * sh.fps);
      if (sh.loop) f %= sh.n;
      if (f >= sh.n) f = sh.n - 1;
      ctx.drawImage(
        img,
        f * sh.fw, 0, sh.fw, sh.fh,
        Math.round(p.x - sh.ox * p.scale - camX),
        Math.round(p.y - sh.oy * p.scale - camY),
        Math.round(sh.fw * p.scale),
        Math.round(sh.fh * p.scale)
      );
    }
  }

  function clear(space) {
    patches = patches.filter((q) => q.space !== space);
    if (space === 'house') sleepPatch = null;
  }

  return { spawn, step, syncSleep, draw, clear };
}

// 过彩虹桥转纪念仪式（约 7 秒暮色 + 彩虹拱桥 + 寄语 + 落位安家）
function createCeremony(pet, targetPlot, onComplete) {
  return {
    pet,
    targetPlot,
    t: 0,
    duration: 7.0,
    dusk: 0,
    rainbow: 0,
    x: 2880,
    y: WORLD.riverY + WORLD.riverH + 140,
    caption: `送 ${pet.name} 踏上彩虹桥…`,
    done: false,
    onComplete,
  };
}

function stepCeremony(cer, dt) {
  if (!cer || cer.done) return;
  cer.t += dt;
  // 140 × 0.05 s can land just below 7 s. Finish on this frame.
  if (Math.abs(cer.t - cer.duration) < 1e-10) cer.t = cer.duration;
  const u = Math.min(1, cer.t / cer.duration);
  cer.dusk = u < 0.2 ? u / 0.2 : (u > 0.85 ? (1 - u) / 0.15 : 1);
  cer.rainbow = u < 0.15 ? 0 : (u < 0.35 ? (u - 0.15) / 0.2 : (u > 0.85 ? (1 - u) / 0.15 : 1));

  // 沿彩虹桥从南岸走向目标纪念石
  const bridgeMidY = WORLD.riverY + WORLD.riverH * 0.5;
  if (u < 0.55) {
    const k = u / 0.55;
    cer.x = 2880;
    cer.y = (WORLD.riverY + WORLD.riverH + 140) * (1 - k) + (WORLD.riverY - 80) * k;
    cer.caption = u < 0.28 ? `送 ${cer.pet.name} 踏上彩虹桥…` : '愿彼岸微风轻柔，阳光正好';
  } else {
    const k = (u - 0.55) / 0.45;
    cer.x = 2880 * (1 - k) + cer.targetPlot.x * k;
    cer.y = (WORLD.riverY - 80) * (1 - k) + cer.targetPlot.y * k;
    cer.caption = `${cer.pet.name} 正前往一园 ${cer.targetPlot.no} 号`;
  }

  if (cer.t >= cer.duration) {
    cer.done = true;
    if (cer.onComplete) cer.onComplete();
  }
}

function drawCeremonyOverlay(ctx, cer, cam, zoom, view) {
  if (!cer || cer.done) return;
  if (cer.dusk > 0) {
    ctx.fillStyle = `rgba(58, 32, 84, ${(0.26 * cer.dusk).toFixed(3)})`;
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.fillStyle = `rgba(255, 150, 80, ${(0.1 * cer.dusk).toFixed(3)})`;
    ctx.fillRect(0, 0, view.w, view.h);
  }
  if (cer.rainbow > 0.02) {
    const bx = (2880 - cam.x) * zoom;
    const by = (WORLD.riverY + WORLD.riverH * 0.4 - cam.y) * zoom;
    ctx.save();
    ctx.globalAlpha = 0.42 * cer.rainbow;
    ctx.lineWidth = 7 * zoom;
    ctx.lineCap = 'round';
    ['#ff9d9d', '#ffc98a', '#fff3a0', '#b5e7a0', '#a0d8ef', '#c5b3f0'].forEach((col, k) => {
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.arc(bx, by + 40 * zoom, (150 + k * 9) * zoom, Math.PI * 1.06, Math.PI * 1.94);
      ctx.stroke();
    });
    ctx.restore();
  }
  // 宠物光点前行轨迹
  const sx = (cer.x - cam.x) * zoom;
  const sy = (cer.y - cam.y) * zoom;
  ctx.save();
  const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, 26);
  g.addColorStop(0, 'rgba(255, 248, 210, 0.95)');
  g.addColorStop(1, 'rgba(255, 220, 120, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(sx, sy, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 底部柔光寄语字幕
  ctx.save();
  ctx.fillStyle = 'rgba(28, 34, 24, 0.72)';
  ctx.fillRect(24, view.h - view.safeBottom - 86, view.w - 48, 44);
  ctx.fillStyle = '#fff9e6';
  ctx.font = '600 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cer.caption, view.w / 2, view.h - view.safeBottom - 64);
  ctx.restore();
}

module.exports = {
  createFxManager,
  createCeremony,
  stepCeremony,
  drawCeremonyOverlay,
};
