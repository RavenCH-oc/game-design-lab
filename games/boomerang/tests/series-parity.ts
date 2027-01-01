// 僅本機回歸使用。由指定的 Git 物件讀取前版核心，與現版使用同一組逐刻資料。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import * as current from '../core/engine.ts'
import { expand } from '../record.ts'
import type { Passage } from '../core/contact.ts'

const base='7d0a0be8752d9f4f1d99fbf565d869e797941e43'
const cwd=new URL('../',import.meta.url)
const git=(...args:string[])=>execFileSync('git',args,{cwd,encoding:'utf8'})
const cache=new Map<string,string>()
function source(name:string):string {
  assert.ok(['engine','actions','geometry','combat','contact','config','maps','recovery','royale'].includes(name))
  const found=cache.get(name)
  if (found) return found
  const old=git('show',base+':games/boomerang/core/'+name+'.ts')
  const js=stripTypeScriptTypes(old).replace(/from '\.\/(\w+)\.ts'/g,(_,dep:string)=>"from '"+source(dep)+"'")
  const url='data:text/javascript;base64,'+Buffer.from(js).toString('base64')
  cache.set(name,url)
  return url
}
const prior=await import(source('engine')) as typeof current
const versions:Record<string,number>={}
let ticks=0, events=0, direct=0
for(const path of git('ls-tree','-r','--name-only','-z',base,'--','.').split('\0')){
  if (!path.endsWith('.json')) continue
  const raw=JSON.parse(readFileSync(new URL(path,cwd),'utf8'))
  if(!Array.isArray(raw?.frames)&&!Array.isArray(raw?.changes)) continue
  const rec=expand(raw)
  const old=prior.replay(rec), now=current.replay(rec)
  assert.deepEqual(now,old,path)
  assert.deepEqual(current.replayTimeline(rec),prior.replayTimeline(rec),path)
  if(rec.result!==undefined) assert.deepEqual(now.state.result,rec.result)
  if(rec.ticks!==undefined) assert.equal(now.state.tick,rec.ticks)
  versions[rec.version]=(versions[rec.version]??0)+1
  ticks+=rec.frames.length
  events+=now.events.flat().length
}
for(const start of ['duel','block','throw','dash'] as const) for(const map of ['harbor-1','aurora-1','island-3'] as const){
  let before=prior.createTrial(42,start,'C150',map,{radius:0.58,tactics:'original'})
  let after=current.createSeries(42,start,map,'S0')
  assert.deepEqual(after,before)
  for(let i=0;i<125&&!before.result;i++){
    const input={
      A:{action:i%41===0?{kind:'throw',dir:{x:2,y:0.4}}:undefined,move:i>22?{x:0,y:0.2}:undefined},
      B:{action:i===0?{kind:'dash',dir:{x:-1,y:0}}:i%27===8?{kind:'slash',dir:{x:-1,y:0}}:undefined},
    }
    const a:Passage[]=[], b:Passage[]=[]
    const x=prior.step(before,input,[],a), y=current.step(after,input,[],b)
    assert.deepEqual(y,x)
    assert.deepEqual(b,a)
    before=x.state; after=y.state; direct++
  }
}
assert.equal(Object.values(versions).reduce((n,x)=>n+x,0),56)
console.log({base,versions,ticks,events,direct})
