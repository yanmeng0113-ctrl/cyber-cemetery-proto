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

test('pink hairless cat keeps its large ears when idling or playing in both rooms',t=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const adapter=require('../wx-minigame/src/wx-adapter');
 const {drawHousePetInRoom}=require('../wx-minigame/src/pet-renderer');
 const {COATPACKS}=require('../wx-minigame/src/coats');
 const image={};
 t.mock.method(adapter,'ensureSubpackage',()=>true);
 t.mock.method(adapter,'loadImage',()=>image);
 t.mock.method(adapter,'isImageReady',img=>img===image);
 let frame;
 const ctx=new Proxy({drawImage(img,sx){frame=img===image?sx:img.sx;}},{get:(obj,k)=>obj[k]||(()=>{})});
 const soul={x:0,y:0,mode:'idle',dir:-1};
 const drawCat=vm.runInNewContext('('+html.slice(html.indexOf('function drawCatSprite('),html.indexOf('function recoloredPack('))+')',{
   soulState:soul,socksWorn:()=>false,
   catCanvasFor(p,pose){const rect=COATPACKS[p.coat][pose];return [{sx:rect[0]},rect,true];}
 });
 for(const coat of ['cat-hairless-pink','cat-short-tabby']){
   const p={species:'cat',coat};
   const idle=coat==='cat-hairless-pink'?'stand':'standUp';
   for(const [mode,time,pose] of [['idle',0,'stand'],['idle',5100,idle],['play',5800,idle],['walk',175,'walk1'],['eat',5100,'eat'],['sleep',5100,'lie']]){
     soul.mode=mode;
     const wanted=COATPACKS[coat][pose][0];
     frame=null;drawCat(ctx,p,0,0,time);assert.equal(frame,wanted,'H5 '+coat+' '+mode);
     frame=null;drawHousePetInRoom(ctx,p,soul,time,{});assert.equal(frame,wanted,'WX '+coat+' '+mode);
   }
 }
});
