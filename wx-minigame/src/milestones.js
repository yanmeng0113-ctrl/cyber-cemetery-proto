/**
 * 玩家与宠物里程碑、祝福信物上墙（keepsakes）与小屋装饰解锁（decor_tree / decor_lamp）
 */

const { isMine } = require('./state');

const PLAYER_MS = [
  { n: 5, label: '鲜花×3 · 星灯×3', reward: { flower: 3, starLamp: 3 } },
  { n: 15, label: '玩具×1', reward: { toy: 1 } },
  { n: 30, label: '衣服×1（配饰可重复使用）', reward: { clothes: 1 } },
  { n: 50, label: '星灯×5 · 称号「常来看看的人」', reward: { starLamp: 5 }, title: '常来看看的人' },
  { n: 100, label: '衣服×2', reward: { clothes: 2 } },
  { n: 200, label: '玩具×2', reward: { toy: 2 } },
  { n: 365, label: '衣服×1 · 称号「守灯人」', reward: { clothes: 1 }, title: '守灯人' },
];
const BLESS_TIERS = [[7, 'bless7', '心愿祝福牌'], [30, 'bless30', '长寿结'], [100, 'bless100', '金铃铛']];
const DECOR_UNLOCKS = [{ n: 200, decor: 'decor_tree', name: '纪念小树' }, { n: 500, decor: 'decor_lamp', name: '长明小灯' }];

function grantReward(state, reward) {
  if (!state.inv) state.inv = {};
  for (const k of Object.keys(reward)) {
    state.inv[k] = (state.inv[k] || 0) + reward[k];
  }
}

function checkMilestones(state) {
  const notices = [];
  if (!Array.isArray(state.milestonesHit)) state.milestonesHit = [];
  if (!Array.isArray(state.petMilestonesHit)) state.petMilestonesHit = [];
  if (!Array.isArray(state.titles)) state.titles = [];

  for (const m of PLAYER_MS) {
    if ((state.playerTotal || 0) >= m.n && !state.milestonesHit.some(v => Number(v) === m.n)) {
      state.milestonesHit.push(m.n);
      grantReward(state, m.reward);
      if (m.title && !state.titles.includes(m.title)) state.titles.push(m.title);
      notices.push(`心意满 ${m.n} 次，获得${m.label}`);
    }
  }

  for (const pet of state.pets) {
    if (!isMine(state, pet)) continue;
    const c = pet.counts || {};
    // Old WX merged the two kinds of wishes. Keep that total for legacy saves,
    // while new/imported saves keep pray and bless separate.
    const wishTotal = c.pray !== undefined || c.bless !== undefined ? (c.pray || 0) + (c.bless || 0) : (c.wish || 0);
    const blessTotal = c.bless !== undefined ? c.bless : (c.wish || 0);
    const prayerTotal = c.pray !== undefined ? c.pray : (c.wish || 0);
    const totalCare = (c.fed || 0) + (c.starLamp || 0) + (c.flower || 0) + wishTotal + (c.interact || 0);
    const checks = [
      ['fed10', (c.fed || 0) >= 10, { food: 3 }, '投喂满10次 · 粮×3'],
      ['candle25', (c.starLamp || 0) >= 25, { starLamp: 5 }, '星灯满25次 · 星灯×5'],
      ['all50', (c.fed || 0) + (c.starLamp || 0) + (c.flower || 0) + prayerTotal >= 50, { flower: 5 }, '探望满50次 · 鲜花×5'],
    ];
    for (const [key, ok, reward, label] of checks) {
      const hitKey = `${key}@${pet.id}`;
      if (ok && !state.petMilestonesHit.includes(hitKey)) {
        state.petMilestonesHit.push(hitKey);
        grantReward(state, reward);
        notices.push(`${pet.name} · ${label}`);
      }
    }

    for (const [need, key, keepName] of BLESS_TIERS) {
      const hitKey = `${key}@${pet.id}`;
      if (blessTotal >= need && !state.petMilestonesHit.includes(hitKey)) {
        state.petMilestonesHit.push(hitKey);
        if (!Array.isArray(pet.keepsakes)) pet.keepsakes = [];
        if (!pet.keepsakes.includes(keepName)) pet.keepsakes.push(keepName);
        notices.push(`祝福满 ${need} 句，${pet.name} 获得「${keepName}」已挂上墙`);
      }
    }

    for (const d of DECOR_UNLOCKS) {
      if (totalCare >= d.n) {
        if (!Array.isArray(pet.decor)) pet.decor = [];
        if (!pet.decor.includes(d.decor)) {
          pet.decor.push(d.decor);
          notices.push(`照顾满 ${d.n} 次，${pet.name} 的小屋添置了「${d.name}」`);
        }
      }
    }
  }

  return notices;
}

module.exports = {
  checkMilestones, PLAYER_MS,
};
