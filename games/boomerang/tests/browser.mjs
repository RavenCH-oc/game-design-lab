// 在單次執行中自建測試服務並釋放，無需第三方瀏覽器驅動套件。
import { runBrowser } from './chromium.mjs'

const args = process.argv.slice(2)
if (args.includes('--delay') || args.includes('--verify-delay')) await import('./browser-delay.mjs')
if (args.includes('--static')) await import('./browser-static.mjs')
if (args.includes('--taps') || args.includes('--taps-control')) await import('./browser-taps.mjs')
if (args.some(a=>['--guide-control','--guide-labels','--guide-check'].includes(a))) await import('./browser-guide.mjs')
if (args.includes('--edges') || args.includes('--edges-control')) await import('./browser-edges.mjs')
if (args.includes('--scrub') || args.includes('--scrub-control')) await import('./browser-scrub.mjs')
if (args.includes('--cover') || args.includes('--cover-control')) await import('./browser-cover.mjs')
if (args.includes('--motion') || args.includes('--motion-control')) await import('./browser-motion.mjs')
if (args.includes('--loading')) await import('./browser-loading.mjs')
if (args.includes('--royale')) await import('./browser-royale.mjs')
if (args.includes('--round')) await import('./browser-round.mjs')
if (args.includes('--practice')) await import('./browser-practice.mjs')
if (args.includes('--panel')) await import('./browser-panel.mjs')
if (args.includes('--examples')) await import('./browser-examples.mjs')
if (args.some(a=>['--labels','--labels-control','--labels-final'].includes(a))) await import('./browser-labels.mjs')
if (args.includes('--layout')) await import('./browser-layout.mjs')
if (args.includes('--review')) await import('./browser-review.mjs')
if (args.includes('--lifetime')) await import('./browser-lifetime.mjs')
if (args.includes('--idle')) await import('./browser-idle.mjs')
if (args.includes('--rest') || args.includes('--rest-control')) await import('./browser-rest.mjs')
if (args.includes('--profile')) await import('./browser-profile.mjs')
if (args.includes('--battle')) await import('./browser-battle.mjs')
if (args.some(a=>['--online','--grace','--mixed','--modes','--choices','--choices-control'].includes(a))) await import('./browser-online.mjs')
if (args.includes('--smoke')) {
  await runBrowser(true, async ({ page }) => {
    const smoke = await page('/tests/smoke.html',1320,980)
    try {
      await smoke.wait("/全部通過|失敗　/.test(document.querySelector('pre').textContent)",'原版回歸',120000)
      const log = await smoke.evaluate("document.querySelector('pre').textContent")
      if (!log.includes('全部通過')) throw Error(log.slice(-650))
      console.log('2D',log.split('通過　').length-1,'項全部通過')
    } finally { await smoke.close() }
  })
}
if (args.includes('--screens')) {
  await runBrowser(false, async ({ page }) => {
    const p = await page('/',1440,900)
    await p.wait("document.querySelector('#arena.lit') || document.querySelector('#renderNote').textContent",'啟動 3D')
    console.log('畫面',await p.evaluate("[document.body.className,document.querySelector('#renderNote').textContent,document.getElementById('detail').value]"))
    for (const [w,h] of [[1440,900],[1280,720],[360,740],[800,360],[820,610]]) {
      await p.resize(w,h)
      await p.capture('ready-'+w)
      console.log(w,h,await p.evaluate("['deck','harbor','field','menu','go'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [id,r.x,r.y,r.width,r.height].map(v=>isNaN(v)?v:Math.round(v))})"))
    }
    for (const [w,h] of [[1280,720],[360,740],[800,360]]) {
      await p.resize(w,h)
      await p.frames()
      await p.choose('difficulty','still')
      await p.click('go')
      await p.capture('battle-'+w)
      await p.choose('gameType','royale')
      await p.choose('island','aurora-1')
      await p.choose('difficulty','still')
      await p.click('go')
      await p.capture('royale-'+w)
      await p.choose('gameType','duel')
      await p.choose('island','harbor-1')
    }
  })
}
