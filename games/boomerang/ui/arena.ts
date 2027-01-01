import { spin, bounds, player, preview, settings as c, warning } from '../index.ts'
import type { Fighter, Move, Passage, Seat, Snapshot, Vec } from '../index.ts'
import { planePoint } from './plane.ts'
import { edgeBand } from './projection.ts'
import { add, dist, sub, unit } from '../core/geometry.ts'
import { battleFit, droppedBlade, fit, onScreen, project, screenPoint, shotPreview, unproject, worldPoint, type Camera } from './projection.ts'

import { getMap, type ArenaMap, type FieldId } from '../core/maps.ts'
import type { Terrain } from '../core/terrain.ts'
import { flatTerrain, markWalls } from '../scenery/terrain-flat.ts'
import { tones } from '../scenery/terrain-shape.ts'
import { colors } from '../roster.ts'
import type { ReviewMarks } from './recap.ts'
import { separate, type Label } from './labels.ts'
const ink = '#102539', gold = '#ffda60'
const tau = Math.PI * 2
export type Options = {
  marks?: ReviewMarks
  reading?: Passage
  trace?: Passage[]
  edge?: number
  height?: number
  depth?: boolean, example?: boolean, previewOnly?: boolean, target?: Seat, labels?: Partial<Record<Seat,string>>
  online: boolean, hitbox: boolean, trails: boolean, direction: Vec, dash: Vec, active?: Move, canceled: boolean
  launch?: { pos: Vec, fall: boolean }
  localTick: number, predicted: boolean, command?: Vec
  bounces: Partial<Record<Seat, { tick: number, path: Vec[] }>>
}

