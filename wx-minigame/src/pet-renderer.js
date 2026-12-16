/**
 * 宠物小屋精绘渲染器 + 室内自主 AI 状态机（支持 149 套花色分包图集 + 6 种纸娃娃配饰 + 吃喝睡玩交互）
 */

const wxAdapter = require('./wx-adapter');
const { COATPACKS, fittedOutfit, OUTR, OUTFIT_ANCH, DEFAULT_COAT } = require('./coats');
const { roomLayout } = require('./furniture');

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

// Keep the correct species visible while its coat subpackage is offline.
const BASE_PETS = {
  rabbit: {path: 'assets/v65/pets/rabbit.webp', rects: { stand:[8, 0, 69, 96, 90], walk1:[85, 0, 73, 96, 90], walk2:[166, 0, 70, 96, 90], lie:[244, 0, 80, 96, 90], eat:[332, 0, 65, 96, 90], standUp:[405, 0, 47, 96, 90] }},
  hamster: {path: 'assets/v65/pets/hamster.webp', rects: { stand:[8, 0, 89, 96, 90], walk1:[105, 0, 90, 96, 90], walk2:[203, 0, 92, 96, 90], lie:[303, 0, 68, 96, 90], eat:[379, 0, 81, 96, 90], standUp:[468, 0, 64, 96, 90] }},
  turtle: {path: 'assets/v65/pets/turtle.webp', rects: { stand:[8, 0, 74, 96, 90], walk1:[90, 0, 77, 96, 90], walk2:[175, 0, 78, 96, 90], lie:[261, 0, 62, 96, 90], eat:[331, 0, 74, 96, 90], standUp:[413, 0, 53, 96, 90] }},
  lizard: {path: 'assets/v65/pets/lizard.webp', rects: { stand:[8, 0, 106, 96, 90], walk1:[122, 0, 91, 96, 90], walk2:[221, 0, 93, 96, 90], lie:[322, 0, 105, 96, 90], eat:[435, 0, 95, 96, 90], standUp:[538, 0, 90, 96, 90] }},
  chinchilla: {path: 'assets/v65/pets/chinchilla.webp', rects: { stand:[8, 0, 98, 96, 90], walk1:[114, 0, 89, 96, 90], walk2:[211, 0, 89, 96, 90], lie:[308, 0, 65, 96, 90], eat:[381, 0, 65, 96, 90], standUp:[454, 0, 62, 96, 90] }},
  guineapig: {path: 'assets/v65/pets/guineapig.webp', rects: { stand:[8, 0, 135, 96, 90], walk1:[151, 0, 127, 96, 90], walk2:[286, 0, 125, 96, 90], lie:[419, 0, 98, 96, 90], eat:[525, 0, 84, 96, 90], standUp:[617, 0, 76, 96, 90] }},
  hedgehog: {path: 'assets/v65/pets/hedgehog.webp', rects: { stand:[8, 0, 117, 96, 90], walk1:[133, 0, 107, 96, 90], walk2:[248, 0, 108, 96, 90], lie:[364, 0, 86, 96, 90], eat:[458, 0, 84, 96, 90], standUp:[550, 0, 82, 96, 90] }},
  ferret: {path: 'assets/v65/pets/ferret.webp', rects: { stand:[8, 0, 156, 96, 90], walk1:[172, 0, 121, 96, 90], walk2:[301, 0, 129, 96, 90], lie:[438, 0, 82, 96, 90], eat:[528, 0, 74, 96, 90], standUp:[610, 0, 67, 96, 90] }},
  snake: {path: 'assets/v65/pets/snake.webp', rects: { stand:[8, 0, 93, 96, 90], walk1:[109, 0, 104, 96, 90], walk2:[221, 0, 84, 96, 90], lie:[313, 0, 73, 96, 90], eat:[394, 0, 71, 96, 90], standUp:[473, 0, 67, 96, 90] }},
};

function createRoomSoul() {
  return { x:440, y:655, tx:440, ty:655, dir:1, mode:'idle', toyIndex:-1, until:Date.now()+1800 };
}

