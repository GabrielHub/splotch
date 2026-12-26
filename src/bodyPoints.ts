import { Vector3 } from 'three'

// Seconds in one step of the solver.
export const STEP = 1 / 90
const gap = new Vector3()

// A body as points tied together by distance. A knockout lets it fall and a
// blow pushes it out of its pose, both through the same few lines.
export class BodyPoints {
  readonly at: Vector3[] = []
  // Where each one was a step ago, which is how fast it is going.
  readonly was: Vector3[] = []
  readonly ties: [a: number, b: number, least: number, most: number][] = []

  add(p: Vector3, was = p.clone()) {
    this.at.push(p)
    this.was.push(was)
    return this.at.length - 1
  }
  // Keep two of them about as far apart as they are now.
  tie(a: number, b: number, least = 1, most = 1) {
    const far = this.at[a].distanceTo(this.at[b])
    this.ties.push([a, b, far * least, far * most])
  }
  // Carry one on the way it was going.
  coast(i: number, keep: number) {
    const p = this.at[i],
      was = this.was[i]
    gap.subVectors(p, was).multiplyScalar(keep)
    was.copy(p)
    p.add(gap)
  }
  // Pull every pair back to its distance, once round.
  relax() {
    for (const [a, b, least, most] of this.ties) {
      gap.subVectors(this.at[b], this.at[a])
      const l = gap.length()
      if ((l >= least && l <= most) || l < 1e-6) continue
      gap.multiplyScalar(0.5 * (1 - (l < least ? least : most) / l))
      this.at[a].add(gap)
      this.at[b].sub(gap)
    }
  }
}
