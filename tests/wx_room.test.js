'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {ROOM_W, ROOM_H, FURN_ITEMS, roomLayout, hitRoom, addFloorToy, cycleFurnishStyle, syncSpeciesFurnish}=require('../wx-minigame/src/furniture');
const {roomTarget, createRoomSoul, stepRoomSoul}=require('../wx-minigame/src/pet-renderer');
const {SPECIES_LIST}=require('../wx-minigame/src/coats');
const kinds=['basket','bell','mouse','yarn'];

function prepare(species){
  // Deliberately overlapping legacy toy coordinates must be preserved in the save only.
  const p={species,bowl:2,decor:['decor_tree','decor_lamp'],offerings:
    Array.from({length:6},(_,i)=>({kind:kinds[i%4],x:440}))};
  syncSpeciesFurnish(p);
  return p;
}
function overlap(a,b) {
  return Math.abs(a.x-b.x)<(a.w+b.w)/2 && a.y>b.y-b.h && b.y>a.y-a.h;
}
function checkPlan(p){
  const plan=roomLayout(p);
  const entries=[plan.A,plan.B,plan.bowl,plan.water,plan.tree,plan.lamp,...plan.toys].filter(Boolean);
  for(let i=0;i<entries.length;i++) {
    const a=entries[i];
    assert.ok(a.x-a.w/2>=0 && a.x+a.w/2<=ROOM_W && a.y-a.h>=0 && a.y<=ROOM_H,a.id);
    for(const b of entries.slice(i+1)) assert.ok(!overlap(a,b),a.id+' over '+b.id);
    if(a===plan.tree || a===plan.lamp) continue;
    const hit=hitRoom(plan,a.x,a.y-a.h/2,112);
    assert.equal(hit.entry,a);
  }
}

test('all 44 regular furniture items fit the wall and floor layout with the widest toys',()=>{
  const seen = new Set();
  for(const species of SPECIES_LIST) {
    const p=prepare(species.key);
    for(let i=0;i<2;i++) {
      const paired={...p.furnish};
      const decor=JSON.stringify(p.offerings);
      for (const slot of ['A','B']) {
        const id=paired[slot];
        seen.add(id);
        p.furnish={...paired,[slot==='A'?'B':'A']:'none'};
        checkPlan(p);
        p.furnish={...paired};
      }
      checkPlan(p);
      assert.equal(JSON.stringify(p.offerings),decor);
      cycleFurnishStyle(p);
    }
  }
  assert.equal(seen.size,44);
  assert.deepEqual([...seen].sort(),Object.keys(FURN_ITEMS).filter(k=>FURN_ITEMS[k].slot!=='D').sort());
  const p=prepare('cat');
  p.offerings.forEach(o=>o.kind='basket');
  for (const a of [...seen].filter(k=>FURN_ITEMS[k].slot==='A'))
    for (const b of [...seen].filter(k=>FURN_ITEMS[k].slot==='B')) {p.furnish={A:a,B:b};checkPlan(p);}
});

test('all 24 furnished rooms reach six individual toys, both dishes and both furniture pieces',()=>{
  for(const sp of SPECIES_LIST) {
    const p=prepare(sp.key);
    for(let j=0;j<2;j++) {
      const state=createRoomSoul();
      for(const mode of ['toFurn','toBed','toBowl','toDrink',...Array(6).fill('toToy')].entries()){
        const [i,name]=mode;
        state.mode=name;state.toyIndex=i-4;
        const t=roomTarget(p,name,i-4);
        assert.ok(t);
        const previous=p.bowl;
        let now=0;
        for(;now<6500 && state.mode===name;now+=50) stepRoomSoul(state,p,.05,now);
        assert.equal(state.mode,t.next,sp.key+'/'+name);
        assert.equal(state.x,t.x);
        assert.equal(state.y,t.y);
        assert.ok(t.x>=75 && t.x<=ROOM_W-75 && t.y>100 && t.y<=ROOM_H-20);
        for(let n=0;n<5;n++)stepRoomSoul(state,p,.05,now+n*50);
        assert.equal(p.bowl,previous-(name==='toBowl'?1:0));
      }
      cycleFurnishStyle(p);
    }
  }
});

test('toy cap and empty furniture slots never create phantom targets',()=>{
  const p=prepare('rabbit');
  p.furnish={A:'none',B:'none'};
  p.offerings=[];
  for(let i=0;i<6;i++)assert.ok(addFloorToy(p).ok);
  assert.equal(addFloorToy(p).ok,false);
  const l=roomLayout(p);
  assert.equal(l.toys.length,6);
  assert.equal(l.A,null);
  assert.equal(l.B,null);
  assert.equal(hitRoom(l,151,500),null);
  assert.equal(roomTarget(p,'toFurn'),null);
  assert.equal(roomTarget(p,'toBed'),null);
  const soul=createRoomSoul();
  soul.mode='toToy';soul.toyIndex=0;
  stepRoomSoul(soul,p,.05,0);
  soul.mode='toDrink';
  for(let t=50;t<2000&&soul.mode==='toDrink';t+=50)stepRoomSoul(soul,p,.05,t);
  assert.equal(soul.mode,'drink');
  assert.equal(p.bowl,2);
});

test('other species falls back to generic long-eared rabbit base sprite while coat subpackage is offline',()=>{
  const wxAdapter = require('../wx-minigame/src/wx-adapter');
  const {drawHousePetInRoom} = require('../wx-minigame/src/pet-renderer');
  const origEnsure = wxAdapter.ensureSubpackage;
  const origLoad = wxAdapter.loadImage;
  const origReady = wxAdapter.isImageReady;
  const drawn = [];
  try {
    wxAdapter.ensureSubpackage = () => false;
    wxAdapter.loadImage = p => ({ path: p });
    wxAdapter.isImageReady = () => true;
    const ctx = {
      save(){}, restore(){}, translate(){}, scale(){}, rotate(){},
      beginPath(){}, ellipse(){}, fill(){},
      drawImage(img){ drawn.push(img && img.path); },
    };
    const pet = { species: 'other', coat: '', bowl: 0, furnish: { A: 'none', B: 'none' }, offerings: [] };
    drawHousePetInRoom(ctx, pet, createRoomSoul(), 0, {
      imgCat: { path: 'assets/v65/pets/cat.webp' },
      imgDog: { path: 'assets/v65/pets/dog.webp' },
      imgBird: { path: 'assets/v65/pets/bird.webp' },
      imgCatOutfit: { path: 'assets/v65/pets/cat-outfit.webp' },
    });
    assert.deepEqual(drawn, ['assets/v65/pets/rabbit.webp']);
  } finally {
    wxAdapter.ensureSubpackage = origEnsure;
    wxAdapter.loadImage = origLoad;
    wxAdapter.isImageReady = origReady;
  }
});
