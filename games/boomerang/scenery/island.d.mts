import type { ArenaMap } from '../core/maps.ts'
import type { Vec } from '../core/types.ts'

// 只描述本場景需要觀察的節點和生命週期，不用繪圖套件的型別污染遊戲核心。
type Part = { addEventListener(event: 'dispose', callback: () => void): void }
type Node = {
  name: string
  children: Node[]
  position: { x: number, y: number, z: number }
  getObjectByName(name: string): Node | undefined
  traverse(visit: (node: Node) => void): void
} & ({ isMesh?: false } | {
  isMesh: true
  material: Part & { opacity: number }
  geometry: Part & { getAttribute(name: 'position' | 'uv'): { array: Float32Array } }
})
type Bounds = Readonly<Vec & { tick: number }>
export declare function createIsland(map: ArenaMap, quality?: 'high' | 'low'): {
  root: Node
  update(size: Bounds, warning: Bounds | undefined, players: readonly Vec[], seconds: number,
    portrait: boolean, tilt?: number, motion?: boolean): void
  dispose(): void
}
