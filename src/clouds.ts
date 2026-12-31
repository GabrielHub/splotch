import { BackSide, Color, Mesh, PlaneGeometry, SphereGeometry, Vector2, Vector3 } from 'three'
import {
  clamp,
  dot,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  length,
  max,
  mix,
  normalize,
  positionGeometry,
  pow,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { penWeight } from './resolution.ts'
import { Drawn, SCREEN, turn, type Shade } from './shade.ts'
import { Air, moonlit, night, realSky } from './sky.ts'
import { sunlight } from './sunlight.ts'

// Towards the sun that lights the sky and the clouds. It hangs lower than the
// one that lights the stone.
export const LOW_SUN = new Vector3(0.5, 0.2, -0.82).normalize()

const SPAN = 180
const slate = new Color(0x8f93ad)

const hash = Fn(([p]: [Shade]) => {
  const q = fract(vec3(p.xyx).mul(0.1031)).toVar()
  q.addAssign(dot(q, q.yzx.add(33.33)))
  return fract(q.x.add(q.y).mul(q.z))
}).setLayout({ name: 'skyHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
// Values at the corners of a grid, blended across each square by `ease`.
const patchy = (name: string, ease: (f: Shade) => Shade) =>
  Fn(([p]: [Shade]) => {
    const i = floor(p).toVar()
    const f = ease(fract(p).toVar()).toVar()
    return mix(
      mix(hash(i), hash(i.add(vec2(1, 0))), f.x),
      mix(hash(i.add(vec2(0, 1))), hash(i.add(1)), f.x),
      f.y,
    )
  }).setLayout({ name, type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })

const banks = patchy('banks', (f) =>
  f
    .mul(f)
    .mul(f)
    .mul(f.mul(f.mul(6).sub(15)).add(10)),
)
// Broad banks with rounded heads. The layers drift at different speeds,
// so the banks keep reshaping. Computed rather than sampled, because an
// 8-bit texture leaves stairs along the edge of a flat tone.
const bank = Fn(([p, time]: [Shade, Shade]) => {
  const wind = vec2(0.52, 0.19).mul(time).toVar()
  const low = banks(p.mul(0.052).add(wind.mul(0.05))).toVar()
  const mid = banks(p.mul(0.12).sub(wind.mul(0.07)).add(low.mul(1.4))).toVar()
  const head = banks(p.mul(0.27).add(wind.mul(0.12)).add(mid))
    .mul(2)
    .sub(1)
    .abs()
    .oneMinus()
  return low.mul(0.54).add(mid.mul(0.31)).add(head.mul(0.15))
}).setLayout({
  name: 'bank',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'time', type: 'float' },
  ],
})

const LOW = 0.36,
  MID = 0.52,
  HIGH = 0.68,
  CREST = 0.5

type Weather = { time: Shade; tint: Shade; dusk: Shade; sunward: Shade; pen: Shade; gloom: Shade }
const drawn = (at: Shade, { time, tint, dusk, sunward, pen, gloom }: Weather) =>
  Fn(() => {
    const h = bank(at, time).toVar()
    // Rise towards the same sun that lights the court.
    const lit = h
      .sub(bank(at.add(sunward), time))
      .mul(2.6)
      .toVar()
    const grid = SCREEN.mul(at).mul(1.15).toVar()
    const cell = fwidth(grid).toVar()
    const dots = length(fract(grid).sub(0.5))
      .sub(0.36)
      .mul(smoothstep(0.3, 0.7, max(cell.x, cell.y)).oneMinus())
      .toVar()
    const tone = h.add(lit.mul(0.34)).toVar()
    const w = max(0.004, fwidth(tone).mul(0.7)).toVar()
    const over = (from: number, dotted: number) =>
      smoothstep(w.negate(), w, tone.sub(from).add(dots.mul(dotted))).toVar()
    const a = over(LOW, 0.13)
    const b = over(MID, 0.13)
    const c = over(HIGH, 0.11)
    const cool = mix(
      mix(
        mix(vec3(0.03, 0.025, 0.075).add(tint.mul(0.04)), vec3(0.085, 0.085, 0.17).add(tint.mul(0.11)), a),
        vec3(0.18, 0.185, 0.29).add(tint.mul(0.2)),
        b,
      ),
      vec3(0.33, 0.34, 0.46).add(tint.mul(0.32)),
      c,
    )
    const warm = mix(
      mix(mix(vec3(0.43, 0.34, 0.62), vec3(0.68, 0.49, 0.68), a), vec3(0.93, 0.64, 0.63), b),
      vec3(1, 0.84, 0.68),
      c,
    )
    const line = h
      .sub(CREST)
      .abs()
      .div(max(0.0001, fwidth(h)))
    const nib = pen.mul(smoothstep(-0.02, 0.1, lit).mul(2.3).add(0.7)).toVar()
    const inked = smoothstep(nib.sub(0.6), nib.add(0.6), line).oneMinus().mul(dusk.mul(-0.45).add(0.95))
    const color = mix(mix(cool, warm, dusk), mix(vec3(0.02, 0.01, 0.06), vec3(0.4, 0.24, 0.46), dusk), inked)
    // With no sun over the tower there is only a hint of cloud below it.
    return vec4(color.mul(gloom.mul(-0.93).add(1)), 1)
  })()

const ice = patchy('ice', (f) => f.mul(f).mul(f.mul(-2).add(3)))
const wisps = Fn(([p]: [Shade]) => {
  const at = vec2(p).toVar()
  const v = ice(at).mul(0.5).toVar()
  for (let i = 1; i < 5; i++) {
    at.assign(turn(1.7, 1.1, -1.1, 1.7).mul(at).add(3))
    v.addAssign(ice(at).mul(0.5 * 0.52 ** i))
  }
  return v
}).setLayout({ name: 'wisps', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })

const sky = (way: Shade, { time, sun }: { time: Shade; sun: Shade }, real: Air) =>
  Fn(() => {
    const d = normalize(way).toVar()
    const c = max(0, dot(d, sun)).toVar()
    const up = max(0, d.y.add(0.03)).toVar()
    // Thick air near the horizon keeps only the warm end of the light.
    const air = mix(vec3(0.95, 0.36, 0.1), vec3(0.52, 0.18, 0.2), smoothstep(0, 0.16, up)).toVar()
    air.assign(mix(air, vec3(0.17, 0.12, 0.3), smoothstep(0.08, 0.36, up)))
    air.assign(mix(air, vec3(0.035, 0.055, 0.2), smoothstep(0.26, 0.85, up)))
    const color = mix(
      air.mul(vec3(0.62, 0.6, 0.85)),
      air.mul(1.25),
      dot(normalize(d.xz), normalize(sun.xz)).mul(0.5).add(0.5),
    ).toVar()
    color.addAssign(vec3(1, 0.42, 0.12).mul(pow(c, 6).mul(0.3).add(pow(c, 40).mul(0.5))))
    color.addAssign(
      vec3(1, 0.75, 0.45).mul(
        pow(c, 420)
          .mul(1.2)
          .add(smoothstep(0.99955, 0.9998, c).mul(7)),
      ),
    )
    // Or the sky as the air itself makes it. See sky.ts.
    If(realSky.value.add(night).greaterThan(0), () => {
      color.assign(real.toward(d, time))
    })
    // High ice cloud, lit from under its edge.
    const at = d.xz
      .div(up.add(0.12))
      .mul(vec2(1.1, 2.4))
      .add(vec2(time.mul(0.004), 0))
      .toVar()
    const veil = smoothstep(0.5, 0.86, wisps(at.add(wisps(at.mul(0.6)).mul(1.4)))).mul(
      smoothstep(0.02, 0.2, up),
    )
    const ice = moonlit(vec3(1, 0.56, 0.4).mul(pow(c, 5).mul(1.4).add(0.42)).add(0.03))
    color.assign(mix(color, ice.mul(night.mul(-0.7).add(1)), veil.mul(night.mul(-0.25).add(0.6))))
    const film = color.mul(color.mul(2.51).add(0.03)).div(color.mul(color.mul(2.43).add(0.59)).add(0.14))
    return vec4(pow(clamp(film, 0, 1), vec3(1 / 2.2)), 1)
  })()

// The sky under the court is part of the drawing. Banks of cloud in four flat
// tones, a screen of dots between them and a broken pen line along the crests.
// Keep every tone darker than the stone so the court holds the brightest page.
export function makeClouds() {
  const time = uniform(0)
  const tint = uniform(new Color())
  // 1 where the court stands above the weather, with the low sun on it.
  const dusk = uniform(0)
  // One step across the drawing towards the sun.
  const sunward = uniform(new Vector2(-1.3, -1))
  const paper = { time, tint, dusk, sunward, pen: penWeight, gloom: sunlight.gloom }
  const mesh = new Mesh(
    new PlaneGeometry(SPAN, SPAN),
    new Drawn(paper, { fragmentNode: drawn(varying(positionGeometry.xy), paper) }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = -31
  // After the paving, so the sky is only drawn where the court leaves it bare.
  mesh.renderOrder = 2.6
  // The sky that lights the clouds. Only where nothing stands before it.
  const above = { time, sun: uniform(LOW_SUN) }
  const air = new Air(above.sun as Shade)
  const heaven = new Mesh(
    new SphereGeometry(150, 32, 16),
    new Drawn(above, {
      side: BackSide,
      depthWrite: false,
      fragmentNode: sky(varying(positionGeometry), above, air),
    }),
  )
  heaven.frustumCulled = false
  heaven.renderOrder = 2.6
  return {
    mesh,
    heaven,
    air,
    time,
    dusk,
    sunward: sunward.value,
    tint(color?: Color) {
      tint.value.copy(color ?? slate).convertLinearToSRGB()
    },
    dispose() {
      air.dispose()
      for (const m of [mesh, heaven]) {
        m.geometry.dispose()
        m.material.dispose()
      }
    },
  }
}
