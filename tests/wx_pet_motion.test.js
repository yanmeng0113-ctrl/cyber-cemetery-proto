'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRoomSoul,stepRoomSoul,roomTarget}=require('../wx-minigame/src/pet-renderer');
const {syncSpeciesFurnish,cycleRoomLayout}=require('../wx-minigame/src/furniture');
const {DEFAULT_COAT}=require('../wx-minigame/src/coats');
function pet(species='cat') {
 const p={species,coat:DEFAULT_COAT[species],bowl:3,offerings:Array.from({length:6},(_,i)=>({kind:['yarn','mouse','bell','basket'][i%4]}))};
 syncSpeciesFurnish(p);return p;
}
test('initial food command reaches food in 1.2 seconds, and consumes exactly once',()=>{
 for(const sp of ['cat','dog','bird','rabbit','ferret','guineapig','snake']) {
  const p=pet(sp),s=createRoomSoul();s.mode='toBowl';
  for(let t=0;t<1200&&s.mode==='toBowl';t+=50)stepRoomSoul(s,p,.05,t);
  assert.equal(s.mode,'eat',sp);assert.equal(p.bowl,2);
  for(let t=1200;t<2000;t+=50)stepRoomSoul(s,p,.05,t);
  assert.equal(p.bowl,2);
 }
});
test('every toy is directly reachable after interrupted movement and target changes',()=>{
 for(const sp of ['cat','bird','ferret','rabbit']) {
  const p=pet(sp),s=createRoomSoul();
  for(let i=0;i<6;i++) {
   s.mode='toToy';s.toyIndex=i;
   for(let t=0;t<5500&&s.mode==='toToy';t+=50)stepRoomSoul(s,p,.05,t);
   assert.equal(s.mode,'toy',sp+'/'+i);
   const target=roomTarget(p,'toToy',i);assert.equal(s.x,target.x);assert.equal(s.y,target.y);assert.equal(s.dir,target.dir);
  }
  s.mode='toToy';s.toyIndex=0;stepRoomSoul(s,p,.05,0);
  s.toyIndex=5;stepRoomSoul(s,p,.05,50);
  assert.equal(s._route.at(-1).x,roomTarget(p,'toToy',5).x);
 }
});
test('long elapsed or invalid frame deltas never teleport the room pet',()=>{
 const p=pet(),s=createRoomSoul();s.mode='toBowl';
 for(const dt of [10,-1,NaN,Infinity]) {
  const old={...s};stepRoomSoul(s,p,dt,0);
  assert.ok(Math.hypot(s.x-old.x,s.y-old.y)<=33.001);
 }
});
test('floor route detours around an intervening toy',()=>{
 const p=pet(),s=createRoomSoul();s.mode='walk';s.x=220;s.y=680;s.tx=420;s.ty=680;
 stepRoomSoul(s,p,.01,0);
 assert.ok(s._route.length>1,'straight line crosses first toy footprint');
 assert.ok(s._route.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
});
