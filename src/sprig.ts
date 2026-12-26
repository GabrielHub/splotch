import * as T from 'three'
import {
  attribute,
  cameraWorldMatrix,
  diffuseColor,
  dot,
  float,
  max,
  normalize,
  normalLocal,
  normalView,
  positionGeometry,
  smoothstep,
  transformNormalToView,
  vec3,
  vec4,
  vertexStage,
} from 'three/tsl'
import { toEye, type Shade } from './shade.ts'
import { ShineLight, shone } from './shine.ts'
import { PlainLambert } from './stock.ts'
import { sunward } from './sunlight.ts'

// Keep the two ink tones down each side of the leaf. Let a little light
// through the thin tips and roll off the peak of a nearby spell.
class LeafMaterial extends PlainLambert {
  constructor() {
    super({ side: T.DoubleSide })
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
export const leafMaterial = () => new LeafMaterial()

// A single tuft or flowering sprig per instance. The raised midrib and
// alternating sides keep each leaf readable from the overhead camera.
export function sprig(flower: boolean) {
  const points: number[] = [],
    colors: number[] = [],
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
  ) {
    const sn = Math.sin(angle),
      cs = Math.cos(angle)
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
      blade(a, 0, 0.04, 0.67, 0, 0.04, '#347635', '#91d656')
      blade(a, 0.65, 0.31, 0.075, 0.24, 0.133, '#ff3471', '#fff6e0')
      blade(a, 0.68, 0.095, 0.16, 0.14, 0.07, '#ed8313', '#ffec50')
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}
