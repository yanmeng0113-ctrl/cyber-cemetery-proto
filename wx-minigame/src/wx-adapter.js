/**
 * 微信小游戏原生适配层
 * 封装：视口/安全区、图片加载与分包路由、本地存档、隐私授权选图落盘、音频、键盘与弹窗。
 */

const SAVE_KEY = 'star_garden_wx_save_v1';
const BACKUP_KEY = 'star_garden_wx_backup_v1';
const RESTORE_KEY = 'star_garden_wx_before_import_v1';
const CORRUPT_KEY = 'star_garden_wx_corrupt_v1';
const PHOTO_SAVED_EDGE = 480;

const hasWx = typeof wx !== 'undefined';

const imageCache = new Map();
const recentTextures = new Map();
let photoSerial = 0;
const failedPackages = new Set();
let blockedSave = false;
let backupInUse = false;
let corruptPrimary = false;
let saveFailed = false;
let loadedPrimary;
let emptyStoreLoaded = false;
const stateBaselines = new WeakMap();

function menuRect() {
  try {
    if (hasWx && wx.getMenuButtonBoundingClientRect) {
      const r = wx.getMenuButtonBoundingClientRect();
      if (r && r.left > 0 && r.bottom > r.top) return r;
    }
  } catch (_) {}
  return null;
}
const subpackageState = {
  extras: false,
  coats: false,
};

// 将原 H5 资源路径映射到主包或分包路径
const EXTRA_FILE_MAP = {
  'assets/v65/furniture.webp': 'subpackages/extras/v65/furniture.webp',
  'assets/v65/shrine-exterior.webp': 'subpackages/extras/v65/shrine-exterior.webp',
  'assets/v65/shrine-room.webp': 'subpackages/extras/v65/shrine-room.webp',
  'assets/v65/music.mp3': 'subpackages/extras/v65/music.mp3',
};

function packagePath(rawPath) {
  if (EXTRA_FILE_MAP[rawPath]) return EXTRA_FILE_MAP[rawPath];
  if (rawPath.startsWith('assets/v65/coats/')) {
    return rawPath.replace('assets/v65/coats/', 'subpackages/coats/v65/coats/');
  }
  return rawPath;
}

// H5 和小游戏共用逻辑名称，微信只从包内直接读 JPG 与 PNG。
function resolveAssetPath(rawPath) {
  const p = packagePath(rawPath);
  if (!(p.startsWith('assets/') || p.startsWith('subpackages/')) || !p.endsWith('.webp')) return p;
  const jpg = /\/(cover|park|room-spring|shrine-room)\.webp$/.test(p);
  return p.slice(0,-5) + (jpg ? '.jpg' : '.png');
}

// 原生 Image 只使用 onload、onerror 和 src，避免依赖宿主对象的自定义属性。
const imageInfo = new WeakMap();
function retryImage(img) {
  const info = img && imageInfo.get(img);
  if (info && info.failed) info.retry();
}

function getViewport() {
  if (hasWx && typeof wx.getWindowInfo === 'function') {
    const info = wx.getWindowInfo();
    const safeTop = (info.safeArea && info.safeArea.top) ? info.safeArea.top : (info.statusBarHeight || 24);
    const safeBottom = info.safeArea ? Math.max(0, info.windowHeight - info.safeArea.bottom) : 0;
    return {
      width: info.windowWidth,
      height: info.windowHeight,
      dpr: Math.min(info.pixelRatio || 1, 2),
      safeTop,
      safeBottom,
    };
  }
  if (hasWx && typeof wx.getSystemInfoSync === 'function') {
    const info = wx.getSystemInfoSync();
    return {
      width: info.windowWidth || 375,
      height: info.windowHeight || 667,
      dpr: Math.min(info.pixelRatio || 1, 2),
      safeTop: info.statusBarHeight || 24,
      safeBottom: 0,
    };
  }
  return { width: 375, height: 667, dpr: 2, safeTop: 24, safeBottom: 0 };
}

