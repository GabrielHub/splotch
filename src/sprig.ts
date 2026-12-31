import * as T from 'three'
import {
  attribute,
  cameraWorldMatrix,
  clamp,
  cos,
  diffuseColor,
  dot,
  float,
  Fn,
  If,
  max,
  normalize,
  normalLocal,
  normalView,
  positionGeometry,
  sin,
  smoothstep,
  transformNormalToView,
  uniform,
  vec2,
  vec3,
  vec4,
  vertexStage,
} from 'three/tsl'
import { toEye, type Shade } from './shade.ts'
import { ShineLight, shone } from './shine.ts'
import { PlainLambert } from './stock.ts'
import { standing } from './floorMarks.ts'
import { board } from './floorPages.ts'
import { look } from './looks.ts'
import { FIELD, sunward } from './sunlight.ts'
import { swirl } from './swirl.ts'

// Each blade knows its own root, the way it grows and a number of its own, so
// that the wind can turn it there apart from its neighbors. Moving a tuft whole
// looks like a paper cutout on a stick.
export const bladeSway = look('bladeSway', {
  title: 'Leaves that swing one by one from their own roots',
  on: true,
  free: true,
  ms: 0,
})
// How high its root is, which way it grows, how far along it a corner is, and
// where it is in its swing.
const pivot = attribute('pivot', 'vec4') as Shade
const swung = (clock: Shade) =>
  Fn(() => {
    const at = positionGeometry.toVar()
    If(bladeSway.value.greaterThan(0), () => {
      const { x: root, y: heading, z: along, w: phase } = pivot
      const place = standing.element(3).xz.toVar()
      const out = vec2(cos(heading), sin(heading)).toVar()
      // A breeze runs over the whole patch, and each blade answers in its own time.
      const beat = clock
        .mul(phase.mul(1.6).add(2.1))
        .add(phase.mul(23))
        .sub(dot(place, vec2(0.9, 0.5)))
      const nod = sin(beat)
        .mul(0.13)
        .add(sin(beat.mul(1.7)).mul(0.05))
        .toVar()
      const turn = sin(beat.mul(0.83).add(1.3)).mul(0.16).toVar()
      // A spell going by drags them after it, wherever the wind is worked out.
      If(swirl.awake.greaterThan(0), () => {
        const [x, z] = [standing.element(0).xz, standing.element(2).xz]
        // The wind is kept for the closed floor.
        const wind = swirl.air.sample(board(place).xy.div(FIELD).add(0.5)).level(0).xy.toVar()
        const push = clamp(
          vec2(dot(wind, normalize(x)), dot(wind, normalize(z))).mul(0.07),
          -0.6,
          0.6,
        ).toVar()
        nod.subAssign(dot(push, out))
        turn.addAssign(push.y.mul(out.x).sub(push.x.mul(out.y)))
      })
      // The tip goes furthest, so a blade bends and doesn't hinge like a door.
      nod.mulAssign(along.mul(bladeSway.strength))
      turn.mulAssign(along.mul(bladeSway.strength))
      const reach = dot(at.xz, out).toVar()
      const side = at.z.mul(out.x).sub(at.x.mul(out.y))
      const rise = at.y.sub(root).toVar()
      const [c, s] = [cos(nod), sin(nod)]
      const far = reach.mul(c).sub(rise.mul(s)).toVar()
      const [ct, st] = [cos(turn), sin(turn)]
      const [u, v] = [far.mul(ct).sub(side.mul(st)), far.mul(st).add(side.mul(ct))]
      at.assign(
        vec3(
          u.mul(out.x).sub(v.mul(out.y)),
          root.add(reach.mul(s)).add(rise.mul(c)),
          u.mul(out.y).add(v.mul(out.x)),
        ),
      )
    })
    return standing.mul(vec4(at, 1)).xyz
  })()

