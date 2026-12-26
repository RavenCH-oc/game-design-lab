import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createState, mapIds, snapshot, step } from '../index.ts'
import { screenPoint } from '../ui/projection.ts'
import { recorder } from './guide-canvas.ts'
import { projected } from './projection3d.mjs'

// 角色不動，A 在第一刻投向 24 個等距方向之一。遇障礙提早落鏢仍保留該行。
export function flight() {
  const rows = []
  for (const portrait of [false,true]) for (const depth of [false,true]) {
    const r=recorder(true,portrait,depth,true)
    const cam=r.camera, { width,height }=cam.area
    const image=depth ? projected(cam,width,height) : (p:{ x:number,y:number })=>screenPoint(cam,p)
    for (const map of mapIds) for (let angle=0;angle<360;angle+=15) {
      const a=angle*Math.PI/180, dir={ x:Math.cos(a), y:Math.sin(a) }
      const row={ map,portrait,depth,angle,out:0,hover:0,back:0,clipped:0,maxError:0 }
      let s=createState(10,'duel','C150',map)
      while (!s.result && s.tick<160) {
        s=step(s,s.tick ? {} : { A:{ action:{ kind:'throw',dir } } }).state
        const b=s.players[0].blade
        if (b.phase==='down') break
        if (b.phase==='held') {
          if (row.out) break
          continue
        }
        row[b.phase]++
        r.draw(snapshot(s))
        const word=({out:'去',hover:'停',back:'回'} as const)[b.phase]
        const words=r.positions.filter(p=>p.text===word)
        assert.equal(words.length,1)
        const size=Math.max(11,Math.min(16,cam.zoom*.43))
        assert.ok(words[0]!.y>=cam.area.y+size+2 && words[0]!.y<=cam.area.y+height-4)
        const point=image(b.pos,0.19)
        // 儀器以 12 px 錄製每個字，與正式畫面相同，兩端各留 3 px。
        const expected=Math.max(9,Math.min(width-9,point.x))
        if (expected!==point.x) row.clipped++
        row.maxError=Math.max(row.maxError,Math.abs(words[0]!.x-expected))
      }
      rows.push(row)
    }
  }
  return rows
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const rows=flight()
  const csv=[Object.keys(rows[0]!).join(','),...rows.map(r=>Object.values(r).join(','))].join('\n')
  writeFileSync(new URL('../trials/arena/flight.csv',import.meta.url),csv+'\n')
  const total=(key:'out'|'hover'|'back'|'clipped')=>rows.reduce((n,r)=>n+r[key],0)
  console.log(rows.length,total('out'),total('hover'),total('back'),total('clipped'),Math.max(...rows.map(r=>r.maxError)))
}
