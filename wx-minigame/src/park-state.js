/* Shared, bounded save data for the daily park encounters. No rendering APIs. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GardenParkState = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const TYPES = ['food', 'starLamp', 'flower', 'toy', 'clothes'];
  const count = (value, max) => Math.min(max, Math.max(0, Math.floor(Number(value) || 0)));
  function day(value) {
    if (!value) return '';
    const m = typeof value === 'string' && /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
    if (!m) throw new Error('Invalid park day');
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) throw new Error('Invalid park day');
    return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  }
  function normalize(state) {
    const date = day(state.blobDate);
    let raw = state.parkState;
    const legacy = raw == null;
    // Legacy saves did not retain live entities. Preserve their already-used
    // limits; missing historical rewards cannot safely be invented on migration.
    if (raw == null) raw = { v: 1, day: date, blobs: [], drops: [] };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1 || day(raw.day) !== date ||
        !Array.isArray(raw.blobs) || raw.blobs.length > 5 || !Array.isArray(raw.drops) || raw.drops.length > 3) {
      throw new Error('Invalid park entities');
    }
    const ids = new Set();
    function entity(value, drop) {
      if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.id !== 'string' ||
          !/^[A-Za-z0-9_-]{1,80}$/.test(value.id) || ids.has(value.id) ||
          !Number.isFinite(value.x) || !Number.isFinite(value.y) || value.x < 0 || value.x > 4800 || value.y < 0 || value.y > 3200) {
        throw new Error('Invalid park entity');
      }
      ids.add(value.id);
      const clean = { id: value.id, x: value.x, y: value.y };
      if (drop) {
        clean.type = value.type === 'candle' ? 'starLamp' : value.type;
        if (!TYPES.includes(clean.type)) throw new Error('Invalid park reward');
      }
      return clean;
    }
    const spawned = count(state.blobSpawned, 5), dropped = count(state.blobDrops, 3);
    if (!legacy && (raw.drops.length > dropped || raw.blobs.length + dropped > spawned)) throw new Error('Inconsistent park counters');
    state.blobDate = date;
    state.parkState = { v: 1, day: date, blobs: raw.blobs.map(v => entity(v, false)), drops: raw.drops.map(v => entity(v, true)) };
    state.blobSpawned = Math.max(spawned, dropped);
    state.blobDrops = dropped;
    return state.parkState;
  }
  function rollDay(state, date, lampKey) {
    normalize(state);
    date = day(date);
    if (state.blobDate === date) return false;
    // Carry yesterday's earned rewards into the bag once, rather than deleting
    // them at midnight. The bag and cleared queue enter the same next save.
    for (const drop of state.parkState.drops) {
      const key = drop.type === 'starLamp' ? lampKey : drop.type;
      state.inv[key] = Math.min(Number.MAX_SAFE_INTEGER, (Number(state.inv[key]) || 0) + 1);
    }
    state.blobDate = date;
    state.blobSpawned = state.blobDrops = 0;
    state.parkState = { v: 1, day: date, blobs: [], drops: [] };
    return true;
  }
  function snapshot(state, blobs, drops) {
    state.parkState = {
      v: 1, day: state.blobDate,
      blobs: blobs.map(b => ({ id: b.id, x: b.x, y: b.y })),
      drops: drops.map(p => ({ id: p.id, x: p.x, y: p.y, type: p.type === 'candle' ? 'starLamp' : p.type })),
    };
    return state.parkState;
  }
  return { normalize, rollDay, snapshot };
});
