// 只在隔離的測試分頁計算畫布更新次數和 WebGL 呼叫。
export function hook() {
  const ctx=CanvasRenderingContext2D.prototype, clear=ctx.resetTransform
  let paints=0, draws=0
  ctx.resetTransform=function() {
    if (this.canvas.id==='board') paints++
    return clear.call(this)
  }
  const gl=WebGL2RenderingContext.prototype
  for (const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']) {
    const draw=gl[name]
    gl[name]=function(...args) {
      if (this.canvas.id==='depth') draws++
      return draw.apply(this,args)
    }
  }
  window.measure=duration=>new Promise(resolve=>{
    const frames=[], states=new Set()
    let before,first,lastPaint,lastDraw
    function take(t) {
      if (first===undefined) first=t
      if (before!==undefined) frames.push([Number((t-before).toFixed(3)),paints-lastPaint,draws-lastDraw])
      states.add(document.getElementById('bState').textContent)
      before=t
      lastPaint=paints
      lastDraw=draws
      if (t-first<duration) requestAnimationFrame(take)
      else resolve({frames,states:[...states],seconds:(t-first)/1000})
    }
    requestAnimationFrame(take)
  })
}

export async function metrics(p) {
  const {metrics}=await p.send('Performance.getMetrics')
  const r=Object.fromEntries(metrics.map(({name,value})=>[name,value]))
  return { task:r.TaskDuration, script:r.ScriptDuration }
}
