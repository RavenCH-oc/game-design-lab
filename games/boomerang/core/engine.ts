import { hasSeriesFields, isVariant, rules, seriesVersion, type Series } from './series.ts'
import { flightVersion, isTrial, radii, type DuelTrial, type Passage } from './contact.ts'
import { arenaVersion, settings as c, defaultBrake, gameInfo, island2Version, isBrake, legacyVersion, limit, type Brake, type Start } from './config.ts'
import { bounds, crossesVoid, dashStep, dist, ground, inside, length, scale, slide, sub, unit, zero } from './geometry.ts'
import { finish, hold, interrupt, normalizeFrame, prepare, seriesFrame } from './actions.ts'
import { fly, strikes } from './combat.ts'
import { canPickUp, recoveryPath } from './recovery.ts'
import { getTerrain, isMapId, type FieldId, type MapId } from './maps.ts'
import { isNewTerrainId, isTerrainId, isTerrainVersion, terrainVersion, terrainVersion2, type HitRule, type TerrainId } from './terrain.ts'
import { firstCause, groupBodies, groupKicks, settleRoyale } from './royale.ts'
import type { Cause, Death, Event, FallKind, Fighter, Frame, Impact, Replay, Seat, Snapshot, State, Vec, View } from './types.ts'

const seats = ['A', 'B', 'C', 'D'] as const
export function createState(seed: number, start: Start = 'duel', brake: Brake = defaultBrake,
  mapId?: MapId, count: 2 | 4 = 2): State {
  if (!isBrake(brake)) throw Error('煞車設定無效')
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || typeof start !== 'string' || !Object.hasOwn(c.starts, start)) {
    throw Error('種子或起點無效')
  }
  if (mapId !== undefined && !isMapId(mapId)) throw Error('未知地圖版本')
  if ((count !== 2 && count !== 4) || (count === 4 && start !== 'duel')) throw Error('席位數或混戰起點無效')
  const royale = count === 4
  const spawn = royale ? c.royaleStart : c.starts[start]
  function fighter(id: Seat, sign: number): Fighter {
    const pos = { x: sign * spawn.x, y: royale && (id === 'A' || id === 'D') ? -spawn.y : spawn.y }
    const face = royale ? unit(scale(pos, -1)) : { x: -sign, y: 0 }
    return { id, team: seats.indexOf(id) + 1, pos, face, vel: zero(), dash: null, stance: null,
      cooldown: 0, recovery: 0, blade: { phase: 'held', pos, dir: face, age: 0 } }
  }
  const state: State = { seed, start, version: gameInfo.version, brake, players: [fighter('A', -1), fighter('B', 1)], tick: 0, result: null,
    pending: {}, paths: { A: [], B: [] } }
  if (mapId !== undefined || royale) {
    state.version = arenaVersion
    state.mapId = mapId ?? 'island-3'
  }
  if (royale) {
    state.players.push(fighter('C', -1), fighter('D', 1))
    state.paths.C = []
    state.paths.D = []
  }
  return state
}

// 單機明示試驗入口。舊入口、四席與連線房間不接受此設定。
export function createTrial(seed: number, start: Start, brake: Brake, mapId: MapId, trial: DuelTrial): State {
  if (!isTrial(trial) || !isMapId(mapId)) throw Error('單機試驗參數錯誤')
  const state = createState(seed,start,brake,mapId)
  state.version = flightVersion
  state.trial = { radius:trial.radius, tactics:trial.tactics }
  return state
}

export function createSeries(seed:number,start:Start,mapId:MapId,series:Series): State {
  const s=createTrial(seed,start,'C150',mapId,{radius:radii.B,tactics:'original'})
  if (series==='S0') return s
  if (!isVariant(series)) throw Error('對照檔位錯誤')
  s.version=seriesVersion
  s.series=series
  return s
}

