/**
 * 园区寻路与碰撞（复刻原版绕湖、绕心愿小屋与过彩虹桥逻辑）
 */

const { WORLD, BRIDGE, POND, WISH_HOUSE } = require('./state');

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function segRectHit(x1, y1, x2, y2, rx0, ry0, rx1, ry1) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const edges = [
    [-dx, x1 - rx0],
    [dx, rx1 - x1],
    [-dy, y1 - ry0],
    [dy, ry1 - y1],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function navRects() {
  return [
    { x0: POND.x0 - 20, y0: POND.y0 - 20, x1: POND.x1 + 20, y1: POND.y1 + 20 },
    { x0: WISH_HOUSE.x - 190, y0: WISH_HOUSE.y - 340, x1: WISH_HOUSE.x + 190, y1: WISH_HOUSE.y + 20 },
  ];
}

function navSegFree(x1, y1, x2, y2, rects) {
  for (const r of rects) {
    if (segRectHit(x1, y1, x2, y2, r.x0, r.y0, r.x1, r.y1)) return false;
  }
  return true;
}

function avoidObstacles(x1, y1, x2, y2) {
  const rects = navRects();
  if (navSegFree(x1, y1, x2, y2, rects)) return [{ x: x2, y: y2 }];
  const pad = 42;
  const candidates = [];
  for (const r of rects) {
    const corners = [
      { x: r.x0 - pad, y: r.y0 - pad },
      { x: r.x1 + pad, y: r.y0 - pad },
      { x: r.x0 - pad, y: r.y1 + pad },
      { x: r.x1 + pad, y: r.y1 + pad },
    ];
    for (const c of corners) {
      if (navSegFree(x1, y1, c.x, c.y, rects) && navSegFree(c.x, c.y, x2, y2, rects)) {
        const dist = Math.hypot(c.x - x1, c.y - y1) + Math.hypot(x2 - c.x, y2 - c.y);
        candidates.push({ dist, pts: [c, { x: x2, y: y2 }] });
      }
    }
  }
  if (candidates.length) {
    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0].pts;
  }
  return [{ x: x2, y: y2 }];
}

function buildPath(x1, y1, rawX, rawY) {
  const tx = clamp(rawX, 80, WORLD.w - 80);
  const ty = clamp(rawY, 120, WORLD.h - 80);
  const riverTop = WORLD.riverY - 30;
  const riverBot = WORLD.riverY + WORLD.riverH + 30;
  const startNorth = y1 < WORLD.riverY + WORLD.riverH / 2;
  const endNorth = ty < WORLD.riverY + WORLD.riverH / 2;

  // 若跨河则引导走彩虹桥中线
  if (startNorth !== endNorth) {
    const bx = clamp((x1 + tx) / 2, BRIDGE.x0 + 90, BRIDGE.x1 - 90);
    const entryY = startNorth ? riverTop : riverBot;
    const exitY = endNorth ? riverTop : riverBot;
    return [
      ...avoidObstacles(x1, y1, bx, entryY),
      { x: bx, y: exitY },
      ...avoidObstacles(bx, exitY, tx, ty),
    ];
  }
  return avoidObstacles(x1, y1, tx, ty);
}

module.exports = {
  clamp,
  buildPath,
};