// Route feet around the occupied floor, rather than interpolating through toys.
// The interaction's own prop is excluded so its nose/perch remains reachable.
function roomRoute(soul, target, pet) {
  const plan=roomLayout(pet), mode=soul.mode;
  const objects=[plan.A,plan.B,plan.bowl,plan.water,...plan.toys,plan.tree,plan.lamp].filter(Boolean);
  const own=mode==='toFurn'?plan.A:mode==='toBed'?plan.B:mode==='toBowl'?plan.bowl:mode==='toDrink'?plan.water:mode==='toToy'?plan.toys.find(t=>t.index===soul.toyIndex):null;
  const boxes=objects.filter(p=>p!==own).map(p=>({
    l:p.x-p.w/2-23,r:p.x+p.w/2+23,
    t:p.y-Math.min(32,p.h*.42)-12,b:p.y+15,
  })).filter(b=>!inside(soul,b)&&!inside(target,b));
  function inside(p,b) {return p.x>b.l&&p.x<b.r&&p.y>b.t&&p.y<b.b;}
  function clear(a,b) {
    return !boxes.some(o=>{
      let lo=0,hi=1;
      for(const [v,d,min,max] of [[a.x,b.x-a.x,o.l,o.r],[a.y,b.y-a.y,o.t,o.b]]) {
        if(Math.abs(d)<1e-8) {if(v<=min||v>=max)return false;}
        else {const t1=(min-v)/d,t2=(max-v)/d;lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));}
      }
      return lo<hi&&hi>0&&lo<1;
    });
  }
  if(clear(soul,target))return [target];
  const nodes=[{x:soul.x,y:soul.y},target];
  for(const b of boxes)for(const x of [b.l-2,b.r+2])for(const y of [b.t-2,b.b+2]) {
    const p={x,y};
    if(x>=83&&x<=767&&y>=568&&y<=851&&!boxes.some(o=>inside(p,o)))nodes.push(p);
  }
  const costs=nodes.map(()=>Infinity),prev=[],done=new Set();costs[0]=0;
  while(done.size<nodes.length) {
    let i=-1;
    for(let j=0;j<nodes.length;j++)if(!done.has(j)&&(i<0||costs[j]<costs[i]))i=j;
    if(i<0||!Number.isFinite(costs[i]))break;
    if(i===1) {const route=[];for(let k=1;k!==0;k=prev[k])route.unshift(nodes[k]);return route;}
    done.add(i);
    for(let j=0;j<nodes.length;j++)if(!done.has(j)&&clear(nodes[i],nodes[j])) {
      const c=costs[i]+Math.hypot(nodes[j].x-nodes[i].x,nodes[j].y-nodes[i].y);
      if(c<costs[j]){costs[j]=c;prev[j]=i;}
    }
  }
  return [target];
}

// 吃喝时口鼻对准碗沿；睡垫和吊床上能躺下，其余窝舍在入口休息。
function roomTarget(pet, mode, index) {
  const plan=roomLayout(pet);
  const bird=pet.species==='bird';
  if (mode==='toToy') {
    const t=plan.toys.find(it=>it.index===index);
    if (!t) return null;
    const side=t.x>440 ? 1 : -1;
    return {x:t.x-side*(bird?43:67), y:t.y-23, dir:side, next:'toy', ms:2400};
  }
  if (mode==='toBowl' || mode==='toDrink') {
    const food=mode==='toBowl', b=food?plan.bowl:plan.water;
    const pack=COATPACKS[pet.coat] || COATPACKS[DEFAULT_COAT[pet.species]];
    const frame=pack && (bird?pack.peck:pack.eat);
    const reach=/^rabbit-longhair-/.test(pet.coat) ? 53 :
      frame ? Math.max(23,Math.min(65,frame[2]*.59)) : 42;
    return {x:b.x+reach, y:b.y-b.h*0.68, dir:-1, next:food?'eat':'drink', ms:food?2400:2000};
  }
  if (mode==='toBed' && plan.B) {
    const b=plan.B, padded=/^(cat_nest|dog_bed|grass_nest$|bask|fer_hammock)/.test(b.id);
    const perch=bird && /^bird_swing/.test(b.id);
    return {x:b.x-(padded||perch?0:35), y:b.y-(perch?b.h*.28:padded?b.h*.2:-23), dir:-1, next:'sleep', ms:3800};
  }
  if (mode==='toFurn' && plan.A) {
    const f=plan.A;
    const perch=bird && /^bird_stand/.test(f.id);
    return {x:perch?f.x:f.x+f.w*.5+39, y:f.y+(perch?-f.h*.70:27), dir:-1, next:'play', ms:2800};
  }
  return null;
}

function roomSignature(pet) {
  const f = pet.furnish;
  const fKey = f ? `${f.A || ''},${f.B || ''}` : '';
  const offs = Array.isArray(pet.offerings) ? pet.offerings : [];
  let oKey = '';
  for (let i = 0; i < offs.length; i++) {
    const o = offs[i];
    if (o) oKey += `${o.kind || ''}:${o.x ?? ''}:${o.roomSlot ?? ''};`;
  }
  const dec = Array.isArray(pet.decor) ? pet.decor.join(',') : '';
  return `${fKey}|${oKey}|${dec}`;
}

