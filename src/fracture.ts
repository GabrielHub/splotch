// Cuts a model into the pieces it will break into. Points are scattered through
// it, and everything nearest to one of them is one piece: its share of the
// skin, closed with a flat broken face wherever it was cut, and an ink line round
// each. Done once for each model, so nothing is cut in the middle of a fight.
import { Box3, BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js'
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

// How wide the ink line round a broken face is, and how light the face and the
// line are.
const LINE = 0.05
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

// A model is put together from simple solids, such as a post, a panel or a
// letter. Each is cut by itself, so that whatever is set back stays in sight.
type Solid = {
  // All of it lies behind these.
  sides: Side[]
  corners: Vector3[]
  box: Box3
  volume: number
  // Sides that were left out because nobody sees them on the whole model, such as
  // the foot.
  bare: Side[]
}
const NEAR = 1e-3
function solids(position: ArrayLike<number>, index: ArrayLike<number>): Solid[] {
  const places: Vector3[] = []
  const known = new Map<string, number>()
  const own = Array.from({ length: index.length }, (_, k) => {
    const at = [0, 1, 2].map((axis) => position[index[k] * 3 + axis])
    const key = at.map((v) => Math.round(v / NEAR)).join()
    let place = known.get(key)
    if (place === undefined) {
      known.set(key, (place = places.length))
      places.push(new Vector3().fromArray(at))
    }
    return place
  })
  // Everything that shares a corner belongs together.
  const up = places.map((_, i) => i)
  const top = (i: number): number => (up[i] === i ? i : (up[i] = top(up[i])))
  // An edge that only one face has is the rim of a hole.
  const rims = new Map<string, [number, number]>()
  for (let t = 0; t < own.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [own[t + k], own[t + ((k + 1) % 3)]]
      up[top(a)] = top(b)
      if (!rims.delete(b + ' ' + a)) rims.set(a + ' ' + b, [a, b])
    }
  const groups = new Map<number, { corners: number[]; rim: Set<number>; faces: number[] }>()
  places.forEach((_, i) => {
    const group = groups.get(top(i)) ?? { corners: [], rim: new Set(), faces: [] }
    group.corners.push(i)
    groups.set(top(i), group)
  })
  for (const edge of rims.values()) for (const i of edge) groups.get(top(i))!.rim.add(i)

  for (let t = 0; t < own.length; t += 3) groups.get(top(own[t]))!.faces.push(t)

  return [...groups.values()].flatMap(({ corners, rim, faces }) => {
    if (corners.length < 4) return []
    const points = corners.map((i) => places[i])
    const box = new Box3().setFromPoints(points)
    // Something flat has nothing inside to show.
    const thin = box.getSize(new Vector3())
    if (Math.min(thin.x, thin.y, thin.z) < NEAR) return []
    const sides: Side[] = []
    let volume = 0
    for (const { normal, constant, area, edge } of new ConvexHull().setFromPoints(points).faces) {
      volume += (area * (constant - normal.dot(points[0]))) / 3
      if (!edge || sides.some(({ n, at }) => n.dot(normal) > 0.9999 && Math.abs(at - constant) < NEAR))
        continue
      sides.push({ n: normal.clone(), at: constant })
    }
    if (volume < 1e-5) return []
    const lies = (i: number, { n, at }: Side) => Math.abs(n.dot(places[i]) - at) < 2 * NEAR
    // A hole on that side, and no skin there at all.
    const bare = sides.filter(
      (side) =>
        [...rim].filter((i) => lies(i, side)).length > 2 &&
        !faces.some((t) => [0, 1, 2].every((k) => lies(own[t + k], side))),
    )
    return { sides, corners: points, box, volume, bare }
  })
}

// Points spread evenly through the model, each as far from the rest as the best
// of a few tries.
function sites(parts: Solid[], count: number, seed: number) {
  const next = random(seed)
  const whole = parts.reduce((sum, { volume }) => sum + volume, 0)
  const size = new Vector3()
  // Somewhere inside one of the parts, and more often inside a big one.
  const within = () => {
    let left = next() * whole
    const { box, sides } = parts.find(({ volume }) => (left -= volume) <= 0) ?? parts[0]
    const p = new Vector3()
    for (let i = 0; i < 40; i++) {
      p.set(next(), next(), next()).multiply(box.getSize(size)).add(box.min)
      if (sides.every(({ n, at }) => n.dot(p) < at)) return p
    }
    return box.getCenter(p)
  }
  const found: Vector3[] = []
  while (found.length < count) {
    let best = within(),
      far = -1
    for (let i = 0; i < 24; i++) {
      const p = within()
      const room = found.reduce((least, q) => Math.min(least, q.distanceTo(p)), 9)
      if (room > far) [best, far] = [p, room]
    }
    found.push(best)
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
  const p = new Vector3()
  const parts = solids(position.array, index)
  const seeds = sites(parts, count, seed)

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
    // Close a part with a big sheet, trimmed by its own sides and the other cuts.
    const close = (side: Side, trims: Side[]) => {
      const { n, at } = side
      const u = new Vector3(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize()
      const v = new Vector3().crossVectors(n, u)
      let loop: Corner[] = [
        [-20, -20],
        [20, -20],
        [20, 20],
        [-20, 20],
      ].map(([a, b]) => p.copy(n).multiplyScalar(at).addScaledVector(u, a).addScaledVector(v, b).toArray())
      for (const other of trims) if (other !== side && loop.length) loop = clip(loop, other)
      if (loop.length < 3) return
      const middle = loop[0].map((_, k) => loop.reduce((sum, c) => sum + c[k], 0) / loop.length)
      // No edge to chip, and no snow or damp on what has only just come open.
      const shut = n.y < 0.6 ? SHUT : 1
      const dress = (c: Corner, shade: number) =>
        c.concat(n.x, n.y, n.z, shade, Face.stone, 0, shut, 0, 0, -SHUT, -SHUT, -SHUT, -SHUT)
      const face = loop.map((c) => {
        const far = Math.hypot(c[0] - middle[0], c[1] - middle[1], c[2] - middle[2])
        return c.map((v, k) => v + (middle[k] - v) * Math.min(0.5, LINE / Math.max(far, 1e-6)))
      })
      loop.forEach((c, k) => {
        const next = (k + 1) % loop.length
        lay([c, loop[next], face[next], face[k]].map((c) => dress(c, INK)))
      })
      const shade = BROKEN * (0.72 + 0.28 * Math.abs(n.y))
      lay(face.map((c) => dress(c, shade)))
    }
    parts.forEach(({ sides, corners, bare }, k) => {
      const reached = (side: Side) => corners.map((c) => beyond([c.x, c.y, c.z], side))
      const across: Side[] = []
      for (const cut of cuts) {
        const off = reached(cut)
        // None of this part is on this piece.
        if (off.every((d) => d >= 0)) return
        if (off.some((d) => d > 0)) across.push(cut)
      }
      // Parts run through each other. Two faces in one plane would flicker.
      const deep = (k % 7) * 0.002
      for (const cut of across)
        close({ n: cut.n, at: cut.at - deep }, [...sides, ...across.filter((c) => c !== cut)])
      for (const side of bare) close(side, [...sides, ...across])
    })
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
