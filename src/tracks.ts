import {
  CustomBlending,
  DstColorFactor,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
  ZeroFactor,
} from 'three'
import {
  attribute,
  cameraProjectionMatrix,
  cameraViewMatrix,
  Discard,
  Fn,
  fract,
  fwidth,
  int,
  length,
  max,
  min,
  mix,
  positionGeometry,
  sin,
  smoothstep,
  step,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { onPaving } from './floorCast.ts'
import { flat, Stamped, standing } from './floorMarks.ts'
import type { Footfall } from './footfalls.ts'
import type { Actor } from './model.ts'
import { floorPages } from './floorPages.ts'
import { closed, type Pages } from './pages.ts'
import type { Shade } from './shade.ts'
import { FORECAST, weather } from './weather.ts'

// What a boot leaves on the stone. Wet and sooty prints are carried out of a
// pool or a fire. The others are pressed into what the stage lays on its paving.
export const TRACKS = ['wet', 'soot', 'rime', 'moss', 'dust'] as const
export type Track = (typeof TRACKS)[number]
const LASTS: Record<Track, number> = { wet: 5, soot: 6, rime: 8, moss: 5, dust: 8 }
// Steps before a sole is clean again.
const CARRIED = 8
const COUNT = 128

export type Underfoot = Footfall['surface'] | 'fire'

// Which print each fighter leaves next, and how strong it is.
export class Soles {
  private carried = new Map<string, { track: Track; left: number }>()

  clear() {
    this.carried.clear()
  }

  // Ask on every frame. A runner can cross a small pool between two steps.
  wade(id: string, on: Underfoot) {
    if (on === 'water' || on === 'fire')
      this.carried.set(id, { track: on === 'water' ? 'wet' : 'soot', left: CARRIED })
    // Leaves wipe a boot.
    else if (on === 'growth') this.carried.delete(id)
  }

  step(id: string): { track: Track; strength: number } | undefined {
    const sole = this.carried.get(id)
    if (sole) {
      const strength = sole.left / CARRIED
      if (--sole.left <= 0) this.carried.delete(id)
      return { track: sole.track, strength }
    }
    const climate = FORECAST[weather.value - 1]
    if (climate === 'freeze') return { track: 'rime', strength: 1 }
    if (climate === 'overgrowth') return { track: 'moss', strength: 1 }
    if (climate === 'echo') return { track: 'dust', strength: 1 }
  }
}

const up = new Vector3(0, 1, 0)
const at = new Vector3(),
  size = new Vector3(),
  turn = new Quaternion(),
  matrix = new Matrix4()

const pages = uniformArray(floorPages.pages.value, 'vec2') as Shade
const { seam } = floorPages
// A print stays on the page it was left on.
const kept = (p: Shade, home: Shade) => {
  const side = step(seam.xy, home)
  const shift = pages.element(int(side.x.add(side.y.mul(2)).add(0.5)))
  return p.add(seam.z.greaterThan(0.5).select(vec4(shift.x, 0, shift.y, 0), vec4(0)))
}

const oval = (p: Shade, r: Shade) => length(p.div(r)).sub(1).mul(min(r.x, r.y))
// The mark of one sole. `look` holds which track it is, its age, how strong it
// is and a number of its own.
const sole = Fn(([at, look]: [Shade, Shade]) => {
  const age = look.y
  // Ball and heel, with the arch left bare.
  const ball = at.sub(vec2(0, 0.3)).toVar()
  const d = min(
    oval(ball, vec2(ball.y.mul(-0.1).add(0.52), 0.58)),
    oval(at.add(vec2(0, 0.68)), vec2(0.4, 0.27)),
  ).toVar()
  // Uneven at the rim, and drying inward from it.
  d.addAssign(
    sin(at.x.mul(11).add(look.w.mul(40)))
      .mul(sin(at.y.mul(9).add(look.w.mul(17))))
      .mul(0.05),
  )
  const wet = look.x.lessThan(0.5)
  const soot = look.x.greaterThan(0.5).and(look.x.lessThan(1.5))
  d.addAssign(wet.select(0.34, 0.08).mul(age).mul(age))
  const px = max(0.02, fwidth(d)).toVar()
  const body = smoothstep(px.negate(), px, d).oneMinus().toVar()
  const lip = smoothstep(px, px.mul(1.6).add(0.05), d.add(0.03).abs()).oneMinus().toVar()
  const lines = smoothstep(0.1, 0.3, fract(at.y.mul(3.4)).sub(0.5).abs())
  const tread = mix(lines, 0.8, smoothstep(0.15, 0.5, fwidth(at.y).mul(3.4))).toVar()
  const pressed = look.x
    .lessThan(2.5)
    .select(
      vec3(0.52, 0.6, 0.76),
      look.x.lessThan(3.5).select(vec3(0.33, 0.36, 0.27), vec3(0.58, 0.57, 0.64)),
    )
  const ink = wet.select(vec3(0.45, 0.52, 0.64), soot.select(vec3(0.2, 0.17, 0.2), pressed))
  const amount = wet
    .select(
      body.mul(0.75).add(lip.mul(0.3)),
      soot.select(body.mul(tread.mul(0.5).add(0.35)), body.mul(0.32).mul(tread).add(lip.mul(0.62))),
    )
    .mul(look.z)
    .mul(smoothstep(0.55, 1, age).oneMinus())
    .toVar()
  Discard(amount.lessThan(0.01))
  return vec4(mix(vec3(1), ink, min(1, amount)), 1)
})

// Each print is written once and then ages on the graphics card. It only ever
// darkens the stone, so it takes the light and the color that are already there.
export class Tracks {
  private clock = uniform(0)
  private next = 0
  private marks = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)
  readonly mesh: InstancedMesh

  constructor() {
    const plane = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    plane.setAttribute('mark', this.marks)
    // Which track, when, how long it lasts and how strong it is.
    const mark: Shade = attribute('mark', 'vec4')
    const age = this.clock.sub(mark.y).div(max(mark.z, 0.01))
    const at = varying(vec2(positionGeometry.x, positionGeometry.z.negate()))
    const look = flat(vec4(mark.x, age, mark.w, fract(mark.y.mul(7.31))))
    const p = kept(standing.mul(vec4(positionGeometry, 1)), standing.element(3).xz)
    this.mesh = new InstancedMesh(
      plane,
      new Stamped(
        { clock: this.clock, ...floorPages },
        {
          transparent: true,
          depthWrite: false,
          ...onPaving,
          blending: CustomBlending,
          blendSrc: DstColorFactor,
          blendDst: ZeroFactor,
          vertexNode: age
            .lessThan(1)
            .select(cameraProjectionMatrix.mul(cameraViewMatrix).mul(p), vec4(2, 2, 2, 1)),
          fragmentNode: sole(at, look),
        },
      ),
      COUNT,
    )
    this.mesh.frustumCulled = false
    // On the stone, under every spell and warning.
    this.mesh.renderOrder = 0.5
    this.mesh.count = 0
    this.mesh.visible = false
  }

  reset() {
    this.next = this.mesh.count = this.clock.value = 0
    this.mesh.visible = false
  }

  update(dt: number) {
    this.clock.value += dt
  }

  put(
    step: Footfall,
    { vx, vz, scale }: Pick<Actor, 'vx' | 'vz' | 'scale'>,
    floor: number,
    track: Track,
    strength: number,
    pages?: Pages,
  ) {
    const home = pages ? closed(pages, step) : step
    const i = this.next
    this.next = (i + 1) % COUNT
    // A dash drags the print out behind it.
    const skid = step.kind === 'dash' ? 2.3 : 1
    turn.setFromAxisAngle(up, Math.atan2(-vx, -vz))
    matrix.compose(
      at.set(home.x, floor + 0.025, home.z),
      turn,
      size.set(0.24 * scale, 1, 0.35 * scale * skid),
    )
    this.mesh.setMatrixAt(i, matrix)
    this.marks.setXYZW(i, TRACKS.indexOf(track), this.clock.value, LASTS[track], strength)
    // Several boots can land between two frames.
    this.mesh.instanceMatrix.addUpdateRange(i * 16, 16)
    this.marks.addUpdateRange(i * 4, 4)
    this.mesh.instanceMatrix.needsUpdate = this.marks.needsUpdate = true
    this.mesh.count = Math.max(this.mesh.count, i + 1)
    this.mesh.visible = true
  }
}
