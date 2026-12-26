import { EqualStencilFunc, ReplaceStencilOp, type Material, type Mesh } from 'three'
import { cameraPosition, clamp, dot, floor, Fn, ivec2, Loop, max, min, step, vec2 } from 'three/tsl'
import { CRATER } from './collision.ts'
import { board } from './floorPages.ts'
import { FLOOR_INK } from './layers.ts'
import type { Shade } from './shade.ts'
import { FIELD } from './sunlight.ts'

// Whatever is drawn on the court lies on the stone a player sees. The paving
// marks its visible pixels, so a mark there needs no depth test that a tilted
// shard could win, and never spills onto a fighter or a wall.
export const onPaving = {
  depthTest: false,
  stencilWrite: true,
  stencilFunc: EqualStencilFunc,
  stencilRef: FLOOR_INK,
} as const

// The court goes after the other solid things and marks where it shows. The
// scenery and the sky follow, so nothing is drawn under it only to be covered.
// Scenery that stands in front of the court takes its marks away again.
export function layPaving(mesh: Mesh, material: Material, scenery = false) {
  mesh.renderOrder = scenery ? 2.55 : 2.5
  material.stencilZPass = ReplaceStencilOp
  mesh.onBeforeRender = () => {
    material.stencilWrite = true
    material.stencilRef = scenery ? 0 : FLOOR_INK
  }
  mesh.onAfterRender = () => {
    material.stencilWrite = false
  }
}

// Red holds how far each stone has sunk, green whether there is one. Both are
// kept for the closed floor.
export const FLOOR_CELLS = 25
const DEEP = -CRATER

// Sideways travel for each metre climbed, along the line of sight.
const sight = Fn(([seen]: [Shade]) => {
  const ray = seen.sub(cameraPosition).toVar()
  return ray.div(min(-0.05, ray.y))
}).setLayout({ name: 'sight', type: 'vec3', inputs: [{ name: 'seen', type: 'vec3' }] })

// Whether the line of sight stays further than this from a spot on the court,
// however deep the stone lies. Cheap enough to ask before looking for it.
export const misses = Fn(([seen, spot, far]: [Shade, Shade, Shade]) => {
  const ray = sight(seen).toVar()
  const from = seen.xz.sub(ray.xz.mul(seen.y)).sub(spot).toVar()
  const down = ray.xz.mul(DEEP).toVar()
  const near = from
    .add(
      down.mul(
        clamp(
          dot(from, down)
            .negate()
            .div(max(1e-6, dot(down, down))),
          0,
          1,
        ),
      ),
    )
    .toVar()
  return dot(near, near).greaterThan(far.mul(far))
}).setLayout({
  name: 'misses',
  type: 'bool',
  inputs: [
    { name: 'seen', type: 'vec3' },
    { name: 'spot', type: 'vec2' },
    { name: 'far', type: 'float' },
  ],
})

// What a mark needs to know of the stone under it.
export function floorOn(elevation: Shade) {
  const floorAt = Fn(([p]: [Shade]) =>
    elevation.sample(board(p).xy.div(FIELD).add(0.5)).level(0).r.mul(-CRATER),
  )
  // Follow the line of sight from a point near the stone to the stone itself. The
  // court is seen from well above, so each guess lands far closer than the last.
  const settle = Fn(([seen, lift]: [Shade, Shade]) => {
    const ray = sight(seen).toVar()
    const top = seen.add(ray.mul(lift.sub(seen.y))).toVar()
    const a = clamp(seen.y.sub(lift), DEEP, 0).toVar()
    const b = floorAt(top.add(ray.mul(a)).xz).toVar()
    const off = b.sub(a).toVar()
    Loop(2, () => {
      const next = floorAt(top.add(ray.mul(b)).xz)
        .sub(b)
        .toVar()
      const bend = off.sub(next).toVar()
      const c = b
        .add(
          b.sub(a).mul(
            bend
              .abs()
              .greaterThan(1e-4)
              .select(clamp(next.div(bend), -1.5, 1.5), 0),
          ),
        )
        .toVar()
      a.assign(b)
      off.assign(next)
      b.assign(clamp(c, DEEP, 0))
    })
    return top.add(ray.mul(b))
  })
  const stoneAt = (at: Shade): Shade => elevation.load(at.add((FLOOR_CELLS - 1) / 2)).g.greaterThan(0.5)
  // The curb straddles the rim, so a mark runs on over all of it.
  const paved = Fn(([p]: [Shade]) => {
    // Nothing lies on the air between two pages.
    const on = board(p).toVar()
    const q = on.xy.mul(0.5).add(0.5).toVar()
    const cell = ivec2(floor(q)).toVar()
    const f = q.sub(floor(q)).toVar()
    const near = ivec2(step(0.88, f).sub(step(f, vec2(0.12)))).toVar()
    const leaning = near.x.notEqual(0).or(near.y.notEqual(0))
    const beside = stoneAt(cell.add(ivec2(near.x, 0)))
      .or(stoneAt(cell.add(ivec2(0, near.y))))
      .or(stoneAt(cell.add(near)))
    return on.z.greaterThanEqual(0.5).and(stoneAt(cell).or(leaning.and(beside)))
  })
  return { floorAt, settle, paved }
}
