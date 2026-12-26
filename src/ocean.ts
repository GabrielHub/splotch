import {
  HalfFloatType,
  LinearFilter,
  RepeatWrapping,
  StorageBufferAttribute,
  StorageTexture,
  type ComputeNode,
  type WebGPURenderer,
} from 'three/webgpu'
import {
  cos,
  float,
  Fn,
  instanceIndex,
  int,
  ivec2,
  localId,
  max,
  select,
  sin,
  smoothstep,
  sqrt,
  storage,
  texture,
  textureStore,
  uniform,
  vec2,
  vec4,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from 'three/tsl'
import type { Shade } from './shade.ts'

// The chop of an open sea: thousands of small waves at once, each running at the
// speed its own length gives it. A fast Fourier transform adds them all up on
// the graphics card, a whole row or column to each group of workers.
const N = 128
const STAGES = Math.log2(N)
// Metres before it repeats.
export const PATCH = 21
// Metres a second, and which way.
const WIND = { x: 0.58, z: 0.81, speed: 7.4 }
// How high it stands on average.
const HEIGHT = 0.19
// How far it leans into its crests. Past 1 the sharpest of them would fold.
const CHOP = 1.5
const G = 9.8

// What the wind leaves on the water at time zero: long waves run with it, and
// nothing much runs across it.
export function spectrum() {
  let seed = 0x5ea5
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const bell = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  const h0 = new Float32Array(N * N * 2)
  const longest = WIND.speed ** 2 / G
  let power = 0
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const kx = ((i < N / 2 ? i : i - N) * 2 * Math.PI) / PATCH
      const kz = ((j < N / 2 ? j : j - N) * 2 * Math.PI) / PATCH
      const k = Math.hypot(kx, kz)
      if (!k || i === N / 2 || j === N / 2) continue
      const with_ = (kx * WIND.x + kz * WIND.z) / k
      const spread = with_ > 0 ? with_ ** 2 : 0.05 * with_ ** 2
      const amount = (Math.exp(-1 / (k * longest) ** 2) / k ** 3.6) * spread * Math.exp(-((k * 0.09) ** 2))
      const size = Math.sqrt(amount / 2)
      const o = (j * N + i) * 2
      h0[o] = size * bell()
      h0[o + 1] = size * bell()
      power += 2 * (h0[o] ** 2 + h0[o + 1] ** 2)
    }
  const scale = HEIGHT / Math.sqrt(power)
  // Each wave next to the one that runs the other way.
  const pairs = new Float32Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const o = j * N + i,
        back = ((N - j) % N) * N + ((N - i) % N)
      pairs.set(
        [h0[o * 2] * scale, h0[o * 2 + 1] * scale, h0[back * 2] * scale, -h0[back * 2 + 1] * scale],
        o * 4,
      )
    }
  return pairs
}

const times = (a: Shade, b: Shade): Shade =>
  vec2(a.x.mul(b.x).sub(a.y.mul(b.y)), a.x.mul(b.y).add(a.y.mul(b.x)))

export class Ocean {
  private readonly map = new StorageTexture(N, N)
  private readonly time = uniform(0)
  // How much of the foam is left since the last picture.
  private readonly lasts = uniform(1) as Shade
  private readonly sums = new StorageBufferAttribute(new Float32Array(N * N * 4), 4)
  private readonly steps: ComputeNode[]
  // How far the water moved in x and z, how high it is in y, and foam in w.
  readonly waves: Shade

  constructor() {
    const { map } = this
    map.type = HalfFloatType
    map.minFilter = map.magFilter = LinearFilter
    map.wrapS = map.wrapT = RepeatWrapping
    map.generateMipmaps = false
    this.waves = texture(map) as Shade
    this.steps = this.plan()
  }

