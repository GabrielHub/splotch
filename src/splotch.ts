import * as T from 'three'
import {
  atan,
  cameraProjectionMatrix,
  Fn,
  length,
  max,
  mix,
  modelViewMatrix,
  normalize,
  positionGeometry,
  pow,
  sin,
  step,
  uniform,
  varying,
  vec3,
} from 'three/tsl'
import { tags } from './couch.ts'
import type { Actor, Game } from './model.ts'
import { ground } from './collision.ts'
import { Drawn, type Shade } from './shade.ts'
import { isDropping, isSplotch, REVIVE } from './systems/revive.ts'

// What is left of a fallen teammate: a puddle of ink with a rim in their own
// color and two eyes that look where it is going. It swells as it gathers.
// In Versus that is their team's color.
export const seatColor = (game: Pick<Game, 'actors'>, id: string) => {
  const team = game.actors.filter((a) => a.kind === 'player')
  const crew = team.find((a) => a.id === id)?.crew
  if (crew !== undefined) return tags[crew]
  return tags[
    Math.max(
      0,
      team.findIndex((a) => a.id === id),
    ) % tags.length
  ]
}
// How high above its landing a called fighter still is.
// They come down faster and faster.
export const altitude = (a: Actor) =>
  isDropping(a) ? 9.5 * (1 - (1 - Math.min(1, a.windup / REVIVE.drop)) ** 2) : 0
// The knocked-out body lies there this long before it melts, and is gone by `MELT.end`.
export const MELT = { start: 0.5, end: 0.95 }

const pool = new T.RingGeometry(0.001, 1, 60, 12).rotateX(-Math.PI / 2)
const ball = new T.SphereGeometry(1, 16, 12)
const white = new T.MeshBasicMaterial({ color: 0xfffdf0, transparent: true })
const black = new T.MeshBasicMaterial({ color: 0x120d18, transparent: true })

const OVER = 30
// The flat disc of a puddle, raised and stirred. `drift` is how it crawls.
export const slosh = Fn(([p, t, gather, drift]: [Shade, Shade, Shade, Shade]) => {
  const r = p.xz.length().toVar()
  const a: Shade = atan(p.z, p.x).toVar()
  const lobes = sin(a.mul(3).add(t.mul(1.9)))
    .mul(0.13)
    .add(sin(a.mul(5).sub(t.mul(2.7))).mul(0.09))
    .add(sin(a.mul(8).add(t.mul(3.4))).mul(0.05))
  const flat = p.xz.mul(lobes.mul(r).add(1)).toVar()
  // It leans into a crawl and leaves a tail behind.
  const back = max(0, flat.add(1e-4).normalize().dot(drift).negate()).toVar()
  flat.subAssign(drift.mul(back).mul(back).mul(r).mul(0.75))
  const dome: Shade = pow(max(0, r.mul(r).oneMinus()), 0.62)
  const breath = sin(t.mul(3.1))
    .mul(0.1)
    .add(gather.mul(sin(t.mul(9))).mul(0.16))
    .add(1)
  const high = dome.mul(gather.mul(0.3).add(0.24)).mul(breath).add(0.02)
  return vec3(flat.x, high, flat.y)
})
// Ink in flat steps of light, inside a rim that beats once it has gathered.
// `seen` is the point in front of the camera, `edge` how far out it lies.
export const puddleInk = Fn(([seen, edge, t, gather, color]: [Shade, Shade, Shade, Shade, Shade]) => {
  const n = seen.dFdx().cross(seen.dFdy()).normalize().toVar()
  const rim = color.sqrt().toVar()
  const facing = n.z.lessThan(0).select(n.negate(), n)
  const light = facing.dot(normalize(vec3(-0.45, 0.75, 0.5))).toVar()
  const c = light
    .step(0.62)
    .mix(vec3(0.07, 0.05, 0.1), vec3(0.17, 0.13, 0.24))
    .toVar()
  c.assign(mix(c, rim, step(0.9, light).mul(0.5)))
  c.assign(mix(c, vec3(1), step(0.972, light).mul(edge.lessThanEqual(0.8).select(1, 0))))
  const beat: Shade = gather.greaterThanEqual(1).select(sin(t.mul(9)).mul(0.5).add(0.5), 0)
  c.assign(mix(c, rim, edge.step(beat.mul(-0.1).add(0.84))))
  return edge.step(0.955).mix(c, vec3(0.05, 0.03, 0.08))
})
const ink = () => {
  const splotchTime = uniform(0)
  const splotchRim = uniform(new T.Color())
  const splotchGather = uniform(0)
  const splotchDrift = uniform(new T.Vector2())
  const at: Shade = slosh(positionGeometry, splotchTime, splotchGather, splotchDrift)
  const view = (modelViewMatrix.mul(at.toVec4(1)) as Shade).toVar()
  const seen: Shade = varying(view.xyz)
  const edge: Shade = varying(length(positionGeometry.xz))
  return new Drawn(
    { splotchTime, splotchRim, splotchGather, splotchDrift },
    {
      side: T.DoubleSide,
      // Drawn after flames and smoke, so they never hide a teammate.
      transparent: true,
      forceSinglePass: true,
      vertexNode: cameraProjectionMatrix.mul(view),
      fragmentNode: puddleInk(seen, edge, splotchTime, splotchGather, splotchRim).toVec4(1),
    },
  )
}

