export const SCENARIOS = {
  'wall-route': { rules: 'W', seed: 571017, round: 50, a: 'attacker', b: 'codex', label: 'W · 打開回家路線' },
  'wall-risk': { rules: 'W', seed: 571031, round: 12, a: 'codex', b: 'codex', label: 'W · 一槍也可能幫到對手' },
  'throw-counter': { rules: 'T', seed: 571002, round: 39, a: 'attacker', b: 'codex', label: 'T · 投旗後反擊' },
  'throw-loop': { rules: 'T', seed: 571114, round: 122, a: 'codex', b: 'codex', label: 'T · 領先時投擲與回收' },
  'throw-wall': { rules: 'TW', seed: 571012, round: 14, a: 'attacker', b: 'codex', label: 'TW · 投旗、破牆與送回' },
} as const;
export type ScenarioId = keyof typeof SCENARIOS;
export function isScenarioId(value: unknown): value is ScenarioId {
  return typeof value === 'string' && Object.hasOwn(SCENARIOS, value);
}
