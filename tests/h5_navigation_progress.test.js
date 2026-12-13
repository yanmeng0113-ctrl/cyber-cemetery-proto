'use strict';
// Production navigation handlers and read-only room views, without a browser.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../index.html'),'utf8').replace(/\r\n/g,'\n');
const clone=value=>JSON.parse(JSON.stringify(value));
function section(first,next){
  const start=source.indexOf(first),end=source.indexOf(next,start+first.length);
  assert.ok(start>=0&&end>start,first);return source.slice(start,end);
}
function navigation(){
  const nodes=new Map();const get=id=>{
    if(!nodes.has(id))nodes.set(id,{hidden:true,textContent:'',dataset:{}});
    return nodes.get(id);
  };
  const plot={no:21,x:1000,y:2500},pet={id:'home',name:'团团',status:'memorial',plot:21,x:1000,y:2500};
  const context={S:{pets:[pet]},player:{x:500,y:2500,tx:500,ty:2500,destQ:[],speed:340},
    routeTarget:null,pendingHomePet:null,pendingPickup:null,pendingBlob:null,walkPlotTarget:null,
    document:{getElementById:get},nearestPet:null,selPlot:null,hideInfoPanel(){},
    parkLandPoint:(x,y)=>({x,y}),findPath:(_x,_y,x,y)=>[{x,y}],plotOf:()=>plot,
    toast(){},entered:0,enterBlessRoom(){context.entered++;context.cancelWalk();}};
  vm.createContext(context);vm.runInContext(section('function cancelWalk(){','function camera(){'),context);
  return {context,get,plot,pet};
}

test('named routes persist until arrival/cancel and never move the player or change saves directly',()=>{
  const {context:c,get,plot,pet}=navigation(),before=clone(c.S),position=clone(c.player);
  c.setDest(1000,2556,{plot});
  assert.equal(get('routeStatus').hidden,false);assert.equal(get('routeName').textContent,'一园 21 号 · 团团');
  assert.equal(get('routePhase').textContent,'正在前往');assert.equal(get('btnRouteEnter').hidden,true);
  assert.equal(c.player.x,position.x);assert.equal(c.player.y,position.y);assert.equal(c.player.speed,340);
  for(let i=0;i<100;i++)c.refreshRouteStatus();assert.equal(get('routeStatus').hidden,false);
  get('btnRouteCancel').onclick();
  assert.equal(get('routeStatus').hidden,true);assert.equal(c.routeTarget,null);
  assert.equal(c.walkPlotTarget,null);assert.equal(c.player.tx,c.player.x);assert.equal(c.player.ty,c.player.y);
  c.setDest(pet.x,pet.y+56,{home:pet});assert.equal(c.pendingHomePet,pet);
  c.player.x=c.player.tx;c.player.y=c.player.ty;c.player.destQ=[];c.refreshRouteStatus();
  assert.equal(get('routeStatus').hidden,true);assert.equal(c.pendingHomePet,pet,'existing auto-home flow retains its target');
  assert.deepEqual(c.S,before);
});

test('wish-house arrival offers an explicit action; only clicking it can enter',()=>{
  const {context:c,get}=navigation();
  c.setDest(3980,3036,{wish:true});
  assert.equal(get('routeName').textContent,'心愿小屋');assert.equal(get('btnRouteEnter').hidden,true);
  get('btnRouteEnter').onclick();assert.equal(c.entered,0,'remote or stale click cannot bypass walking');
  c.player.x=3980;c.player.y=3036;c.player.destQ=[];c.refreshRouteStatus();
  assert.equal(c.entered,0);assert.equal(get('routeStatus').hidden,false);
  assert.equal(get('btnRouteEnter').hidden,false);assert.match(get('routePhase').textContent,/到了/);
  for(let i=0;i<100;i++)c.refreshRouteStatus();assert.equal(c.entered,0);
  get('btnRouteEnter').onclick();assert.equal(c.entered,1);assert.equal(get('routeStatus').hidden,true);
});

test('ordinary movement and pickup/blob targets stay quiet; failed routes clear old feedback',()=>{
  const {context:c,get}=navigation();
  for(const options of [{},{pickup:{x:600,y:2500}},{blob:'blob_id'}]){
    c.setDest(3980,3036,{wish:true});c.setDest(600,2500,options);
    assert.equal(get('routeStatus').hidden,true);assert.equal(c.routeTarget,null);
  }
  c.setDest(3980,3036,{wish:true});c.findPath=()=>null;c.setDest(700,2500,{visit:{name:'阿黄'}});
  assert.equal(get('routeStatus').hidden,true);assert.equal(c.routeTarget,null);
});

