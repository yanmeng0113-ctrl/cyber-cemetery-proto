'use strict';
// Drive the real animation loops and ceremony endpoints with a synthetic clock.
// No browser, real account, local storage or timing sleeps.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(require.resolve(file), 'utf8').replace(/\r\n/g, '\n');
const html = read('../index.html');
const clockSource = read('../wx-minigame/src/frame-clock');
const { WORLD, BRIDGE, WISH_HOUSE } = require('../wx-minigame/src/state');
const { isClear } = require('../wx-minigame/src/pathfinding');
function part(first, next) {
  const start = html.indexOf(first), end = html.indexOf(next, start + first.length);
  assert.ok(start >= 0 && end > start, first);
  return html.slice(start, end);
}
const near = (x, expected) => assert.ok(Math.abs(x - expected) < 1e-7, x + ' vs ' + expected);
function place(player) { Object.assign(player, { x:500, y:2500, tx:500, ty:2500 }); }

function h5() {
  const nodes = new Map(), events = {}, steps = [];
  let now = 0, draws = 0, writes = 0;
  const listen = (type, fn) => { events[type] = fn; };
  function get(id) {
    if (!nodes.has(id)) {
      const flags = new Set();
      nodes.set(id, { style:{display:'none'}, dataset:{}, addEventListener:listen,
        classList:{ add:k=>flags.add(k), remove:k=>flags.delete(k), contains:k=>flags.has(k) },
        getBoundingClientRect:()=>({left:0, top:0, width:80, height:80}) });
    }
    return nodes.get(id);
  }
  const c = vm.createContext({
    window:{addEventListener:listen, scrollTo(){}},
    document:{getElementById:get, addEventListener:listen, body:get('body'), hidden:false},
    titleOverlay:get('titleOverlay'), regOverlay:get('regOverlay'), avatarOverlay:get('avatarOverlay'),
    performance:{now:()=>now}, requestAnimationFrame(){}, setInterval(){}, setTimeout(){},
    console:{warn(_message, error){throw error;}},
    S:{pets:[], inv:{food:0}, pickToday:0}, WORLD, BRIDGE, BLESS_HOUSE:WISH_HOUSE, PLOTS:[],
    housePet:null, blessTimer:null, pendingHomePet:null, routeTarget:null, walkPlotTarget:null,
    pendingPickup:null, pendingBlob:null, selPlot:null, blobs:[], pickups:[],
    clamp:(v,a,b)=>Math.max(a, Math.min(b,v)), rollDay(){}, blobTick:dt=>steps.push(dt),
    FXM:{step(){},spawn(){}}, SFX:{pickup(){},chime(){},candle(){}}, unlockedTier:()=>0,
    commitGarden(fn){writes++;fn();return true;}, draw(){draws++;}, fitCanvas(){}, feedback(){},
    refreshHUD(){}, hideInfoPanel(){}, updateInfoPanel(){},
  });
  vm.runInContext([
    clockSource, part('const player = {', '/* ============ v0.63'),
    part('const keys = {};', 'canvas.addEventListener("pointerdown"'),
    part('const POND = {', 'function camera(){'),
    part('const joyVec = {', 'function walkToPlot('),
    part('/* ============ 主循环', '/* ============ 面板与 HUD'),
    part('let ceremony = null;', 'function drawCeremonyPet('),
    part('function finishCeremony(){', 'document.getElementById("btnGuide").onclick'),
    part('document.getElementById("btnFirstCandle").onclick', 'function refreshHUD(){'),
    part('let firstCandlePetId =', '/* ============ v0.12'),
    'Object.assign(CER_PLOT, {x:1000,y:500,no:1});',
  ].join('\n'), c);
  const player = vm.runInContext('player', c);
  place(player);
  return { c, events, get, player, steps, state:c.S, route:c.setDest,
    at(ms){ now=ms; c.loop(ms); }, time(ms){now=ms;},
    hide(hidden){ c.document.hidden=hidden; events.visibilitychange(); },
    get draws(){return draws;}, get writes(){return writes;} };
}

