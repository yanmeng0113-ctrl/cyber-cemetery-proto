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

// A visibility graph handles the narrow south bank, both river banks and chained
// turns around the pond. Never fall back to a straight line through an obstacle.
const obstacles = [
  { x0: POND.x0 - 16, y0: POND.y0 - 16, x1: POND.x1 + 16, y1: POND.y1 + 16 },
  { x0: WISH_HOUSE.x - 190, y0: WISH_HOUSE.y - 340, x1: WISH_HOUSE.x + 190, y1: WISH_HOUSE.y + 20 },
  { x0: 0, y0: WORLD.riverY, x1: BRIDGE.x0 + 70, y1: WORLD.riverY + WORLD.riverH },
  { x0: BRIDGE.x1 - 70, y0: WORLD.riverY, x1: WORLD.w, y1: WORLD.eastBankY },
];

let cachedObstacleKey = '';
let cachedObstacles = obstacles;

function obstaclesFor(pets = []) {
  if (!pets || !pets.length) return obstacles;
  let key = '';
  for (let i = 0; i < pets.length; i++) {
    const p = pets[i];
    if (p && p.status === 'memorial') key += `${p.x},${p.y};`;
  }
  if (!key) return obstacles;
  if (key === cachedObstacleKey) return cachedObstacles;
  cachedObstacleKey = key;
  cachedObstacles = obstacles.concat(pets.filter(p => p && p.status === 'memorial').map(p => ({
    x0:p.x-48, y0:p.y-96, x1:p.x+48, y1:p.y+2,
  })));
  return cachedObstacles;
}
function clearWith(a, b, rects) {
  return !rects.some(r => segRectHit(a.x, a.y, b.x, b.y, r.x0, r.y0, r.x1, r.y1));
}

function isClear(a, b, pets = []) { return clearWith(a, b, obstaclesFor(pets)); }

function landPoint(x, y, pets = []) {
  const rects = obstaclesFor(pets);
  const p = { x: clamp(x, 72, WORLD.w - 72), y: clamp(y, 90, WORLD.h - 48) };
  for (const r of rects) {
    if (p.x < r.x0 || p.x > r.x1 || p.y < r.y0 || p.y > r.y1) continue;
    const edges = [
      { x: r.x0 - 12, y: p.y }, { x: r.x1 + 12, y: p.y },
      { x: p.x, y: r.y0 - 12 }, { x: p.x, y: r.y1 + 12 },
    ].filter(q => q.x >= 72 && q.x <= WORLD.w - 72 && q.y >= 90 && q.y <= WORLD.h - 48 && clearWith(q, q, rects));
    const dist = q => Math.hypot(q.x - p.x, q.y - p.y);
    const nearest = edges.sort((a, b) => dist(a) - dist(b))[0];
    if (nearest) return nearest;
    for (let radius=40;radius<4800;radius+=40) {
      for (const dx of [-radius,0,radius]) for (const dy of [-radius,0,radius]) {
        const q={x:clamp(p.x+dx,72,WORLD.w-72),y:clamp(p.y+dy,90,WORLD.h-48)};
        if (clearWith(q,q,rects)) return q;
      }
    }
    return p;
  }
  return p;
}

function buildPath(x1, y1, rawX, rawY, pets = []) {
  const rects = obstaclesFor(pets);
  const a = landPoint(x1, y1, pets);
  const b = landPoint(rawX, rawY, pets);
  if (clearWith(a, b, rects)) return [b];
  const corners = [];
  for (const r of rects) {
    for (const x of [r.x0 - 16, r.x1 + 16]) for (const y of [r.y0 - 16, r.y1 + 16]) {
      if (x > 0 && x < WORLD.w && y > 0 && y < WORLD.h && clearWith({x,y}, {x,y}, rects)) corners.push({x,y});
    }
  }
  const points = [a, b, ...corners];
  const dist = points.map(() => Infinity);
  const prev = [], done = [];
  dist[0] = 0;
  while (!done[1]) {
    let i = -1;
    for (let k = 0; k < points.length; k++) {
      if (!done[k] && dist[k] < (i < 0 ? Infinity : dist[i])) i = k;
    }
    if (i < 0) return [];
    done[i] = true;
    const u = points[i];
    points.forEach((v, j) => {
      if (done[j] || !clearWith(u, v, rects)) return;
      const d = dist[i] + Math.hypot(v.x - u.x, v.y - u.y);
      if (d < dist[j]) { dist[j] = d; prev[j] = i; }
    });
  }
  const path = [];
  for (let i = 1; i !== 0; i = prev[i]) path.unshift(points[i]);
  return path;
}

module.exports = { clamp, buildPath, isClear, landPoint };
