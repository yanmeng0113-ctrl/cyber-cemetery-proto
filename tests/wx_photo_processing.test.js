'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture(options = {}) {
  const timers = new Map(), images = [], exports = [], saved = [], canvases = [], removed = [];
  let serial = 0, choose;
  const wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    chooseMedia(job) { choose = job; },
    createImage() {
      if (options.imageThrows) throw Error('image allocation failed');
      const image = { width: 1600, height: 900 };
      images.push(image);
      return image;
    },
    createCanvas() {
      const canvas = { getContext: () => ({ fillRect() {}, drawImage() {} }) };
      if (options.syncCanvas) canvas.toTempFilePathSync = () => 'compressed.jpg';
      else canvas.toTempFilePath = job => exports.push(job);
      canvases.push(canvas);
      return canvas;
    },
    getFileSystemManager: () => ({ saveFileSync: (from, to) => saved.push({ from, to }),
      unlinkSync: path => removed.push(path) }),
  };
  const context = { wx, module: { exports: {} }, require,
    setTimeout(fn, ms) { timers.set(++serial, { fn, ms }); return serial; },
    clearTimeout(id) { timers.delete(id); },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../wx-minigame/src/wx-adapter'), 'utf8'), context);
  const expire = () => {
    for (const [id, timer] of [...timers]) { timers.delete(id); timer.fn(); }
  };
  const select = () => choose.success({ tempFiles: [{ tempFilePath: 'picked.jpg' }] });
  return { adapter: context.module.exports, timers, images, exports, saved, canvases, removed, expire, select,
    cancel: () => choose.fail({ errMsg: 'chooseMedia:fail cancel' }) };
}

function observe(promise) {
  const result = { status: 'pending' };
  promise.then(value => Object.assign(result, { status: 'fulfilled', value }),
    error => Object.assign(result, { status: 'rejected', error }));
  return result;
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('time spent choosing a photo is not timed out, cancellation remains available', async () => {
  const f = fixture(), result = observe(f.adapter.pickAndSavePhoto());
  assert.equal(f.timers.size, 0);
  f.expire(); await settle();
  assert.equal(result.status, 'pending');
  f.cancel(); await settle();
  assert.equal(result.status, 'rejected');
  assert.match(result.error.errMsg, /cancel/);
  assert.equal(f.saved.length, 0);
});

test('silent photo decode times out and late decode callbacks cannot write a file', async () => {
  const f = fixture(), result = observe(f.adapter.pickAndSavePhoto());
  f.select();
  f.expire(); await settle();
  assert.equal(result.status, 'rejected');
  assert.match(result.error.message, /超时/);
  f.images[0].onload();
  f.images[0].onerror();
  await settle();
  assert.equal(f.exports.length, 0);
  assert.equal(f.saved.length, 0);
  assert.equal(f.timers.size, 0);
});

test('silent canvas export times out and its late success cannot leave an orphan photo', async () => {
  const f = fixture(), result = observe(f.adapter.pickAndSavePhoto());
  f.select(); f.images[0].onload();
  assert.equal(f.exports.length, 1);
  f.expire(); await settle();
  assert.equal(result.status, 'rejected');
  assert.match(result.error.message, /超时/);
  f.exports[0].success({ tempFilePath: 'too-late.jpg' });
  f.exports[0].success({ tempFilePath: 'wxfile://usr/pet_photo_1_1.jpg' });
  await settle();
  assert.equal(f.saved.length, 0);
  assert.deepEqual(f.removed, ['too-late.jpg']);
  assert.equal(f.timers.size, 0);
});

test('a photo can be retried after timeout, succeeds once and clears the deadline', async () => {
  const f = fixture(), first = observe(f.adapter.pickAndSavePhoto());
  f.select(); f.expire(); await settle();
  assert.equal(first.status, 'rejected');
  const second = observe(f.adapter.pickAndSavePhoto());
  f.select(); f.images[1].onload();
  assert.equal(f.canvases[0].width, 480);
  assert.equal(f.canvases[0].height, 270);
  f.exports[0].success({ tempFilePath: 'compressed.jpg' });
  await settle();
  assert.equal(second.status, 'fulfilled');
  assert.match(second.value, /^wxfile:\/\/usr\/pet_photo_\d+_\d+\.jpg$/);
  assert.equal(f.saved.length, 1);
  assert.equal(f.timers.size, 0);
  f.images[1].onload(); f.images[1].onerror();
  f.exports[0].success({ tempFilePath: 'duplicate.jpg' });
  f.expire(); await settle();
  assert.equal(f.saved.length, 1);
  assert.equal(second.status, 'fulfilled');
  assert.ok(!f.removed.includes('picked.jpg'));
  assert.ok(!f.removed.includes(second.value));
});

test('native image allocation failures reject the operation instead of escaping the selection callback', async () => {
  const f = fixture({ imageThrows: true }), result = observe(f.adapter.pickAndSavePhoto());
  assert.doesNotThrow(() => f.select());
  await settle();
  assert.equal(result.status, 'rejected');
  assert.match(result.error.message, /allocation/);
  assert.equal(f.timers.size, 0);
});

test('canvas export failure without an error payload still rejects without saving a photo', async () => {
  const f = fixture(), result = observe(f.adapter.pickAndSavePhoto());
  f.select(); f.images[0].onload(); f.exports[0].fail();
  await settle();
  assert.equal(result.status, 'rejected');
  assert.equal(f.saved.length, 0);
  assert.equal(f.timers.size, 0);
});

test('a late decode error cannot cancel a photo already being exported', async () => {
  const f = fixture(), result = observe(f.adapter.pickAndSavePhoto());
  f.select(); f.images[0].onload();
  f.images[0].onerror();
  f.exports[0].success({ tempFilePath: 'compressed.jpg' });
  await settle();
  assert.equal(result.status, 'fulfilled');
  assert.equal(f.saved.length, 1);
  assert.equal(f.timers.size, 0);
});

test('the synchronous canvas export fallback still saves a resized photo', async () => {
  const f = fixture({ syncCanvas: true }), result = observe(f.adapter.pickAndSavePhoto());
  f.select(); f.images[0].onload(); await settle();
  assert.equal(result.status, 'fulfilled');
  assert.equal(f.saved.length, 1);
  assert.equal(f.timers.size, 0);
});