  private plan(): ComputeNode[] {
    const list = (data: Float32Array | StorageBufferAttribute, size: number, type: string): Shade => {
      const buffer = data instanceof StorageBufferAttribute ? data : new StorageBufferAttribute(data, size)
      return storage(buffer, type, N * N) as unknown as Shade
    }
    const start = list(spectrum(), 4, 'vec4')
    const field = list(this.sums, 4, 'vec4')
    const foam = list(new Float32Array(N * N), 1, 'float')

    // Every wave at this moment. Two real pictures fit in one complex number, so
    // four of them take two transforms.
    const now = Fn(() => {
      const i = int(instanceIndex).toVar()
      const cell = vec2(i.mod(N), i.div(N)).toVar()
      const k = cell
        .sub(select(cell.greaterThanEqual(N / 2), vec2(N), vec2(0)))
        .mul((2 * Math.PI) / PATCH)
        .toVar()
      const size = max(k.length(), 0.0001).toVar()
      const turn = sqrt(size.mul(G)).mul(this.time).toVar()
      const spin = vec2(cos(turn), sin(turn).negate()).toVar()
      const pair = start.element(i).toVar()
      const h = times(pair.xy, spin)
        .add(times(pair.zw, vec2(spin.x, spin.y.negate())))
        .toVar()
      // The water also leans towards each crest, by the same wave a quarter late.
      const late = vec2(h.y.negate(), h.x).toVar()
      const dx = late.mul(k.x.div(size)).toVar()
      const dz = late.mul(k.y.div(size)).toVar()
      const packed = vec4(dx.x.sub(dz.y), dx.y.add(dz.x), h.x.sub(h.y.mul(size)), h.y.add(h.x.mul(size)))
      field.element(i).assign(packed)
    })().compute(N * N)

    const transform = (row: boolean) =>
      Fn(() => {
        const [here, next] = [workgroupArray('vec4', N), workgroupArray('vec4', N)] as unknown as [
          Shade,
          Shade,
        ]
        const mine = int(localId.x).toVar()
        const line = int(workgroupId.x).toVar()
        const slot = row ? line.mul(N).add(mine) : mine.mul(N).add(line)
        here.element(mine).assign(field.element(slot))
        workgroupBarrier()
        for (let stage = 0; stage < STAGES; stage++) {
          const half = 1 << stage
          const [from, to] = stage % 2 ? [next, here] : [here, next]
          // Each worker writes one number, made from two that the last stage left.
          const at = mine.mod(half).toVar()
          const j = mine
            .div(half * 2)
            .mul(half)
            .add(at)
            .toVar()
          const a = from.element(j).toVar()
          const b = from.element(j.add(N / 2)).toVar()
          const turn = float(at)
            .mul(Math.PI / half)
            .toVar()
          const spin = vec2(cos(turn), sin(turn)).toVar()
          const moved = vec4(times(b.xy, spin), times(b.zw, spin)).toVar()
          const first = mine.mod(half * 2).lessThan(half)
          to.element(mine).assign(select(first, a.add(moved), a.sub(moved)))
          workgroupBarrier()
        }
        field.element(slot).assign((STAGES % 2 ? next : here).element(mine))
      })()
        // A group to each line, with no check of the count: nobody may leave early.
        .compute([N, 1, 1] as never, [N])

    const finish = Fn(() => {
      const i = int(instanceIndex).toVar()
      const v = field.element(i).toVar()
      // Where the water is squeezed together it breaks, and the foam stays on.
      const left = foam.element(i)
      const white = max(left.mul(this.lasts), smoothstep(0.2, 0.46, v.w)).toVar()
      left.assign(white)
      textureStore(this.map, ivec2(i.mod(N), i.div(N)), vec4(v.x.mul(CHOP), v.z, v.y.mul(CHOP), white))
    })().compute(N * N)
    return [now, transform(true), transform(false), finish] as unknown as ComputeNode[]
  }

  update(renderer: WebGPURenderer, time: number) {
    this.lasts.value = 0.975 ** (60 * Math.min(0.1, Math.abs(time - (this.time.value as number))))
    this.time.value = time
    renderer.compute(this.steps)
  }
}