// 試玩地形有自己的版本和嚴格入口。普通建局與連線仍只接受原本的五張地圖。
const terrainTrial = { radius:radii.B, tactics:'original' } as const
export function createTerrain(seed: number, id: TerrainId, count: 2 | 4, hitRule?: HitRule): State {
  const map = getTerrain(id)
  if (!map.seats.includes(count)) throw Error('戰術地圖不支援此人數')
  if (hitRule !== undefined && (count !== 4 || (hitRule !== 'drop' && hitRule !== 'return'))) {
    throw Error('命中規則只適用於四人戰術地圖')
  }
  const state = createState(seed,'duel','C150',undefined,count)
  state.version = isNewTerrainId(id) || hitRule === 'return' ? terrainVersion2 : terrainVersion
  if (state.version === terrainVersion2 && count === 4) state.hitRule = hitRule ?? 'drop'
  state.mapId = id
  if (count === 2) {
    state.series = 'S2'
    state.trial = { ...terrainTrial }
  }
  for (const p of state.players) {
    const {x,y} = count === 2 ? map.duel : map.royale
    p.pos = { x: p.id === 'A' || p.id === 'C' ? -x : x, y: p.id === 'A' || p.id === 'D' ? -y : y }
    p.face = unit(scale(p.pos,-1))
    hold(p)
  }
  return state
}

function validTerrain(s: Pick<State,'version'|'start'|'mapId'|'brake'|'trial'|'series'|'hitRule'>, count: number) {
  if (s.start !== 'duel' || s.brake !== 'C150' || !isTerrainId(s.mapId) ||
      (count !== 2 && count !== 4) || !getTerrain(s.mapId).seats.includes(count)) return false
  // 一個組合只有一種編碼。四張舊圖的原版不加欄位，兩張新圖及命中返程不能借用舊版。
  const fresh = isNewTerrainId(s.mapId)
  if (s.version === terrainVersion) {
    if (fresh || Object.hasOwn(s,'hitRule')) return false
  } else if (count === 4) {
    if (!Object.hasOwn(s,'hitRule') || !(s.hitRule === 'return' || (fresh && s.hitRule === 'drop'))) return false
  } else if (!fresh || Object.hasOwn(s,'hitRule')) return false
  if (count === 4) return !Object.hasOwn(s,'trial') && !hasSeriesFields(s)
  return !hasSeriesFields(s,true) && s.series === 'S2' && isTrial(s.trial) &&
    s.trial.radius === radii.B && s.trial.tactics === 'original' && Object.keys(s.trial).length === 2
}

function validSeries(s:Pick<State,'series'|'trial'|'brake'|'mapId'>) {
  return isVariant(s.series) && s.brake==='C150' && isMapId(s.mapId) &&
    isTrial(s.trial) && s.trial.radius===radii.B && s.trial.tactics==='original' && Object.keys(s.trial).length===2
}

function checkSeries(s:State) {
  if (Object.hasOwn(s,'harmless')) throw Error('無傷回程只能標記在鏢上')
  if (isTerrainVersion(s.version)) {
    if (!validTerrain(s,s.players.length)) throw Error('戰術地圖模式或參數錯誤')
  } else if (Object.hasOwn(s,'hitRule') || (s.mapId !== undefined && !isMapId(s.mapId)) || hasSeriesFields(s,s.version===seriesVersion) ||
      (s.version===seriesVersion && (s.players.length!==2 || !validSeries(s)))) {
    throw Error('單機對照版本或參數錯誤')
  }
  for (const p of s.players) {
    if (Object.hasOwn(p.blade,'harmless') && (s.hitRule !== 'return' || p.blade.phase !== 'back' ||
        p.blade.harmless !== true)) throw Error('無傷回程狀態無效')
    if ((p.blade.turnAt!==undefined && !rules(s.series).manual) ||
        (p.stance?.spent!==undefined && !rules(s.series).spend)) throw Error('跨版本招式')
  }
}

