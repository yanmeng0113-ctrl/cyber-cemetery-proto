'use strict';
// H5 only. Run the deployed ceremony/navigation functions with synthetic positions.
const assert=require('node:assert/strict'),test=require('node:test'),vm=require('node:vm');
const source=require('node:fs').readFileSync(require.resolve('../index.html'),'utf8').replace(/\r\n/g,'\n');
function part(a,b){
  const start=source.indexOf(a),end=source.indexOf(b,start+a.length);
  assert.ok(start>=0&&end>start,a);return source.slice(start,end);
}
function garden(){
  const c=vm.createContext({S:{pets:[]}, ceremony:null, CER_PLOT:{}, player:{speed:340,destQ:[]},
    keys:{},joyVec:{x:0,y:0},FXM:{step(){}},blobTick(){},resetWalk(){},
    clamp:(v,a,b)=>Math.min(b,Math.max(a,v))});
  vm.runInContext([
    part('const PLOTS =','// Pure catalogs'),part('const WORLD =','const canvas ='),
    part('const POND =','function cancelWalk(){'),part('function cerSeg(','function ceremonyTick('),
    part('function stepPark(dt){','function loop(t){'),'this.plots=PLOTS;'
  ].join('\n'),c);
  return c;
}
test('Both ceremonies handle missing, blank and genuine words without fabricating a quote',()=>{
  const c=garden();
  for(const line of [undefined,null,'',' \t ']) assert.equal(c.ceremonyLine({line}),'它什么也没说，只是回头看了一眼。');
  assert.equal(c.ceremonyLine({line:' 晚安，小星。 '}),'「晚安，小星。」');
  assert.match(source,/cerSetText\("l3", ceremonyLine\(pet\)\)/);
  assert.match(source,/cerSetText\("m2", ceremonyLine\(pet\)\)/);
});
test('Both companions follow the painted deck in both directions, then leave on the correct bank',()=>{
  const c=garden();
  // Separately sampled bounds on the 4800 x 3200 painting, not the movement code.
  const band=[[1140,2240,2590],[1210,2500,2830],[1290,2670,2960],[1380,2830,3120],
              [1460,2980,3240],[1550,3070,3340],[1630,3140,3380]];
  for(const plot of [c.plots[0],c.plots.at(-1)]){
    Object.assign(c.CER_PLOT,plot);
    const cer={mode:'bridge',petPos:{}};
    c.prepareCeremony(cer);
    for(const leg of [cer.walk,cer.companion]){
      assert.deepEqual(leg.approach.at(-1),leg.span[0]);assert.deepEqual(leg.span.at(-1),leg.exit[0]);
      const seen=new Set();
      for(let i=0;i<=400;i++){
        const {x,y}=c.cerPath(leg.span,i/400);
        for(const [row,left,right] of band)if(Math.abs(row-y)<3){
          assert.ok(x>=left&&x<=right,[plot.no,x,y]);seen.add(row);
        }
      }
      assert.equal(seen.size,band.length);
      assert.ok(leg.exit.every(p=>plot.y<1088 ? p.y<1088 : p.y>1680));
    }
  }
});
test('Joystick, tap, and saved drop locations reject the water next to the deck without warping',()=>{
  const c=garden(),p=c.player;
  Object.assign(p,{x:2806,y:1990,tx:2806,ty:1990});c.keys.w=true;
  for(let i=0;i<240;i++){
    const old=p.y;c.stepPark(1/60);assert.ok(Math.abs(p.y-old)<=6);assert.equal(p.x,2806);
  }
  assert.ok(p.y>=1720&&p.y<1726,'stop at shoreline, not in the river: '+p.y);
  const rs=c.navRects();
  for(const [x,y] of [[2806,1582],[2530,1560],[3230,1290],[2940,1160],[3361,1390]]){
    assert.ok(!c.navSegFree(x,y,x,y,rs));const q=c.parkLandPoint(x,y,rs);
    assert.ok(c.navSegFree(q.x,q.y,q.x,q.y,rs));
  }
  for(const [x,y] of [[2500,1130],[2770,1280],[2980,1390],[3210,1590],[3607,1800]]){
    assert.ok(c.navSegFree(x,y,x,y,rs),[x,y]);
  }
});
test('Every plot and the wish house stay reachable in both directions on foot with a full garden',()=>{
  const c=garden(),spawn={x:3050,y:1990};
  c.S.pets=c.plots.map(pl=>({...pl,plot:pl.no,status:'memorial'}));
  const places=c.plots.map(pl=>({no:pl.no,x:pl.x,y:pl.y+56}));places.push({no:'wish',x:3980,y:3036});
  assert.equal(places.length,51);
  const rs=c.navRects();
  for(const pt of places)for(const [src,dst] of [[spawn,pt],[pt,spawn]]){
    const route=c.findPath(src.x,src.y,dst.x,dst.y);
    assert.ok(route&&route.length,'route #'+pt.no);
    let last=src;
    for(const q of route){assert.ok(c.navSegFree(last.x,last.y,q.x,q.y,rs),[pt.no,last.x,last.y,q.x,q.y]);last=q;}
    const p=c.player,first=route.shift();
    Object.assign(p,{x:src.x,y:src.y,tx:first.x,ty:first.y,destQ:route});
    for(let i=0;i<1500;i++) {
      c.stepPark(1/60);assert.ok(!c.inBridgeWater(p.x,p.y));
      if(!p.destQ.length&&Math.hypot(p.x-dst.x,p.y-dst.y)<=4)break;
    }
    assert.ok(Math.hypot(p.x-dst.x,p.y-dst.y)<=4,[pt.no,p.x,p.y,dst.x,dst.y]);
  }
});
