import type { Vec } from '../index.ts'
import type { Camera } from '../ui/projection.ts'

export declare function projected(axes: Camera, w: number, h: number): (p: Vec, lift?: number, height?: number) => Vec
export declare function projectionMatrix(): { maxCssError: number, maxInverse: number, samples: number, screens: number }