// Expose scene references only in the VM. Keep the actual scene update,
// routing, park ecosystem, ceremony and transaction logic.
function wxGame() {
  let now=0, next, scene, state, draws=0, writes=0, seed=1903;
  const events={}, steps=[], wx={onHide:f=>events.hide=f, onShow:f=>events.show=f};
  const math = Object.create(Math);
  math.random=()=>((seed=seed*16807%2147483647)/2147483647);
  const epoch = new Date(2026,11,13,12).getTime();
  class ClockDate extends Date {
    constructor(...args){ super(...(args.length ? args : [ClockDate.now()])); }
    static now(){ return epoch + now; }
  }
  const modules = { 'wx-adapter':{
    ...require('../wx-minigame/src/wx-adapter'), loadImage:()=>({}), loadSubpackages(){},
    createMainCanvas:()=>({getContext:()=>({})}), createAudioManager:()=>({setMuted(){}}),
    readSave:()=>state, writeSave(){writes++;return true;}, showToast(){},
  }};
  function load(path) {
    const id=path.split('/').pop();
    if (modules[id]) return modules[id];
    const mod={exports:{}};
    let src=read('../wx-minigame/' + (id==='game' ? 'game' : 'src/'+id));
    if (id==='scene') src=src.replace('    update,\n    resize,',
      '    player, route, triggerRainbowCeremony, get ceremony(){return ceremony;},\n' +
      '    pickup(x,y){route(x,y);pendingPickup=Object.assign(ecosystem.pickups[0],{x,y,type:"food"});},\n' +
      '    update,\n    resize,');
    vm.runInNewContext(src, {module:mod, require:load, wx, Date:ClockDate, Math:math,
      requestAnimationFrame(fn){next=fn;}}, {filename:id+'.js'});
    return modules[id]=mod.exports;
  }
  const s=load('state');
  state=s.normalizeState(null);
  state.pets=[]; state.avatarChosen=true; state.checkin.last=s.todayStr();
  const api=load('scene'), create=api.createGameScene;
  api.createGameScene=(...args)=>{
    scene=create(...args);
    return {...scene, update(dt){steps.push(dt);scene.update(dt);}, render(){draws++;}};
  };
  load('game');
  place(scene.player);
  return { scene, events, steps, state, player:scene.player, route:scene.route,
    at(ms){now=ms;next();}, time(ms){now=ms;},
    get draws(){return draws;}, get writes(){return writes;},
    start(){
      const pet=s.mkPet('星宝','cat','prereg','#fff',-999,-999,'','',true);
      state.pets.push(pet);
      scene.triggerRainbowCeremony(pet,s.PLOTS[0]);
      return pet;
    }};
}

test('H5 loads the shared clock and offers reload before save access if a script is lost',()=>{
  assert.match(html, /<script src="wx-minigame\/src\/frame-clock.js"><\/script>/);
  const startup=part('const artRetry = document.getElementById("artRetry");','const failedArt =');
  for (const missing of ['GardenParkState','createGardenFrameClock']) {
    const button={hidden:true};
    let reloads=0;
    const env={document:{getElementById:()=>button},location:{reload(){reloads++;}},
      GardenParkState:{},createGardenFrameClock(){}};
    delete env[missing];
    assert.throws(()=>vm.runInNewContext(startup,env), /脚本未载入/);
    assert.equal(button.hidden,false); button.onclick(); assert.equal(reloads,1);
  }
});

