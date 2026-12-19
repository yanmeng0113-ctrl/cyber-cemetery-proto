'use strict';

// Canvas is the game's input surface. No storage flag is kept: WeChat, not
// the game, decides whether/when an API requires a fresh privacy decision.
module.exports = function createPrivacyPrompt(host) {
  let waiting = new Map(), targets = [], visible = false, revision = 0;
  let opening = false, guideError = false, pressed = null;
  const canRead = () => typeof host.openPrivacyContract === 'function';
  function invalidate() { visible = false; targets = []; pressed = null; }
  function report(resolve, event) {
    try { resolve({event}); return true; } catch (_) { return false; }
  }
  if (typeof host.onNeedPrivacyAuthorization === 'function') {
    host.onNeedPrivacyAuthorization(resolve => {
      if (typeof resolve !== 'function' || waiting.has(resolve)) return;
      waiting.set(resolve, false);
      invalidate();
    });
  }
  function finish(event) {
    const current = waiting;
    waiting = new Map();
    revision++;
    opening = guideError = false;
    invalidate();
    for (const resolve of current.keys()) report(resolve, event);
  }
  function openGuide() {
    if (opening || !canRead()) return;
    const current = revision;
    opening = true;
    const done = failed => {
      if (current !== revision) return;
      opening = false;
      guideError = failed;
      invalidate();
    };
    try { host.openPrivacyContract({success: () => done(false), fail: () => done(true)}); }
    catch (_) { done(true); }
  }
  function draw(ctx, view) {
    if (!waiting.size || visible) return;
    const {width:w, height:h, safeTop, safeBottom, dpr} = view;
    const width = Math.min(340, w - 24), height = 270;
    const x = (w-width)/2, top = safeTop + 4, bottom = h - safeBottom - 4;
    const y = Math.max(top, (top + bottom - height)/2);
    const cx = w/2, row = y + height - 62, gap = 8;
    const half = (width - 32 - gap)/2;
    const readable = canRead() && !guideError;
    const rect = (x,y,w,h,color) => { ctx.fillStyle=color; ctx.fillRect(x,y,w,h); };
    const text = (s,x,y,size,color,bold=false) => {
      ctx.font = (bold?'bold ':'') + size + 'px sans-serif';
      ctx.fillStyle=color; ctx.fillText(s,x,y);
    };
    const link = {name:'guide', x:x+12, y:y+135, w:width-24,h:46};
    const no = {name:'disagree',x:x+16,y:row,w:half,h:46};
    const yes = {name:'agree',x:x+16+half+gap,y:row,w:half,h:46};
    ctx.save();
    try {
      ctx.setTransform(dpr,0,0,dpr,0,0);
      rect(0,0,w,h,'#243b35'); rect(x,y,width,height,'#fffaf0');
      ctx.textAlign='center'; ctx.textBaseline='middle';
      text('使用这项功能前',cx,y+26,19,'#233f35',true);
      text('选照片时访问相册，照片保存在本机。',cx,y+62,14,'#324a40');
      text('导入存档时读取剪贴板；导出时，',cx,y+87,14,'#324a40');
      text('会将存档和其中的照片复制到剪贴板。',cx,y+112,14,'#324a40');
      rect(link.x,link.y,link.w,link.h,'#e4eee5');
      text('《星星爱宠小园隐私保护指引》',cx,link.y+23,15,'#185b45',true);
      if (!readable) text('指引暂未打开，可重试或选「暂不使用」。',cx,y+193,12,'#794329');
      for (const [r,label,fill,ink] of [
        [no,'暂不使用','#e5e5d9','#33483c'],
        [yes,'同意并继续',readable?'#365e4e':'#d7dbd3',readable?'#fffdf5':'#535c53'],
      ]) { rect(r.x,r.y,r.w,r.h,fill); text(label,r.x+r.w/2,r.y+r.h/2,15,ink,true); }
    } finally { ctx.restore(); }
    targets = [link,no,yes];
    visible = true;
    // Only report exposure after the foreground frame actually drew the UI.
    for (const [resolve, exposed] of [...waiting]) {
      if (exposed) continue;
      waiting.set(resolve,true);
      if (!report(resolve,'exposureAuthorization')) {
        waiting.delete(resolve); report(resolve,'disagree');
      }
    }
    if (!waiting.size) invalidate();
  }
  const hit = (x,y) => targets.find(r => x >= r.x && x < r.x+r.w && y >= r.y && y < r.y+r.h);
  function press(x,y,id) {
    const target = visible && hit(x,y);
    pressed = target ? {name:target.name,id} : null;
  }
  function release(x,y,id) {
    if (!waiting.size) return false;
    const start = pressed;
    pressed = null;
    const target = hit(x,y);
    if (!visible || !target || !start || start.name !== target.name || start.id !== id) return true;
    if (target.name === 'guide') openGuide();
    if (target.name === 'disagree') finish('disagree');
    if (target.name === 'agree' && !opening && canRead() && !guideError) finish('agree');
    return true; // Never pass backdrop or link taps to the underlying scene.
  }
  return {active:() => waiting.size !== 0, needsDraw:() => !visible, invalidate, draw, press, release, cancel:() => { pressed = null; }};
};
