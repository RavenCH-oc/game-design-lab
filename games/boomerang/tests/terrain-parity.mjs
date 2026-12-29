// 僅本機。由固定 Git 版本讀回原始輸入、核心與 AI。不同模組網址使快取也分開。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { readFileSync } from 'node:fs'
import * as now from '../index.ts'
import { expand } from '../record.ts'

const base='1e49e8c9e37603da85935150dc071e20b8d5b559'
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
let ticks=0, events=0, fixed=0
for (const path of git('ls-tree','-r','--name-only','-z',base,'--','.').split('\0')) {
  if (!path.endsWith('.json')) continue
  const raw=JSON.parse(readFileSync(new URL(path,cwd),'utf8'))
  if (!Array.isArray(raw?.frames) && !Array.isArray(raw?.changes)) continue
  const original=JSON.parse(source(path)), a=expandOld(original), b=expand(raw)
  assert.deepEqual(b,a,path)
  const prior=old.replay(a), next=now.replay(b)
  assert.deepEqual(next,prior,path)
  assert.deepEqual(now.replayTimeline(b),old.replayTimeline(a),path)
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
console.log(JSON.stringify({base,versions,master,ticks,events,oldMaps:old.mapIds.length,fixed}))