function stepRoomSoul(soul, pet, dt, now) {
  // App resume and invalid frame deltas must not teleport a pet across a room.
  dt=Number.isFinite(dt)?Math.max(0,Math.min(.1,dt)):0;
  const walking = soul.mode==='walk';
  if (walking || (soul.mode.indexOf('to')===0 && soul.mode!=='toy')) {
    const target=walking?{x:soul.tx,y:soul.ty, next:'idle'}:roomTarget(pet,soul.mode,soul.toyIndex);
    if (!target) { soul.mode='idle'; soul.until=now+600; return; }
    const routeKey=`${soul.mode}|${soul.toyIndex}|${target.x}|${target.y}|${roomSignature(pet)}`;
    if(soul._routeKey!==routeKey) {soul._routeKey=routeKey;soul._route=roomRoute(soul,target,pet);}
    const point=soul._route[0] || target;
    const dx=point.x-soul.x, dy=point.y-soul.y, d=Math.hypot(dx,dy);
    if (Math.abs(dx)>1) soul.dir = dx>0?1:-1;
    const speed=pet.species==='bird' ? ((now%460)<210 ? (walking?390:740):0) : walking?156:330;
    const step=speed*dt;
    if (d<=Math.max(step,2)) {
      if(soul._route.length>1) {soul.x=point.x;soul.y=point.y;soul._route.shift();return;}
      soul.x=target.x;
      soul.y=target.y;
      soul.dir=target.dir || soul.dir;
      soul.mode=target.next;
      soul._routeKey=null;
      soul.until=now+(target.ms || 1600+Math.random()*1400);
      if (soul.mode==='eat' && pet.bowl>0) pet.bowl--;
    } else {
      soul.x+=dx/d*step; soul.y+=dy/d*step;
    }
    return;
  }
  if (now<soul.until) return;
  // 餐后和玩耍结束先回地毯，不会一直站在碗或玩具上。
  if (soul.mode!=='idle') {
    soul.tx=388+Math.random()*104; soul.ty=641+Math.random()*38; soul.mode='walk';
    return;
  }
  const roll=Math.random(), plan=roomLayout(pet);
  if (pet.bowl>0 && roll<.28) soul.mode='toBowl';
  else if (roll<.38) soul.mode='toDrink';
  else if (plan.B && roll<.56) soul.mode='toBed';
  else if (plan.A && roll<.72) soul.mode='toFurn';
  else if (plan.toys.length && roll<.92) {
    soul.toyIndex=plan.toys[Math.floor(Math.random()*plan.toys.length)].index;
    soul.mode='toToy';
  } else {
    soul.tx=333+Math.random()*214; soul.ty=606+Math.random()*91;
    soul.mode='walk';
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
  else if (m === 'toy' || m === 'play') {
    pose = isBird ? 'peck' : (now % 1400 < 500 ? 'standUp' : 'stand');
  } else if (m === 'walk' || m.indexOf('to') === 0) {
    pose = isBird ? ((now % 460) < 210 ? 'hop' : 'side0') : ['stand', 'walk1', 'stand', 'walk2'][Math.floor(now / 170) % 4];
  } else if (Math.floor(now / 4200) % 2 === 1) {
    pose = isBird ? 'sit' : 'standUp';
  }

  const coatKey = (pet.coat && COATPACKS[pet.coat]) ? pet.coat : (DEFAULT_COAT[species] || 'cat-short-tabby');
  // 与网页版一致，粉色无毛猫的抬头帧耳型失真，沿用侧身和对应配饰锚点。
  if (coatKey === 'cat-hairless-pink' && pose === 'standUp') pose = 'stand';
  const packRects = COATPACKS[coatKey];
  const rCoat=packRects && (packRects[pose] || packRects.stand || packRects.front || Object.values(packRects)[0]);
  let outfitPose=pose;
  const coatImg = wxAdapter.ensureSubpackage('coats')
    ? wxAdapter.loadImage(`assets/v65/coats/${coatKey}.webp`)
    : null;

  ctx.save();
  ctx.translate(soul.x, soul.y);
  // Seated feeding frames hold food near the mouth instead of lowering the
  // head. Align their measured mouth height with the dish rim; keep navigation
  // and care timing unchanged. Values are original 96px atlas measurements.
  if (m==='eat'||m==='drink') {
    const mouthRise={ferret:49,chinchilla:40,guineapig:34}[species] || 0;
    ctx.translate(0,mouthRise*(120/96)*1.37);
  }
  // 宽阔的地毯前景，配饰和身体围绕同一脚底锚点等比缩放。
  const size = m==='sleep' ? 1.03 : m==='eat'||m==='drink' ? 1.37 : 1.25;
  ctx.scale(size, size);
  if (soul.dir < 0 && (!isBird || pose === 'side0' || pose === 'hop' || pose === 'peck')) {
    ctx.scale(-1, 1);
  }

  // Shadows stay on the support surface while a bird or playing pet hops.
  ctx.fillStyle = 'rgba(80, 62, 34, 0.16)';
  ctx.beginPath();
  ctx.ellipse(0, 2, 36, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  if (m === 'eat' || m === 'drink') {
    ctx.translate(0, Math.sin(now / 220) > 0 ? 3 : 0);
  }
  if (isBird && pose === 'hop') {
    const ph = now % 460;
    if (ph < 210) ctx.translate(0, -Math.sin((ph / 210) * Math.PI) * 11);
  }

  if (m==='toy' || m==='play') {
    const hop = Math.max(0, Math.sin(now / 145));
    ctx.translate(0, -9*hop);
    ctx.rotate(-0.045*hop);
  }
  const wornCatSocks = species === 'cat' && !pet.coat && pet.outfit && pet.outfit.indexOf('袜') >= 0 && wxAdapter.isImageReady(assets.imgCatOutfit);

  if (!wornCatSocks && coatImg && wxAdapter.isImageReady(coatImg) && rCoat) {
    const K = isBird ? 96 / 80 : 120 / 96;
    ctx.drawImage(coatImg, rCoat[0], rCoat[1], rCoat[2], rCoat[3], (-rCoat[2] * K) / 2, -rCoat[4] * K, rCoat[2] * K, rCoat[3] * K);
  } else if (wornCatSocks && CATR[pose]) {
    outfitPose=pose;
    const r = CATR[pose];
    const K = 120 / 96;
    ctx.drawImage(assets.imgCatOutfit, r[0], r[1], r[2], r[3], (-r[2] * K) / 2, -r[4] * K, r[2] * K, r[3] * K);
  } else {
    outfitPose=pose;
    const base = BASE_PETS[species === 'other' ? 'rabbit' : species];
    const spImg = base ? wxAdapter.loadImage(base.path)
      : species === 'dog' ? assets.imgDog : species === 'bird' ? assets.imgBird : assets.imgCat;
    const rectMap = base ? base.rects : species === 'dog' ? DOGR : species === 'bird' ? BIRDR : CATR;
    if (wxAdapter.isImageReady(spImg)) {
      const r = rectMap[pose] || rectMap.stand || rectMap.front;
      const K = isBird ? 96 / 80 : 120 / 96;
      ctx.drawImage(spImg, r[0], r[1], r[2], r[3], (-r[2] * K) / 2, -r[4] * K, r[2] * K, r[3] * K);
    }
  }

  let anchTable = (species === 'cat' || species === 'dog')
    ? OUTFIT_ANCH.quad
    : (species === 'bird' ? OUTFIT_ANCH.bird : (OUTFIT_ANCH[species] || OUTFIT_ANCH.newp));
  const anchGroup = isBird
    ? (outfitPose === 'puff' ? 'puff' : outfitPose === 'front' ? 'front' : 'side')
    : (outfitPose === 'lie' ? 'lie' : outfitPose === 'eat' ? 'eat' : outfitPose === 'standUp' ? 'standUp' : 'side');
  // The ferret's long side sprite has its head at the far end of the body.
  // Its old compact-animal anchors placed hats on the shoulders. Account for
  // gait frame width as well, so a walking hat follows the head rather than tail.
  if(species==='ferret' && anchGroup==='side') {
    const rect=coatImg && wxAdapter.isImageReady(coatImg)?rCoat:BASE_PETS.ferret.rects[pose];
    const headX=(rect?rect[2]:156)*.44*1.25;
    anchTable={...anchTable,side:{...anchTable.side,
      collar:[headX-20,-71,25,-.1],scarf:[headX-18,-74,23,0],
      bow:[headX,-94,22,.05],hat:[headX,-99,28,.1],
    }};
  }
  if(pet.outfit && !wornCatSocks && wxAdapter.isImageReady(coatImg)) anchTable=fittedOutfit(anchTable,coatKey,outfitPose,1.25);
  drawOutfit(ctx, pet, anchTable, anchGroup, assets.imgOutfit, wornCatSocks ? ['collar', 'scarf', 'bow', 'hat', 'star'] : null);

  ctx.restore();
}

module.exports = {
  createRoomSoul,
  stepRoomSoul,
  roomTarget,
  drawHousePetInRoom,
};