class Puddle {
  readonly root = new T.Group()
  readonly face = new T.Group()
  readonly material = ink()
  size = 0
  yaw = 0
  clock = Math.random() * 9
  constructor() {
    const body = new T.Mesh(pool, this.material)
    this.root.add(body, this.face)
    for (const side of [-1, 1]) {
      const eye = new T.Mesh(ball, white)
      eye.position.set(0.21 * side, 0, 0.14)
      eye.scale.set(0.15, 0.2, 0.1)
      const pupil = new T.Mesh(ball, black)
      pupil.position.set(0.21 * side, -0.01, 0.215)
      pupil.scale.set(0.068, 0.1, 0.05)
      this.face.add(eye, pupil)
    }
    this.root.traverse((part) => (part.renderOrder = OVER))
    this.root.visible = false
  }
}

export class Splotches {
  readonly root = new T.Group()
  private puddles = tags.map(() => new Puddle())
  constructor() {
    for (const p of this.puddles) this.root.add(p.root)
  }
  // Draw one during loading, so the first knockout compiles nothing.
  prepareRehearsal() {
    this.puddles[0].root.visible = true
  }
  reset() {
    for (const p of this.puddles) {
      p.size = 0
      p.root.visible = false
    }
  }
  // `lain` is how long each body has been down, by fighter.
  update(dt: number, game: Game, lain: (id: string) => number, drift: (id: string) => number, calm: boolean) {
    let seat = 0
    for (const a of game.actors) {
      if (a.kind !== 'player') continue
      const p = this.puddles[seat++]
      if (!p) return
      const out = isSplotch(game, a) && lain(a.id) > MELT.start && game.phase !== 'over'
      // It wells up from under the body and is gone in a blink when called.
      p.size += ((out ? 1 : 0) - p.size) * (1 - Math.exp(-dt * (out ? 7 : 26)))
      p.root.visible = p.size > 0.02
      if (!p.root.visible) continue
      p.clock += calm ? dt * 0.3 : dt
      const { uniforms } = p.material
      const speed = Math.hypot(a.vx, a.vz)
      uniforms.splotchTime.value = p.clock
      uniforms.splotchGather.value = a.charge
      uniforms.splotchRim.value.set(seatColor(game, a.id))
      uniforms.splotchDrift.value.set(a.vx, a.vz).multiplyScalar(0.3)
      if (out) {
        // Your own crawl is already predicted.
        const ahead = drift(a.id),
          x = a.x + a.vx * ahead,
          z = a.z + a.vz * ahead
        p.root.position.set(x, ground(game, { x, z }) + 0.03, z)
      }
      p.root.scale.setScalar(p.size * (0.86 + 0.16 * a.charge))
      // Its eyes face the camera and glance towards where it is headed.
      const to = speed > 0.3 ? Math.max(-1.1, Math.min(1.1, Math.atan2(a.vx, Math.max(0.2, a.vz)))) : 0
      p.yaw += (to - p.yaw) * (1 - Math.exp(-dt * 8))
      p.face.rotation.set(-0.62, p.yaw, 0)
      p.face.position.set(
        uniforms.splotchDrift.value.x * 0.22,
        0.33 + 0.24 * a.charge + 0.03 * Math.sin(p.clock * 3.1),
        0.1 + uniforms.splotchDrift.value.y * 0.22,
      )
      const blink = p.clock % 3.1 < 0.12 ? 0.12 : 1
      p.face.scale.set(1, blink, 1)
    }
    for (; seat < this.puddles.length; seat++) this.puddles[seat].root.visible = false
  }
}