export function snapshot({ tick, brake, players, result, mapId, trial, series, hitRule }: Snapshot): Snapshot {
  const world: Snapshot = { tick, brake, players, result }
  if (mapId !== undefined) world.mapId = mapId
  if (trial) world.trial = trial
  if (series) world.series = series
  if (hitRule) world.hitRule = hitRule
  return structuredClone(world)
}
export function view(s: Snapshot, self: Seat): View {
  return { self, world: snapshot(s) }
}
export const result = (s: Snapshot) => s.result
export function player(s: Snapshot, id: Seat) {
  const p = s.players.find(f => f.id === id)
  if (!p) throw Error('本局沒有這個席位')
  return p
}
const opposite = { A: 'B', B: 'A', C: 'D', D: 'C' } as const
// 雙人時為唯一對手，四人時只表示半轉對角席。
export const other = <T extends Seat>(id: T) => opposite[id]

function walk(p: Fighter, d: Vec, b: Vec, mapId?: FieldId) {
  let fell = false
  for (const end of slide(p.pos, d, mapId)) {
    if (crossesVoid(p.pos, end, b, mapId)) fell = true
    p.pos = end
  }
  return fell
}

function separate(a: Fighter, b: Fighter, push: (p: Fighter, d: Vec) => void) {
  // 每次平分剩餘穿入量。靠牆一方推不動時另一方繼續移開。
  for (let i = 0; i < 24; i++) {
    const off = sub(b.pos, a.pos), n = length(off)
    const overlap = 2 * c.radius - n
    if (overlap <= 1e-8) break
    const dir = n > 1e-9 ? unit(off) : { x: 1, y: 0 }
    push(a, scale(dir, -overlap / 2))
    push(b, scale(dir, overlap / 2))
  }
}

