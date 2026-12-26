import * as T from 'three'
import {
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  Discard,
  float,
  Fn,
  min,
  normalGeometry,
  normalize,
  positionGeometry,
  smoothstep,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { Drawn, type Shade } from './shade.ts'
import { type Backdrop, waterShader } from './water.ts'

// A wave with a body: a smooth back, a crest that leans over and a hollow
// face. One mesh holds every wave on the court.
const COLUMNS = 33
// Each profile point: how far ahead of the crest line, how high, and how white.
const PROFILE = [
  [-1.35, 0.0, 0.1],
  [-0.98, 0.2, 0.02],
  [-0.62, 0.52, 0.0],
  [-0.28, 0.83, 0.05],
  [0.04, 1.0, 0.3],
  [0.3, 1.0, 0.75],
  [0.47, 0.86, 1.0],
  [0.4, 0.74, 0.65],
  [0.22, 0.6, 0.15],
  [0.14, 0.34, 0.05],
  [0.26, 0.1, 0.35],
  [0.5, 0.0, 0.9],
] as const
const ROWS = PROFILE.length
const LIMIT = 14
const STRIDE = 13

export type Crest = {
  // Where the crest stands above the floor, and the way the wave travels.
  x: number
  y: number
  z: number
  dx: number
  dz: number
  height: number
  // How much of its full depth, front to back, the wave has here.
  girth: number
}
const crests: Crest[] = Array.from({ length: COLUMNS }, () => ({
  x: 0,
  y: 0,
  z: 0,
  dx: 0,
  dz: 1,
  height: 1,
  girth: 1,
}))
const tint = new T.Color()

function skin({ flow, clock }: Looks, backdrop: Backdrop) {
  const { swell, airborne } = waterShader(backdrop.uniforms)
  const dye = attribute('shade', 'vec4')
  const foamy = attribute('froth', 'float')
  const at = uv()
  return Fn(() => {
    // Water climbs the face as the wave takes it up.
    const run = vec2(at.x.mul(0.075).add(dye.r.mul(0.3)), at.y.mul(0.07).sub(clock.mul(0.16))).toVar()
    const a = flow.sample(run).r.toVar()
    const b = flow.sample(run.mul(vec2(2.3, 1.9)).add(a.mul(0.018))).r
    const torn = a.mul(0.55).add(b.mul(0.45)).toVar()
    // The ends and the last of the wave break up instead of fading.
    const whole = smoothstep(
      -0.02,
      0.06,
      dye.a
        .mul(1.15)
        .sub(torn.mul(smoothstep(0.6, 1, dye.a).oneMinus()))
        .sub(0.04),
    )
    // It rises out of the floor and thins to nothing at the foot.
    const cover = whole
      .mul(smoothstep(0, 0.5, at.y))
      .mul(smoothstep(2.15, 2.4, at.y).oneMinus())
      .toVar()
    Discard(cover.lessThanEqual(0.01))
    const eye = normalize(cameraPosition.sub(positionGeometry)).toVar()
    const facing = normalize(normalGeometry).toVar()
    const front = facing.dot(eye).lessThan(0).select(facing.negate(), facing)
    const { slope: chop } = swell(
      vec2(at.x.mul(1.15), at.y.mul(1.5).sub(clock.mul(3.2))),
      float(0),
      clock.mul(1.6),
    )
    const n = normalize(front.add(vec3(chop.x, chop.y.mul(0.4), chop.y).mul(2.1)))
    const white = smoothstep(foamy.mul(-0.36).add(0.7), foamy.mul(-0.3).add(0.95), torn).mul(0.9)
    const water = airborne(n, eye, dye.rgb, foamy.mul(-0.25).add(0.78), white).toVar()
    return vec4(water.rgb, 1)
      .mul(min(1, water.a.add(0.04)))
      .mul(cover)
  })()
}

type Looks = Record<'flow' | 'clock', Shade>

export class Breakers {
  private count = 0
  private readonly data = new T.InterleavedBuffer(
    new Float32Array(LIMIT * COLUMNS * ROWS * STRIDE),
    STRIDE,
  ).setUsage(T.DynamicDrawUsage)
  readonly mesh: T.Mesh

  constructor(uniforms: Looks, backdrop: Backdrop) {
    const geometry = new T.BufferGeometry()
    const index = new Uint16Array(LIMIT * (COLUMNS - 1) * (ROWS - 1) * 6)
    let i = 0
    for (let w = 0; w < LIMIT; w++)
      for (let c = 0; c < COLUMNS - 1; c++)
        for (let r = 0; r < ROWS - 1; r++) {
          const a = (w * COLUMNS + c) * ROWS + r,
            b = a + ROWS
          // The ends fan out. Mirror the split of each quad about the middle, or
          // one half refracts in stripes.
          index.set(c < COLUMNS >> 1 ? [a, b, a + 1, a + 1, b, b + 1] : [a, b + 1, a + 1, a, b, b + 1], i)
          i += 6
        }
    geometry.setIndex(new T.BufferAttribute(index, 1))
    geometry.setAttribute('position', new T.InterleavedBufferAttribute(this.data, 3, 0))
    geometry.setAttribute('normal', new T.InterleavedBufferAttribute(this.data, 3, 3))
    geometry.setAttribute('uv', new T.InterleavedBufferAttribute(this.data, 2, 6))
    geometry.setAttribute('shade', new T.InterleavedBufferAttribute(this.data, 4, 8))
    geometry.setAttribute('froth', new T.InterleavedBufferAttribute(this.data, 1, 12))
    this.mesh = new T.Mesh(
      geometry,
      new Drawn(
        { ...uniforms, ...backdrop.uniforms },
        {
          vertexNode: cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(positionGeometry, 1)),
          fragmentNode: skin(uniforms, backdrop),
          transparent: true,
          premultipliedAlpha: true,
          // The curl hides its own back, so this water keeps its depth.
          depthWrite: true,
          side: T.DoubleSide,
          forceSinglePass: true,
        },
      ),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 8.5
    this.mesh.onBeforeRender = backdrop.before
  }

  reset() {
    this.count = 0
    this.mesh.visible = false
  }

  // `shape` sets the crest line, from one end to the other. It returns how
  // solid the wave is there.
  wave(color: string, width: number, shape: (u: number, crest: Crest) => number) {
    if (this.count >= LIMIT) return
    const v = this.data.array
    let k = this.count++ * COLUMNS * ROWS * STRIDE
    // Shaders here mix display colors.
    tint.set(color).convertLinearToSRGB()
    let along = 0
    for (let c = 0; c < COLUMNS; c++) {
      const crest = crests[c]
      const alpha = shape(c / (COLUMNS - 1), crest)
      if (c) along += Math.hypot(crest.x - crests[c - 1].x, crest.z - crests[c - 1].z)
      const { x, y, z, dx, dz, height, girth } = crest
      for (let r = 0; r < ROWS; r++) {
        const [ahead, lift, froth] = PROFILE[r],
          before = PROFILE[Math.max(0, r - 1)],
          after = PROFILE[Math.min(ROWS - 1, r + 1)]
        const reach = width * girth * Math.min(1, 0.4 + height * 0.5)
        // Turn the profile's own direction a quarter to face out of the wave.
        const rise = (after[1] - before[1]) * height,
          go = (after[0] - before[0]) * reach
        const length = Math.hypot(rise, go) || 1
        v[k] = x + dx * ahead * reach
        v[k + 1] = y + lift * height
        v[k + 2] = z + dz * ahead * reach
        v[k + 3] = (-dx * rise) / length
        v[k + 4] = go / length
        v[k + 5] = (-dz * rise) / length
        v[k + 6] = along
        v[k + 7] = (r / (ROWS - 1)) * 2.4
        v[k + 8] = tint.r
        v[k + 9] = tint.g
        v[k + 10] = tint.b
        v[k + 11] = alpha
        v[k + 12] = froth
        k += STRIDE
      }
    }
  }

  end() {
    this.mesh.visible = this.count > 0
    if (!this.count) return
    this.mesh.geometry.setDrawRange(0, this.count * (COLUMNS - 1) * (ROWS - 1) * 6)
    this.data.clearUpdateRanges()
    this.data.addUpdateRange(0, this.count * COLUMNS * ROWS * STRIDE)
    this.data.needsUpdate = true
  }
}
