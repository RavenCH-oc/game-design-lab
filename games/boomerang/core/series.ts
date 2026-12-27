import { settings } from './config.ts'
import type { Blade, Fighter } from './types.ts'

export const seriesVersion = 'series-1'
export const seriesIds = Object.freeze(['S0','S1','S2','S3','S4'] as const)
export type Series = typeof seriesIds[number]
export type Variant = Exclude<Series,'S0'>
export const turnAfter = 12
export const turnPause = 3

// 舊格式容許部分未正規化的操作，只額外排除新試驗專用欄位。
export function hasSeriesFields(value:unknown, allowId=false) {
  if (!value || typeof value!=='object') return false
  return (!allowId && Object.hasOwn(value,'series')) || Object.hasOwn(value,'turn') ||
    Object.hasOwn(value,'turnAt') || Object.hasOwn(value,'spent')
}

export function isVariant(v:unknown): v is Variant {
  return v==='S1' || v==='S2' || v==='S3' || v==='S4'
}

// 版本鎖定這三個獨立條件。S0 沿用原本的 flight-1，不在舊快照注入欄位。
const original=Object.freeze({outgoing:settings.outgoing, launch:settings.launch, manual:false, spend:false})
const faster=Object.freeze({...original, outgoing:40, launch:16.2})
const profiles=Object.freeze({
  S0:original,
  S1:faster,
  S2:Object.freeze({...original, manual:true}),
  S3:Object.freeze({...original, spend:true}),
  S4:Object.freeze({...faster, manual:true, spend:true}),
})

export function rules(series:Series='S0') {
  return profiles[series]
}

export function canTurn(p:Fighter,series?:Series) {
  const {manual,outgoing}=rules(series)
  return manual && !p.dead && !p.stance && !p.dash &&
    p.blade.phase==='out' && p.blade.age>=turnAfter && p.blade.age<outgoing
}

export function hoverTicks(b:Blade) {
  return b.turnAt===undefined ? settings.hover : turnPause
}

export function spin(b:Blade,series?:Series) {
  const out=b.turnAt ?? rules(series).outgoing
  return b.phase==='back' ? out+hoverTicks(b)-b.age : b.phase==='hover' ? out+b.age : b.age
}