// impacts 僅供離線試局記下投手與同刻目標。舊回放與連線事件的內容、順序不變。
export function step(previous: State, input?: unknown, leaving: readonly Seat[] = [], trace?: Passage[],
  impacts?: Impact[]): { state: State, events: Event[], frame: Frame } {
  const s = structuredClone(previous), events: Event[] = []
  const royale = s.players.length === 4
  checkSeries(s)
  if (!isTerrainVersion(s.version) && ((s.version === flightVersion || s.version === seriesVersion)
    ? royale || !isTrial(s.trial) || !isMapId(s.mapId) : s.trial !== undefined)) {
    throw Error('試驗版本或席位不符')
  }
  const frame = s.series ? seriesFrame(input,s) : normalizeFrame(input, royale ? 4 : 2)
  if (s.result) return { state: s, events, frame }
  if (!Array.isArray(leaving) || (leaving.length && (!royale || isTerrainVersion(s.version))) || leaving.some(id => !seats.includes(id))) {
    throw Error('離席資料無效')
  }
  const tick = ++s.tick, size = bounds(tick, s.mapId)
  const all = [...s.players].sort((a, b) => seats.indexOf(a.id) - seats.indexOf(b.id))
  const living = all.filter(p => !p.dead)
  const before = new Map(living.map(p => [p.id, p.pos]))
  const { mapId } = s
  for (const p of all) if (p.dead) frame[p.id] = {}
  if (leaving.length) {
    const departing = living.filter(p => leaving.includes(p.id)).map(p => p.id)
    if (departing.length) frame.leaving = departing
  }
  const causes: Partial<Record<Seat, Cause>> = {}
  const kill = (id: Seat, why: Cause) => {
    const prior = causes[id]
    causes[id] = prior ? firstCause(prior, why) : why
  }
  const falls = new Map<Seat, FallKind>()
  const shrinking = tick === size.tick
  if (c.stages.some(stage => stage.tick === tick + c.warning)) events.push({ type: 'warning', tick })
  if (shrinking) {
    events.push({ type: 'shrink', tick })
    for (const p of living) if (!inside(p.pos, size)) kill(p.id, 'collapse')
  }
  for (const p of living) {
    if (causes[p.id]) continue
    prepare(s, p, frame[p.id]!, events)
    if (p.dash) {
      const last = --p.dash.left === 0
      const landing = dashStep(s.paths[p.id]!, p.dash.dir, tick, last, mapId)
      p.pos = landing.pos
      if (last) {
        if (landing.how === 'fall') falls.set(p.id, 'dash')
        events.push({ type: 'land', id: p.id, how: landing.how })
        p.dash = null
        s.paths[p.id] = []
      }
    } else if (walk(p, scale(p.vel, 1 / gameInfo.hz), size, mapId)) falls.set(p.id, 'walk')
  }

  const active = living.filter(p => causes[p.id] !== 'collapse')
  // 雙人舊版在塌陷終局刻仍檢查另一人的鏢。混戰則不讓已塌陷的席位擋住追擊。
  const targets = royale ? active : living
  for (const p of active) {
    const hit = fly(p, targets, before, events, mapId, s.trial?.radius, royale ? undefined : trace, s.series, s.hitRule)
    if (!hit) continue
    impacts?.push({ type:'impact', id:p.id, phase:hit.phase, targets:[...hit.targets] })
    for (const id of hit.targets) kill(id, hit.phase)
    if (royale && s.hitRule !== 'return') p.blade.phase = 'down'
  }
  const kicks: { attacker: Fighter, target: Fighter, dir: Vec }[] = []
  for (const p of active) for (const enemy of targets) {
    if (enemy === p) continue
    if (strikes(p, enemy, 'slash', mapId)) kill(enemy.id, 'slash')
    if (!royale && strikes(p, enemy, 'kick', mapId)) kicks.push({ attacker: p, target: enemy, dir: unit(sub(enemy.pos, p.pos)) })
  }
  function kick(target: Fighter, delta: Vec, attacker?: Fighter) {
    interrupt(s, target, events, 'kick')
    target.dash = null
    target.vel = zero()
    s.paths[target.id] = []
    if (attacker) events.push({ type: 'push', id: attacker.id })
    if (walk(target, delta, size, mapId)) kill(target.id, 'kick')
  }
  if (royale) groupKicks(active, events, kick, mapId)
  for (const { attacker, target, dir } of kicks) {
    attacker.stance = null
    kick(target, scale(dir, c.force), attacker)
  }
  function push(p: Fighter, delta: Vec) {
    const from = p.pos
    const onLand = ground(p.pos, size, mapId)
    const fell = walk(p, delta, size, mapId)
    if (dist(from, p.pos) > 1e-9) interrupt(s, p, events, 'body')
    if (fell && (!p.dash || onLand) && !falls.has(p.id)) falls.set(p.id, 'body')
    if (p.dash) s.paths[p.id] = [p.pos]
  }
  if (royale) groupBodies(active, before, push)
  else if (active.length === 2) separate(active[0]!, active[1]!, push)
  for (const p of active) {
    if (falls.has(p.id)) kill(p.id, 'fall')
    if (p.blade.phase === 'down') {
      const old = s.version === legacyVersion
      const check = !old && (shrinking || player(previous, p.id).blade.phase !== 'down')
      const path = check ? recoveryPath(p.blade.pos, size, mapId) : null
      if (path) {
        // 彈回當刻不直接交給主人，後續仍要依正常拾取或召回規則。
        p.blade.pos = { ...path.at(-1)! }
        events.push({ type: 'shore', id: p.id, path })
      } else if (canPickUp(p.pos, p.blade.pos, s.version, mapId)) {
        interrupt(s, p, events, 'pickup')
        hold(p)
        events.push({ type: 'pickup', id: p.id })
      }
    }
    finish(p, events)
  }

  const deaths: Death[] = []
  for (const id of frame.leaving ?? []) kill(id, 'leave')
  for (const { id } of living) {
    const cause = causes[id]
    if (cause) {
      deaths.push({ id, cause })
      const fallKind = cause === 'fall' && s.version !== legacyVersion ? falls.get(id) : undefined
      events.push(fallKind ? { type: 'death', id, cause, fallKind } : { type: 'death', id, cause })
    }
  }
  if (royale) settleRoyale(s, all, deaths, tick === limit)
  else if (deaths.length || tick === limit) {
    const single = deaths.length === 1 ? deaths[0] : null
    s.result = { winner: single ? other(single.id) : null,
      reason: single?.cause ?? (deaths.length ? 'double' : 'time'), deaths }
  }
  if (s.result) events.push({ type: 'end', result: s.result })
  return { state: s, events, frame }
}

