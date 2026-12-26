import {
  HalfFloatType,
  LinearFilter,
  StorageTexture,
  type ComputeNode,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  clamp,
  float,
  Fn,
  fract,
  instanceIndex,
  int,
  ivec2,
  length,
  max,
  min,
  select,
  sin,
  smoothstep,
  step,
  texture,
  textureStore,
  uniform,
  vec2,
  vec4,
} from 'three/tsl'
import { look, shown } from './looks.ts'
import { canTrace } from './rays.ts'
import type { Shade } from './shade.ts'

// Four flames burning side by side in a small picture. Hot gas rises, pulls the
// air in after it, curls over and tears off, all worked out from cell to cell.
// Every flame on the court shows one of them, printed in the usual flat plates.
export const simFlames = look('simFlames', {
  title: 'Flames from a small fire simulation',
  on: true,
  gpu: true,
  ms: 0.1,
})

const FLAMES = 4
const WIDE = 64
const ACROSS = WIDE * FLAMES
const TALL = 96
const STEP = 1 / 60
const MAX_STEPS = 2
const ROUNDS = 4

const sheet = () => {
  const map = new StorageTexture(ACROSS, TALL)
  map.type = HalfFloatType
  map.minFilter = map.magFilter = LinearFilter
  map.generateMipmaps = false
  return map
}

export class Blaze {
  // The speed of the gas in xy, in cells a second, and how hot it is in z.
  private readonly gas = [sheet(), sheet()]
  private readonly press = [sheet(), sheet()]
  private readonly time = uniform(0)
  private readonly steps: ComputeNode[]
  private readonly picture = texture(this.gas[0]) as Shade
  private owed = 0

  constructor() {
    this.steps = this.plan()
  }