for (const fps of [10,15,20,30,60]) {
  test(fps+' FPS: both players cover 340 units/s and WX finishes exactly at 7 s',()=>{
    const h=h5(), w=wxGame();
    for (const game of [h,w]) {
      game.route(1800,2500);
      for (let i=1;i<=fps*2;i++) game.at(Math.round(i*1000/fps));
      near(game.player.x,1180); near(game.player.y,2500);
      assert.equal(game.draws,fps*2);
      assert.ok(game.steps.every(dt=>dt>0 && dt<=.05));
    }
    const pet=w.start(), ceremony=w.scene.ceremony;
    for (let i=1;i<fps*7;i++) w.at(2000+Math.round(i*1000/fps));
    assert.equal(ceremony.done,false);
    w.at(9000);
    assert.equal(ceremony.done,true); assert.equal(w.scene.ceremony,null);
    assert.equal(pet.firstLightPending,true);
    assert.equal(w.writes,1,'only the registration transaction');
  });
}

test('huge stalls consume at most three safe steps with no backlog, duplicate or reverse ticks',()=>{
  for (const game of [h5(),wxGame()]) {
    game.route(1700,2500);
    game.at(60000);
    near(game.player.x,551); assert.deepEqual(game.steps,[.05,.05,.05]);
    game.at(60000); game.at(59999); near(game.player.x,551);
    game.at(60019); near(game.player.x,557.8);
  }
});

test('H5 holds the near edge of a stone and WX follows a clear detour even on long frames',()=>{
  const h=h5(), w=wxGame();
  const stone={status:'memorial',x:600,y:2550};
  h.state.pets.push(stone); w.state.pets.push(stone);
  h.events.keydown({key:'d'}); w.route(900,2500);
  for (let i=1;i<=20;i++){
    h.at(150*i); w.at(150*i);
    assert.ok(h.player.x<=560);
    assert.ok(isClear(w.player,w.player,[stone]));
  }
  near(h.player.x,560); near(w.player.x,900); near(w.player.y,2500);
});

test('H5 home arrival switches rooms once and skips the remaining park UI and render',()=>{
  const h=h5(), home={name:'星宝',x:600,y:2444};
  let entries=0;
  h.c.enterHouse=pet=>{entries++; h.c.housePet=pet;};
  h.route(home.x,home.y+56,{home});
  h.at(150);
  assert.equal(h.c.housePet,home); assert.equal(h.draws,0);
  h.at(5000);
  assert.equal(entries,1); assert.equal(h.draws,0); near(h.player.x,551);
});

test('H5 blur clears held keys and stale joystick pointers without a backward step',()=>{
  const h=h5(), pointer={pointerId:8,clientX:74,clientY:40,preventDefault(){}};
  h.events.keydown({key:'d'}); h.events.pointerdown(pointer); h.at(100);
  near(h.player.x,534);
  h.events.blur(); h.at(2000); h.time(60100); h.events.focus();
  h.events.pointermove(pointer); h.at(60200); near(h.player.x,534);
});

test('a minute hidden cannot advance either route or collect a pending pickup on resume',()=>{
  for (const game of [h5(),wxGame()]) {
    const food=game.state.inv.food;
    if (game.c) {
      const item={x:700,y:2500,type:'food'};
      game.c.pickups.push(item); game.route(700,2500,{pickup:item});
    } else game.scene.pickup(700,2500);
    game.at(100);
    if (game.c) game.hide(true); else game.events.hide();
    game.at(30100); near(game.player.x,534); assert.equal(game.draws,1);
    game.time(60100);
    if (game.c) game.hide(false); else game.events.show();
    game.at(60120); near(game.player.x,540.8); assert.equal(game.writes,0);
    assert.equal(game.state.inv.food,food);
    for (let i=1;i<=7;i++) game.at(60120+100*i);
    assert.equal(game.writes,1); assert.equal(game.state.inv.food,food+1);
  }
});

test('WX onShow resumes a paused ceremony without replaying the hidden minute',()=>{
  const w=wxGame(), pet=w.start();
  for(let i=1;i<=10;i++) w.at(i*100);
  w.events.hide(); w.at(30500); w.time(61000); w.events.show();
  for(let i=1;i<60;i++) w.at(61000+i*100);
  near(w.scene.ceremony.t,6.9);
  w.at(67000); assert.equal(w.scene.ceremony,null);
  assert.equal(w.writes,1); assert.equal(pet.firstLightPending,true);
});

