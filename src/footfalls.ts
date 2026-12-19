import type { Surface } from './groundFields.ts'
import type { Actor, Point } from './model.ts'

export type Footfall = Point & {
  id: string
  kind: 'step' | 'land' | 'dash'
  weight: number
  surface: Surface
}

// The lifted foot changes when cos(stride) crosses zero. Use the crossing
// rather than a timer so strafing and walking through a slow field stay in sync.
export function plantedSide(before: number, after: number) {
  const beat = Math.floor(after / Math.PI + 0.5)
  if (beat === Math.floor(before / Math.PI + 0.5)) return 0
  return beat % 2 ? -1 : 1
}

// One per puppet. Only a real descent can start a landing, and the same
// snapshot can be drawn many times without repeating a dash or a landing.
export class Footwork {
  private lastX?: number
  private lastZ = 0
  private falling = 0
  private dashX = Infinity
  private dashZ = Infinity
  private weight = 0
  private age = 1

  compression(dt: number) {
    this.age += dt
    if (this.age >= 0.3) return 0
    const t = this.age / 0.3
    return this.weight * Math.sin(Math.PI * Math.sqrt(t)) * (1 - t)
  }

  contact(a: Actor, sole?: Point): Footfall | undefined {
    if (a.prop || a.kind === 'arcwing' || a.hp <= 0) return
    const { id, x, z, vy } = a
    // A room update and a planted boot can arrive on different frames.
    // Compare positions between contacts so a repeated snapshot can still
    // finish a stride, but cannot play it twice.
    const travel = this.lastX === undefined ? 1 : (x - this.lastX) ** 2 + (z - this.lastZ) ** 2
    if (sole || a.dash || vy || this.lastX === undefined) {
      this.lastX = x
      this.lastZ = z
    }
    if (!a.dash) this.dashX = Infinity
    const drop = this.falling
    this.falling = Math.max(0, -vy)
    if (vy !== 0) return
    if (drop > 2.6) {
      this.weight = Math.min(1, drop / 8)
      this.age = 0
      return { id, x, z, kind: 'land', weight: this.weight, surface: 'stone' }
    }
    if (a.kind !== 'player') return
    if (a.dash > 0) {
      if ((x - this.dashX) ** 2 + (z - this.dashZ) ** 2 < 0.72 ** 2) return
      this.dashX = x
      this.dashZ = z
      return { id, x, z, kind: 'dash', weight: 0.82, surface: 'stone' }
    }
    if (sole && travel > 0 && travel <= 4 && this.age > 0.12 && !a.stun && !a.root && !a.launch) {
      const weight = Math.min(1, Math.hypot(a.vx, a.vz) / 7)
      return { id, x: sole.x, z: sole.z, kind: 'step', weight, surface: 'stone' }
    }
  }
}