// 已正規化的操作只含純物件、數值、字串、布林和一個離席名單。
// 不依賴欄位順序，容許序列化省略 undefined、負零和近單位向量的末位誤差。
function sameAction(saved: unknown, expected: unknown): boolean {
  if (saved === expected) return true
  if (typeof saved === 'number' && typeof expected === 'number') return Math.abs(saved - expected) <= 1e-12
  if (Array.isArray(saved) || Array.isArray(expected)) {
    return Array.isArray(saved) && Array.isArray(expected) && saved.length === expected.length &&
      expected.every((id, i) => id === saved[i])
  }
  if (!saved || !expected || typeof saved !== 'object' || typeof expected !== 'object') return false
  const actual = saved as Record<string, unknown>, target = expected as Record<string, unknown>
  const keys = Object.keys(actual).filter(key => actual[key] !== undefined)
  return keys.length === Object.keys(target).length &&
    keys.every(key => Object.hasOwn(target, key) && sameAction(actual[key], target[key]))
}

function checkDuel(frame: Frame, series=false) {
  // 原始島嶼回放可含未正規化的輸入，不能藉此帶入單機混戰的新欄位。
  for (const v of [frame, frame?.A, frame?.B, frame?.A?.action, frame?.B?.action]) {
    if (v && (Object.hasOwn(v,'hitRule') || Object.hasOwn(v,'harmless'))) throw Error('舊回放不接受命中返程')
  }
  if (!series && (hasSeriesFields(frame) || [frame?.A,frame?.B].some(v=>hasSeriesFields(v) ||
      hasSeriesFields(v?.action) || (v?.action?.kind as unknown)==='turn'))) throw Error('舊回放不接受折返')
  if (frame?.C !== undefined || frame?.D !== undefined || frame?.leaving !== undefined) {
    throw Error('舊版雙人回放不能包含混戰席位或離席資料')
  }
}

// 實時收件可缺席。寫入時先查席位、動作和離席順序，讀取時再以逐刻存活狀態核對。
function checkRoster(frame: Frame, count: 2 | 4) {
  const expected = normalizeFrame(frame, count)
  if (count === 4 && Array.isArray(frame?.leaving)) {
    const departing = seats.filter(id => frame.leaving!.includes(id))
    if (departing.length) expected.leaving = departing
  }
  if (!sameAction(frame, expected)) throw Error('回放操作與席位數或正規化格式不符')
}

export function recordReplay(state: State, frames: Frame[]): Replay {
  if (frames.length !== state.tick) throw Error('操作數與刻數不符')
  const { version, brake, seed, start } = state
  checkSeries(state)
  if (isTerrainVersion(version)) {
    const { mapId, hitRule } = state
    if (!isTerrainId(mapId)) throw Error('戰術地圖版本錯誤')
    const fields = { seed, start:'duel', brake:'C150', frames } as const
    const duel = { seats:2, series:'S2', trial:{ ...terrainTrial } } as const
    let record: Replay
    if (hitRule === 'return') {
      record = { ...fields, version:terrainVersion2, mapId, seats:4, hitRule }
    } else if (isNewTerrainId(mapId)) {
      record = { ...fields, version:terrainVersion2, mapId, ...(state.players.length === 2
        ? duel : { seats:4, hitRule:'drop' } as const) }
    } else {
      // 保留原格式與欄位順序，既有壓縮檔得以逐位元組重現。
      record = { version:terrainVersion, seed, start:'duel', brake:'C150', mapId, frames,
        ...(state.players.length === 2 ? duel : { seats:4 } as const) }
    }
    runReplay(record)
    return record
  }
  if (version===seriesVersion) {
    if (!isMapId(state.mapId)) throw Error('未知地圖版本')
    const record:Replay={version,series:state.series!,brake:'C150',seed,start,frames,mapId:state.mapId,seats:2,trial:{...state.trial!}}
    // 折返合法性依當刻飛行進度而定，寫入也必須依序驗證。
    runReplay(record)
    return record
  }
  if (version === flightVersion) {
    const { mapId, trial } = state
    if (!isTrial(trial) || !isMapId(mapId) || state.players.length !== 2) throw Error('試驗回放格式錯誤')
    for (const frame of frames) checkRoster(frame,2)
    return { version, brake, seed, start, frames, mapId, seats:2, trial:{...trial} }
  }
  if (state.trial !== undefined) throw Error('舊版不能記錄試驗')
  if (version === arenaVersion) {
    const { mapId, players } = state
    if (!isMapId(mapId) || (players.length !== 2 && players.length !== 4)) throw Error('回放場地或席位錯誤')
    for (const frame of frames) checkRoster(frame, players.length)
    return { version, brake, seed, start, frames, mapId, seats: players.length }
  }
  if (state.mapId !== undefined || state.players.length !== 2) throw Error('舊回放不支援指定地圖或混戰')
  for (const frame of frames) checkDuel(frame)
  return version === legacyVersion ? { version, seed, start, frames } : { version, brake, seed, start, frames }
}

