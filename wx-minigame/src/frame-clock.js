// Both hosts supply milliseconds. Preserve ordinary slow frames, but abandon
// excess stall time instead of replaying a backlog of movement and interactions.
function createGardenFrameClock(startMs) {
  let last = startMs;
  const stepMs = 50, maxSteps = 3;
  function reset(now) { last = now; }
  function advance(now, update) {
    if (!Number.isFinite(now)) return;
    const elapsed = Math.min(now - last, stepMs * maxSteps);
    last = now;
    if (elapsed <= 0) return;
    const count = Math.ceil(elapsed / stepMs);
    const dt = elapsed / (count * 1000);
    for (let i = 0; i < count; i++) update(dt);
  }
  return { advance, reset };
}
if (typeof module === 'object' && module.exports) module.exports = createGardenFrameClock;
