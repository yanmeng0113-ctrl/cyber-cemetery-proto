/**
 * 《星星小园》个人主体微信小游戏主入口
 */

const wxAdapter = require('./src/wx-adapter');
const { normalizeState } = require('./src/state');
const { createGameScene } = require('./src/scene');
const createGardenFrameClock = require('./src/frame-clock');

const privacy = require('./src/privacy-prompt')(wx);

const canvas = wxAdapter.createMainCanvas();
const state = wxAdapter.readSave() || normalizeState(null);
const audio = wxAdapter.createAudioManager();
audio.setMuted(!!(state.muted || state.musicOff));

const scene = createGameScene(canvas, state, audio);
let hidden = false, scenePainted = false;
const frameClock = createGardenFrameClock(Date.now());
if (typeof wx.onWindowResize === 'function') wx.onWindowResize(() => { privacy.invalidate(); scenePainted=false; scene.resize(); });
if (typeof wx.onHide === 'function') wx.onHide(() => { hidden = true; privacy.invalidate(); scenePainted=false; });
if (typeof wx.onShow === 'function') wx.onShow(() => {
  hidden = false; privacy.invalidate();
  frameClock.reset(Date.now());
  scene.resume();
});

// 触控事件绑定
if (wxAdapter.hasWx && typeof wx.onTouchStart === 'function') {
  wx.onTouchStart((e) => {
    const touch = e && e.touches && e.touches[0];
    if (hidden || !touch || e.touches.length > 1) { privacy.cancel(); return; }
    const x = touch.clientX == null ? touch.pageX : touch.clientX;
    const y = touch.clientY == null ? touch.pageY : touch.clientY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (privacy.active()) privacy.press(x, y, touch.identifier);
    else if (scenePainted) scene.handleTap(x, y);
  });
}

if (typeof wx.onTouchEnd === 'function') wx.onTouchEnd(e => {
  const list = e && e.changedTouches, t = list && list[0];
  if (hidden || !t || list.length !== 1 || (e.touches && e.touches.length)) { privacy.cancel(); return; }
  privacy.release(t.clientX == null ? t.pageX : t.clientX, t.clientY == null ? t.pageY : t.clientY, t.identifier);
});
if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(privacy.cancel);

// 主循环
function tick() {
  if (hidden) { requestAnimationFrame(tick); return; }
  const now = Date.now();
  if (privacy.active()) {
    scenePainted = false;
    frameClock.reset(now);
    if (privacy.needsDraw()) privacy.draw(canvas.getContext('2d'), wxAdapter.getViewport());
  } else {
    frameClock.advance(now, scene.update);
    scene.render(now);
    scenePainted = true;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
