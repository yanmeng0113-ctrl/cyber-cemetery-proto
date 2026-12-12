'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm');
function fixture() {
  const timers=new Map(), jobs=[], images=[];
  let seq=0;
  const wx={
    createImage() { const img={width:48,height:48}; images.push(img);return img; },
    loadSubpackage(job) {jobs.push(job);}
  };
  const ctx={wx,module:{exports:{}},require,console,
    setTimeout(fn,ms) {timers.set(++seq,{fn,ms});return seq;},
    clearTimeout(id){timers.delete(id);}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../wx-minigame/src/wx-adapter'),'utf8'),ctx);
  function after(delay) {
    for (const [id,t] of [...timers]) if (t.ms===delay) { timers.delete(id);t.fn(); }
  }
  return {adapter:ctx.module.exports,timers,after,jobs,images};
}

test('silent decode timeout, manual retry and late callback cannot regress a recovered image',()=>{
  const {adapter:a,after,timers}=fixture();
  const img=a.loadImage('assets/v65/room-spring.webp'), stale=img.onerror;
  after(12000);
  assert.ok(img._failed);
  assert.equal(a.isImageReady(img),false);
  assert.ok(a.frameFailures.has(img));
  img._retry();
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
  assert.ok(img._failed);
  assert.equal(timers.size,0);
  assert.ok(a.isImageReady(other));
  img._retry();img.onload();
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
