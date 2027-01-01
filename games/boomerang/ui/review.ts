import { closestTicks, ruling } from './ruling.ts'
import type { Passage } from '../index.ts'
import { practiceAdvice } from './practice.ts'
import type { Mode, Start } from '../index.ts'
import type { Event, Snapshot } from '../core/types.ts'
import type { Options } from './arena.ts'
import type { Stage } from './world3d.mjs'
import { el, onTap } from './input.ts'
import { milliseconds, Recap, type ReviewMarks } from './recap.ts'
import { describe } from './combat-text.ts'
import { isTerrainId } from '../core/terrain.ts'

function caption({ view, events }: { view: Snapshot, events: Event[] }, example: boolean) {
  const who = (id: string) => example ? id + ' ' : id === 'A' ? '你' : view.players.length === 2 ? '對手' : id + ' '
  if (example && view.result) {
    const { winner,reason } = view.result
    return winner ? winner + ' 勝出' : reason === 'time' ? '時間到' : view.players.length === 2 ? '同刻雙殺' : '全員出局'
  }
  const death = events.find(e => e.type === 'death' && e.id === 'A') ?? events.find(e => e.type === 'death')
  const hit = events.find(e=>e.type==='impact' && e.id==='A')
  if (hit?.type==='impact' && !view.players[0].dead) return who(hit.id)+describe(hit)+' '+hit.targets.join('、')
  if (death?.type === 'death') return who(death.id) + describe(death)
  const key = events.find(e => e.type === 'parry' || e.type === 'wall' || e.type === 'push') ??
    events.find(e => 'id' in e && e.id === 'A') ?? events[0]
  if (!key) return ''
  if (key.type === 'end') return '對戰結束'
  if (!('id' in key)) return key.type === 'shrink' ? '地面塌陷' : '縮圈預警'
  return who(key.id) + (key.type==='wall' && isTerrainId(view.mapId) ? '撞牆' : describe(key))
}

// 播放時沿用原相機和繪製程式。回看時鐘獨立，禁止觸發震動、輸入、統計和網路送訊。
export function review(stage: Pick<Stage, 'reset' | 'react'> & { readonly generation: number }, resize: () => void) {
  const recent = new Recap()
  const judge = ruling(recent,resize)
  let feedback: ReturnType<typeof practiceAdvice>
  let tape = recent
  let samePlane=false
  let afterClip: (()=>void) | undefined
  let demo: 'kick'|'skip'|undefined
  const watch = el('watch'), bar = el('review'), play = el('playback')
  const range = el<HTMLInputElement>('scrub'), rate = el<HTMLSelectElement>('rate')
  const moment = el('moment'), cue = el('cue')
  let painted = -1, generation = stage.generation
  let marks: ReviewMarks = { stopped:{}, eliminated:[] }
  let bounces: Options['bounces'] = {}

  function close() {
    if (bar.hidden) return
    tape.playing = false
    bar.hidden = true
    judge.clear()
    document.body.classList.remove('reviewing')
    stage.reset()
    resize()
    const button = tape === recent ? watch : el('go')
    tape = recent
    const done=afterClip
    afterClip=undefined
    if (done) done()
    else requestAnimationFrame(()=>button.focus({ preventScroll: true }))
  }
  function open(clip: Recap, compare:boolean | { at:number, done:()=>void }=false, example?:'kick'|'skip') {
    demo=example
    tape = clip
    samePlane=clip===recent || !!compare
    judge.open(samePlane && tape.at(tape.first).view.players.length===2,clip)
    tape.speed = Number(rate.value)
    painted = -1
    bar.hidden = false
    document.body.classList.add('reviewing')
    range.min = String(tape.first)
    range.max = String(tape.last)
    if (typeof compare==='object') {
      // 新圖保留完整走位，第一次播放就從關鍵動作前開始。
      afterClip=compare.done
      tape.seek(compare.at)
      tape.play(performance.now())
    } else if (compare) {
      tape.seek(demo ? 116 : closestTicks(tape,'A')[0] ?? tape.first)
      judge.measure()
    } else {
      tape.seek(tape.first)
      tape.play(performance.now())
    }
    resize()
    play.focus({ preventScroll: true })
  }
  // 走出場外後立即放開搖桿再點回看，手機可能只送指標事件。
  onTap(watch, () => {
    if (!watch.hidden && recent.last > recent.first) open(recent)
  })
  range.oninput = () => tape.seek(range.valueAsNumber)
  el('earlier').onclick = () => tape.seek(tape.tick - 1)
  el('later').onclick = () => tape.seek(tape.tick + 1)
  el('endReview').onclick = close
  play.onclick = () => {
    if (tape.playing) tape.playing = false
    else tape.play(performance.now())
  }
  rate.onchange = () => { tape.speed = Number(rate.value) }
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !bar.hidden && !e.defaultPrevented) close()
  })

  function frame(now: number) {
    const { view } = tape.frame(now)
    const t = view.tick
    const button = tape.playing ? '暫停' : t === tape.last ? '重播' : '播放'
    if (play.textContent !== button) play.textContent = button
    // 若停格時失去或重建 WebGL，也要從片段重建同刻的格擋、落鏢及墜落。
    if (generation !== stage.generation) {
      generation = stage.generation
      painted = -1
    }
    if (painted !== t) {
      // 倒帶時清掉未來的火花和姿勢，再從片段起點重建。跨刻播放時也不漏掉中間事件。
      if (painted < tape.first || painted > t) {
        stage.reset()
        painted = tape.first - 1
        bounces = {}
      }
      for (let k = painted + 1; k <= t; k++) {
        const point = tape.at(k)
        if (point.events.length || k === tape.first) stage.react(point.view, point.events, milliseconds(k))
        for (const e of point.events) if (e.type === 'shore') bounces[e.id] = { tick: k, path: e.path }
        for (const p of point.view.players) {
          const bounce = bounces[p.id]
          if (bounce && (p.blade.phase !== 'down' || k - bounce.tick >= 12)) delete bounces[p.id]
        }
      }
      const rangeHint = tape === recent && feedback?.window
      let note = rangeHint && rangeHint.first <= t && t < rangeHint.last && !tape.at(t).events.length ? '建議揮砍' : ''
      for (let k = t; k >= Math.max(tape.first, t - 17) && !note; k--) note = caption(tape.at(k),tape !== recent)
      moment.textContent = '第 ' + t + ' 刻'
      cue.textContent = note || (milliseconds(t) / 1000).toFixed(2) + ' 秒'
      range.value = String(t)
      range.setAttribute('aria-valuetext', moment.textContent + '，' + cue.textContent)
      marks = tape.marks()
      painted = t
    }
    return { view, bounces, marks, samePlane, demo, trace:tape.at(t).trace, reading:judge.frame(), now: milliseconds(t), example: tape !== recent }
  }

  return {
    frame, open,
    get active() { return !bar.hidden },
    pause() { tape.playing = false },
    clear() { close(); recent.clear(); feedback = undefined; watch.hidden = true },
    practice(start: Start, mode: Mode) { feedback = practiceAdvice(start,mode,recent) },
    get advice() { return feedback?.tip },
    remember(view: Snapshot, events?: Event[], trace?: Passage[]) { recent.remember(view, events, trace) },
    offer(visible: boolean) {
      const hidden = !visible || recent.last <= recent.first
      if (watch.hidden !== hidden) watch.hidden = hidden
    },
  }
}
