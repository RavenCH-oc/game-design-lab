import type { ActorId } from '../roster.ts'

export function auditActor(id: ActorId): Promise<{ meshes:number, triangles:number, height:number, frames:number }>
export function auditBlade(): Promise<[number,number,number]>
