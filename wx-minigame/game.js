/**
 * 《星星小园》个人主体微信小游戏主入口
 */

const wxAdapter = require('./src/wx-adapter');
const { normalizeState } = require('./src/state');
const { createGameScene } = require('./src/scene');
const createGardenFrameClock = require('./src/frame-clock');

wxAdapter.initPrivacyListener();

const canvas = wxAdapter.createMainCanvas();
const state = wxAdapter.readSave() || normalizeState(null);
const audio = wxAdapter.createAudioManager();
audio.setMuted(!!(state.muted || state.musicOff));

const scene = createGameScene(canvas, state, audio);
let hidden = false;
const frameClock = createGardenFrameClock(Date.now());
if (typeof wx.onWindowResize === 'function') wx.onWindowResize(scene.resize);
if (typeof wx.onHide === 'function') wx.onHide(() => { hidden = true; });
if (typeof wx.onShow === 'function') wx.onShow(() => {
  hidden = false;
  frameClock.reset(Date.now());
  scene.resume();
});

// 触控事件绑定
if (wxAdapter.hasWx && typeof wx.onTouchStart === 'function') {
  wx.onTouchStart((e) => {
    const touch = e && e.touches && e.touches[0];
    if (hidden || !touch || e.touches.length > 1) return;
    const x = touch.clientX == null ? touch.pageX : touch.clientX;
    const y = touch.clientY == null ? touch.pageY : touch.clientY;
    if (Number.isFinite(x) && Number.isFinite(y)) scene.handleTap(x, y);
  });
}

// 主循环
function tick() {
  if (hidden) { requestAnimationFrame(tick); return; }
  const now = Date.now();
  frameClock.advance(now, scene.update);
  scene.render(now);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
