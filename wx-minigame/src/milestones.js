/**
 * 玩家与宠物里程碑、祝福信物上墙（keepsakes）与小屋装饰解锁（decor_tree / decor_lamp）
 */

const { isMine } = require('./state');

const PLAYER_MS = [
  { n: 5, label: '粮+2 · 鲜花+2', reward: { food: 2, flower: 2 }, title: '守园人' },
  { n: 15, label: '星灯+3 · 玩具+2', reward: { starLamp: 3, toy: 2 }, title: '星光常客' },
  { n: 30, label: '粮+5 · 鲜花+5', reward: { food: 5, flower: 5 }, title: '春樱之友' },
  { n: 60, label: '星灯+5 · 玩具+3', reward: { starLamp: 5, toy: 3 }, title: '温柔守护者' },
];

const BLESS_TIERS = [
  [3, 'bless3', '心愿祝福牌'],
  [10, 'bless10', '长寿结'],
  [25, 'bless25', '金铃铛'],
];

const DECOR_UNLOCKS = [
  { n: 15, decor: 'decor_tree', name: '纪念小树' },
  { n: 40, decor: 'decor_lamp', name: '长明小灯' },
];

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
    if ((state.playerTotal || 0) >= m.n && !state.milestonesHit.includes(m.n)) {
      state.milestonesHit.push(m.n);
      grantReward(state, m.reward);
      if (m.title && !state.titles.includes(m.title)) state.titles.push(m.title);
      notices.push(`心意满 ${m.n} 次，获得称号「${m.title}」`);
    }
  }

  for (const pet of state.pets) {
    if (!isMine(state, pet)) continue;
    const c = pet.counts || {};
    const totalCare = (c.fed || 0) + (c.starLamp || 0) + (c.flower || 0) + (c.wish || 0) + (c.interact || 0);

    for (const [need, key, keepName] of BLESS_TIERS) {
      const hitKey = `${key}@${pet.id}`;
      if ((c.wish || 0) >= need && !state.petMilestonesHit.includes(hitKey)) {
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
  checkMilestones,
};
