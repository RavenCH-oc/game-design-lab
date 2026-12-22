import { bounds, player, preview, settings as c, warning } from '../index.ts'
import type { Fighter, Snapshot, Vec } from '../index.ts'
import { add, scale, sub, wall } from '../core/geometry.ts'

const tilt = 0.74, ink = '#102539', gold = '#ffda60'
const colors = { A: '#39ffe0', B: '#ff7266' }
const tau = Math.PI * 2
export const project = (p: Vec) => ({ x: p.x, y: p.y * tilt })
export const unproject = (p: Vec) => ({ x: p.x, y: p.y / tilt })
export type Options = { hitbox: boolean, trails: boolean, direction: Vec, dash: Vec, manual: boolean, canceled: boolean }

export function arena(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const background = document.createElement('canvas')
  const bg = background.getContext('2d')!
  let w = 0, h = 0, zoom = 1, ratio = 1, cache = ''
  function resize() {
    w = canvas.clientWidth
    h = canvas.clientHeight
    zoom = Math.max(1, Math.min(w / 19.8, h / 10.9))
    ratio = Math.min(2, window.devicePixelRatio || 1)
    background.width = canvas.width = Math.round(w * ratio)
    background.height = canvas.height = Math.round(h * ratio)
    cache = ''
  }
  resize()
  new ResizeObserver(resize).observe(canvas)
  function invert(p: Vec, delta: boolean) {
    const r = canvas.getBoundingClientRect()
    const v = delta ? p : sub(p, { x: r.left + w / 2, y: r.top + h / 2 - zoom * 0.18 })
    return unproject(scale(v, 1 / zoom))
  }
  function transform(g: CanvasRenderingContext2D) {
    g.setTransform(ratio * zoom, 0, 0, tilt * ratio * zoom, ratio * w / 2, ratio * (h / 2 - zoom * 0.18))
    g.lineJoin = 'round'
    g.lineCap = 'round'
  }
  function circle(g: CanvasRenderingContext2D, p: Vec, r: number, color: string, stroke = 0) {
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
    for (const r of c.holes) {
      const x = Math.min(size.x, r.right), y = Math.min(size.y, r.bottom), top = Math.max(-size.y, r.top)
      if (y > top) g.rect(-x, top, 2 * x, y - top)
    }
  }
  function terrain(s: Snapshot) {
    const b = bounds(s.tick), next = warning(s.tick)
    const id = b.tick + '/' + next?.tick
    if (cache === id) return
    cache = id
    bg.setTransform(ratio, 0, 0, ratio, 0, 0)
    const sea = bg.createLinearGradient(0, 0, 0, h)
    sea.addColorStop(0, '#266887'); sea.addColorStop(1, '#0a2844')
    bg.fillStyle = sea
    bg.fillRect(0, 0, w, h)
    transform(bg)
    for (let i = 0; i < 190; i++) {
      const x = Math.sin(89 * i) * w / zoom * 0.52
      const y = Math.sin(113 * i) * h / zoom * 0.76
      const len = 0.06 + (i % 6) * 0.15
      line(bg, [{ x, y }, { x: x + len, y }], i % 3 ? '#84f5ff28' : '#77deff58', 0.055)
    }
    const center = { x: 0, y: 0 }
    for (const r of [5.8, 8.4, 11.2]) circle(bg, center, r, '#9aeaff26', 0.035)
    // 側壁沿投影深度疊出，地表與坑口直接使用物理邊界。
    for (let i = 15; i >= 0; i--) {
      bg.save()
      bg.translate(0, i * 0.052)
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
    for (const p of c.pillars) {
      const top = add(p, { x: 0, y: -0.5 })
      circle(bg, add(p, { x: 0.24, y: 0.23 }), c.pillar, '#19446969')
      for (let i = 0; i < 8; i++) circle(bg, add(p, { x: 0, y: -i / 16 }), c.pillar, i === 0 ? ink : '#284864')
      circle(bg, top, c.pillar, '#4d728d')
      circle(bg, top, c.pillar - 0.05, '#92afbd', 0.08)
      circle(bg, top, c.pillar * 0.68, '#304e67')
      circle(bg, top, c.pillar * 0.54, '#506b82')
      line(bg, [add(top, { x: -0.32, y: 0 }), add(top, { x: 0.32, y: 0 })], '#b3d2dd', 0.09)
    }
    bg.restore()
  }

  function arc(p: Vec, dir: Vec, r: number, color: string, width: number) {
    const t = Math.atan2(dir.y, dir.x)
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, t - c.arc, t + c.arc)
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke()
  }
  function label(text: string, p: Vec, color: string) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1 / zoom, 1 / (tilt * zoom))
    ctx.textAlign = 'center'
    ctx.font = 'bold ' + Math.max(11, Math.min(16, zoom * 0.38)) + 'px system-ui'
    ctx.lineWidth = 4; ctx.strokeStyle = ink; ctx.strokeText(text, 0, 0)
    ctx.fillStyle = color; ctx.fillText(text, 0, 0)
    ctx.restore()
  }
  function boomerang(p: Vec, angle: number, color: string) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(angle)
    const shape = [{ x: -0.26, y: -0.32 }, { x: 0.1, y: 0 }, { x: -0.26, y: 0.32 }]
    line(ctx, shape, ink, 0.24); line(ctx, shape, color, 0.135)
    ctx.restore()
  }
  function fighter(p: Fighter, o: Options, tick: number) {
    const color = colors[p.id], pos = p.pos, stance = p.stance
    const dir = stance?.dir ?? p.dash?.dir ?? (p.id === 'A' ? o.direction : p.face)
    const head = add(pos, { x: 0, y: -0.23 })
    if (p.dash) line(ctx, [add(pos, p.dash.dir, -1.3), pos], color + 'a3', 0.58)
    circle(ctx, pos, 0.54, '#12263f70')
    circle(ctx, pos, 0.53, color, 0.07)
    circle(ctx, head, 0.46, ink)
    circle(ctx, head, 0.38, color)
    circle(ctx, add(head, dir, 0.14), 0.23, ink)
    circle(ctx, add(head, dir, 0.22), 0.11, '#f3ffff')
    if (p.blade.phase === 'held') boomerang(add(head, { x: -dir.y, y: dir.x }, 0.58), Math.atan2(dir.y, dir.x), gold)
    if (stance?.kind === 'kick' || stance?.kind === 'slash') {
      arc(pos, dir, c[stance.kind], '#ffffffc4', 0.22)
      arc(pos, dir, c[stance.kind], stance.kind === 'kick' ? gold : color, 0.12)
      if (stance.kind === 'slash') arc(pos, dir, c.block, ink, 0.06)
    }
    if (stance?.kind === 'throw') {
      line(ctx, [pos, add(pos, dir, 2)], color, 0.12)
      circle(ctx, pos, 0.6 + 0.55 * stance.left / c.windup, gold, 0.12)
    }
    const tag = stance ? { throw: '蓄力', slash: '格擋', kick: '踢擊', recall: '召回' }[stance.kind]
      : p.id === 'A' ? '你' : 'AI'
    label(tag, add(head, { x: 0, y: -0.84 }), stance ? gold : '#fff')
    const b = p.blade
    if (b.phase !== 'held') {
      const back = b.phase === 'back'
      if (b.phase === 'out' || back) {
        line(ctx, [add(b.pos, b.dir, -0.7), b.pos], color, 0.17)
        circle(ctx, b.pos, 0.44, back ? '#fff' : ink, 0.06)
      }
      boomerang(b.pos, b.phase === 'down' ? -1 : tick * (back ? -0.58 : 0.58), color)
      label(({ out: '去', hover: '停', back: '回', down: '拾' })[b.phase], add(b.pos, { x: 0, y: -0.53 }), color)
      if (o.hitbox) circle(ctx, b.pos, c.blade, '#ff006e', 0.04)
    }
    if (o.hitbox) circle(ctx, pos, c.radius, '#ff006e', 0.04)
  }

  function draw(s: Snapshot, o: Options, traces: Vec[][]) {
    terrain(s)
    ctx.resetTransform()
    ctx.drawImage(background, 0, 0)
    transform(ctx)
    const a = player(s, 'A')
    if (o.trails) traces.forEach((path, i) => line(ctx, path, i % 2 ? '#ffd56b' : '#fafdff', 0.07))
    if (o.hitbox) for (const p of c.pillars) circle(ctx, p, c.pillar, '#ff006e', 0.045)
    if (!s.result && !o.canceled) {
      ctx.setLineDash([0.14, 0.15])
      if (a.blade.phase === 'held' && !o.manual) {
        const d = scale(o.direction, c.range)
        line(ctx, [a.pos, add(a.pos, d, Math.min(1, wall(a.pos, d, c.blade).time))], '#112c48b0', 0.065)
      }
      if (!a.dash && a.cooldown <= 1) {
        const hint = preview(a.pos, o.dash, s.tick)
        const color = { fix: gold, safe: '#48ffb0', fall: '#ff4542' }[hint.how]
        line(ctx, [...hint.path, hint.pos], o.manual ? ink : '#1f4e668a', o.manual ? 0.09 : 0.045)
        ctx.setLineDash([])
        const pos = { x: Math.max(-9.34, Math.min(9.34, hint.pos.x)), y: Math.max(-6.48, Math.min(6.45, hint.pos.y)) }
        circle(ctx, pos, 0.43, ink)
        if (hint.how === 'safe') circle(ctx, pos, 0.27, color, 0.1)
        else if (hint.how === 'fix') {
          line(ctx, [[0,-1],[1,0],[0,1],[-1,0],[0,-1]].map(([x,y]) => add(pos,{x:x!, y:y!},0.31)), color, 0.09)
        } else for (const k of [-1,1]) line(ctx, [add(pos,{x:k,y:1},-0.22), add(pos,{x:k,y:1},0.22)], color, 0.11)
      }
      ctx.setLineDash([])
    }
    for (const p of s.players) fighter(p, o, s.tick)
    if (o.canceled) label('放開取消', add(a.pos, { x: 0, y: 1.2 }), gold)
    for (const d of s.result?.deaths ?? []) circle(ctx, player(s, d.id).pos, 0.86, gold, 0.14)
  }
  return { draw, invert }
}