function createMainCanvas() {
  if (hasWx && typeof wx.createCanvas === 'function') {
    return wx.createCanvas();
  }
  throw new Error('当前运行环境不支持 wx.createCanvas');
}

function createOffscreenCanvas(w, h) {
  const cv = wx.createCanvas();
  cv.width = Math.max(1, Math.round(w));
  cv.height = Math.max(1, Math.round(h));
  return cv;
}

function loadImage(rawPath, onLoad) {
  installMediaRecovery();
  const resolved = resolveAssetPath(rawPath);
  // Only the currently visible swatches and a few recently worn coats need decoded textures.
  if (resolved.startsWith('subpackages/coats/') || isLocalPhoto(resolved)) {
    recentTextures.delete(resolved);
    recentTextures.set(resolved, true);
    if (recentTextures.size > 32) {
      const oldest = recentTextures.keys().next().value;
      recentTextures.delete(oldest);
      imageCache.delete(oldest);
    }
  }
  if (imageCache.has(resolved)) {
    const cached = imageCache.get(resolved);
    if (imageInfo.get(cached).loaded && onLoad) onLoad(cached);
    return cached;
  }
  const img = hasWx ? wx.createImage() : {};
  const meta = { path:resolved, loaded:false, failed:false, retries:0 };
  imageInfo.set(img, meta);
  let timer, generation = 0;
  function request() {
    const seq = ++generation;
    clearTimeout(timer);
    meta.failed = meta.loaded = false;
    const done = () => {
      if (seq !== generation) return false;
      generation++;
      clearTimeout(timer);
      return true;
    };
    img.onload = () => {
      if (!done()) return;
      meta.loaded = true;
      if (onLoad) onLoad(img);
    };
    img.onerror = () => {
      if (!done()) return;
      if (meta.retries < 2 && imageCache.get(resolved)===img) {
        timer = setTimeout(request, 250 * ++meta.retries);
      } else meta.failed = true;
    };
    // 某些解码失败没有回调。留给用户一次主动重试，不让旧计时器重写新状态。
    timer = setTimeout(() => { if (done()) meta.failed = true; }, 12000);
    try { img.src = resolved; } catch (_) { img.onerror(); }
  }
  meta.retry = () => {
    if (!meta.failed) return;
    meta.retries = 0;
    request();
  };
  imageCache.set(resolved, img);
  request();
  return img;
}

function isImageReady(img) {
  const meta = img && imageInfo.get(img);
  if (meta && meta.failed && !isLocalPhoto(meta.path)) frameFailures.add(img);
  return !!(meta && meta.loaded && img.width > 0 && img.height > 0);
}

const frameFailures = new Set();
const inFlight = new Map();
let mediaRecoveryInstalled = false;
let mediaRecoveryLastAt = -Infinity;
let mediaRecoveryTimer;
let mediaRecoveryOnEachLoaded;

// A failed initial attempt has one automatic retry. Afterwards, only a real
// foreground/online event or the existing manual button may start another pass.
// Deduplication and a shared cooldown also bound bursts of lifecycle events.
function installMediaRecovery() {
  if (!hasWx || mediaRecoveryInstalled) return;
  mediaRecoveryInstalled = true;
  const recover = () => {
    const failedImages = [];
    for (const img of imageCache.values()) {
      const meta = imageInfo.get(img);
      if (meta && meta.failed && !isLocalPhoto(meta.path)) failedImages.push(img);
    }
    const needsPackages = [...failedPackages].some(name => !inFlight.has(name));
    if (!needsPackages && !failedImages.length) return;
    const now = Date.now();
    const wait = 3000 - (now - mediaRecoveryLastAt);
    if (wait > 0) {
      // Keep a single trailing request: a real online signal just after a
      // failed foreground pass must survive the shared event cooldown.
      if (!mediaRecoveryTimer) mediaRecoveryTimer = setTimeout(() => {
        mediaRecoveryTimer = undefined;
        recover();
      }, wait);
      return;
    }
    clearTimeout(mediaRecoveryTimer);
    mediaRecoveryTimer = undefined;
    mediaRecoveryLastAt = now;
    failedImages.forEach(retryImage);
    if (failedPackages.size) loadSubpackages(mediaRecoveryOnEachLoaded, true);
  };
  try { if (typeof wx.onShow === 'function') wx.onShow(recover); } catch (_) {}
  try {
    if (typeof wx.onNetworkStatusChange === 'function') {
      wx.onNetworkStatusChange(status => { if (status && status.isConnected) recover(); });
    }
  } catch (_) {}
}

