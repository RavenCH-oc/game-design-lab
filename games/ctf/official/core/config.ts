// GS 固定設定。保留歷史回放比對所需欄位，正式入口只回傳副本。
export interface CtfConfig {
  moveShoot?: boolean;
  /** 場地寬（只在生成地圖時用） */
  boardWidth: number;
  /** 場地高（只在生成地圖時用） */
  boardHeight: number;
  /** 歷史欄位，房間請用 gameInfo.roundSeconds.default */
  roundSeconds: number;
  /** 射擊距離（格） */
  shootRange: number;
  /** 生命值上限（重生時補滿到這個數） */
  maxHp: number;
  /** 每槍傷害 */
  shotDamage: number;
  /** 獲勝分數 */
  winningScore: number;
  /** 倒地後離場回合數 */
  knockedDownRounds: number;
  /** 重生後無敵回合數 */
  invulnerableRounds: number;
  /** 旗子「隱藏」階段的回合數。0 表示跳過隱藏，直接抽位置進入預告 */
  flagHiddenRounds: number;
  /** 旗子「預告」階段的回合數。0 表示跳過預告，隱藏結束就直接出現 */
  flagAnnounceRounds: number;
  /** 正規賽回合上限 */
  regularMaxRounds: number;
  /** 延長賽回合上限 */
  overtimeMaxRounds: number;
  /** 持旗者被打中（沒倒地也算）時，先掉旗再轉交射手 */
  dropFlagWhenHit: boolean;
  /** 歷史回放欄位。GS 固定關閉，得分不重置角色 */
  resetOnScore: boolean;
  /** 整排得分：帶旗踏進自己重生點那一整個直行的任何一格（不是牆）都得分。關掉時只有重生點那一格 */
  wholeRowScoring: boolean;
  /** 原地連射懲罰：原地連續開槍射程變短、到門檻過熱。關掉時射程永遠是射擊距離 */
  stationaryShotPenalty: boolean;
  /** 最短射程：原地連射時射程最少幾格 */
  minShootRange: number;
  /** 過熱門檻：原地連射次數到這個數的倍數時，下一回合過熱。0 表示不會過熱 */
  overheatThreshold: number;
  /** 旗子重抽回合數：旗子在地上、閒置到這個回合數就重抽。0 表示不重抽 */
  flagRerollRounds: number;
  /** 回放相容欄位，正式 AI 未使用 */
  bots: BotChances;
  /** 歷史地圖設定。實際柱子數和間距由 pillars.ts 決定 */
  map: MapGenerationConfig;
}

export interface BotChances {
  /** 攻擊型：改打「對手現在位置」的機率（其餘打「猜對手會走到的那一格」） */
  attackerAimAtCurrentChance: number;
  /** 攻擊型：這回合不考慮開槍的機率 */
  attackerSkipShootingChance: number;
  /** 搶旗：這回合不動的機率（拿著旗時不用） */
  flagRunnerStayChance: number;
}

export interface MapGenerationConfig {
  /** 左右鏡像 */
  mirror: boolean;
  /** 牆壁格數最少 */
  minWalls: number;
  /** 牆壁格數最多 */
  maxWalls: number;
  /** 一段牆最長幾格 */
  maxSegmentLength: number;
  /** 重生點淨空範圍（x、y 差距都不超過這個數的格子不能放牆） */
  spawnClearance: number;
  /** 中線至少幾格不是牆 */
  minOpenMidlineCells: number;
  /** 一張地圖最多試放幾次牆 */
  maxPlacementAttempts: number;
  /** 最多重抽幾張 */
  maxMapDraws: number;
}

export const CTF_CONFIG: CtfConfig = {
  boardWidth: 11,
  boardHeight: 11,
  roundSeconds: 3,
  shootRange: 2,
  maxHp: 3,
  shotDamage: 1,
  winningScore: 3,
  knockedDownRounds: 2,
  invulnerableRounds: 2,
  flagHiddenRounds: 2,
  flagAnnounceRounds: 2,
  regularMaxRounds: 200,
  overtimeMaxRounds: 50,
  dropFlagWhenHit: true,
  resetOnScore: false,
  wholeRowScoring: true,
  stationaryShotPenalty: true,
  minShootRange: 1,
  overheatThreshold: 3,
  flagRerollRounds: 20,
  bots: {
    attackerAimAtCurrentChance: 0.25,
    attackerSkipShootingChance: 0.15,
    flagRunnerStayChance: 0.1,
  },
  map: {
    mirror: true,
    minWalls: 14,
    maxWalls: 18,
    maxSegmentLength: 3,
    spawnClearance: 2,
    minOpenMidlineCells: 7,
    maxPlacementAttempts: 200,
    maxMapDraws: 1000,
  },
  moveShoot: true,
};
