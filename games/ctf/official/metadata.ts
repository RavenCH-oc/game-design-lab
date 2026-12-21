export const gameInfo = {
  id: 'ctf',
  name: '方塊格奪旗',
  rules: 'GS',
  description: '同步移動與射擊，命中持旗者就能奪旗，先把旗帶回己方底線三次獲勝。',
  minPlayers: 1,
  maxPlayers: 2,
  supportsBots: true,
  defaultBot: 'normal',
  roundSeconds: { min: 2, max: 10, default: 4 },
  countdownSeconds: 3,
} as const;

export const difficulties = [
  { id: 'easy', name: '簡單', version: 'phase61-1' },
  { id: 'normal', name: '普通', version: 'phase63-1' },
  { id: 'hard', name: '困難', version: 'phase61-1' },
  { id: 'master', name: '大師', version: 'phase63-1' },
] as const;
export type Difficulty = typeof difficulties[number]['id'];
export const isDifficulty = (kind: string): kind is Difficulty => difficulties.some(d => d.id === kind);