// Renderers poll readiness without queuing callbacks for old scenes or pets.
// Only the existing retry timer, recovery event or retry button can restart a failure.
function ensureSubpackage(name) {
  if (!subpackageState[name] && !inFlight.has(name) && !failedPackages.has(name)) {
    loadSubpackages(null, false, name);
  }
  return subpackageState[name];
}

function loadSubpackages(onEachLoaded, retry = false, only = '') {
  if (typeof onEachLoaded === 'function') mediaRecoveryOnEachLoaded = onEachLoaded;
  installMediaRecovery();
  if (!hasWx || typeof wx.loadSubpackage !== 'function') {
    if (only) subpackageState[only] = true;
    else subpackageState.extras = subpackageState.coats = true;
    if (onEachLoaded) onEachLoaded(only || 'all');
    return Promise.resolve();
  }
  const loadOne = name => {
    if ((only && only!==name) || subpackageState[name] || (retry && !failedPackages.has(name))) {
      return Promise.resolve(true);
    }
    if (inFlight.has(name)) return inFlight.get(name);
    let resolve;
    const task = new Promise(done => { resolve = done; });
    inFlight.set(name, task);
    const finish = success => {
      if (inFlight.get(name)!==task) return;
      inFlight.delete(name);
      clearTimeout(timer);
      if (success) {
        subpackageState[name] = true;
        failedPackages.delete(name);
        for (const [k, v] of imageCache) {
          if (k.startsWith('subpackages/'+name+'/')) retryImage(v);
        }
        if (onEachLoaded) onEachLoaded(name);
      } else {
        failedPackages.add(name);
        if (!retry) setTimeout(() => {
          if (failedPackages.has(name)) loadSubpackages(onEachLoaded,true,name);
        },1500);
      }
      resolve(success);
    };
    const timer = setTimeout(() => finish(false), 15000);
    try {
      wx.loadSubpackage({ name, success:()=>finish(true), fail:()=>finish(false) });
    } catch (_) { finish(false); }
    return task;
  };
  return Promise.all([loadOne('extras'),loadOne('coats')]);
}

function isLocalPhoto(path) {
  if (!hasWx || !wx.env || !wx.env.USER_DATA_PATH || typeof path !== 'string') return false;
  const dir = wx.env.USER_DATA_PATH + '/';
  return path.startsWith(dir) && /^pet_(?:photo|import)_\d+(?:_\d+)?\.(?:jpg|png|webp)$/.test(path.slice(dir.length));
}

function decodeStored(raw) {
  const data = require('./state').validateSave(typeof raw === 'string' ? JSON.parse(raw) : raw);
  for (const p of data.pets) {
    if (p.photoPath && !isLocalPhoto(p.photoPath)) throw Error('Invalid local photo');
  }
  return data;
}

function storedFingerprint(raw) {
  if (raw === '' || raw == null) return '';
  return typeof raw === 'string' ? raw : JSON.stringify(raw);
}

// Keep rollback files pinned across asynchronous photo decoding and canvas export.
// Any intervening load or save invalidates an outstanding directory listing.
const stagedPhotos = new Set();
const photoSlots = [BACKUP_KEY, RESTORE_KEY, CORRUPT_KEY, SAVE_KEY];
let photoSweep = null;
let nextPhotoSweep = 0;