  private plan(): ComputeNode[] {
    const [gas, moved] = this.gas.map((map): Shade => texture(map) as Shade)
    const [front, back] = this.press.map((map): Shade => texture(map) as Shade)
    const over = (body: () => void) => Fn(body)().compute(ACROSS * TALL) as unknown as ComputeNode
    const cell = (): Shade => ivec2(int(instanceIndex).mod(ACROSS), int(instanceIndex).div(ACROSS)).toVar()
    // The cells beside one, without a look into the next flame.
    const beside = (c: Shade) => {
      const left = c.x.div(WIDE).mul(WIDE).toVar()
      const x = (d: number): Shade => clamp(c.x.add(d), left, left.add(WIDE - 1))
      const y = (d: number): Shade => clamp(c.y.add(d), 0, TALL - 1)
      return [ivec2(x(-1), c.y), ivec2(x(1), c.y), ivec2(c.x, y(-1)), ivec2(c.x, y(1))].map((s): Shade =>
        s.toVar(),
      )
    }

    const burn = over(() => {
      const c = cell()
      const flame = c.x.div(WIDE).toVar()
      const place = vec2(c).add(0.5).toVar()
      const v = gas.load(c).xy
      const from = place.sub(v.mul(STEP)).toVar()
      from.x.assign(clamp(from.x, float(flame.mul(WIDE)).add(0.5), float(flame.add(1).mul(WIDE)).sub(0.5)))
      from.y.assign(max(0.5, from.y))
      const own = gas
        .sample(from.div(vec2(ACROSS, TALL)))
        .level(0)
        .toVar()
      const x = place.x
        .sub(float(flame.mul(WIDE)))
        .div(WIDE)
        .sub(0.5)
        .mul(2)
        .toVar()
      const y = place.y.div(TALL).toVar()
      const t = this.time.add(float(flame).mul(17.3)).toVar()
      // Fuel comes up unevenly, in a few places that wander along the foot.
      const lick = sin(
        x
          .mul(5.1)
          .add(t.mul(3.7))
          .add(sin(t.mul(2.3).add(x.mul(2))).mul(1.7)),
      )
        .mul(0.5)
        .add(sin(x.mul(11.7).sub(t.mul(6.1))).mul(0.25))
        .add(0.64)
      const foot = smoothstep(1, 0.4, x.abs()).mul(smoothstep(0.13, 0.05, y))
      const hot = max(own.z, foot.mul(clamp(lick, 0, 1)).mul(1.15)).toVar()
      // It glows its heat away, and the cool edges go first.
      hot.assign(max(0, hot.sub(hot.mul(1.6).add(1.8).mul(STEP))))
      // Curl it where it already turns.
      const [l, r, d, u] = beside(c).map((s): Shade => back.load(s).z.abs().toVar())
      const rise = vec2(r.sub(l), u.sub(d)).toVar()
      const toward = rise.div(length(rise).add(0.4))
      const turn = back.load(c).z
      const speed = own.xy.mul(0.975).toVar()
      speed.addAssign(vec2(toward.y, toward.x.negate()).mul(turn).mul(0.2))
      speed.y.addAssign(hot.mul(460 * STEP))
      // A draft that never settles.
      speed.x.addAssign(
        sin(
          y
            .mul(9)
            .sub(t.mul(7.3))
            .add(sin(t.mul(3.1)).mul(2)),
        )
          .mul(hot)
          .mul(320 * STEP),
      )
      speed.x.mulAssign(smoothstep(1, 0.86, x.abs()))
      textureStore(this.gas[1], c, vec4(clamp(speed, -340, 340), hot, 1))
    })
    const gather = over(() => {
      const c = cell()
      const [l, r, d, u] = beside(c).map((s): Shade => moved.load(s).xy.toVar())
      const spread = r.x.sub(l.x).add(u.y).sub(d.y).mul(0.5)
      const curl = r.y.sub(l.y).sub(u.x).add(d.x).mul(0.5)
      textureStore(this.press[0], c, vec4(back.load(c).x.mul(0.8), spread, curl, 1))
    })
    const even = [front, back].map((from, k) =>
      over(() => {
        const c = cell()
        const own = from.load(c).toVar()
        // Open at the top, where the pressure is that of the air outside.
        const sum = beside(c)
          .map((s): Shade => from.load(s).x)
          .reduce((a, b) => a.add(b))
          .mul(step(c.y.toFloat(), TALL - 1.5))
        textureStore(this.press[1 - k], c, vec4(sum.sub(own.y).mul(0.25), own.yz, 1))
      }),
    )
    const settle = over(() => {
      const c = cell()
      const [l, r, d, u] = beside(c).map((s): Shade => front.load(s).x.toVar())
      const own = moved.load(c)
      textureStore(this.gas[0], c, vec4(own.xy.sub(vec2(r.sub(l), u.sub(d)).mul(0.5)), own.z, 1))
    })
    return [burn, gather, ...Array.from({ length: ROUNDS }, () => even).flat(), settle]
  }

  // How hot one of the flames is at a point of its sheet, which goes from 0 to 1
  // both ways. Half of them are turned over, so few look alike.
  readonly heat = Fn(([st, seed]: [Shade, Shade]) => {
    // The flames of one fire are 0.13 apart. These spread them over all there are.
    const flame = fract(seed.mul(4.77)).mul(FLAMES).floor()
    const turned = fract(seed.mul(11.7)).greaterThan(0.5)
    // Only the middle is drawn. The sides are room for the air to move in.
    const x = select(turned, st.x.oneMinus(), st.x).sub(0.5).mul(0.76).add(0.5)
    return this.picture.sample(vec2(flame.add(x).div(FLAMES), min(st.y.mul(0.86), 1 - 0.5 / TALL))).level(0).z
  })

  update(renderer: WebGPURenderer, dt: number, burning: boolean) {
    if (!burning || !shown(simFlames)) return
    this.owed = Math.min(this.owed + dt, MAX_STEPS * STEP)
    while (this.owed >= STEP) {
      this.owed -= STEP
      this.time.value += STEP
      renderer.compute(this.steps)
    }
  }
  // Light them before the first fight, so the first fire doesn't start cold.
  warm(renderer: WebGPURenderer) {
    if (!canTrace(renderer)) return
    for (let i = 0; i < 60; i++) {
      this.time.value += STEP
      renderer.compute(this.steps)
    }
  }
}
export const blaze = new Blaze()
