// 僅本機。由固定 Git 版本讀回原始輸入、核心與 AI。不同模組網址使快取也分開。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { readFileSync } from 'node:fs'
import * as now from '../index.ts'
import { expand } from '../record.ts'

// 保留原五圖基準，另以第一版戰術地形的固定提交驗證全部歷史檔及四圖七種組合。
const terrain=process.argv.includes('--include-terrain')
const base=terrain?'637f6253ca4f2aac214460979d9c5aa660478b9c':'1e49e8c9e37603da85935150dc071e20b8d5b559'
const cwd=new URL('../',import.meta.url)
const git=(...args)=>execFileSync('git',['--no-lazy-fetch','--no-replace-objects',...args],{cwd,encoding:'utf8',maxBuffer:16e6})
const source=path=>git('show',base+':games/boomerang/'+path)
const hook=registerHooks({
  resolve(name,context,next) {
    if (name.startsWith('control:/') || context.parentURL?.startsWith('control:/')) {
      return {url:new URL(name,context.parentURL).href,shortCircuit:true}
    }
    return next(name,context)
  },
  load(url,context,next) {
    if (!url.startsWith('control:/')) return next(url,context)
    const file=url.slice('control:/'.length)
    assert.match(file,/^(?:(?:core|ai)\/)?[\w-]+\.ts$/)
    return {format:'module',source:stripTypeScriptTypes(source(file)),shortCircuit:true}
  }
})
const old=await import('control:/index.ts')
const {expand:expandOld}=await import('control:/record.ts')
hook.deregister()

const versions={}, master={}
let ticks=0, events=0, fixed=0, tactical=0
for (const path of git('ls-tree','-r','--name-only','-z',base,'--','.').split('\0')) {
  if (!path.endsWith('.json')) continue
  const raw=JSON.parse(readFileSync(new URL(path,cwd),'utf8'))
  if (!Array.isArray(raw?.frames) && !Array.isArray(raw?.changes)) continue
  const original=JSON.parse(source(path)), a=expandOld(original), b=expand(raw)
  assert.deepEqual(b,a,path)
  const prior=old.replay(a), next=now.replay(b)
  assert.deepEqual(next,prior,path)
  const timeline=old.replayTimeline(a)
  assert.deepEqual(now.replayTimeline(b),timeline,path)
  if (terrain) {
    // 逐版由各自的讀取器建立第零刻。連同公開視野未包含的 pending 與 paths 一起比對。
    assert.deepEqual(raw,original,path)
    const {frames,changes,ticks,result,...header}=a
    let control=old.replay({...header,frames:[]}).state
    let current=now.replay({...header,frames:[]}).state
    assert.deepEqual(current,control)
    const packed=[]
    for (const [i,frame] of frames.entries()) {
      const leaving=a.version===old.arenaVersion?frame.leaving:undefined
      const x=old.step(control,frame,leaving), y=now.step(current,frame,leaving)
      assert.deepEqual(y,x,path)
      control=x.state
      current=y.state
      if (!i || JSON.stringify(frame)!==JSON.stringify(frames[i-1])) packed.push([i,frame])
    }
    assert.deepEqual(current,prior.state,path)
    const full=now.recordReplay(current,b.frames)
    assert.deepEqual(full,old.recordReplay(control,a.frames))
    const compact={...header,ticks:current.tick,changes:packed,result:current.result}
    for (const form of [full,compact]) {
      const record=expand(JSON.parse(JSON.stringify(form)))
      assert.deepEqual(record.frames,frames,path)
      assert.deepEqual(now.replay(record),prior,path)
      assert.deepEqual(now.replayTimeline(record),timeline,path)
    }
  }
  if (b.result!==undefined) assert.deepEqual(next.state.result,b.result)
  if (b.ticks!==undefined) assert.equal(next.state.tick,b.ticks)
  versions[b.version]=(versions[b.version]??0)+1
  ticks+=b.frames.length
  events+=next.events.flat().length
  if (path.startsWith('trials/master/') && b.seed===4001) master[path.split('/').at(-1)]=[next.state.tick,next.state.result.reason]
}
assert.deepEqual(master,{'combo.json':[117,'back'],'noKick.json':[171,'slash']})
assert.deepEqual(now.mapIds,old.mapIds)
for (const id of old.mapIds) {
  assert.deepEqual(now.getMap(id),old.getMap(id))
  for (const mode of [...old.seriesIds,'royale']) {
    const begin=api=>mode==='royale'?api.createState(4001,'duel','C150',id,4):api.createSeries(4001,'duel',id,mode)
    let before=begin(old), after=begin(now)
    assert.deepEqual(after,before)
    const bots=api=>before.players.map((_,i)=>api.createBot(8102+i,['master','hard','normal','easy'][i]))
    const left=bots(old), right=bots(now)
    while (!before.result) {
      const input={}
      for (const [i,p] of before.players.entries()) if (!p.dead) {
        input[p.id]=left[i](old.view(before,p.id))
        assert.deepEqual(right[i](now.view(after,p.id)),input[p.id])
      }
      const x=[],y=[]
      const a=old.step(before,input,[],x),b=now.step(after,input,[],y)
      assert.deepEqual(b,a)
      assert.deepEqual(y,x)
      before=a.state
      after=b.state
      fixed++
    }
  }
}
if (terrain) {
  assert.equal(Object.values(versions).reduce((sum,n)=>sum+n,0),114)
  assert.deepEqual([ticks,events],[38152,1486])
  assert.deepEqual(now.terrainIds,old.terrainIds)
  assert.equal(versions[old.terrainVersion],42)
  for (const id of old.terrainIds) {
    assert.deepEqual(now.getTerrain(id),old.getTerrain(id))
    for (const count of old.getTerrain(id).seats) {
      const begin=api=>api.createTerrain(4001,id,count)
      let a=begin(old),b=begin(now)
      const bots=api=>a.players.map((_,i)=>api.createBot(8102+i,['master','hard','normal','easy'][i]))
      const left=bots(old),right=bots(now)
      while (!a.result) {
        const frame={}
        for (const [i,p] of a.players.entries()) if (!p.dead) {
          frame[p.id]=left[i](old.view(a,p.id))
          assert.deepEqual(right[i](now.view(b,p.id)),frame[p.id])
        }
        const x=old.step(a,frame), y=now.step(b,frame)
        assert.deepEqual(y,x)
        a=x.state
        b=y.state
        tactical++
      }
    }
  }
}
console.log(JSON.stringify({base,versions,master,ticks,events,oldMaps:old.mapIds.length,fixed,...(terrain?{tactical}:{})}))