function readSave() {
  photoSweep = null;
  if (!hasWx) return null;
  loadedPrimary = undefined;
  emptyStoreLoaded = false;
  blockedSave = true;
  backupInUse = false;
  corruptPrimary = false;
  let invalid = false;
  try {
    const primary = wx.getStorageSync(SAVE_KEY);
    const baseline = storedFingerprint(primary);
    for (const key of [SAVE_KEY, BACKUP_KEY, RESTORE_KEY]) {
      // A failed read is not a corrupt record: a newer save may still be present.
      const raw = key === SAVE_KEY ? primary : wx.getStorageSync(key);
      if (raw === '' || raw == null) continue;
      let data;
      try { data = decodeStored(raw); }
      catch (_) { invalid = true; if (key === SAVE_KEY) corruptPrimary = true; continue; }
      loadedPrimary = baseline;
      stateBaselines.set(data, baseline);
      backupInUse = key !== SAVE_KEY;
      blockedSave = false;
      if (backupInUse) showToast('主存档异常，已从本机备份恢复');
      return data;
    }
    loadedPrimary = baseline;
  } catch (_) {
    showToast('本机存档读取失败，已暂停覆盖，请重新打开');
    return null;
  }
  blockedSave = invalid;
  emptyStoreLoaded = !invalid;
  if (invalid) showToast('本机存档异常，已暂停覆盖，请导入备份');
  return null;
}

function readBeforeImport() {
  photoSweep = null;
  try {
    const raw = wx.getStorageSync(RESTORE_KEY);
    return raw ? decodeStored(raw) : null;
  } catch (_) { return null; }
}

function byteCount(text) {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
  }
  return bytes;
}

function preserveCorruptPrimary(raw) {
  if (!corruptPrimary || raw === '' || raw == null) return;
  try {
    // Keep the exact string (or legacy stored object), independently of the good
    // recovery/import snapshots. A failed quarantine must never replace primary.
    if (storedFingerprint(wx.getStorageSync(CORRUPT_KEY)) !== storedFingerprint(raw)) {
      wx.setStorageSync(CORRUPT_KEY, raw);
    }
  } catch (error) {
    if (!saveFailed) showToast('原存档暂未能留存，已暂停覆盖。请导出备份并检查本机空间后重试');
    throw error;
  }
}

// Keep a distinct pre-import snapshot. A routine save must never rotate it away.
function writeSave(stateObj, beforeImport = null) {
  photoSweep = null;
  if (!hasWx) { saveFailed = true; return false; }
  try {
    if (!stateObj || typeof stateObj !== 'object' || Array.isArray(stateObj) ||
        (beforeImport && (typeof beforeImport !== 'object' || Array.isArray(beforeImport)))) {
      throw Error('Invalid save state');
    }
    if (loadedPrimary === undefined) {
      // Direct first-time saves are safe only when every slot is reliably empty.
      // An import must not bypass an earlier read failure using an old backup.
      for (const key of [SAVE_KEY, BACKUP_KEY, RESTORE_KEY]) {
        if (storedFingerprint(wx.getStorageSync(key)) !== '') throw Error('Save not loaded');
      }
      loadedPrimary = '';
      emptyStoreLoaded = true;
      backupInUse = blockedSave = false;
    }
    if (blockedSave && !beforeImport) throw Error('Unreadable save');
    const current = beforeImport || stateObj;
    const knownState = stateBaselines.has(current);
    if (!knownState && !emptyStoreLoaded && !(blockedSave && beforeImport)) {
      throw Error('State not loaded');
    }
    const raw = JSON.stringify(stateObj);
    if (byteCount(raw) > 900 * 1024) throw Error('Save too large');
    const prev = wx.getStorageSync(SAVE_KEY);
    const expected = knownState ? stateBaselines.get(current) : loadedPrimary;
    // Check before touching either backup. Re-reading another session must not
    // authorize an older state object to replace the newer primary.
    if (storedFingerprint(prev) !== expected) throw Error('Save changed');
    preserveCorruptPrimary(prev);
    const pendingKey = beforeImport ? RESTORE_KEY : BACKUP_KEY;
    const previousSnapshot = beforeImport ? wx.getStorageSync(pendingKey) : null;
    if (beforeImport) {
      const snapshot = blockedSave && prev ? prev : JSON.stringify(beforeImport);
      wx.setStorageSync(pendingKey, snapshot);
    } else if (prev && !backupInUse && prev !== raw) {
      wx.setStorageSync(pendingKey, prev);
    }
    try {
      wx.setStorageSync(SAVE_KEY, raw);
    } catch (e) {
      if (beforeImport) wx.setStorageSync(pendingKey, previousSnapshot || '');
      throw e;
    }
    loadedPrimary = raw;
    emptyStoreLoaded = false;
    stateBaselines.set(stateObj, raw);
    if (beforeImport) stateBaselines.set(beforeImport, raw);
    backupInUse = corruptPrimary = blockedSave = saveFailed = false;
    // Maintenance must never turn a durable commit into a reported failure.
    try { afterPhotoCommit(raw); } catch (_) { photoSweep = null; }
    return true;
  } catch (_) {
    saveFailed = true;
    return false;
  }
}

