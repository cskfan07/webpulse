// Deterministic request-admission profiles. Not passed to the prediction engine.
export const scenarios = Object.freeze({
  stable: { label: 'Stable connectivity', duration: 35 },
  gradual: { label: 'Gradual degradation', duration: 60 },
  sudden: { label: 'Sudden outage', duration: 45 },
  unstable: { label: 'Unstable connectivity', duration: 55 },
  recovery: { label: 'Degradation and recovery', duration: 75 },
});
const healthy = { delayMs: 40, kbps: 10000, blocked: false };
export function profileAt(id, elapsed) {
  if (!Object.hasOwn(scenarios, id) || !Number.isFinite(elapsed) || elapsed < 0 || elapsed >= scenarios[id].duration) return { ...healthy };
  const s = elapsed;
  const ramp = () => ({ delayMs: Math.round(40 + Math.max(0, s - 12) * 24), kbps: Math.max(96, Math.round(10000 / (1 + Math.max(0, s - 12) ** 2))), blocked: false });
  switch (id) {
    case 'gradual': return ramp();
    case 'sudden': return s >= 15 && s < 35 ? { delayMs: 0, kbps: 0, blocked: true } : { ...healthy };
    case 'unstable': return s < 10 ? { ...healthy } : { delayMs: [80, 950, 150, 650, 300][Math.floor((s - 10) / 3) % 5], kbps: 220, blocked: false };
    case 'recovery': return s < 38 ? ramp() : s < 55 ? { delayMs: 0, kbps: 0, blocked: true } : { ...healthy };
    default: return { ...healthy };
  }
}
