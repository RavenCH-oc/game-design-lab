import assert from 'node:assert/strict'
import type { Seat } from '../core/types.ts'

// 用階乘進位逐次自剩餘席位挑選。第零組即 A、B、C、D。
export const permutations = Array.from({ length: 24 }, (_, k) => {
  const pool: Seat[] = ['A', 'B', 'C', 'D']
  return [4, 3, 2, 1].map(n => {
    const index = k % n
    k = Math.floor(k / n)
    return pool.splice(index, 1)[0]!
  })
})
assert.equal(new Set(permutations.map(v => v.join(''))).size, 24)