function room(){
  const pet={id:'p',mine:true,species:'cat',breed:'',coat:'',bowl:1,bowlAt:0,
    counts:{fed:0,candle:0,flower:0,pray:0,interact:0,bless:0,visits:1000,incense:1000},
    daily:{d:'2026-12-14',pray:0,play:0},lastBlessDate:'',furnish:{A:'cat_tree',B:'cat_nest'},
    keepsakes:[],decor:[],offerings:[],outfit:''};
  const state={pets:[pet],inv:{food:5,candle:5,flower:5,toy:3,clothes:2},petMilestonesHit:[]};
  let html='',writes=0,details=null,summary=null;
  const document={activeElement:null};
  const stats={querySelector(selector){return selector==='summary'?summary:details;}};
  Object.defineProperty(stats,'innerHTML',{get:()=>html,set(value){
    html=value;writes++;
    summary={focus(){document.activeElement=summary;}};
    details={open:false,contains:node=>node===summary};
  }});
  document.getElementById=id=>{assert.equal(id,'houseStats');return stats;};
  const c={housePet:pet,S:state,document,COAT_LABEL:{},todayStr:()=> '2026-12-14',isMine:p=>p.mine,
    save(){throw Error('read-only view attempted save');},grantReward(){throw Error('read-only view attempted reward');}};
  vm.createContext(c);vm.runInContext([
    section('const FURN_ITEMS = {','const OFF_NAMES='),
    section('const BLESS_TIERS =','function checkMilestones(){'),
    section('const FURN_UNLOCKS =','function checkFurnUnlocks('),
    section('const FURN_KITS =','function bedXFor('),
    section('function settleBowl(','function rollDay('),
    section('function esc(s){','function roomProgress('),
    section('function roomProgress(','document.querySelectorAll("#houseActions button[data-act]")'),
  ].join('\n'),c);
  return {c,pet,state,document,stats,get html(){return html;},get writes(){return writes;}};
}

test('room progress follows actual 200/500 and 7/30/100 awards; visits and incense are not care',()=>{
  const {c,pet}=room();
  for(const [value,target,done,name] of [[0,200,false,'纪念小树'],[199,200,false,'纪念小树'],[200,500,false,'长明小灯'],[499,500,false,'长明小灯'],[500,500,true,''],[900,500,true,'']]){
    pet.counts.fed=value;const care=c.roomProgress(pet)[0];
    assert.equal(care.value,value);assert.equal(care.target,target);assert.equal(care.done,done);assert.equal(care.next,name);
  }
  pet.counts.fed=0;
  for(const [value,target,done,name] of [[0,7,false,'心愿祝福牌'],[6,7,false,'心愿祝福牌'],[7,30,false,'长寿结'],[29,30,false,'长寿结'],[30,100,false,'金铃铛'],[99,100,false,'金铃铛'],[100,100,true,'']]){
    pet.counts.bless=value;const wish=c.roomProgress(pet)[1];
    assert.equal(wish.value,value);assert.equal(wish.target,target);assert.equal(wish.done,done);assert.equal(wish.next,name);
    assert.equal(c.roomProgress(pet)[0].value,value,'blessings count once toward care too');
  }
});

test('room views never grant rewards or reset daily counters, and show truthful stopping messages',()=>{
  const r=room();r.pet.counts.fed=500;r.pet.counts.bless=100;r.pet.daily.play=3;r.pet.lastBlessDate='2026-12-14';
  const before=clone(r.state);r.c.refreshHouseStats();r.c.refreshHouseStats();
  assert.deepEqual(r.state,before);assert.match(r.html,/不必为解锁继续累积/);assert.match(r.html,/不必为信物继续累积/);
  assert.match(r.html,/今天陪玩的计次已满/);assert.equal(r.writes,1);
  r.pet.daily.d='2026-12-13';const oldDay=clone(r.pet.daily);r.c.refreshHouseStats();
  assert.deepEqual(r.pet.daily,oldDay);assert.match(r.html,/今日陪玩已记<b>0 \/ 3/);
  r.pet.counts.bless=6;r.c.refreshHouseStats();assert.match(r.html,/今天已送到，不必重复送/);
  r.pet.mine=false;r.c.refreshHouseStats();assert.doesNotMatch(r.html,/<progress/,'visitor actions do not promise owner-only unlocks');
});

test('a live room refresh preserves expanded memories and keyboard focus; every old action remains',()=>{
  const r=room();r.c.refreshHouseStats();
  const memories=r.stats.querySelector('.houseMemories'),summary=r.stats.querySelector('summary');
  memories.open=true;r.document.activeElement=summary;r.c.refreshHouseStats();
  assert.equal(r.stats.querySelector('.houseMemories'),memories);assert.equal(r.document.activeElement,summary);
  r.pet.bowl=2;r.c.refreshHouseStats();
  assert.equal(r.stats.querySelector('.houseMemories').open,true);assert.equal(r.document.activeElement,r.stats.querySelector('summary'));
  const actions=section('    <div id="houseActions">','    <div id="blessBar">');
  assert.equal((actions.match(/<button\b/g)||[]).length,9);
  const acts=[...actions.matchAll(/data-act="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(acts,['feed','play','pray','candle','flower','offer','dress','coat']);
  assert.match(actions,/id="btnFurn"/);
});
