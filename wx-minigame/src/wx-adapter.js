/**
 * 微信小游戏原生适配层
 * 封装：视口/安全区、图片加载与分包路由、本地存档、隐私授权选图落盘、音频、键盘与弹窗。
 */

const { validateSave } = require('./state');
const SAVE_KEY = 'star_garden_wx_save_v1';
const BACKUP_KEY = 'star_garden_wx_backup_v1';
const PHOTO_SAVED_EDGE = 480;

const hasWx = typeof wx !== 'undefined';

const imageCache = new Map();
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

function resolveAssetPath(rawPath) {
  if (EXTRA_FILE_MAP[rawPath]) return EXTRA_FILE_MAP[rawPath];
  if (rawPath.startsWith('assets/v65/coats/')) {
    return rawPath.replace('assets/v65/coats/', 'subpackages/coats/v65/coats/');
  }
  return rawPath;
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
  const resolved = resolveAssetPath(rawPath);
  if (imageCache.has(resolved)) {
    const cached = imageCache.get(resolved);
    if (cached._loaded && onLoad) onLoad(cached);
    return cached;
  }
  const img = hasWx ? wx.createImage() : {};
  img._loaded = false;
  img._failed = false;
  img._retries = 0;
  img._path = resolved;
  img.onload = () => {
    img._loaded = true;
    img._failed = false;
    if (onLoad) onLoad(img);
  };
  img.onerror = () => {
    if (img._retries < 2) {
      img._retries += 1;
      setTimeout(() => { img.src = resolved; }, 250 * img._retries);
    } else {
      img._failed = true;
    }
  };
  img.src = resolved;
  imageCache.set(resolved, img);
  return img;
}

function isImageReady(img) {
  return !!(img && img._loaded && img.width > 0 && img.height > 0);
}

function loadSubpackages(onEachLoaded) {
  if (!hasWx || typeof wx.loadSubpackage !== 'function') {
    subpackageState.extras = true;
    subpackageState.coats = true;
    if (onEachLoaded) onEachLoaded('all');
    return Promise.resolve();
  }
  const loadOne = (name) => new Promise((resolve) => {
    wx.loadSubpackage({
      name,
      success: () => {
        subpackageState[name] = true;
        // 清理之前因分包未就绪而失败的图片缓存，便于自动重试
        for (const [k, v] of imageCache.entries()) {
          if (v._failed && k.startsWith(`subpackages/${name}/`)) {
            imageCache.delete(k);
          }
        }
        if (onEachLoaded) onEachLoaded(name);
        resolve(true);
      },
      fail: () => resolve(false),
    });
  });
  return Promise.all([loadOne('extras'), loadOne('coats')]);
}

// Keep raw bytes for the backup. Never rotate a damaged primary over a healthy one.
let loadedPrimary;
let primaryValid = false;

function readRaw(key) {
  const data = wx.getStorageSync(key);
  if (data == null || data === '') return '';
  return typeof data === 'string' ? data : JSON.stringify(data);
}

function readSlot(key) {
  const raw = readRaw(key);
  if (!raw) return { raw, state: null };
  try {
    return { raw, state: validateSave(JSON.parse(raw)) };
  } catch (_) {
    return { raw, state: null };
  }
}

function readSave() {
  if (!hasWx) return null;
  loadedPrimary = undefined;
  primaryValid = false;
  try {
    const main = readSlot(SAVE_KEY);
    if (main.state) {
      loadedPrimary = main.raw;
      primaryValid = true;
      return main.state;
    }
    const backup = readSlot(BACKUP_KEY);
    if (backup.state || (!main.raw && !backup.raw)) {
      loadedPrimary = main.raw;
      if (backup.state) showToast('已从上次备份恢复园子');
      return backup.state;
    }
  } catch (_) {}
  // A transient read error must not let an empty session overwrite the real save.
  showToast('旧档读取失败，已暂停保存，请重新打开');
  return null;
}

function encodeSave(state) {
  const raw = JSON.stringify(state);
  // A UTF-16 code unit contributes at most 3 UTF-8 bytes.
  if (raw.length <= 300 * 1024) return raw;
  let bytes = 0;
  for (const char of raw) {
    const cp = char.codePointAt(0);
    bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
    if (bytes > 900 * 1024) throw new Error('save too large');
  }
  return raw;
}

function writeSave(stateObj, beforeImport = null) {
  if (!hasWx || loadedPrimary === undefined) return false;
  try {
    const raw = encodeSave(stateObj);
    if (readRaw(SAVE_KEY) !== loadedPrimary) return false;
    // On explicit replacement include any changes still held only in memory.
    const snapshot = beforeImport ? encodeSave(beforeImport) : primaryValid ? loadedPrimary : '';
    if (snapshot) wx.setStorageSync(BACKUP_KEY, snapshot);
    wx.setStorageSync(SAVE_KEY, raw);
    loadedPrimary = raw;
    primaryValid = true;
    return true;
  } catch (_) {
    return false;
  }
}

