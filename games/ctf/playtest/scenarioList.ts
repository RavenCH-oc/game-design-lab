export const SCENARIOS = {
  'wall-route': { rules: 'W', seed: 571017, round: 50, a: 'attacker', b: 'codex', label: 'W · 打開回家路線' },
  'wall-risk': { rules: 'W', seed: 571031, round: 12, a: 'codex', b: 'codex', label: 'W · 一槍也可能幫到對手' },
  'throw-counter': { rules: 'T', seed: 571002, round: 39, a: 'attacker', b: 'codex', label: 'T · 投旗後反擊' },
  'throw-loop': { rules: 'T', seed: 571114, round: 122, a: 'codex', b: 'codex', label: 'T · 領先時投擲與回收' },
  'throw-wall': { rules: 'TW', seed: 571012, round: 14, a: 'attacker', b: 'codex', label: 'TW · 投旗、破牆與送回' },
} as const;
export const PHASE4_SCENARIOS = {
  '04-chase': { rules: 'M', seed: 641001, fixture: '01-chase', label: 'M · 追擊、預射與閃避' },
  '04-long-shot': { rules: 'M', seed: 641001, fixture: '03-long-shot', label: 'M · 原地直射或走進旗點' },
  '04-cooldown': { rules: 'M', seed: 641001, fixture: '06-cooldown', label: 'M · 冷卻與反擊' },
  '04-collision': { rules: 'M', seed: 641001, fixture: '08-collision', label: 'M · 卡位取消射擊' },
  '04-pillar-escape': { rules: 'G', seed: 641001, fixture: '12-pillar-escape', label: 'G · 柱子旁的兩條回家路' },
  '04-exposed': { rules: 'G', seed: 641001, fixture: '13-exposed', label: 'G · 開闊角落的預射' },
} as const;
export const CONTEST_SCENARIOS = {
  '041-shot': { rules: 'MC1', seed: 671001, fixture: 'occupied-hit', label: 'MC1 · 被占位仍可短射' },
  '041-off-flag': { rules: 'MC2', seed: 671001, fixture: 'non-flag', label: 'MC2 · 非旗點也會轉移優先權' },
  '041-pickup': { rules: 'MC3', seed: 671001, fixture: 'flag', label: 'MC3 · 同時搶旗的優先權' },
  '041-counter': { rules: 'MC3', seed: 671001, fixture: 'counter', label: 'MC3 · 預射反制優先方' },
  '041-leading': { rules: 'MC3', seed: 671001, fixture: 'leading', label: 'MC3 · 領先方的賽點反例' },
} as const;
export const DUAL_SCENARIOS = {
  'five-switch':{rules:'GF',seed:750501,label:'GF · α 僵持，何時轉 β'},
  'five-race':{rules:'GF',seed:750501,label:'GF · 追不上時搶 β'},
  'five-stop':{rules:'GMF',seed:750501,label:'GMF · 落後攔截賽點'},
  'five-trade':{rules:'GF',seed:750501,label:'GF · 領先交換得分'},
  'five-tie':{rules:'GMF',seed:750501,label:'GMF · 同回合三比三'},
  'five-stack':{rules:'GMF',seed:750501,label:'GMF · 重疊旗與移射取消'},
} as const;
export const isDualScenario=(id:ScenarioId):id is keyof typeof DUAL_SCENARIOS=>Object.hasOwn(DUAL_SCENARIOS,id);
export const STEAL_SCENARIOS = {
  'steal-chase': {rules:'GS',seed:750501,label:'GS · 落後預射截旗'},
  'steal-risk': {rules:'GS',seed:750501,label:'GS · 先撿先丟？'},
  'steal-line': {rules:'GS',seed:750501,label:'GS · 差一步來不及'},
} as const;
export const isStealScenario = (id: unknown): id is keyof typeof STEAL_SCENARIOS =>
  typeof id === 'string' && Object.hasOwn(STEAL_SCENARIOS, id);
export const PLAYTEST_SCENARIOS = { ...STEAL_SCENARIOS, ...DUAL_SCENARIOS, ...SCENARIOS, ...PHASE4_SCENARIOS, ...CONTEST_SCENARIOS };
export type ScenarioId = keyof typeof PLAYTEST_SCENARIOS;
export const isPhase4Scenario = (id: ScenarioId): id is keyof typeof PHASE4_SCENARIOS =>
  Object.hasOwn(PHASE4_SCENARIOS, id);
export const isContestScenario = (id: ScenarioId): id is keyof typeof CONTEST_SCENARIOS =>
  Object.hasOwn(CONTEST_SCENARIOS, id);
export function isScenarioId(value: unknown): value is ScenarioId {
  return typeof value === 'string' && Object.hasOwn(PLAYTEST_SCENARIOS, value);
}
