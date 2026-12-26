// Cuts a model into the pieces it will break into. Points are scattered through
// it, and everything nearest to one of them is one piece: its share of the
// skin, wrapped round a core with flat broken faces and an ink line round each.
// Done once for each model, so nothing is cut in the middle of a fight.
import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import { SHUT } from './brinks.ts'
import { Face } from './stands.ts'

export type Piece = {
  // Left where it stood in the whole, so that its print doesn't jump.
  geometry: BufferGeometry
  // The middle of it, and how far it reaches each way.
  center: Vector3
  half: Vector3
}
// Everything on the near side of a plane: dot(n, p) <= at.
type Side = { n: Vector3; at: number }

// The ways a solid is measured to find out roughly how fat it is.
const ways: Vector3[] = []
for (let x = -1; x <= 1; x++)
  for (let y = -1; y <= 1; y++)
    for (let z = -1; z <= 1; z++) if (x || y || z) ways.push(new Vector3(x, y, z).normalize())
// How far the core lies under the skin, how wide its ink line is and how light
// a broken face and its line are.
const SKIN = 0.08,
  LINE = 0.05
const tone = (gray: number) => (gray / 255) ** 2.2
const BROKEN = tone(172),
  INK = tone(14)

// A corner is its place, then its normal, its finish, its uv and its brinks.
const WIDTH = 16
type Corner = number[]
const beyond = (v: Corner, { n, at }: Side) => v[0] * n.x + v[1] * n.y + v[2] * n.z - at
function clip(loop: Corner[], side: Side): Corner[] {
  const out: Corner[] = []
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i],
      b = loop[(i + 1) % loop.length]
    const da = beyond(a, side),
      db = beyond(b, side)
    if (da <= 0) out.push(a)
    if (da <= 0 !== db <= 0) {
      const t = da / (da - db)
      out.push(a.map((v, k) => v + (b[k] - v) * t))
    }
  }
  return out
}

const random = (seed: number) => {
  let s = seed
  return () => {
    s = (s * 16807 + 11) % 2147483647
    return s / 2147483647
  }
}

// Points spread evenly through the model, each as far from the rest as the best
// of a few tries.
function sites(inside: Side[], low: Vector3, size: Vector3, count: number, seed: number) {
  const next = random(seed)
  const found: Vector3[] = []
  while (found.length < count) {
    let best: Vector3 | undefined,
      far = -1
    for (let i = 0; i < 24; i++) {
      const p = new Vector3(next(), next(), next()).multiply(size).add(low)
      if (inside.some(({ n, at }) => n.dot(p) > at)) continue
      const room = found.reduce((least, q) => Math.min(least, q.distanceTo(p)), 9)
      if (room > far) [best, far] = [p, room]
    }
    found.push(best ?? low.clone().addScaledVector(size, 0.5))
  }
  return found
}

export function shatter(source: BufferGeometry, count: number, seed = 7): Piece[] {
  const { position, normal, finish, uv, brink } = source.attributes
  // Whatever was cut small for snow to lie on is still one face to break.
  const index: ArrayLike<number> = source.userData.lean ?? source.index!.array
  const corners: Corner[] = Array.from({ length: position.count }, (_, i) => [
    position.getX(i),
    position.getY(i),
    position.getZ(i),
    normal.getX(i),
    normal.getY(i),
    normal.getZ(i),
    finish.getX(i),
    finish.getY(i),
    finish.getZ(i),
    finish.getW(i),
    uv.getX(i),
    uv.getY(i),
    brink.getX(i),
    brink.getY(i),
    brink.getZ(i),
    brink.getW(i),
  ])
  source.computeBoundingBox()
  const { min, max } = source.boundingBox!
  const p = new Vector3()
  const inside = ways.map((n): Side => {
    let at = -Infinity
    for (const c of corners) at = Math.max(at, n.dot(p.fromArray(c)))
    return { n, at: at - SKIN }
  })
  const size = new Vector3().subVectors(max, min)
  const seeds = sites(inside, min, size, count, seed)

  return seeds.map((own, i) => {
    const cuts = seeds.flatMap((other, j): Side[] => {
      if (i === j) return []
      const n = new Vector3().subVectors(other, own).normalize()
      return [{ n, at: n.dot(p.addVectors(other, own).multiplyScalar(0.5)) }]
    })
    const made: number[] = [],
      winding: number[] = []
    const lay = (loop: Corner[]) => {
      if (loop.length < 3) return
      const base = made.length / WIDTH
      for (const c of loop) made.push(...c)
      for (let k = 2; k < loop.length; k++) winding.push(base, base + k - 1, base + k)
    }
    for (let t = 0; t < index.length; t += 3) {
      let loop = [0, 1, 2].map((k) => corners[index[t + k]])
      for (const cut of cuts) if (loop.length) loop = clip(loop, cut)
      lay(loop)
    }
    // Each side of the core is a big sheet trimmed by all the others.
    const sides = [...cuts, ...inside]
    for (const side of sides) {
      const { n, at } = side
      const u = new Vector3(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize()
      const v = new Vector3().crossVectors(n, u)
      let loop: Corner[] = [
        [-20, -20],
        [20, -20],
        [20, 20],
        [-20, 20],
      ].map(([a, b]) => {
        p.copy(n).multiplyScalar(at).addScaledVector(u, a).addScaledVector(v, b)
        // No edge to chip, and no snow or damp on what has only just come open.
        const shut = n.y < 0.6 ? SHUT : 1
        const bare = [-SHUT, -SHUT, -SHUT, -SHUT]
        return [p.x, p.y, p.z, n.x, n.y, n.z, INK, Face.stone, 0, shut, 0, 0, ...bare]
      })
      for (const other of sides) if (other !== side && loop.length) loop = clip(loop, other)
      if (loop.length < 3) continue
      const middle = loop[0].map((_, k) => loop.reduce((sum, c) => sum + c[k], 0) / loop.length)
      const face = loop.map((c) => {
        const far = Math.hypot(c[0] - middle[0], c[1] - middle[1], c[2] - middle[2])
        return c.map((v, k) => v + (middle[k] - v) * Math.min(0.5, LINE / Math.max(far, 1e-6)))
      })
      loop.forEach((c, k) => {
        const next = (k + 1) % loop.length
        lay([c, loop[next], face[next], face[k]])
      })
      const shade = BROKEN * (0.72 + 0.28 * Math.abs(n.y))
      lay(face.map((c) => c.with(6, shade)))
    }
    const geometry = new BufferGeometry()
    const take = (from: number, width: number) =>
      new Float32BufferAttribute(
        made.filter((_, k) => k % WIDTH >= from && k % WIDTH < from + width),
        width,
      )
    geometry.setAttribute('position', take(0, 3))
    geometry.setAttribute('normal', take(3, 3))
    geometry.setAttribute('finish', take(6, 4))
    geometry.setAttribute('uv', take(10, 2))
    geometry.setAttribute('brink', take(12, 4))
    geometry.setIndex(winding)
    geometry.computeBoundingBox()
    const box = geometry.boundingBox!
    return {
      geometry,
      center: box.getCenter(new Vector3()),
      half: box.getSize(new Vector3()).multiplyScalar(0.5),
    }
  })
}
