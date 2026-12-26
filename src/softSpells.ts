import {
  HalfFloatType,
  LinearFilter,
  StorageTexture,
  Vector4,
  type ComputeNode,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  abs,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  Fn,
  fract,
  instanceIndex,
  ivec2,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  renderGroup,
  sin,
  smoothstep,
  sqrt,
  texture,
  textureStore,
  uniform,
  uniformArray,
  uvec2,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { look } from './looks.ts'
import { SCREEN, type Shade } from './shade.ts'

// A spell is a ball of light and not a point, so its shadows are sharp at the
// foot of something and widen from there. One ray a dot looks at one place on the
// ball, chosen by chance, and what it finds is smoothed over time and over the
// dots around it. See Schied and others, 2017.
export const softSpells = look('softSpells', {
  title: 'Shadows of spells that widen into dots as they fall away',
  on: true,
  gpu: true,
  ms: 0.8,
})
// Metres from the middle of a spell to its edge.
const BALL = 0.5
// The most pictures that count towards one.
const MOST = 24
// Dots of the print to a metre.
const PRINT = 7

// Where on the ball a ray is sent. All of them hit it. One sent out blindly would
// from three metres away do so once in seventy times.
const scatter = (at: Shade, beat: Shade): Shade => {
  const p = vec2(at)
  const grain = (p: Shade): Shade => fract(dot(p, vec2(0.06711056, 0.00583715)).fract().mul(52.9829189))
  return vec2(fract(grain(p).add(beat.mul(0.618034))), fract(grain(p.add(71.3)).add(beat.mul(0.754878))))
}

export class SoftSpells {
  private readonly beat = uniform(0).setGroup(renderGroup)
  private readonly before: Vector4[]
  private readonly gathered: StorageTexture
  // What each round of smoothing leaves. The first is what the next picture
  // builds on, and the last is what the stone shows.
  private readonly rounds: StorageTexture[]
  readonly steps: ComputeNode[]
  private readonly spots: readonly Vector4[]
  private readonly side: number

  constructor(raw: Texture, list: Shade, spots: readonly Vector4[], side: number) {
    this.side = side
    this.spots = spots
    const make = () => {
      const map = new StorageTexture(side, side)
      map.type = HalfFloatType
      map.minFilter = map.magFilter = LinearFilter
      map.generateMipmaps = false
      return map
    }
    this.gathered = make()
    this.rounds = [make(), make(), make()]
    this.before = spots.map(() => new Vector4())
    const before = uniformArray(this.before, 'vec4').setGroup(renderGroup) as Shade
    this.steps = [
      this.gather(raw, list, before, spots.length),
      ...this.rounds.map((to, i) => this.smooth(i ? this.rounds[i - 1] : this.gathered, to, 1 << i)),
    ]
  }

  // Where to look for a light from a point of the floor.
  aim(from: Shade, light: Shade, at: Shade): Shade {
    const way = normalize(light.xyz.sub(from)).toVar()
    const across = normalize(cross(way, vec3(0.13, 0.31, 0.94))).toVar()
    const u = scatter(at, this.beat).toVar()
    const r = sqrt(u.x).mul(BALL).mul(softSpells.value)
    const turn = u.y.mul(Math.PI * 2).toVar()
    return light.xyz.add(
      across
        .mul(cos(turn))
        .add(cross(way, across).mul(sin(turn)))
        .mul(r),
    )
  }

  private each(run: (at: Shade) => void) {
    const { side } = this
    return Fn(() => {
      run(uvec2(instanceIndex.mod(side), instanceIndex.div(side)).toVar())
    })().compute(side * side) as unknown as ComputeNode
  }

  // Add what the new rays found to what is known. The map follows its light, so
  // look up where this bit of the floor was in the last one.
  private gather(raw: Texture, list: Shade, before: Shade, lights: number) {
    const { side } = this
    const found = texture(raw) as unknown as Shade
    const past = texture(this.rounds[0]) as unknown as Shade
    return this.each((at) => {
      const here = vec2(at).add(0.5).toVar()
      const mean = vec3(0).toVar()
      // Each of these reads four dots at once.
      Loop(3, 3, ({ i, j }: { i: Shade; j: Shade }) => {
        const p = here.add(vec2(i, j).sub(1).mul(2)).add(0.5)
        mean.addAssign(found.sample(p.div(side)).level(0).rgb)
      })
      mean.divAssign(9)
      const out = vec3(0).toVar()
      const now = found.load(ivec2(at)).rgb.toVar()
      const count = float(MOST).toVar()
      Loop(lights, ({ i }: { i: Shade }) => {
        const spot = list.element(i).toVar()
        const old = before.element(i).toVar()
        const floor = spot.xz.add(here.div(side).mul(2).sub(1).mul(spot.w))
        const was = floor.sub(old.xz).div(max(old.w, 0.01)).mul(0.5).add(0.5).toVar()
        const known = past.sample(was).level(0).toVar()
        const in_ = old.w
          .greaterThan(0)
          .and(was.x.greaterThan(0))
          .and(was.y.greaterThan(0))
          .and(was.x.lessThan(1))
          .and(was.y.lessThan(1))
        // Rays find either light or none, so their mean says how much they vary.
        const m = mean.element(i).toVar()
        const wide = sqrt(m.mul(m.oneMinus())).mul(0.6).add(0.03)
        const kept = clamp(known.element(i), m.sub(wide), m.add(wide))
        const n = in_.select(min(known.a, MOST), 0).toVar()
        out.element(i).assign(mix(kept, now.element(i), float(1).div(n.add(1))))
        count.assign(spot.w.greaterThan(0).select(min(count, n.add(1)), count))
      })
      textureStore(this.gathered, at, vec4(out, count))
    })
  }

  // One round over the dots around each, further apart every time. An edge that
  // is surer than chance would have it is left alone.
  private smooth(from: Texture, to: StorageTexture, step: number) {
    const { side } = this
    const picture = texture(from) as unknown as Shade
    return this.each((at) => {
      const own = picture.load(ivec2(at)).toVar()
      const sum = own.rgb.mul(0.25).toVar()
      const total = vec3(0.25).toVar()
      const vary = sqrt(max(own.rgb.mul(own.rgb.oneMinus()), 0.01).div(max(own.a, 1)))
        .mul(4)
        .toVar()
      const share = [0.5, 0.25]
      for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++) {
          if (!x && !y) continue
          const c = picture.load(clamp(ivec2(at).add(ivec2(x * step, y * step)), 0, side - 1)).rgb.toVar()
          const w = exp(abs(c.sub(own.rgb)).div(vary).negate())
            .mul(share[Math.abs(x)] * share[Math.abs(y)])
            .toVar()
          sum.addAssign(c.mul(w))
          total.addAssign(w)
        }
      textureStore(to, at, vec4(sum.div(total), own.a))
    })
  }

  get map() {
    return this.rounds[2]
  }

  // How a share of light is printed on the stone at a place: in dots that grow
  // with the dark, as the shade of a cloud is. `fine` is a dot of the screen, in
  // metres.
  readonly printed = (share: Shade, place: Shade, fine: Shade): Shade => {
    const cell = fract(SCREEN.mul(place).mul(PRINT)).sub(0.5)
    const ink = clamp(share.oneMinus(), 0, 1)
    const r = sqrt(ink).mul(0.74).toVar()
    const edge = max(fine.mul(PRINT), 0.05).toVar()
    return smoothstep(r.sub(edge), r.add(edge), length(cell)).max(smoothstep(0.02, 0.06, ink).oneMinus())
  }

  // Call it between working out where the lights are and casting the rays.
  begin() {
    this.beat.value = (this.beat.value + 1) % 1024
  }
  finish(renderer: WebGPURenderer) {
    for (const step of this.steps) renderer.compute(step)
    this.spots.forEach((spot, i) => this.before[i].copy(spot))
  }
}
