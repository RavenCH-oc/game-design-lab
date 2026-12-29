import { settings } from '../core/config.ts'
import { getMap, type FieldId } from '../core/maps.ts'
import { outline } from '../core/terrain.ts'
import type { State, Vec } from '../core/types.ts'
import { status, type Heat } from './terrain-battles-observe.ts'

export type Panel = { id: FieldId, seats: number, heat: Heat, first: State[], matches: number }
const color = { held:'#116ae4', away:'#008574', lost:'#8934ab' }
const xy = (p: Vec) => +p.x.toFixed(3) + ',' + +p.y.toFixed(3)
const label = (x:number, y:number, text:string, size=15, fill='#3c5060', weight=400) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}">${text}</text>`

// 座標與熱度尺在同人數的面板間固定。只畫第一局，軌跡與熱度的分母分開標示。
export function plot(panels: Panel[]) {
  const seats = panels[0]!.seats, sample = panels[0]!.first[0]!.seed
  const high = Math.max(1,...panels.flatMap(p => [...p.heat.values()]))
  const opacity = (n:number) => +(0.2 + 0.8*Math.log1p(n)/Math.log1p(high)).toFixed(3)
  const size = (id: FieldId) => {
    const map = getMap(id)
    return 'stages' in map ? map.stages[0]! : settings.stages[0]
  }
  const scale = Math.min(...panels.map(p => Math.min(191/size(p.id).x,128/size(p.id).y)))
  const height = 168 + Math.ceil(panels.length/3)*348
  const body = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1320" height="${height}" viewBox="0 0 1320 ${height}" font-family="sans-serif">`,
    `<rect width="1320" height="${height}" fill="#eef3f5"/>`,
    label(30,42,(seats===2 ? '雙人對決' : '四席混戰')+'　交戰位置與開局路線',27,'#132c3d',700),
    label(30,76,`熱度含各圖全部 ${panels[0]!.matches} 局　·　線條只取首局普通同檔，種子 ${sample}，輪席 0`,17),
    label(790,36,'每格交戰事件數',15),
    label(790,76,'首局逐刻軌跡',15),
  ]
  for (const [i,n] of [1,Math.max(2,Math.round(Math.sqrt(high))),high].entries()) {
    const x = 926+i*108
    body.push(`<rect x="${x}" y="21" width="22" height="16" fill="#e15312" opacity="${opacity(n)}"/>`,
      label(x+31,36,String(n)))
  }
  for (const [i,ink] of Object.values(color).entries()) {
    const x = 926+i*108
    body.push(`<path d="M${x} 69h22" stroke="${ink}" stroke-width="4"/>`,label(x+31,75,['持鏢','等回程','落鏢'][i]!))
  }
  for (const [index,{ id, heat, first }] of panels.entries()) {
    const map = getMap(id), b = size(id), count = [...heat.values()].reduce((s,n) => s+n,0)
    const walls = 'walls' in map ? map.walls : map.pillars.map(a => ({ a, b:a, r:settings.pillar }))
    const column = panels.length%3 === 1 && index === panels.length-1 ? 1 : index%3
    body.push(`<g transform="translate(${24+428*column} ${102+348*Math.floor(index/3)})">`,
      '<rect width="416" height="336" fill="#ffffff" rx="12"/>',
      label(18,29,map.name,20,'#132c3d',700),label(153,29,id,14),
      label(301,29,`${count} 次交戰`,15,'#a94214',600),
      `<g transform="translate(208 181) scale(${scale})">`,
      `<polygon points="${outline(b).map(xy).join(' ')}" fill="#e9f1f4" stroke="#9fb3bf" stroke-width=".055"/>`)
    for (const h of map.holes) {
      const y = Math.max(-b.y,h.top)
      body.push(`<rect x="${h.left}" y="${y}" width="${h.right-h.left}" height="${Math.min(b.y,h.bottom)-y}" fill="#b4cad7"/>`)
    }
    body.push(`<path d="M-${b.x} 0H${b.x}M0 -${b.y}V${b.y}" stroke="#8b9ba7" stroke-width=".048" stroke-dasharray=".15 .14"/>`)
    for (const [key,n] of heat) {
      const [x,y] = key.split(',').map(Number)
      body.push(`<rect x="${x!/2}" y="${y!/2}" width=".5" height=".5" fill="#e15312" opacity="${opacity(n)}"/>`)
    }
    for (const {a,b,r} of walls) body.push(a.x===b.x && a.y===b.y
      ? `<circle cx="${a.x}" cy="${a.y}" r="${r}" fill="#364954"/>`
      : `<path d="M${xy(a)}L${xy(b)}" stroke="#364954" stroke-linecap="round" stroke-width="${2*r}"/>`)
    for (const [j,p] of first[0]!.players.entries()) {
      let d = '', ink = color.held
      function stroke() {
        if (d) body.push(`<path d="${d}" fill="none" stroke="${ink}" stroke-linejoin="round" stroke-width=".105"/>`)
      }
      for (let i = 1; i < first.length; i++) {
        const old = first[i-1]!.players[j]!, next = first[i]!.players[j]!
        if (old.dead) break
        if (xy(old.pos) === xy(next.pos)) continue
        if (ink !== color[status(old)]) { stroke(); ink = color[status(old)]; d = '' }
        if (!d) d = 'M' + xy(old.pos)
        d += 'L' + xy(next.pos)
      }
      stroke()
      body.push(`<circle cx="${p.pos.x}" cy="${p.pos.y}" r=".34" fill="#193447"/>`,
        `<text x="${p.pos.x}" y="${p.pos.y+0.17}" text-anchor="middle" font-size=".49" fill="#ffffff">${p.id}</text>`)
    }
    body.push('</g>',label(18,326,`x ±${b.x}　y ±${b.y} m`,13),
      label(253,326,`首局 ${first.length-1} 刻`,13),'</g>')
  }
  body.push(label(30,height-22,'場心 (0, 0)　+X 向右　+Y 向下　每格 0.5 m　·　橙色依事件次數對數著色，深灰擋鏢，藍灰為缺口。地表顯示初始邊界。',16),'</svg>')
  return body.join('\n')+'\n'
}