function removePhotoFile(fs, path) {
  fs.unlinkSync(path);
  imageCache.delete(path);
  recentTextures.delete(path);
}

function discardNewPhoto(path) {
  if (!stagedPhotos.delete(path) || !isLocalPhoto(path)) return;
  try {
    // Another writer can adopt this path even before decoding completes.
    if (protectedPhotos(photoSlots.map(photoSlotBytes)).has(path.split('/').pop())) return;
    removePhotoFile(wx.getFileSystemManager(), path);
  } catch (_) {}
}

function photoSlotBytes(key) {
  const raw = wx.getStorageSync(key);
  if (raw == null) throw Error('Uncertain photo snapshot');
  return storedFingerprint(raw);
}

function protectedPhotos(records) {
  const names = new Set();
  for (const raw of records) {
    if (raw === '') continue;
    const record = JSON.parse(raw);
    const decoded = decodeStored(record);
    // The normal loader can repair fields. Deletion requires unambiguous
    // original bytes, including any extra fields the loader would drop.
    if (record.saveV !== decoded.saveV || JSON.stringify(record) !== raw ||
        record.pets.some(p => p.photoPath != null && !isLocalPhoto(p.photoPath))) {
      throw Error('Ambiguous photo snapshot');
    }
    for (const name of raw.match(/pet_(?:photo|import)_\d+_\d+\.(?:jpg|png|webp)/g) || []) names.add(name);
  }
  return names;
}

function afterPhotoCommit(raw) {
  if (stagedPhotos.size) {
    for (const pet of JSON.parse(raw).pets) stagedPhotos.delete(pet.photoPath);
  }
  const now = Date.now();
  if (stagedPhotos.size || now < nextPhotoSweep || !wx.env || !wx.env.USER_DATA_PATH ||
      typeof wx.getFileSystemManager !== 'function') return;
  const interval = 10 * 60 * 1000;
  nextPhotoSweep = now + interval;
  const dir = wx.env.USER_DATA_PATH;
  const fs = wx.getFileSystemManager();
  if (typeof fs.readdir !== 'function' || typeof fs.unlinkSync !== 'function') return;
  const ticket = {};
  photoSweep = ticket;
  const finish = () => { if (photoSweep === ticket) photoSweep = null; };
  fs.readdir({
    dirPath: dir,
    fail: finish,
    success(result) {
      if (photoSweep !== ticket) return;
      try {
        const files = result && result.files;
        if (!Array.isArray(files) || !files.length || stagedPhotos.size || dir !== wx.env.USER_DATA_PATH) return;
        // Examine one rotating window. Only the two exact formats generated
        // below qualify, never legacy names, subdirectories or recent files.
        const start = (Math.floor(now / interval) % Math.ceil(files.length / 256)) * 256;
        const candidates = new Set();
        for (const name of files.slice(start, start + 256)) {
          if (typeof name !== 'string') continue;
          const match = /^pet_(photo|import)_([1-9]\d{12})_[1-9]\d{0,8}\.(jpg|png|webp)$/.exec(name);
          if (!match || (match[1] === 'photo' && match[3] !== 'jpg')) continue;
          if (now - Number(match[2]) >= 24 * 60 * 60 * 1000) candidates.add(name);
        }
        if (!candidates.size) return;
        const records = photoSlots.map(photoSlotBytes);
        if (records[records.length - 1] !== raw) return;
        const keep = protectedPhotos(records);
        let removed = 0;
        for (const name of candidates) {
          if (keep.has(name)) continue;
          // Recheck every snapshot synchronously before each individual unlink.
          if (photoSlots.some((key, i) => photoSlotBytes(key) !== records[i]) ||
              photoSweep !== ticket || stagedPhotos.size || dir !== wx.env.USER_DATA_PATH) return;
          removePhotoFile(fs, dir + '/' + name);
          if (++removed === 4) break;
        }
      } catch (_) { /* Leave files alone on any read, validation or filesystem failure. */ }
      finally { finish(); }
    },
  });
}