export function arena(canvas: HTMLCanvasElement, field: HTMLElement, modern = false) {
  const ctx = canvas.getContext('2d')!
  const background = document.createElement('canvas')
  const bg = background.getContext('2d')!
  let camera: Camera, zoom = 1, w = 0, h = 0, sx = 1, sy = 1, cache = ''
  let touch = false, map: ArenaMap | Terrain = getMap()
  function resize() {
    const r = canvas.getBoundingClientRect(), box = field.getBoundingClientRect()
    w = Math.max(1, r.width)
    h = Math.max(1, r.height)
    touch = document.body.classList.contains('touch')
    camera = (modern ? battleFit : fit)({ x: box.left - r.left, y: box.top - r.top, width: box.width, height: box.height },
      touch, document.body.classList.contains('portrait'), map.id)
    zoom = camera.zoom
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    background.width = canvas.width = Math.round(w * ratio)
    background.height = canvas.height = Math.round(h * ratio)
    sx = canvas.width / w
    sy = canvas.height / h
    cache = ''
  }
  resize()
  // 送出瞄準與繪製 3D 前就要選好地圖，讓兩層畫面和輸入從換圖首幀起共用相機。
  function selectMap(id?: FieldId) {
    const next = getMap(id)
    if (next === map) return
    const reframe = 'walls' in map || 'walls' in next
    map = next
    if (reframe) resize()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  observer.observe(field)
  let elevation=0
  const air=(p:Vec)=>planePoint(p,camera,elevation)
  function invert(p: Vec, delta: boolean, height=0) {
    if (delta) return worldPoint(camera, p, true)
    const r = canvas.getBoundingClientRect()
    return planePoint(worldPoint(camera, sub(p, { x: r.left, y: r.top })),camera,-height)
  }
  function transform(g: CanvasRenderingContext2D) {
    const x = project({ x: zoom, y: 0 }, camera), y = project({ x: 0, y: zoom }, camera)
    g.setTransform(sx * x.x, sy * x.y, sx * y.x, sy * y.y, sx * camera.origin.x, sy * camera.origin.y)
    g.lineJoin = 'round'
    g.lineCap = 'round'
  }
  // 立體高度永遠沿螢幕上下，地面位移和武器方向則隨相機旋轉。
  function offset(x: number, y: number) {
    return unproject({ x, y: y * camera.tilt }, camera)
  }
  function circle(g: CanvasRenderingContext2D, p: Vec, r: number, color: string | CanvasGradient, stroke = 0) {
    g.beginPath()
    g.arc(p.x, p.y, r, 0, tau)
    if (stroke) { g.lineWidth = stroke; g.strokeStyle = color; g.stroke() }
    else { g.fillStyle = color; g.fill() }
  }
  function line(g: CanvasRenderingContext2D, points: Vec[], color: string, width: number) {
    g.beginPath()
    for (const p of points) g.lineTo(p.x, p.y)
    g.lineWidth = width
    g.strokeStyle = color
    g.stroke()
  }
  function island(g: CanvasRenderingContext2D, size: Vec) {
    g.beginPath()
    g.rect(-size.x, -size.y, 2 * size.x, 2 * size.y)
    for (const r of map.holes) {
      const x = Math.min(size.x, r.right), y = Math.min(size.y, r.bottom), top = Math.max(-size.y, r.top)
      const left = Math.max(-size.x, r.left)
      if (y > top && x > left) g.rect(left, top, x - left, y - top)
    }
  }
  function terrain(s: Snapshot) {
    const b = bounds(s.tick,s.mapId), next = warning(s.tick,s.mapId)
    const id = map.id + '/' + b.tick + '/' + next?.tick
    if (cache === id) return
    cache = id
    bg.setTransform(sx, 0, 0, sy, 0, 0)
    if ('walls' in map) {
      bg.fillStyle = tones.sea
      bg.fillRect(0,0,w,h)
      transform(bg)
      flatTerrain(bg,map,b,next)
      return
    }
    const sea = bg.createLinearGradient(0, 0, 0, h)
    sea.addColorStop(0, '#266887'); sea.addColorStop(1, '#0a2844')
    bg.fillStyle = sea
    bg.fillRect(0, 0, w, h)
    for (let i = 0; i < 190; i++) {
      const x = (Math.sin(89 * i) + 1) * w / 2, y = (Math.sin(113 * i) + 1) * h / 2
      const len = (0.06 + (i % 6) * 0.15) * zoom
      line(bg, [{ x, y }, { x: x + len, y }], i % 3 ? '#84f5ff28' : '#77deff48', 0.04 * zoom)
    }
    if (touch) {
      const shade = bg.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.56)
      shade.addColorStop(0.55, '#102c4600')
      shade.addColorStop(1, '#061527cc')
      bg.fillStyle = shade
      bg.fillRect(0, 0, w, h)
    }
    transform(bg)
    const center = { x: 0, y: 0 }
    for (const r of [5.8, 8.4, 11.2]) circle(bg, center, r, '#9aeaff26', 0.035)
    // 側壁沿投影深度疊出，地表與坑口直接使用物理邊界。
    for (let i = 15; i >= 0; i--) {
      bg.save()
      const depth = offset(0, i * 0.052)
      bg.translate(depth.x, depth.y)
      island(bg, b)
      bg.fillStyle = i > 12 ? '#081e37' : i > 4 ? '#183e58' : i ? '#245873' : '#78a5b6'
      bg.fill('evenodd')
      bg.restore()
    }
    bg.save()
    island(bg, b)
    bg.clip('evenodd')
    bg.fillStyle = '#96bbc5'
    bg.fillRect(-9, -6, 18, 12)
    for (let i = -9; i <= 9; i++) {
      line(bg, [{ x: i, y: -6 }, { x: i, y: 6 }], '#2c638430', 0.028)
      line(bg, [{ x: -9, y: i }, { x: 9, y: i }], '#2c638430', 0.028)
    }
    for (const sign of [-1, 1]) {
      const x = c.starts.duel.x * sign, color = sign < 0 ? '#1bb6b3' : '#eb7772'
      bg.fillStyle = color + '6e'
      bg.fillRect(sign < 0 ? -9 : 5, -6, 4, 12)
      circle(bg, { x, y: 0 }, 1.26, '#f2fcf7c9', 0.06)
      circle(bg, { x, y: 0 }, 1.08, color, 0.13)
      for (const y of [-3.3, 3.3]) {
        for (let n = 0; n < 3; n++) {
          const p = { x: sign * (3 + n * 0.56), y }
          line(bg, [add(p, { x: sign * 0.32, y: -0.45 }), p, add(p, { x: sign * 0.32, y: 0.45 })], '#f3fbef92', 0.17)
        }
      }
    }
    for (const r of [1.25, 1.48]) circle(bg, center, r, '#ecffff99', 0.06)
    bg.setLineDash([0.24, 0.24])
    line(bg, [{ x: 0, y: -6 }, { x: 0, y: 6 }], '#efffffbc', 0.055)
    bg.setLineDash([])
    island(bg, b)
    bg.strokeStyle = '#1b4059'; bg.lineWidth = 0.32; bg.stroke()
    bg.strokeStyle = '#ffe069'; bg.setLineDash([0.38, 0.24]); bg.lineWidth = 0.18; bg.stroke()
    bg.setLineDash([])
    if (next) {
      bg.beginPath()
      bg.rect(-9, -6, 18, 12); bg.rect(-next.x, -next.y, 2 * next.x, 2 * next.y)
      bg.fillStyle = '#fb453e99'; bg.fill('evenodd')
      bg.strokeStyle = '#ffe985'; bg.lineWidth = 0.1
      bg.strokeRect(-next.x, -next.y, 2 * next.x, 2 * next.y)
    }
    // 地板塌陷只裁切地表與投影，圈外的實體柱仍會擋鏢。
    for (const p of map.pillars) circle(bg, add(p, offset(0.24, 0.23)), c.pillar, '#19446969')
    bg.restore()
    for (const p of map.pillars) {
      const top = add(p, offset(0, -0.5))
      for (let i = 0; i < 8; i++) circle(bg, add(p, offset(0, -i / 16)), c.pillar, i === 0 ? ink : '#284864')
      circle(bg, top, c.pillar, '#4d728d')
      circle(bg, top, c.pillar - 0.05, '#92afbd', 0.08)
      circle(bg, top, c.pillar * 0.68, '#304e67')
      circle(bg, top, c.pillar * 0.54, '#506b82')
      line(bg, [add(top, { x: -0.32, y: 0 }), add(top, { x: 0.32, y: 0 })], '#b3d2dd', 0.09)
    }
  }

  function arc(p: Vec, dir: Vec, r: number, color: string, width: number) {
    const t = Math.atan2(dir.y, dir.x)
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, t - c.arc, t + c.arc)
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke()
  }
  const captions: Label[] = []
  function prepareText(size: number) {
    ctx.save()
    ctx.setTransform(sx, 0, 0, sy, 0, 0)
    ctx.textAlign = 'center'
    ctx.font = 'bold ' + size + 'px system-ui'
    ctx.lineWidth = 3.5
    ctx.strokeStyle = ink
  }
  function write({ text, x, y, color }: Label) {
    ctx.strokeText(text, x, y)
    ctx.fillStyle = color; ctx.fillText(text, x, y)
  }
  function label(text: string, p: Vec, color: string, above: number, kind: Label['kind'] = 'guide', tail?: Vec) {
    const at = screenPoint(camera, p), box = camera.area
    const size = Math.max(11, Math.min(16, zoom * 0.43))
    prepareText(size)
    const width = ctx.measureText(text).width, pad = width / 2 + 3
    const x = Math.max(box.x + pad, Math.min(box.x + box.width - pad, at.x))
    const top = at.y - above * zoom
    // 名字通常在頭頂。瞄準文字優先放在折返或撞柱標記下方，避免來回越過名字。
    const bottom = at.y + above * zoom + size, limit = box.y + box.height - 4
    const below = modern && kind === 'guide' && bottom <= limit
    const y = Math.min(limit, below || top < box.y + size + 2 ? bottom : top)
    const item = { text, x, y, color, width, height:size, kind, at, tail }
    if (modern) captions.push(item)
    else write(item)
    ctx.restore()
  }
  function boomerang(p: Vec, angle: number, color: string) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(angle)
    const shape = [{ x: -0.26, y: -0.32 }, { x: 0.1, y: 0 }, { x: -0.26, y: 0.32 }]
    line(ctx, shape, ink, 0.24); line(ctx, shape, color, 0.135)
    ctx.restore()
  }
  function dropped(p: Fighter, o: Options, tick: number) {
    const end = p.blade.pos, color = colors[p.id], bounce = o.bounces[p.id]
    circle(ctx, end, c.groundPickup, o.depth ? '#072e533b' : '#072e5399')
    circle(ctx, end, c.groundPickup, color, 0.065)
    circle(ctx, end, 0.47 + 0.07 * Math.sin(tick / 6), '#e4ffffb8', 0.055)
    if (!o.example && p.id === 'A' && dist(p.pos, end) > 1.25) {
      const dir = unit(sub(end, p.pos)), side = { x: -dir.y, y: dir.x }
      const base = add(p.pos, dir, 0.72)
      const arrow = [add(base, side, 0.18), add(base, dir, 0.24), add(base, side, -0.18)]
      line(ctx, arrow, ink, 0.2)
      line(ctx, arrow, '#96f7ff', 0.1)
    }
    if (!bounce) return end
    const { ground, center } = droppedBlade(camera,end,tick,bounce)
    circle(ctx, ground, 0.23, '#152a40b0')
    return center
  }
  function fighter(p: Fighter, o: Options, tick: number, series: Snapshot['series']) {
    const color = colors[p.id], pos = p.pos, stance = p.stance
    const dir = stance?.dir ?? p.dash?.dir ?? (p.id === 'A' ? o.direction : p.face)
    const head = add(pos, offset(0, -0.23))
    if (!o.depth) {
      if (p.dash) line(ctx, [add(pos, p.dash.dir, -1.3), pos], color + 'a3', 0.58)
      circle(ctx, pos, o.edge ? 0.4 : 0.54, '#12263f70')
      if (!o.edge) circle(ctx, pos, 0.53, color, 0.07)
      circle(ctx, head, 0.46, ink)
      circle(ctx, head, 0.38, color)
      circle(ctx, add(head, dir, 0.14), 0.23, ink)
      circle(ctx, add(head, dir, 0.22), 0.11, '#f3ffff')
      if (p.blade.phase === 'held') boomerang(add(head, { x: -dir.y, y: dir.x }, 0.58), Math.atan2(dir.y, dir.x), gold)
    }
    if (o.target === p.id) {
      ctx.setLineDash([0.21,0.13])
      circle(ctx,pos,0.78,ink,0.12)
      circle(ctx,pos,0.78,gold,0.06)
      ctx.setLineDash([])
    }
    if (stance?.kind === 'kick' || stance?.kind === 'slash') {
      if (!stance.spent) {
        arc(pos, dir, c[stance.kind], '#ffffffc4', 0.22)
        arc(pos, dir, c[stance.kind], stance.kind === 'kick' ? gold : color, 0.12)
      } else arc(pos,dir,c.block,'#a5f4fc',0.16)
      if (stance.kind === 'slash') arc(pos, dir, c.block, ink, 0.06)
    }
    if (stance?.kind === 'throw') {
      line(ctx, [air(pos), air(add(pos, dir, 2))], color, 0.12)
      if (o.edge) ctx.setLineDash([0.22,0.18])
      circle(ctx, air(pos), 0.6 + 0.55 * stance.left / c.windup, gold, 0.12)
      if (o.edge) ctx.setLineDash([])
    }
    const tag = stance?.spent ? '已擋鏢' : stance ? { throw: '蓄力', slash: '格擋', kick: '踢擊', recall: '召回' }[stance.kind]
      : p.id === 'A' ? '你' : o.online ? '對手' : 'AI'
    const name = stance ? tag : o.labels?.[p.id] ?? tag
    label(o.target === p.id ? '◎ ' + name : name, head, stance || o.target === p.id ? gold : '#fff', o.depth ? (camera.portrait ? 1.24 : 1.34) : 0.88, 'actor')
    const b = p.blade
    if (b.phase !== 'held') {
      const phase = b.phase==='down' ? 'down' : o.trace?.find(x=>x.owner===p.id)?.phase ?? b.phase
      const back = phase === 'back'
      const at = b.phase === 'down' ? dropped(p, o, tick) : air(o.reading?.owner===p.id ? o.reading.blade : b.pos)
      let arrowEnd: Vec | undefined
      if (phase === 'out' || back) {
        // 回程第一刻的核心方向仍是去程末方向。
        const trail = (modern || o.predicted) && back && b.age === 0 ? unit(sub(pos,b.pos)) : b.dir
        if (o.edge) {
          const tail=add(at,trail,-0.72), side={x:-trail.y,y:trail.x}
          arrowEnd=screenPoint(camera,tail)
          const arrow=[add(tail,side,0.14),add(tail,trail,0.23),add(tail,side,-0.14)]
          line(ctx,arrow,ink,0.17)
          line(ctx,arrow,back?'#fff':color,0.09)
        } else {
          if (b.harmless) ctx.setLineDash([.15,.13])
          if (o.depth) line(ctx, [add(b.pos, trail, -0.7), b.pos], ink, 0.21)
          line(ctx, [add(b.pos, trail, -0.7), b.pos], b.harmless ? '#d6e0e9' : color, 0.17)
          circle(ctx, b.pos, 0.44, b.harmless ? ink : back ? '#fff' : ink, 0.06)
          if (b.harmless) ctx.setLineDash([])
        }
      }
      const rotation = spin(b,series)
      const angle = modern || o.predicted ? rotation*0.58 : tick * (back ? -0.58 : 0.58)
      if (!o.depth) boomerang(at, b.phase === 'down' ? -1 : angle, color)
      const down = o.example ? p.id + ' 鏢' : modern && p.id !== 'A' ? '敵鏢' : '拾'
      label(({ out: '去', hover: b.turnAt===undefined?'停':'折', back: b.harmless ? '無傷' : '回', down })[phase], b.phase==='down'?b.pos:at,
        b.harmless || o.edge && phase==='hover' ? '#d6e0e9' : color, 0.56, b.phase === 'down' ? 'blade' : 'flight', arrowEnd)
      if (o.hitbox) circle(ctx, b.pos, c.blade, '#ff006e', 0.04)
    }
    if (o.hitbox) circle(ctx, pos, c.radius, '#ff006e', 0.04)
  }

  function throwGuide(origin: Vec, dir: Vec, detailed: boolean) {
    // 先在地面座標算柱與射程，畫線與邊緣裁切才切到飛行高度。
    const shot = shotPreview(origin, dir, map.id)
    const impact = 'walls' in map ? '撞牆' : '撞柱'
    const start=air(origin), end=air(shot.end)
    const { pos, clipped } = onScreen(camera, start, end, 0.5 * zoom)
    const color = shot.blocked ? '#ffc15b' : colors.A
    ctx.setLineDash([0.23, 0.14])
    // 虛線保留完整射程。超出操作區時用方向箭頭，避免把畫面邊緣誤讀為折返點。
    if (map.id==='sky-1' && !detailed) line(ctx, [start, end], '#f8ffffc0', .14)
    line(ctx, [start, end], ink, detailed ? 0.13 : 0.075)
    if (detailed) line(ctx, [start, end], '#f8ffff', 0.065)
    ctx.setLineDash([])
    if (clipped) {
      const base = add(pos, dir, -0.38), side = { x: -dir.y, y: dir.x }
      const arrow = [add(base, side, 0.24), pos, add(base, side, -0.24)]
      line(ctx, arrow, ink, 0.23)
      line(ctx, arrow, color, 0.11)
      label((shot.blocked ? impact+' ' : '折返 ') + shot.distance.toFixed(1) + ' m', pos, color, 0.65)
      return
    }
    circle(ctx, pos, detailed ? 0.34 : 0.21, ink)
    if (shot.blocked) {
      for (const k of [-1, 1]) {
        const d = offset(k, 1), r = detailed ? 0.16 : 0.1
        line(ctx, [add(pos, d, -r), add(pos, d, r)], color, 0.075)
      }
    } else circle(ctx, pos, detailed ? 0.21 : 0.12, color, 0.08)
    if (detailed) label(shot.blocked ? impact : '折返', pos, color, 0.55)
  }

  function dashGuide(start: Vec, dir: Vec, tick: number, transparent: boolean, passive?: Snapshot, edge?: number) {
    const hint = preview(start, dir, tick, map.id)
    // 只有未按 Q 的被動提示會讓位。指定方向期間保留精確的安全、修正或失足標記。
    if (transparent && hint.how === 'safe' && passive?.players.some(
      p => !p.dead && p.blade.phase === 'down' && dist(p.blade.pos,hint.pos) < 0.83)) return
    // 被動安全圈與飛行鏢重合時只留路徑，避免看成武器的外圈。主動瞄準仍畫全套提示。
    const covered = edge && hint.how==='safe' && passive?.players.some(p=>
      !p.dead && p.blade.phase!=='held' && p.blade.phase!=='down' && dist(air(p.blade.pos),hint.pos)<0.8)
    const color = { fix: gold, safe: '#48ffb0', fall: '#ff4542' }[hint.how]
    const { pos } = onScreen(camera, start, hint.pos, 0.47 * zoom)
    ctx.setLineDash([0.14, 0.15])
    if (map.id==='sky-1') line(ctx, [...hint.path, hint.pos], '#f8ffffc0', .14)
    line(ctx, [...hint.path, hint.pos], ink, 0.085)
    ctx.setLineDash([])
    if (covered) return
    // 立體武器在 HUD 下層，靠柱時衝刺落點可能蓋住落鏢。保留空心輪廓和提示色。
    circle(ctx, pos, 0.43, transparent ? '#10253933' : ink)
    if (transparent) circle(ctx, pos, 0.386, ink, 0.088)
    if (hint.how === 'safe') circle(ctx, pos, 0.27, color, 0.1)
    else if (hint.how === 'fix') {
      const diamond = [offset(0, -1), offset(1, 0), offset(0, 1), offset(-1, 0), offset(0, -1)]
      line(ctx, diamond.map(d => add(pos, d, 0.31)), color, 0.09)
    } else for (const k of [-1, 1]) {
      const d = offset(k, 1)
      line(ctx, [add(pos, d, -0.22), add(pos, d, 0.22)], color, 0.11)
    }
  }

  function boundary(center: Vec, radius: number, color: string) {
    const {width,path,inner}=edgeBand(radius,zoom)
    // 高處的後弧容易橫過臉部，保留完整外緣，只降低靠近頭部一側的不透明度。
    function band(tone:string) {
      if (!elevation) return tone
      const top=add(center,offset(0,-1),camera.portrait ? radius/camera.tilt : radius)
      const fade=ctx.createLinearGradient(top.x,top.y,center.x,center.y)
      fade.addColorStop(0,tone+'48')
      fade.addColorStop(0.58,tone)
      return fade
    }
    circle(ctx,center,inner,band(ink),width)
    circle(ctx,center,path,band(color),width)
  }

  // 鏢心最後畫在角色與武器之上。小點大小只為螢幕辨識，判定只看圓點中心。
  function pin(pos: Vec, color: string) {
    const point=screenPoint(camera,pos)
    const r=Math.min(4.2,Math.max(2.3,zoom*0.085))
    ctx.save()
    ctx.setTransform(sx,0,0,sy,0,0)
    circle(ctx,point,r+1.4,ink)
    circle(ctx,point,r,color)
    ctx.restore()
  }

  function duel(s: Snapshot, o: Options, radius: number) {
    for (const p of s.players) {
      if (o.reading && o.reading.owner!==p.id) continue
      const hit=o.trace?.find(x=>x.owner!==p.id && x.reason==='hit')
      if (hit) boundary(air(hit.center),radius,'#ff7555')
      else if (!s.result?.deaths.some(d=>d.id===p.id)) boundary(air(p.pos),radius,colors[p.id])
    }
    for (const p of s.players) {
      const b=p.blade
      if (b.phase==='held' || b.phase==='down' || o.reading?.owner===p.id) continue
      const sample=o.trace?.find(x=>x.owner===p.id)
      const hover=(sample?.phase ?? b.phase)==='hover'
      pin(air(sample?.reason==='hit'?sample.blade:b.pos),hover?'#c6d5e3':sample?.reason==='hit'?'#ff7555':'#ffed74')
    }
  }

  // 手機上幾公分可能不到兩像素。接近時放大同刻的平面投影，找遠離人和鏢的角落。
  function magnify(s: Snapshot, sample: NonNullable<Options['reading']>, tone: string) {
    const { center, blade, distance, radius, phase } = sample
    if (distance > radius + 0.22) return
    const { x, y, width, height } = camera.area
    const edge = Math.min(65, Math.floor(width / 6), Math.floor(height / 4))
    if (edge < 46) return
    const points = [air(center),air(blade),...s.players.flatMap(p=>[p.pos,p.blade.pos])].map(p=>screenPoint(camera,p))
    const free = (p:Vec)=>Math.min(...points.map(q=>dist(q,p)))
    const corners = [x+edge+8,x+width-edge-8].flatMap(cx=>
      [y+edge+8,y+height-edge-8].map(cy=>({x:cx,y:cy})))
    const at = corners.sort((a,b)=>free(b)-free(a))[0]!
    if (free(at)<edge*1.6+zoom) return
    const scale = (edge-9)/Math.max(1,camera.tilt)/Math.max(distance,0.72)
    const dot = add(at,project(sub(blade,center),camera),scale)
    ctx.save()
    ctx.setTransform(sx,0,0,sy,0,0)
    circle(ctx,at,edge,'#091f35ee')
    circle(ctx,at,edge,'#b2ecfa',1.5)
    if (phase==='hover') ctx.setLineDash([4,4])
    ctx.save()
    ctx.translate(at.x,at.y)
    ctx.scale(camera.portrait?camera.tilt:1,camera.portrait?1:camera.tilt)
    circle(ctx,{x:0,y:0},radius*scale-0.75,tone,1.5)
    ctx.restore()
    ctx.setLineDash([])
    line(ctx,[at,dot],'#ffffffa6',1)
    circle(ctx,at,3,'#fff')
    circle(ctx,dot,3,ink)
    circle(ctx,dot,2.1,tone)
    circle(ctx,dot,0.85,'#fff')
    ctx.restore()
  }

  function draw(s: Snapshot, o: Options, traces: Vec[][]) {
    elevation=o.depth ? o.height ?? 0 : 0
    captions.length = 0
    selectMap(s.mapId)
    ctx.resetTransform()
    if (o.depth) ctx.clearRect(0,0,canvas.width,canvas.height)
    else {
      terrain(s)
      ctx.drawImage(background, 0, 0)
    }
    transform(ctx)
    const a = player(s, 'A')
    if (o.trails) traces.forEach((path, i) => line(ctx, i%2 && elevation ? path.map(air) : path, i % 2 ? '#ffd56b' : '#fafdff', 0.07))
    if (o.hitbox) for (const p of map.pillars) circle(ctx, p, c.pillar, '#ff006e', 0.045)
    if (o.hitbox && 'walls' in map) markWalls(ctx,map.walls)
    if (!s.result && !a.dead && !o.canceled && !o.previewOnly) {
      if (o.active === 'kick' || o.active === 'slash') {
        arc(a.pos, o.direction, c[o.active], ink, 0.12)
        arc(a.pos, o.direction, c[o.active], gold, 0.06)
      } else if (o.active === 'dash' || (!touch && !o.active)) {
        if (!a.dash && a.cooldown <= 1) dashGuide(a.pos, o.dash, o.predicted ? o.localTick : s.tick, !!o.depth, o.active ? undefined : s, o.edge)
      }
      if (o.launch && (o.active === 'throw' || a.stance?.kind === 'throw' || (!touch && !o.active))) {
        const dir = a.stance?.kind === 'throw' ? a.stance.dir : o.direction
        const start = o.launch.pos
        if (dist(start, a.pos) > 0.08) {
          line(ctx, [air(a.pos), air(start)], ink, 0.14)
          circle(ctx, air(start), 0.2, o.launch.fall ? '#ff4542' : gold, 0.08)
        }
        if (!o.launch.fall) throwGuide(start, dir, o.active === 'throw' || a.stance?.kind === 'throw')
      }
    }
    for (const p of s.players) {
      if (!p.dead && !(o.depth && s.result?.deaths.some(d => d.id === p.id))) fighter(p, o, s.tick, s.series)
    }
    if (!s.result && !a.dead && !o.canceled && !o.previewOnly && o.command) {
      const origin = o.launch && (!o.active || o.active === 'throw') ? air(o.launch.pos) : a.pos
      const mark = [add(origin,o.command,0.74),add(origin,o.command,1.12)]
      line(ctx, mark, ink, 0.135)
      line(ctx, mark, '#fff', 0.065)
    }
    if (captions.length) {
      const impact=o.edge && o.depth && o.trace?.find(s=>s.reason==='hit')
      const lift=o.height===undefined ? undefined : -project(air({x:0,y:0}),camera).y*zoom
      separate(captions, camera, !!o.depth, o.edge, impact ? screenPoint(camera,impact.center) : undefined, lift)
      prepareText(captions[0]!.height)
      for (const { side, at, color } of captions) if (side) {
        const mark = [{ x:at.x+side*zoom*0.35, y:at.y }, { x:at.x+side*zoom*0.56, y:at.y }]
        line(ctx,mark,ink,3.5)
        line(ctx,mark,color,1.5)
      }
      ctx.lineWidth = 3.5
      ctx.strokeStyle = ink
      for (const item of captions) write(item)
      ctx.restore()
    }
    if (o.marks) {
      // 回看可能停在淘汰動畫第一幀。只標記本刻新出局者，過去已離場的人不再補畫。
      for (const id of o.marks.eliminated) {
        const hit=o.trace?.find(x=>x.reason==='hit' && x.owner!==id)
        const at = screenPoint(camera,hit && elevation ? air(hit.center) : player(s,id).pos)
        const r = Math.min(14,Math.max(7,zoom*0.3))
        ctx.save()
        ctx.setTransform(sx,0,0,sy,0,0)
        circle(ctx,at,r+1.3,ink)
        circle(ctx,at,r,colors[id],1.7)
        for (const sign of [1,-1]) {
          const d = { x:r*0.4,y:sign*r*0.4 }
          line(ctx,[add(at,d,-1),add(at,d)],'#fff',r*0.28)
        }
        ctx.restore()
      }
    } else if (!o.depth) for (const d of s.result?.deaths ?? []) circle(ctx, player(s, d.id).pos, 0.86, gold, 0.14)
    if (o.edge) duel(s,o,o.edge)
    if (o.reading) {
      // 平面上同一個接觸分刻，鏢心和角色中心皆為核心回傳的最近點。
      const { phase, radius, reason } = o.reading
      const center=air(o.reading.center), blade=air(o.reading.blade)
      const tone = phase==='hover' ? '#c6d5e3' : reason==='hit' ? '#ff7555' : '#ffed74'
      const width = Math.max(0.045,1.6/zoom)
      ctx.save()
      if (phase==='hover') ctx.setLineDash([0.12,0.12])
      boundary(center,radius,tone)
      ctx.setLineDash([])
      line(ctx,[center,blade],ink,width*2.6)
      line(ctx,[center,blade],'#fff',width)
      pin(center,'#fff')
      pin(blade,tone)
      ctx.restore()
      magnify(s,o.reading,tone)
    }
  }
  return { draw, invert, resize, selectMap, get camera() { return camera }, get size() { return { w, h } } }
}