for (const [mode,duration] of [['bridge',15400],['memorial',10800]]) {
  test('H5 '+mode+' uses foreground wall time, excludes overlapping pauses once, preserves first candle',()=>{
    const h=h5(), pet={id:'p',name:'星宝',status:'prereg',x:-999,y:-999,counts:{candle:0}};
    h.state.pets.push(pet);
    if(mode==='bridge') h.c.startCeremony(pet);
    else {
      Object.assign(pet,{status:'memorial',plot:1,x:1000,y:500,firstLightPending:true});
      h.c.startMemorialCeremony(pet);
    }
    const first=h.get('firstCandle').classList;
    h.at(1000); h.events.blur(); h.time(1300); h.hide(true); h.events.pagehide();
    h.at(30000); h.events.focus(); h.at(50000);
    assert.equal(h.draws,1); assert.equal(h.writes,0); assert.equal(first.contains('show'),false);
    h.time(61000); h.hide(false); h.events.pageshow(); h.events.focus();
    h.at(60000+duration-1); assert.equal(first.contains('show'),false);
    h.at(60000+duration); assert.equal(first.contains('show'),true);
    assert.equal(h.draws,3,'one draw per active frame, including ceremony completion');
    assert.equal(pet.firstLightPending,true); assert.equal(pet.counts.candle,0);
    assert.equal(h.c.parkActive(),false);
    h.get('btnFirstCandle').onclick(); h.get('btnFirstCandle').onclick();
    assert.equal(pet.counts.candle,1); assert.equal(pet.firstLightPending,false);
    assert.equal(h.writes,mode==='bridge'?2:1);
  });
}

test('bridge east approach: joystick and both route engines reach the path, not open water',()=>{
  const start={x:3607.24,y:2046,tx:3607.24,ty:2046};
  const h=h5();
  Object.assign(h.player,start);
  h.events.pointerdown({pointerId:12,clientX:40,clientY:6,preventDefault(){}});
  for(let t=100;t<=1500;t+=100) h.at(t);
  near(h.player.x,start.x);
  assert.ok(h.player.y>1680 && h.player.y<1700,'stop on the painted east bank');
  h.events.pointerup({pointerId:12}); h.at(1600);
  assert.ok(h.c.navSegFree(h.player.x,h.player.y,start.x,start.y,h.c.navRects()));
  for(const game of [h5(),wxGame()]){
    Object.assign(game.player,start);
    game.route(start.x,1800);
    for(let t=100;t<=1100;t+=100)game.at(t);
    near(game.player.x,start.x);
    assert.ok(Math.abs(game.player.y-1800)<5,'the path above the flower bed is walkable');
    game.route(start.x,900);
    let crossed=false;
    for(let t=1200;t<=9200;t+=100){
      game.at(t);
      const {x,y}=game.player;
      if(y>1088 && y<1680){
        assert.ok(x>2400 && x<3360,'cross only on the bridge');
        crossed=true;
      }
    }
    assert.ok(crossed && Math.abs(game.player.y-900)<5,'route reaches the opposite bank');
  }
  for (const p of [{x:3607,y:1500},{x:1500,y:1800},{x:3607,y:2200}]) {
    assert.equal(isClear(p,p),false);
    assert.equal(h.c.navSegFree(p.x,p.y,p.x,p.y,h.c.navRects()),false);
  }
});

test('pressing sideways into a bridge railing cannot teleport the player to the bank',()=>{
  for (const [x,key] of [[3359,'d'],[2401,'a']]) {
    const h=h5(); Object.assign(h.player,{x,y:1450,tx:x,ty:1450});
    h.events.keydown({key}); h.at(100);
    near(h.player.y,1450);near(h.player.x,x);
  }
});