function portableSave(state) {
  const copy = JSON.parse(JSON.stringify(state));
  for (const pet of copy.pets) {
    if (pet.photoPath) {
      if (!isLocalPhoto(pet.photoPath)) throw Error('Invalid photo');
      const data = wx.getFileSystemManager().readFileSync(pet.photoPath, 'base64');
      if (!data || data.length > 900 * 1024) throw Error('Photo unavailable');
      const ext = pet.photoPath.split('.').pop();
      pet.photo = 'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + data;
    }
    delete pet.photoPath;
  }
  return copy;
}

async function stagePhotos(imported) {
  photoSweep = null;
  const created = [];
  try {
    for (const pet of imported.pets) {
      if (pet.photoPath && !pet.photo) throw Error('Missing image data');
      pet.photoPath = null;
      if (!pet.photo) continue;
      const file = persistDataUrlPhoto(pet.photo);
      if (!file) throw Error('Photo write failed');
      created.push(file);
      await new Promise((resolve, reject) => {
        const img = wx.createImage();
        const timer = setTimeout(() => reject(Error('Photo timeout')), 6000);
        img.onload = () => {
          clearTimeout(timer);
          if (img.width && img.height) resolve();
          else reject(Error('Empty image'));
        };
        img.onerror = () => { clearTimeout(timer); reject(Error('Invalid image')); };
        img.src = file;
      });
      pet.photoPath = file;
      delete pet.photo;
    }
    return created;
  } catch (e) {
    created.forEach(discardNewPhoto);
    throw e;
  }
}

function initPrivacyListener() {
  if (!hasWx || typeof wx.onNeedPrivacyAuthorization !== 'function') return;
  wx.onNeedPrivacyAuthorization((resolve) => {
    wx.showModal({
      title: '隐私保护提示',
      content: '选择照片会访问相册，导入或导出存档会使用剪贴板。照片保存在本机，导出时会随存档复制。可在右上角菜单查看隐私保护指引。是否继续？',
      confirmText: '同意',
      cancelText: '暂不',
      success: (res) => {
        if (res.confirm) {
          resolve({ buttonId: 'agree-privacy', event: 'agree' });
        } else {
          resolve({ event: 'disagree' });
        }
      },
      fail: () => resolve({ event: 'disagree' }),
    });
  });
}

