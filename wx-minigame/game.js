/**
 * 《星星小园》个人主体微信小游戏主入口
 */

const wxAdapter = require('./src/wx-adapter');
const { normalizeState } = require('./src/state');
const { createGameScene } = require('./src/scene');

wxAdapter.initPrivacyListener();

const canvas = wxAdapter.createMainCanvas();
const state = normalizeState(wxAdapter.readSave());
const audio = wxAdapter.createAudioManager();
audio.setMuted(!!state.muted);

const scene = createGameScene(canvas, state, audio);
scene.onShow();
if (wxAdapter.hasWx && typeof wx.onShow === 'function') wx.onShow(scene.onShow);

// 异步加载分包（extras + coats）
wxAdapter.loadSubpackages((pkgName) => {
  if (pkgName === 'extras' || pkgName === 'all') {
    scene.refreshExtraImages();
  }
});

// 触控事件绑定
if (wxAdapter.hasWx && typeof wx.onTouchStart === 'function') {
  wx.onTouchStart((e) => {
    const touch = e && e.touches && e.touches[0];
    if (!touch) return;
    scene.handleTap(touch.clientX, touch.clientY);
  });
}

// 主循环
let lastTime = Date.now();
function tick() {
  const now = Date.now();
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  scene.update(dt);
  scene.render(now);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
