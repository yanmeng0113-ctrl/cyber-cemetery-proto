'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm');
function fixture() {
  const timers=new Map(), jobs=[], images=[];
  let seq=0;
  const events = {};
  const wx={
    onShow(fn) { events.show=fn; },
    onNetworkStatusChange(fn) { events.network=fn; },
    createImage() { const img=Object.preventExtensions({width:48,height:48,onload:null,onerror:null,src:null}); images.push(img);return img; },
    loadSubpackage(job) {jobs.push(job);}
  };
  const ctx={wx,module:{exports:{}},require,console,
    setTimeout(fn,ms) {timers.set(++seq,{fn,ms});return seq;},
    clearTimeout(id){timers.delete(id);}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../wx-minigame/src/wx-adapter'),'utf8'),ctx);
  function after(delay) {
    for (const [id,t] of [...timers]) if (t.ms===delay) { timers.delete(id);t.fn(); }
  }
  return {adapter:ctx.module.exports,timers,after,jobs,images,events};
}

test('silent decode timeout, manual retry and late callback cannot regress a recovered image',()=>{
  const {adapter:a,after,timers}=fixture();
  const img=a.loadImage('assets/v65/room-spring.webp'), stale=img.onerror;
  after(12000);
  assert.equal(a.isImageReady(img),false);
  assert.ok(a.frameFailures.has(img));
  a.retryImage(img);
  img.onload();
  stale();
  assert.equal(a.isImageReady(img),true);
  assert.equal(timers.size,0);
  assert.equal(a.loadImage('assets/v65/room-spring.webp'),img);
});

test('two bounded image retries then manual recovery without poisoning other assets',()=>{
  const {adapter:a,after,timers}=fixture();
  const img=a.loadImage('assets/v65/furniture.webp');
  const other=a.loadImage('assets/v65/bowl.webp');
  other.onload();
  img.onerror();after(250);img.onerror();after(500);img.onerror();
  assert.equal(a.isImageReady(img),false);
  assert.ok(a.frameFailures.has(img));
  assert.equal(timers.size,0);
  assert.ok(a.isImageReady(other));
  a.retryImage(img);img.onload();
  assert.ok(a.isImageReady(img));
});

test('concurrent package loads deduplicate, old callbacks cannot undo timeout recovery',async()=>{
  const {adapter:a,jobs,after,timers}=fixture();
  const loaded=[];
  const run=()=>a.loadSubpackages(name=>loaded.push(name));
  const one=run(),two=run();
  assert.equal(jobs.length,2);
  jobs[1].success();after(15000);
  await Promise.all([one,two]);
  assert.ok(a.failedPackages.has('extras'));
  after(1500);
  assert.equal(jobs.length,3);
  jobs[2].success();jobs[0].fail();
  assert.equal(a.failedPackages.size,0);
  assert.deepEqual(loaded,['coats','extras']);
  assert.equal(timers.size,0);
});

test('valid custom slots survive reload, duplicate positions use free slots and unknown toy kinds do not consume capacity',()=>{
  const {normalizeState}=require('../wx-minigame/src/state');
  const f=require('../wx-minigame/src/furniture');
  const s=normalizeState(null);
  s.pets[0].offerings=[{kind:'unknown'},{kind:'mouse',roomSlot:5},{kind:'bell',roomSlot:5},{kind:'yarn',roomSlot:-2}];
  const p=normalizeState(s).pets[0];
  assert.deepEqual(f.toyPositions(p.offerings),[5,1,2]);
  f.moveToy(p.offerings,1,5);
  f.moveToy(p.offerings,2,4);
  assert.deepEqual(f.toyPositions(p.offerings),[1,5,4]);
  while (p.offerings.length<6) assert.ok(f.addFloorToy(p).ok);
  assert.equal(new Set(f.toyPositions(p.offerings)).size,6);
  assert.equal(p.offerings[1].kind,'bell');
});

test('reconnect retries only the missing package after both attempts fail',async()=>{
  const {adapter:a,events,jobs,after}=fixture();
  const loaded=[];
  const first=a.loadSubpackages(name=>loaded.push(name));
  jobs[0].success(); jobs[1].fail();
  await first; after(1500); jobs[2].fail();
  events.network({isConnected:false});
  assert.equal(jobs.length,3);
  events.network({isConnected:true});
  events.show();
  assert.equal(jobs.length,4);
  assert.equal(jobs[3].name,'coats');
  jobs[3].success();
  assert.deepEqual(loaded,['extras','coats']);
  assert.equal(a.failedPackages.size,0);
});

test('foreground retries a stalled room image without a package failure',()=>{
  const {adapter:a,after,events}=fixture();
  const img=a.loadImage('assets/v65/room-spring.webp');
  after(12000);
  assert.equal(a.isImageReady(img),false);
  assert.ok(a.frameFailures.has(img));
  const previous=img.onload;
  events.show();
  assert.notEqual(img.onload,previous);
  img.onload();
  assert.ok(a.isImageReady(img));
});
