'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const create = require('../wx-minigame/src/privacy-prompt');
function fixture(width=375,height=667,api=true) {
  const labels=new Map(), log=[], ops=[], guides=[];
  const h={onNeedPrivacyAuthorization(fn){this.ask=fn;}};
  if(api) h.openPrivacyContract=o=>guides.push(o);
  const p=create(h), ctx={save(){},restore(){},setTransform(){},fillRect(){},
    fillText(s,x,y){labels.set(s,[x,y]);}};
  const view={width,height,safeTop:24,safeBottom:16,dpr:2};
  const ask = key => {const cb = v => {log.push(key+':'+v.event);if(v.event==='agree')ops.push(key);};h.ask(cb);return cb;};
  const a=(label)=>{const c=labels.get(label);assert.ok(c,label);return c;};
  const tap=(label)=>{const [x,y]=a(label);p.press(x,y,1);p.release(x,y,1);};
  return {p,h,ctx,view,labels,log,ops,guides,ask,a,tap,draw:()=>p.draw(ctx,view)};
}
const link='《星星爱宠小园隐私保护指引》', agree='同意并继续', no='暂不使用';
test('each privacy request is exposed only on painted UI, settled exactly once by a fresh gesture',()=>{
  const f=fixture();const a=f.ask('album');f.h.ask(a);f.p.press(1,1,1);f.p.release(1,1,1);
  assert.deepEqual(f.log,[]);f.draw();f.draw();
  assert.deepEqual(f.log,['album:exposureAuthorization']);
  f.ask('clipboard'); f.tap(agree); // queued after paint: not yet exposed
  assert.deepEqual(f.ops,[]); f.draw(); f.tap(link);assert.equal(f.guides.length,1);
  f.tap(agree);assert.deepEqual(f.ops,[]);
  f.guides[0].success();f.draw();assert.deepEqual(f.ops,[]);
  f.tap(no); f.tap(agree);assert.deepEqual(f.log,['album:exposureAuthorization','clipboard:exposureAuthorization','album:disagree','clipboard:disagree']);
  f.ask('export');f.draw();
  f.p.release(...f.a(agree),1); // finger-up from opening gameplay button
  f.p.press(...f.a(no),1);f.p.release(...f.a(agree),1); // dragged across
  f.p.press(...f.a(agree),1);f.p.release(...f.a(agree),2); // second finger
  f.p.press(...f.a(agree),1);f.p.cancel();f.p.release(...f.a(agree),1);
  assert.deepEqual(f.ops,[]);f.tap(agree);f.tap(agree);
  assert.deepEqual(f.ops,['export']);assert.equal(f.p.active(),false);
});
test('a guide error never grants permission; retry and close return without consent; unavailable host can decline',()=>{
  const f=fixture();f.ask('import');f.draw();f.tap(link);f.guides[0].fail({});f.draw();
  f.tap(agree);assert.deepEqual(f.ops,[]);f.tap(link);f.guides[1].success();f.draw();
  assert.deepEqual(f.ops,[]);f.tap(agree);assert.deepEqual(f.ops,['import']);
  const g=fixture(320,568,false);g.ask('photo');g.draw();g.tap(link);g.tap(agree);g.tap(no);
  assert.deepEqual(g.log,['photo:exposureAuthorization','photo:disagree']);
});
test('targets remain within portrait safe areas; background/resize invalidates any in-flight touch',()=>{
  for(const [w,h] of [[320,568],[375,667],[430,932]]) {
    const f=fixture(w,h);f.ask('clip');f.draw();
    for(const label of [link,agree,no]) { const [x,y]=f.a(label);assert.ok(x>22&&x<w-22&&y>46&&y<h-38); }
    f.p.press(...f.a(agree),1);f.p.invalidate();f.draw();f.p.release(...f.a(agree),1);
    assert.deepEqual(f.ops,[]);f.tap(no);
  }
});
test('a resolver throwing does not accept or strand another waiting request',()=>{
  const f=fixture();f.h.ask(()=>{throw Error('expired callback');});f.ask('good');
  f.draw();f.tap(no);assert.deepEqual(f.log,['good:exposureAuthorization','good:disagree']);
});
