const assert = require('node:assert/strict');
const { freshState, mkPet, todayStr } = require('../wx-minigame/src/state');
const { claimReward } = require('../wx-minigame/src/rewards');
const { checkMilestones, PLAYER_MS } = require('../wx-minigame/src/milestones');
let n=0; const test=(name,f)=>{f();n++;console.log('PASS '+name)};
const fresh=()=>freshState();
test('daily gift once per day and only after successful persistence',()=>{
 const s=fresh(),before=JSON.stringify(s),pets=s.pets;
 assert.equal(claimReward(s,'daily',()=>false).reason,'save');assert.equal(JSON.stringify(s),before);assert.equal(s.pets,pets);
 assert.equal(claimReward(s,'daily',()=>{throw Error('disk')}).reason,'save');assert.equal(JSON.stringify(s),before);
 const inv={...s.inv};assert.equal(claimReward(s,'daily',()=>true).ok,true);assert.equal(s.inv.food,inv.food+2);assert.equal(s.inv.starLamp,inv.starLamp+2);assert.equal(s.inv.flower,inv.flower+1);
 assert.equal(s.loginDays,1);assert.equal(s.lastGiftDate,todayStr());assert.equal(claimReward(s,'daily',()=>true).reason,'claimed');
 s.lastGiftDate='2026-01-01';assert.equal(claimReward(s,'daily',()=>true).ok,true);assert.equal(s.loginDays,2);
});
test('first garden gift legacy flag and failure retry',()=>{
 const s=fresh(),before=JSON.stringify(s);assert.equal(claimReward(s,'pioneer',()=>false).reason,'save');assert.equal(JSON.stringify(s),before);
 const inv={...s.inv};assert.equal(claimReward(s,'pioneer',()=>true).ok,true);
 assert.equal(s.inv.food,inv.food+20);assert.equal(s.inv.starLamp,inv.starLamp+20);assert.equal(s.inv.toy,inv.toy+1);assert.equal(s.inv.clothes,inv.clothes+3);
 assert.equal(claimReward(s,'pioneer',()=>true).reason,'claimed');
});
test('H5 player table, multiple threshold catchup and no repeats',()=>{
 const s=fresh(),inv={...s.inv};s.playerTotal=365;const notices=checkMilestones(s);
 assert.deepEqual(PLAYER_MS.map(m=>m.n),[5,15,30,50,100,200,365]);assert.equal(notices.length,7);
 assert.equal(s.inv.food,inv.food);assert.equal(s.inv.starLamp,inv.starLamp+8);assert.equal(s.inv.flower,inv.flower+3);assert.equal(s.inv.toy,inv.toy+3);assert.equal(s.inv.clothes,inv.clothes+4);
 assert.deepEqual(s.titles,['常来看看的人','守灯人']);assert.deepEqual(checkMilestones(s),[]);
});
test('legacy numeric/string rewarded keys and prior titles stay',()=>{
 const s=fresh();s.playerTotal=60;s.milestonesHit=['5',15,30,60];s.titles=['守园人'];const inv={...s.inv};checkMilestones(s);
 assert.equal(s.inv.starLamp,inv.starLamp+5);assert.equal(s.inv.toy,inv.toy);assert.equal(s.inv.clothes,inv.clothes);assert(s.milestonesHit.includes(60));assert(s.titles.includes('守园人'));
});
test('pet milestone per owner, no visitor rewards, H5 claim keys',()=>{
 const s=fresh();s.pets=[];const a=mkPet('A','cat','memorial','#fff',1,1,'','',true),b=mkPet('B','dog','memorial','#fff',1,1,'','',true),v=mkPet('V','cat','memorial','#fff',1,1,'','',false);
 for(const p of [a,b,v])p.counts={fed:10,starLamp:25,flower:15,pray:0,bless:7};s.pets=[a,b,v];s.petMilestonesHit=['fed10@'+a.id];const inv={...s.inv};checkMilestones(s);
 assert.equal(s.inv.food,inv.food+3);assert.equal(s.inv.starLamp,inv.starLamp+10);assert.equal(s.inv.flower,inv.flower+10);assert.deepEqual(a.keepsakes,['心愿祝福牌']);assert.deepEqual(b.keepsakes,['心愿祝福牌']);assert.deepEqual(v.keepsakes,[]);assert.deepEqual(checkMilestones(s),[]);
});
test('blessing thresholds 7/30/100 and decor 200/500 with legacy keepsakes retained',()=>{
 const s=fresh(),p=mkPet('A','cat','memorial','#fff',1,1,'','',true);s.pets=[p];p.counts={fed:0,starLamp:0,flower:0,pray:0,bless:6,interact:0};p.keepsakes=['旧信物'];p.decor=['旧装饰'];
 checkMilestones(s);assert.equal(p.keepsakes.length,1);assert.equal(p.decor.length,1);
 p.counts.bless=100;checkMilestones(s);assert.deepEqual(p.keepsakes,['旧信物','心愿祝福牌','长寿结','金铃铛']);assert.equal(p.decor.length,1);
 p.counts.fed=100;checkMilestones(s);assert(p.decor.includes('decor_tree'));assert(!p.decor.includes('decor_lamp'));
 p.counts.fed=400;checkMilestones(s);assert(p.decor.includes('decor_lamp'));assert.deepEqual(checkMilestones(s),[]);
});
console.log(n+' reward tests passed');
