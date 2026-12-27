// 僅離線。載入工作樹同一份核心，在記憶體替換唯一的斬殺呼叫點。
// 不更動實體檔、格擋、輸入、出招或其他席位。關閉攔截的副本用於逐刻相等性驗證。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { createSeries, player, step, type DuelSeat, type Frame } from '../index.ts'

const url = new URL('../core/engine.ts', import.meta.url)
const source = stripTypeScriptTypes(readFileSync(url,'utf8'))
  .replace(/from '(\.\/\w+\.ts)'/g, (_,file:string) => "from '"+new URL(file,url).href+"'")
const site = "if (strikes(p, enemy, 'slash', mapId)) kill(enemy.id, 'slash')"
assert.equal(source.split(site).length,2)

async function load(seat?: DuelSeat): Promise<typeof step> {
  const code = seat ? source.replace(site,
    "if (strikes(p, enemy, 'slash', mapId) && p.id !== '"+seat+"') kill(enemy.id, 'slash')") : source
  return (await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).step
}
export const guard = { A:await load('A'), B:await load('B'), control:await load() }

// 同刀格擋與斬殺重疊的固定案例。抑制斬殺後繼續走完整姿態與冷卻。
export function verifyGuard() {
  for (const foe of ['A','B'] as const) {
    const seat=foe==='A'?'B':'A'
    const dir={x:seat==='A'?1:-1,y:0}, reverse={x:-dir.x,y:0}
    let s=createSeries(42,'block','aurora-1','S2')
    for (let t=1;t<=36;t++) {
      const frame:Partial<Frame>={}
      if (t===1) {
        frame[seat]={action:{kind:'throw',dir}}
        frame[foe]={action:{kind:'dash',dir:reverse}}
      }
      if (t===9 || t===36) frame[foe]={action:{kind:'slash',dir:reverse}}
      const n=guard[foe](s,frame)
      if (t<=10) assert.deepEqual(n,step(s,frame))
      if (t===11) {
        const original=step(s,frame)
        assert.equal(original.state.result?.reason,'slash')
        assert.deepEqual(guard[seat](s,frame),original)
        assert.ok(n.events.some(e=>e.type==='parry' && e.id===foe))
        assert.deepEqual(player(n.state,foe),player(original.state,foe))
      }
      s=n.state
      assert.equal(s.result,null)
      const p=player(s,foe)
      if (t>=9 && t<=35) assert.equal(p.recovery,36-t)
      if (t>=9 && t<15) assert.equal(p.stance?.left,15-t)
      if (t>=15 && t<=35) assert.equal(p.stance,null)
      if (t===36) assert.equal(p.stance?.kind,'slash')
    }
  }
}
