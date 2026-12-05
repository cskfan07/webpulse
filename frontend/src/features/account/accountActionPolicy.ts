// Account identity retention is independent of the optimization switch.
// Only new offline edits and automatic replay are intervention features.
export type ActionGate = { verified: boolean; enabled: boolean; automatic: boolean };
export const canQueueAccountAction = (gate: ActionGate) => gate.verified || gate.enabled;
export const canReplayAccountAction = (gate: ActionGate, manual: boolean) => gate.verified && (manual || gate.enabled && gate.automatic);
