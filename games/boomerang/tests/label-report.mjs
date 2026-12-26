import assert from 'node:assert/strict'
import { existsSync,readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { replayTimeline } from '../core/engine.ts'
import { expand } from '../record.ts'
import { battleFit, screenPoint } from '../ui/projection.ts'
import { extremes, measure, overlaps } from './label-metrics.mjs'

const part = process.argv.includes('--special') ? 'special' : 'maps'
function read(id) {
  const name = 'labels-'+id+'-'+part+'.json.gz'
  const file = folder=>new URL('../trials/arena/'+folder+name,import.meta.url)
  return JSON.parse(gunzipSync(readFileSync(existsSync(file('build/')) ? file('build/') : file(''))))
}
const base = read('control')
const final = read('final')
const clips = new Map()
for (const {map,group} of base) {
  const id = part==='maps' ? map+'-'+group : group
  if (clips.has(id)) continue
  const source = new URL('../trials/maps/replays/'+id+'.json',import.meta.url)
  clips.set(id,replayTimeline(expand(JSON.parse(readFileSync(source,'utf8')))))
}

// 以同一組正式輸入重算公開腳點。近似長方形只用來比較提示可能遮到角色的程度。
function compare(records) {
  const bySize = measure(records,base)
  const totals = measure(records,base,'all').all
  const byMap = measure(records,base,'map')
  const distances = []
  let covered=0, changed=0, weaponCount=0
  records.forEach(({map,group,screen,frames},i)=>{
    const clip = clips.get(part==='maps' ? map+'-'+group : group)
    const area = final[i].projection
    const cam = battleFit(area,area.touch,area.portrait)
    const depth = screen.startsWith('3d')
    const z = cam.zoom
    function clipped([,,,width],x) {
      return Math.max(area.x+width/2+3,Math.min(area.x+area.width-width/2-3,x))
    }
    const stats = bySize[screen]
    stats.covered ??= 0
    let prev = {}
    frames.forEach((labels,tick)=>{
      const { view } = clip[tick]
      const fighters = view.players.filter(p=>!p.dead && !(depth && view.result?.deaths.some(d=>d.id===p.id)))
      const count = fighters.length + fighters.filter(p=>p.blade.phase!=='held').length
      assert.equal(labels.length,count)
      const bodies = fighters.map(p=>{
        const at=screenPoint(cam,p.pos)
        return ['',at.x,at.y-(0.23*cam.tilt+(depth?0.5:0)-0.38)*z,z*0.90,z*0.76]
      })
      let ix = 0
      const next = {}
      for (const p of fighters) {
        const foot=screenPoint(cam,p.pos)
        assert.ok(Math.abs(labels[ix][1]-clipped(labels[ix],foot.x))<0.001,'角色垂線與公開腳點不符')
        ix++
        if (p.blade.phase==='held') continue
        weaponCount++
        const label=labels[ix], before=base[i].frames[tick][ix++]
        const at=screenPoint(cam,p.blade.pos)
        assert.ok(Math.abs(before[1]-clipped(before,at.x))<0.001,'鏢心與原文字位置不符')
        const [,x,y,,height]=label
        if (bodies.some(body=>overlaps([label,body]))) { covered++; stats.covered++ }
        const side = Math.sign(x-before[1])
        const old = prev[p.id]
        if (old !== undefined && side!==old) changed++
        next[p.id] = side
        distances.push(Math.hypot(x-at.x,y-height/2-at.y))
      }
      prev=next
    })
  })
  distances.sort((a,b)=>a-b)
  return { ...totals, weaponCount, covered, changed,
    p95FromBlade:Number(distances[Math.floor(distances.length*.95)].toFixed(3)),
    maxFromBlade:Number(distances.at(-1).toFixed(3)), bySize, byMap, examples:extremes(records) }
}

const result = { control:compare(base), ...(part==='maps' ? { trial:compare(read('trial')), distant:compare(read('distant')) } : {}), final:compare(final) }
console.log(JSON.stringify(result,null,2))
if (part==='maps') {
  assert.equal(result.trial.collisions,0)
  assert.ok(result.final.covered < result.trial.covered)
  assert.ok(result.final.maxFromBlade < result.distant.maxFromBlade)
}
assert.equal(result.final.collisions,0)
assert.equal(result.final.actorDx,0)