function pickAndSavePhoto(observeCanvas) {
  photoSweep = null;
  return new Promise((resolve, reject) => {
    if (!hasWx || (typeof wx.chooseMedia !== 'function' && typeof wx.chooseImage !== 'function')) {
      reject(new Error('当前环境不支持选图'));
      return;
    }
    let phase = 'select', timer;
    const finish = (error, path) => {
      if (phase === 'done') return;
      phase = 'done';
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(path);
    };
    const choose = typeof wx.chooseMedia === 'function' ? wx.chooseMedia : wx.chooseImage;
    choose.call(wx, {
      count: 1,
      mediaType: ['image'],
      sourceType: ['album'],
      sizeType: ['compressed'],
      success: (res) => {
        if (phase !== 'select') return;
        const tempFilePath = res && ((res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath) ||
          (res.tempFilePaths && res.tempFilePaths[0]));
        if (!tempFilePath) {
          finish(new Error('未获取到照片文件'));
          return;
        }
        phase = 'decode';
        // Do not time out the user's album selection. Once selected, a silent
        // decoder/export callback must not keep the scene's busy lock forever.
        timer = setTimeout(() => finish(new Error('照片处理超时，请重试或换一张图片')), 12000);
        const discardExport = path => {
          if (!path || path === tempFilePath || isLocalPhoto(path)) return;
          try { wx.getFileSystemManager().unlinkSync(path); } catch (_) {}
        };
        const saveLocal = (srcPath) => {
          if (phase !== 'encode') { discardExport(srcPath); return; }
          try {
            if (!srcPath) throw Error('图片压缩失败');
            const fs = wx.getFileSystemManager();
            const targetPath = `${wx.env.USER_DATA_PATH}/pet_photo_${Date.now()}_${++photoSerial}.jpg`;
            fs.saveFileSync(srcPath, targetPath);
            stagedPhotos.add(targetPath);
            finish(null, targetPath);
          } catch (err) {
            finish(err);
          } finally { discardExport(srcPath); }
        };
        try {
          const img = wx.createImage();
          img.onload = () => {
            if (phase !== 'decode') return;
            phase = 'encode';
            try {
              const w = img.width, h = img.height;
              if (!w || !h) throw Error('无效图片');
              const scale = Math.min(1, PHOTO_SAVED_EDGE / Math.max(w, h));
              const tw = Math.max(1, Math.round(w * scale));
              const th = Math.max(1, Math.round(h * scale));
              const off = createOffscreenCanvas(tw, th);
              const g = off.getContext('2d');
              g.fillStyle = '#ffffff';
              g.fillRect(0, 0, tw, th);
              g.drawImage(img, 0, 0, tw, th);
              // Read only the already scaled, local canvas; the save still resolves to a path.
              if (typeof observeCanvas === 'function') observeCanvas(g, tw, th);
              const opts = {fileType: 'jpg', quality: 0.85, width: tw, height: th, destWidth: tw, destHeight: th};
              if (typeof off.toTempFilePath === 'function') {
                off.toTempFilePath({
                  ...opts,
                  success: out => saveLocal(out && out.tempFilePath),
                  fail: error => finish(error || new Error('图片压缩失败')),
                });
              } else {
                saveLocal(off.toTempFilePathSync(opts));
              }
            } catch (e) { finish(e); }
          };
          img.onerror = () => {
            if (phase === 'decode') finish(new Error('照片读取失败，请换一张 JPG/PNG 照片'));
          };
          img.src = tempFilePath;
        } catch (e) { finish(e); }
      },
      fail: (err) => finish(err || new Error('照片选择失败')),
    });
  });
}

function persistDataUrlPhoto(dataUrl) {
  if (!hasWx || typeof dataUrl !== 'string' || !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) return null;
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return null;
  const b64 = dataUrl.slice(comma + 1);
  if (!b64 || b64.length > 900 * 1024) return null;
  try {
    const fs = wx.getFileSystemManager();
    const ext = dataUrl.startsWith('data:image/png') ? 'png' : dataUrl.startsWith('data:image/webp') ? 'webp' : 'jpg';
    const targetPath = `${wx.env.USER_DATA_PATH}/pet_import_${Date.now()}_${++photoSerial}.${ext}`;
    fs.writeFileSync(targetPath, b64, 'base64');
    stagedPhotos.add(targetPath);
    return targetPath;
  } catch (_) {
    return null;
  }
}

function readClipboard() {
  return new Promise((resolve, reject) => {
    if (!hasWx || typeof wx.getClipboardData !== 'function') {
      reject(new Error('当前环境不支持读取剪贴板'));
      return;
    }
    wx.getClipboardData({
      success: (res) => resolve((res && res.data) || ''),
      fail: (err) => reject(err),
    });
  });
}

function showToast(title) {
  if (hasWx && typeof wx.showToast === 'function') {
    wx.showToast({ title: String(title).slice(0, 26), icon: 'none', duration: 1800 });
  }
}