function commitImportedSave(imported, current) {
  const staged = [];
  let committed = false;
  try {
    for (const pet of imported.pets) {
      if (pet.photo) {
        const path = persistDataUrlPhoto(pet.photo);
        if (!path) return '照片保存失败，未导入存档';
        staged.push(path);
        pet.photoPath = path;
      }
      delete pet.photo;
    }
    committed = writeSave(imported, current);
    return committed ? null : '备份或保存失败，未导入存档';
  } finally {
    if (!committed) {
      for (const path of staged) {
        try { wx.getFileSystemManager().unlinkSync(path); } catch (_) {}
      }
    }
  }
}

function initPrivacyListener() {
  if (!hasWx || typeof wx.onNeedPrivacyAuthorization !== 'function') return;
  wx.onNeedPrivacyAuthorization((resolve) => {
    wx.showModal({
      title: '隐私保护提示',
      content: '《星星小园》仅在您主动上传纪念照片时使用相册权限，照片只保存在本机小游戏目录，不上传至任何服务器。是否同意继续？',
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

function pickAndSavePhoto() {
  return new Promise((resolve, reject) => {
    if (!hasWx || typeof wx.chooseMedia !== 'function') {
      reject(new Error('当前环境不支持选图'));
      return;
    }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const tempFilePath = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!tempFilePath) {
          reject(new Error('未获取到照片文件'));
          return;
        }
        const saveLocal = (srcPath) => {
          try {
            const fs = wx.getFileSystemManager();
            const targetPath = `${wx.env.USER_DATA_PATH}/pet_photo_${Date.now()}.jpg`;
            fs.saveFileSync(srcPath, targetPath);
            resolve(targetPath);
          } catch (err) {
            reject(err);
          }
        };
        const img = wx.createImage();
        img.onload = () => {
          const w = img.width || 480;
          const h = img.height || 480;
          const scale = Math.min(1, PHOTO_SAVED_EDGE / Math.max(w, h));
          const tw = Math.max(1, Math.round(w * scale));
          const th = Math.max(1, Math.round(h * scale));
          const off = createOffscreenCanvas(tw, th);
          const g = off.getContext('2d');
          g.fillStyle = '#ffffff';
          g.fillRect(0, 0, tw, th);
          g.drawImage(img, 0, 0, tw, th);
          if (typeof off.toTempFilePath === 'function') {
            off.toTempFilePath({
              fileType: 'jpg',
              quality: 0.85,
              width: tw,
              height: th,
              destWidth: tw,
              destHeight: th,
              success: (out) => saveLocal((out && out.tempFilePath) || tempFilePath),
              fail: () => saveLocal(tempFilePath),
            });
            return;
          }
          try {
            const compressedTmp = off.toTempFilePathSync({
              fileType: 'jpg',
              quality: 0.85,
              width: tw,
              height: th,
              destWidth: tw,
              destHeight: th,
            });
            saveLocal(compressedTmp);
          } catch (_) {
            saveLocal(tempFilePath);
          }
        };
        img.onerror = () => reject(new Error('照片读取失败，请换一张 JPG/PNG 照片'));
        img.src = tempFilePath;
      },
      fail: (err) => reject(err),
    });
  });
}

let importPhotoSeq = 0;
function persistDataUrlPhoto(dataUrl) {
  if (!hasWx || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return null;
  const b64 = dataUrl.slice(comma + 1);
  if (!b64 || b64.length > 900 * 1024) return null;
  try {
    const fs = wx.getFileSystemManager();
    const ext = dataUrl.indexOf('image/png') >= 0 ? 'png' : 'jpg';
    const targetPath = `${wx.env.USER_DATA_PATH}/pet_import_${Date.now()}_${++importPhotoSeq}.${ext}`;
    fs.writeFileSync(targetPath, b64, 'base64');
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
    if (!hasWx || typeof wx.showKeyboard !== 'function') {
      resolve(defaultValue);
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
      wx.hideKeyboard();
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
    });
  });
}

function exportSaveToClipboard(stateObj) {
  return new Promise((resolve) => {
    if (!hasWx || typeof wx.setClipboardData !== 'function') {
      resolve(false);
      return;
    }
    wx.setClipboardData({
      // Keep local paths for same-device restore, never copy legacy inline photos.
      data: JSON.stringify(stateObj, (key, value) => {
        if (key === 'photo' || (typeof value === 'string' && /^data:image\//i.test(value))) return undefined;
        return value;
      }),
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
      bgm = wx.createInnerAudioContext();
      bgm.src = resolveAssetPath('assets/v65/music.mp3');
      bgm.loop = true;
      bgm.volume = 0.45;
      bgm.onError(() => {});
    }
    try { bgm.play(); } catch (_) {}
  }

  function setMuted(flag) {
    muted = !!flag;
    if (!bgm) return;
    if (muted) {
      try { bgm.pause(); } catch (_) {}
    } else {
      startBgm();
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
    startBgm,
    setMuted,
    isMuted: () => muted,
  };
}

module.exports = {
  hasWx,
  subpackageState,
  resolveAssetPath,
  getViewport,
  createMainCanvas,
  createOffscreenCanvas,
  loadImage,
  isImageReady,
  loadSubpackages,
  readSave,
  writeSave,
  commitImportedSave,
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
