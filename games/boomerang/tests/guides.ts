import { observe, flight } from './guide-canvas.ts'

const start = performance.now()
for (const mode of ['B','D','D+'] as const) for (const fps of [60,120,240]) {
  for (const jitter of [false,true]) for (const fixed of [false,true]) {
    console.log(JSON.stringify(observe(mode,fps,jitter,fixed),(_,v)=>typeof v==='number'?+v.toFixed(9):v))
  }
}
for (const mode of ['B','D','D+'] as const) for (const wall of [false,true]) {
  console.log(JSON.stringify(flight(mode,wall)))
}
console.error('ms',performance.now()-start)