export function replay(record: Replay) {
  return runReplay(record)
}

// 包含第零刻。僅在需要逐刻回看時產生公開快照，既有批次重播不額外留存世界狀態。
export function replayTimeline(record: Replay) {
  const views: Snapshot[] = []
  const { events } = runReplay(record, views)
  return views.map((view, i) => ({ view, events: events[i - 1] ?? [] }))
}

function runReplay(record: Replay, views?: Snapshot[]) {
  const { version, brake, frames } = record
  const terrain = isTerrainVersion(version)
  if (Object.hasOwn(record,'harmless') || (version !== terrainVersion2 && Object.hasOwn(record,'hitRule'))) {
    throw Error('回放版本不接受命中返程欄位')
  }
  if (terrain && Object.keys(record).some(key =>
    !['version','brake','seed','start','mapId','seats','series','trial','frames','ticks','result','changes','hitRule'].includes(key))) {
    throw Error('戰術回放欄位無效')
  }
  if (!terrain && hasSeriesFields(record,version===seriesVersion)) {
    throw Error('回放版本不接受對照欄位')
  }
  if (!terrain && version !== seriesVersion && version !== flightVersion && Object.hasOwn(record,'trial')) throw Error('回放版本不接受試驗')
  const valid = (record.version === terrainVersion || record.version === terrainVersion2) ? validTerrain(record,record.seats) :
    version===seriesVersion ? validSeries(record) && record.seats===2 :
    version === flightVersion ?
    isTrial(record.trial) && isBrake(brake) && isMapId(record.mapId) && record.seats === 2 :
    version === arenaVersion ?
    isBrake(brake) && isMapId(record.mapId) && (record.seats === 2 || record.seats === 4) :
    !Object.hasOwn(record, 'mapId') && !Object.hasOwn(record, 'seats') &&
    (version === legacyVersion ? !Object.hasOwn(record, 'brake') :
      (version === gameInfo.version || version === island2Version) && isBrake(brake))
  if (!valid || !Array.isArray(frames) || frames.length > limit || !Object.hasOwn(c.starts, record.start)) {
    throw Error('回放版本、地圖、席位、煞車、起點或長度錯誤')
  }
  let s = record.version === terrainVersion || record.version === terrainVersion2 ?
    createTerrain(record.seed, record.mapId, record.seats, record.hitRule) :
    createState(record.seed, record.start, version === legacyVersion ? 'A48' : brake, record.mapId, record.seats)
  s.version = version
  if (record.version === flightVersion || record.version===seriesVersion) s.trial = { ...record.trial }
  if (record.version===seriesVersion) s.series=record.series
  views?.push(snapshot(s))
  const events: Event[][] = []
  for (const frame of record.frames) {
    if (s.result) throw Error('終局後有多餘動作')
    if (version !== arenaVersion && !terrain) checkDuel(frame,version===seriesVersion)
    const next = step(s, frame, version === arenaVersion ? frame?.leaving : undefined)
    if ((terrain || version === arenaVersion || version === flightVersion || version===seriesVersion) && !sameAction(frame, next.frame)) throw Error('回放操作與存活席位或正規化格式不符')
    s = next.state
    events.push(next.events)
    views?.push(snapshot(s))
  }
  return { state: s, events }
}