function showConfirm(title, content) {
  return new Promise((resolve) => {
    if (!hasWx || typeof wx.showModal !== 'function') {
      resolve(false);
      return;
    }
    wx.showModal({
      title,
      content,
      confirmText: '确认',
      cancelText: '取消',
      success: (res) => resolve(!!res.confirm),
      fail: () => resolve(false),
    });
  });
}

function promptText(defaultValue = '', maxLength = 20) {
  return new Promise((resolve) => {
    if (!hasWx || typeof wx.showKeyboard !== 'function' || typeof wx.onKeyboardConfirm !== 'function' || typeof wx.onKeyboardComplete !== 'function') {
      showToast('当前环境不支持键盘输入');
      resolve(null);
      return;
    }
    let finished = false;
    const cleanup = () => {
      if (typeof wx.offKeyboardConfirm === 'function') wx.offKeyboardConfirm(onConfirm);
      if (typeof wx.offKeyboardComplete === 'function') wx.offKeyboardComplete(onComplete);
    };
    const onConfirm = (res) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (typeof wx.hideKeyboard === 'function') wx.hideKeyboard();
      resolve((res && typeof res.value === 'string') ? res.value.trim() : '');
    };
    const onComplete = () => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(null);
    };
    wx.onKeyboardConfirm(onConfirm);
    wx.onKeyboardComplete(onComplete);
    wx.showKeyboard({
      defaultValue: String(defaultValue || ''),
      maxLength,
      multiple: false,
      confirmHold: false,
      confirmType: 'done',
      fail: onComplete,
    });
  });
}

function exportSaveToClipboard(stateObj) {
  return new Promise((resolve) => {
    if (!hasWx || typeof wx.setClipboardData !== 'function') {
      resolve(false);
      return;
    }
    const data = JSON.stringify(portableSave(stateObj));
    if (data.length > 8 * 1024 * 1024) { resolve(false); return; }
    wx.setClipboardData({
      data,
      success: () => resolve(true),
      fail: () => resolve(false),
    });
  });
}

function createAudioManager() {
  let bgm = null;
  let muted = false;

  function startBgm() {
    if (!hasWx || muted || !subpackageState.extras) return;
    if (!bgm) {
      if (typeof wx.createInnerAudioContext !== 'function') return;
      // A failed native audio context must not interrupt a scene's render pass.
      try {
        const context = wx.createInnerAudioContext();
        context.src = resolveAssetPath('assets/v65/music.mp3');
        context.loop = true;
        context.volume = 0.45;
        context.onError(() => {});
        bgm = context;
      } catch (_) { return; }
    }
    try { bgm.play(); } catch (_) {}
  }

  function setMuted(flag) {
    muted = !!flag;
    if (!bgm) return;
    if (muted) {
      try { bgm.pause(); } catch (_) {}
    }
  }

  if (hasWx) {
    if (typeof wx.onShow === 'function') {
      wx.onShow(() => { if (!muted && bgm) startBgm(); });
    }
    if (typeof wx.onAudioInterruptionEnd === 'function') {
      wx.onAudioInterruptionEnd(() => { if (!muted && bgm) startBgm(); });
    }
  }

  return {
    supportsMusic: hasWx && typeof wx.createInnerAudioContext === 'function',
    startBgm,
    setMuted,
    isMuted: () => muted,
  };
}

module.exports = {
  hasWx,
  menuRect,
  failedPackages,
  frameFailures,
  readBeforeImport,
  discardNewPhoto,
  portableSave,
  stagePhotos,
  saveFailed: () => saveFailed,
  subpackageState,
  resolveAssetPath,
  getViewport,
  createMainCanvas,
  createOffscreenCanvas,
  loadImage,
  isImageReady,
  retryImage,
  ensureSubpackage,
  loadSubpackages,
  readSave,
  writeSave,
  initPrivacyListener,
  pickAndSavePhoto,
  persistDataUrlPhoto,
  readClipboard,
  showToast,
  showConfirm,
  promptText,
  exportSaveToClipboard,
  createAudioManager,
};