// Keep the two ink tones down each side of the leaf. Let a little light
// through the thin tips and roll off the peak of a nearby spell.
class LeafMaterial extends PlainLambert {
  constructor(clock: Shade) {
    super({ side: T.DoubleSide })
    // The shadows are drawn from the same places.
    this.positionNode = swung(clock) as never
    // The normal of the turned and stretched instance, in the world.
    const sun = dot(
      normalize(transformNormalToView(normalLocal).transformDirection(cameraWorldMatrix)),
      sunward,
    )
    const tips = smoothstep(0.08, 0.55, positionGeometry.y)
    const through = max(0, sun.negate())
    const lit = max(0, sun).mul(0.46).add(through.mul(0.48)).add(0.68)
    const warm = vec3(0.18, 0.19, 0.045)
      .mul(tips)
      .mul(through.add(sun.abs().oneMinus().mul(0.35)))
    this.colorNode = vertexStage(attribute('color', 'vec3').mul(lit).add(warm)) as never
  }
  override setupLightingModel() {
    return new ShineLight({ soft: () => float(1) })
  }
  protected override shade(out: Shade): Shade {
    const rim = dot(normalView, toEye).abs().oneMinus()
    const peak = max(out.r, max(out.g, out.b))
    const light = out.rgb.div(peak.mul(0.65).add(1))
    const { behind } = shone
    const glow = behind.div(max(behind.r, max(behind.g, behind.b)).mul(0.65).add(1)).mul(diffuseColor.rgb)
    return vec4(
      diffuseColor.rgb.mul(rim.mul(rim).mul(0.23).add(0.42)).add(light.mul(0.84)).add(glow.mul(0.7)),
      out.a,
    )
  }
}
export const leafMaterial = (now: () => number) => new LeafMaterial(uniform(0).onRenderUpdate(now) as Shade)

// A single tuft or flowering sprig per instance. The raised midrib and
// alternating sides keep each leaf readable from the overhead camera.
export function sprig(flower: boolean) {
  const points: number[] = [],
    colors: number[] = [],
    pivots: number[] = [],
    indices: number[] = []
  const tint = new T.Color()
  function blade(
    angle: number,
    foot: number,
    reach: number,
    lift: number,
    arch: number,
    width: number,
    base: string,
    tip: string,
    swings = 1,
  ) {
    const sn = Math.sin(angle),
      cs = Math.cos(angle)
    const phase = (points.length * 0.618034) % 1
    const dark = new T.Color(base),
      bright = new T.Color(tip)
    for (let j = 0; j <= 4; j++) {
      const u = j / 4
      const w = width * Math.sin(Math.PI * u) ** 0.72
      for (let side = -1; side <= 1; side++) {
        const across = side * w
        points.push(
          cs * reach * u - sn * across,
          foot + lift * u + arch * u * (1 - u) + (side === 0 ? w * 0.32 : 0),
          sn * reach * u + cs * across,
        )
        tint
          .copy(dark)
          .lerp(bright, u * u)
          .multiplyScalar(side === 0 ? 1.26 : side < 0 ? 0.42 : 1)
        colors.push(tint.r, tint.g, tint.b)
        pivots.push(foot, angle, u * swings, phase)
        if (j && side > -1) {
          const i = points.length / 3 - 1
          if (j > 1) indices.push(i - 4, i - 3, i)
          if (j < 4) indices.push(i - 4, i, i - 1)
        }
      }
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4
    const grass = i % 3 === 0
    blade(
      a,
      0,
      0.59 - i * 0.047,
      grass ? 0.49 : 0.12 + i * 0.047,
      grass ? 0.34 : 1.12,
      grass ? 0.045 : 0.145,
      '#132539',
      i % 2 ? '#e2ff47' : '#69ed30',
    )
  }
  if (flower) {
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5
      // The stem holds still, or the petals would come away from it.
      blade(a, 0, 0.04, 0.67, 0, 0.04, '#347635', '#91d656', 0)
      blade(a, 0.65, 0.31, 0.075, 0.24, 0.133, '#ff3471', '#fff6e0')
      blade(a, 0.68, 0.095, 0.16, 0.14, 0.07, '#ed8313', '#ffec50')
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setAttribute('pivot', new T.Float32BufferAttribute(pivots, 4))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}
