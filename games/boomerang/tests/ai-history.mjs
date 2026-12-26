// 只重現本研究早期已凍結的組別。原始檔由本機 Git 唯讀載入記憶體，不更動分支。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { gunzipSync } from 'node:zlib'

const base = '7d385d2216d4f9069f7fadf8c584d6346847a24e'
const end = '0c7c304fbbed04ea1d53fbf2c685f49f41f42cc5'
const revisions = {
  initial: 'bd65953e2a0e17baa33ca14284e1998fa0a307f2',
  route: '253a64c3695c803243ca11da3448ec431a647962',
  recover: '4edda28eccdb38df4568ce621fc9f18603e96827',
  opening: '371db2a2d3fe8ddeefe112f21d405ab24c8372f1',
  engage: 'e32801415b474bd546be4237367416734705b09f',
  channel: '06f3671094824cce551855d4cbecaa2956549041',
  integrated: '8d01fd34151abfa82c19804417502ba529c9f326',
}
const groups = {
  initial: 'route', route: 'route', mix: 'recover', gate: 'recover', recover: 'recover',
  'pressure-control': 'opening', 'pressure-pace': 'opening', 'pressure-scout': 'opening',
  'pressure-both': 'opening', opening: 'opening', 'pressure-engage': 'engage', engage: 'engage',
  tangent: 'channel', channel: 'channel', refine: 'integrated', validate: 'integrated',
  'pressure-validate': 'integrated',
}
const name = process.argv[2]
assert.ok(Object.hasOwn(groups, name), '組別限 ' + Object.keys(groups).join(' / '))
const pressure = name.startsWith('pressure-')
const runner = pressure ? 'tests/ai-pressure.ts' : 'tests/ai-study.ts'
const modules = new Set([runner, 'index.ts', 'bot.ts',
  'ai/forecast.ts', 'ai/motion.ts', 'ai/profiles.ts', 'ai/routes.ts', 'ai/tactics.ts',
  'core/actions.ts', 'core/combat.ts', 'core/config.ts', 'core/engine.ts', 'core/geometry.ts',
  'core/maps.ts', 'core/recovery.ts', 'core/royale.ts', 'core/types.ts'])
const git = (...args) => execFileSync('git', ['--no-lazy-fetch', '--no-replace-objects', ...args],
  { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' })
const ancestor = (a, b) => git('merge-base', '--is-ancestor', a, b)
ancestor(end, 'HEAD')
const checked = new Set()
function source(rev, file) {
  assert.ok(Object.hasOwn(revisions, rev) && modules.has(file))
  const sha = revisions[rev]
  if (!checked.has(sha)) {
    ancestor(base, sha)
    ancestor(sha, end)
    checked.add(sha)
  }
  return git('cat-file', 'blob', sha + ':games/boomerang/' + file)
}

function variant(file) {
  if (name === 'initial' && file === 'ai/routes.ts') return source('initial', file)
  if (name === 'mix' && file === 'bot.ts') return source('route', file)
  if (name === 'tangent' && file === 'ai/tactics.ts') return source('engage', file)
  // 同一次提交含種子混合與取鏢修正。前兩組先保留原取鏢函式。
  if ((name === 'mix' || name === 'gate') && file === 'ai/tactics.ts') {
    const prior = source('route', file), next = source('recover', file)
    const start = 'function objective(', stop = 'function melee('
    const i = prior.indexOf(start), j = prior.indexOf(stop)
    assert.ok(i > 0 && j > i && next.includes(start) && next.includes(stop))
    return (next.slice(0, next.indexOf(start)) + prior.slice(i, j) + next.slice(next.indexOf(stop)))
      .replace('add, bounds, dist, dot, launchPreview', 'add, bounds, crossesVoid, dist, dot, ground, launchPreview')
  }
  return source(groups[name], file)
}

const root = new URL('../trials/ai/', import.meta.url)
const local = new URL('dist/history/' + name + '/', root)
const entry = new URL(runner, local).href
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === entry) return { shortCircuit: true, url: entry }
    if (!context.parentURL?.startsWith(local.href)) return next(specifier, context)
    if (['node:crypto', 'node:fs', 'node:util'].includes(specifier)) return next(specifier, context)
    const url = new URL(specifier, context.parentURL).href
    assert.ok(url.startsWith(local.href) && modules.has(url.slice(local.href.length)))
    return { shortCircuit: true, url }
  },
  load(url, context, next) {
    if (!url.startsWith(local.href)) return next(url, context)
    const file = url.slice(local.href.length)
    return { shortCircuit: true, format: 'module', source: stripTypeScriptTypes(variant(file)) }
  },
})
process.argv[2] = name.replace(/^pressure-/, '')
try {
  await import(entry)
} finally {
  hooks.deregister()
}
const csv = readFileSync(new URL('trials/ai/dist/' + name + '/matches.csv', local))
const expected = gunzipSync(readFileSync(new URL('data/' + name + '.csv.gz', root)))
assert.ok(csv.equals(expected), name + ' 逐列記錄有差異')
// 原 mix 刻意保留已知舊陪練違規，該輪檢查器會報錯。須先完全重現原始列才承認這項負例。
assert.equal(process.exitCode ?? 0, name === 'mix' ? 1 : 0)
process.exitCode = 0
console.log(name, '舊版原始資料一致')
