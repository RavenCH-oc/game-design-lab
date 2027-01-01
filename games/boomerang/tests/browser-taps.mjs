import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { folder, runBrowser } from './chromium.mjs'

const probe=`{
  window.actions=[]
  for (const name of ['pointerdown','pointerup','pointercancel','click']) window.addEventListener(name,e=>{
    const id=e.target.closest('button')?.id
    if (id && e.pointerType==='touch') actions.push(name+'-'+id)
  },true)
}`
const control=process.argv.includes('--taps-control')
const rounds=process.argv.includes('--repeat-taps')?3:1
const rows=['round,framed,width,height,button,early,settled,events']
const picking="document.body.classList.contains('picking')"
const playing="document.body.classList.contains('fighting')"
async function drag(p,id,dx,dy) {
  const a=await p.center('#'+id)
  assert.ok(a.active,id)
  await p.touch('Start',a)
  await p.touch('Move',{x:a.x+dx,y:a.y+dy})
  await p.touch('End')
}
async function guardTap(p,id) {
  const point=await p.center('#'+id)
  assert.ok(point.active,id)
  await p.touch('Start',point)
  await p.touch('Move',{x:point.x-60,y:point.y+40})
  await p.touch('Move',point)
  await p.touch('End')
  await p.frames(6)
  assert.ok(await p.evaluate(playing),id+' 拖出按鈕再返回時不應生效')
  await p.touch('Start',point)
  await p.touch('Cancel')
  await p.frames(6)
  assert.ok(await p.evaluate(playing),id+' 取消不應生效')
}
async function test(page,pass,width,height,framed,round) {
  const data=framed ? await page('/assets/THREE-LICENSE.txt',width,height,probe) : await page('/?level=still',width,height,probe)
  try {
    await data.enableTouch()
    let p=data
    if (framed) {
      await data.evaluate(`document.body.style.margin='0';document.body.innerHTML='<iframe style="width:100vw;height:100vh;border:0;display:block" src="/.proxy/?level=still"></iframe>'`)
      await data.wait("frames[0].document.body?.classList.contains('picking')",'嵌入遊戲選角')
      const expr=q=>'frames[0].eval('+JSON.stringify(q)+')'
      const evaluate=q=>data.evaluate(expr(q))
      const wait=(q,msg)=>data.wait(expr(q),msg)
      const center=sel=>evaluate(`(()=>{
        const el=document.querySelector('${sel}'), r=el.getBoundingClientRect()
        const x=r.x+r.width/2,y=r.y+r.height/2
        return {x,y,active:el.contains(document.elementFromPoint(x,y))}
      })()`)
      const press=async sel=>{
        const a=await center(sel)
        assert.ok(a.active,sel)
        await data.touch('Start',a)
        await data.touch('End')
      }
      const click=id=>evaluate("document.getElementById('"+id+"').click()")
      p={...data,evaluate,wait,center,press,click}
    }
    await p.wait(picking+' && !!document.querySelector("#arena.lit")','選角')
    await p.click('go')
    await p.wait(playing,'單人對戰')
    await drag(p,'dash',width<height?0:60,width<height?-60:0)
    await p.wait("document.getElementById('aState').textContent==='衝刺中'",'以拖放發動衝刺')
    // 真實指標只錄按鈕來源，不保存輸入、密碼或房號。立即檢查再等合成點擊完成。
    const events=()=>p.evaluate("actions.splice(0).join('|')")
    const sample=async (id,expr)=>{
      await events()
      await p.press('#'+id,true)
      await p.frames(12)
      const early=await p.evaluate(expr)
      await p.evaluate('new Promise(r=>setTimeout(r,650))')
      const done=await p.evaluate(expr)
      const log=await events()
      assert.ok(log.includes('pointerdown-'+id) && log.includes('pointerup-'+id),log)
      rows.push([round,+framed,width,height,id,+early,+done,log].join(','))
      if (!control) {
        assert.deepEqual([early,done],[true,true],log)
        assert.doesNotMatch(log,/click-(close|resume|menu|online|go)/)
      }
      return done
    }
    const paused=await sample('pause',"!document.getElementById('panel').hidden")
    if (!paused) await p.click('pause')
    await p.click('reset')
    await p.wait(picking,'返回單機')
    async function openRoom() {
      await p.click('online')
      await p.evaluate("document.getElementById('password').value="+JSON.stringify(pass)+";document.getElementById('party').value='4-1';void 0")
      await p.click('create')
      await p.wait("!document.getElementById('ready').hidden",'開房')
      await p.click('ready')
      await p.wait(playing,'混戰開局')
    }
    await openRoom()
    await drag(p,'dash',width<height?0:60,width<height?-60:0)
    await p.wait("document.getElementById('aState').textContent==='衝刺中'",'以拖放發動連線衝刺')
    const left=await sample('leave',picking)
    console.log(round,width,height,framed?'嵌入':'獨立',{paused,left})
    if (!control && round===1) {
      await p.click('go')
      await p.wait(playing,'單人檢查取消')
      await guardTap(p,'pause')
      await p.press('#pause',true)
      await p.wait("!document.getElementById('panel').hidden",'放開後只開一次')
      await p.click('reset')
      await p.wait(picking,'回選角')
      await openRoom()
      await guardTap(p,'leave')
      await p.press('#leave',true)
      await p.wait(picking,'主動離開成功')
    }
  } finally { await data.close() }
}
await runBrowser(false,async ({page,pass})=>{
  for (let round=1;round<=rounds;round++) {
    for (const framed of [true,false]) for (const [w,h] of [[360,740],[800,360]]) await test(page,pass,w,h,framed,round)
  }
  await writeFile(join(folder,control?'before-taps.csv':'taps.csv'),rows.join('\n')+'\n')
})
