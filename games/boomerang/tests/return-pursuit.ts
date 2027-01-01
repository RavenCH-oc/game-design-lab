// 浮空島的補充尋路探索。每組六種子，策略跟人輪席，不使用配對試局的保留種子。
// 目標是找雙方還在不同陸塊、衝刺可用卻長期不接戰的反例。空窗不能直接視為 AI 卡死。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createTerrain, player, preview, step, type Event, type Frame, type Mode, type State } from '../index.ts'
import { skyRegion } from '../core/sky.ts'
import { mixed, roster, simulate } from './maps-roster.ts'
import { checkScene } from './return-replay.ts'

// 事後拆解同一場的兩次失足。固定其他人每刻輸入，只拿掉一席在第 96 刻的衝刺。
// 對照到第 107 刻為止，以免假設傷亡分歧後兩邊 AI 還會發出同樣的操作。
function collide(source:Frame[], omit?:'B'|'C') {
  const initial=()=>createTerrain(754100402,'sky-1',4)
  const input=structuredClone(omit ? source.slice(0,107) : source)
  if (omit) delete input[95]![omit]!.action
  let s=initial()
  const states=[s], history:Event[][]=[]
  for (const frame of input) {
    if (s.tick===95) for (const id of ['B','C'] as const) {
      const action=source[95]![id]!.action!
      assert.equal(action.kind,'dash')
      const end=preview(player(s,id).pos,action.dir,s.tick,'sky-1')
      assert.equal(end.how,'safe')
      assert.equal(skyRegion(end.pos),id==='B'?'left':'right')
    }
    const next=step(s,frame)
    s=next.state
    states.push(s)
    history.push(next.events)
    if (s.tick!==107) continue
    const landings=next.events.filter(e=>e.type==='land')
    if (omit) {
      const id=omit==='B'?'C':'B'
      assert.deepEqual(landings,[{type:'land',id,how:'safe'}])
      assert.equal(skyRegion(player(s,id).pos),id==='B'?'left':'right')
      assert.ok(s.players.every(p=>!p.dead))
    } else {
      assert.deepEqual(landings,[{type:'land',id:'B',how:'fall'},{type:'land',id:'C',how:'fall'}])
      for (const id of ['B','C'] as const) assert.equal(player(s,id).dead,'fall')
    }
  }
  checkScene('pursuit-'+(omit?'omit-'+omit:'collision'),initial,states,input,history)
}

const fields=['group','seed','rotation','profiles','strategies','ticks','winner','reason','firstAttack','longestGap','apartReady','walkFalls','dashFalls']
const rows=[fields.join(',')]
let longest=0, dry=0, apart=0, timeouts=0, falls=0
for (const [group,mode] of (['easy','normal','hard','master','normal','master','mixed'] as const).entries()) {
  const count=group<4?2:4
  for (let i=0;i<6;i++) for (let rotation=0;rotation<count;rotation++) {
    const series=100*group+i, seed=754100000+series
    const modes=mode==='mixed'?mixed(i):Array<Mode>(count).fill(mode)
    const lineup=roster(0x5bf7ce41,modes,series,rotation)
    let first=0, last=0, gap=0, separated=0, maxSeparated=0, walk=0, dash=0
    const initial=()=>createTerrain(seed,'sky-1',count)
    const states:State[]=[]
    const result=simulate(initial(),lineup,(s,events)=>{
      states.push(s)
      const attack=events.some(e=>e.type==='action' && (e.kind==='throw'||e.kind==='slash'||e.kind==='kick'))
      const alive=s.players.filter(p=>!p.dead)
      const regions=new Set(alive.map(p=>skyRegion(p.pos)))
      const ready=alive.every(p=>!p.dash && p.cooldown<=1 && !p.stance)
      // 僅餘兩席，雙方皆能立即衝刺且分處不同陸塊，當刻也沒有發動攻擊。
      separated=!attack && ready && alive.length===2 && regions.size===2 ? separated+1 : 0
      maxSeparated=Math.max(maxSeparated,separated)
      if (attack) {
        first ||= s.tick+1
        gap=Math.max(gap,s.tick-last)
        last=s.tick+1
      }
      for (const e of events) if (e.type==='death') {
        if (e.fallKind==='walk') walk++
        if (e.fallKind==='dash') dash++
      }
    })
    states.push(result.state)
    checkScene(undefined,initial,states,result.frames,result.history)
    if (seed===754100402 && rotation===2) {
      collide(result.frames)
      collide(result.frames,'B')
      collide(result.frames,'C')
    }
    const {state:{tick},result:{reason,winner}}=result
    gap=Math.max(gap,tick-last)
    longest=Math.max(longest,tick)
    dry=Math.max(dry,gap)
    apart=Math.max(apart,maxSeparated)
    timeouts+=Number(reason==='time')
    falls+=walk+dash
    rows.push([group,seed,rotation,lineup.map(p=>p.mode).join('|'),lineup.map(p=>p.strategy).join('|'),
      tick,winner??'',reason,first,gap,maxSeparated,walk,dash].join(','))
  }
}
const file=new URL('../trials/return/pursuit.csv',import.meta.url),csv=rows.join('\n')+'\n'
if (process.argv.includes('--write')) writeFileSync(file,csv)
if (process.argv.includes('--check')) assert.equal(readFileSync(file,'utf8').replaceAll('\r',''),csv)
console.log({matches:rows.length-1,longest,dry,apart,timeouts,falls})
