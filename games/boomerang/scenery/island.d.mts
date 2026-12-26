import type { ArenaMap } from '../core/maps.ts'
import type { Vec } from '../core/types.ts'
import type { Camera } from '../ui/projection.ts'

// 只描述本場景需要觀察的節點和生命週期，不用繪圖套件的型別污染遊戲核心。
type Part = { addEventListener(event: 'dispose', callback: () => void): void }
type Node = {
  name: string
  children: Node[]
  position: { x: number, y: number, z: number }
  rotation: { x: number, y: number, z: number }
  visible: boolean
  getObjectByName(name: string): Node | undefined
  traverse(visit: (node: Node) => void): void
} & Part & ({ isMesh?: false } | {
  isMesh: true
  isInstancedMesh?: boolean
  count?: number
  instanceMatrix?: { array: Float32Array }
  material: Part & { opacity: number }
  geometry: Part & {
    getAttribute(name: 'position' | 'uv'): { array: Float32Array }
    getAttribute(name: 'color'): { array: Uint16Array, normalized: boolean }
    getAttribute(name: 'normal'): { array: Int16Array, normalized: boolean }
  }
})
type Bounds = Readonly<Vec & { tick: number }>
export declare function createIsland(map: ArenaMap, quality?: 'high' | 'low'): {
  root: Node
  update(size: Bounds, warning: Bounds | undefined, targets: readonly Vec[], seconds: number,
    portrait: boolean, tilt?: number, motion?: boolean, axes?: Camera,
    transition?: { previous: Bounds, seconds: number }): void
  dispose(): void
}
