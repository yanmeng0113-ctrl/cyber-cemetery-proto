/** Local reward transactions: a failed save leaves the claim available. */
const { todayStr } = require('./state');
const DAILY_REWARD = { food: 2, starLamp: 2, flower: 1 };
const PIONEER_REWARD = { food: 20, starLamp: 20, clothes: 3, toy: 1 };
function claimReward(state, kind, save) {
  const today = todayStr();
  if (kind !== 'daily' && kind !== 'pioneer') return { ok: false, reason: 'invalid' };
  if (kind === 'daily' ? state.lastGiftDate === today : state.claimed && state.claimed.pioneer) {
    return { ok: false, reason: 'claimed' };
  }
  const keys = ['inv', 'claimed', 'lastGiftDate', 'loginDays'];
  const snapshot = Object.fromEntries(keys.map(k => [k, { exists: Object.prototype.hasOwnProperty.call(state, k), value: JSON.parse(JSON.stringify(state[k] === undefined ? null : state[k])) }]));
  if (kind === 'daily') { state.lastGiftDate = today; state.loginDays = (state.loginDays || 0) + 1; }
  else { state.claimed = Object.assign({}, state.claimed, { pioneer: true }); }
  const reward = kind === 'daily' ? DAILY_REWARD : PIONEER_REWARD;
  for (const key of Object.keys(reward)) state.inv[key] = (state.inv[key] || 0) + reward[key];
  let saved = false;
  try { saved = !!save(state); } catch (_) { /* leave retry available */ }
  if (!saved) {
    for (const key of keys) {
      if (snapshot[key].exists) state[key] = snapshot[key].value;
      else delete state[key];
    }
    return { ok: false, reason: 'save' };
  }
  return { ok: true, reward };
}
module.exports = { claimReward, DAILY_REWARD, PIONEER_REWARD };
