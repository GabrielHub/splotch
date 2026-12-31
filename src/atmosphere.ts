import * as T from 'three'
import {
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  dot,
  exp,
  float,
  Fn,
  If,
  instanceIndex,
  int,
  inverseSqrt,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  screenCoordinate,
  screenSize,
  smoothstep,
  texture,
  texture3D,
  textureStore,
  uniform,
  uniformArray,
  uvec2,
  uvec3,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { Storage3DTexture, type ComputeNode } from 'three/webgpu'
import { look, shown } from './looks.ts'
import type { Game } from './model'
import type { Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'
import { LIGHTS, type SpellLights } from './spellLights'
import { FIELD, sunlight } from './sunlight.ts'

// Periodic, filtered 3D value noise. The two channels move independently
// so the low fog folds in on itself as the wind carries it over the court.
function volume() {
  const n = 64,
    voxels = new Uint8Array(n ** 3 * 2)
  let seed = 0x754cc0de
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed >>> 24
  }
  const smooth = (v: number) => v * v * (3 - 2 * v)
  const a0Arr = new Uint8Array(n),
    a1Arr = new Uint8Array(n),
    uArr = new Float64Array(n)
  function octave(grid: number, amount: number, channel: number) {
    const mask = grid - 1,
      stride = grid / n
    const field = new Uint8Array(grid * grid * grid)
    for (let i = 0; i < field.length; i++) field[i] = random()
    for (let x = 0; x < n; x++) {
      const fx = x * stride,
        a = fx | 0
      a0Arr[x] = a
      a1Arr[x] = (a + 1) & mask
      uArr[x] = smooth(fx - a)
    }
    for (let z = 0; z < n; z++) {
      const fz = z * stride,
        c = fz | 0,
        c1 = (c + 1) & mask,
        w = smooth(fz - c)
      const z0 = c * grid,
        z1 = c1 * grid,
        zOut = z * n
      for (let y = 0; y < n; y++) {
        const fy = y * stride,
          b = fy | 0,
          b1 = (b + 1) & mask,
          v = smooth(fy - b)
        const r00 = (b + z0) * grid,
          r10 = (b1 + z0) * grid,
          r01 = (b + z1) * grid,
          r11 = (b1 + z1) * grid
        let out = 2 * (n * (y + zOut)) + channel
        for (let x = 0; x < n; x++) {
          const a0 = a0Arr[x],
            a1 = a1Arr[x],
            u = uArr[x]
          const s00 = field[r00 + a0],
            v00 = s00 + (field[r00 + a1] - s00) * u
          const s10 = field[r10 + a0],
            v10 = s10 + (field[r10 + a1] - s10) * u
          const s01 = field[r01 + a0],
            v01 = s01 + (field[r01 + a1] - s01) * u
          const s11 = field[r11 + a0],
            v11 = s11 + (field[r11 + a1] - s11) * u
          const top = v00 + (v10 - v00) * v
          const bot = v01 + (v11 - v01) * v
          voxels[out] += amount * (top + (bot - top) * w)
          out += 2
        }
      }
    }
  }
  for (let channel = 0; channel < 2; channel++) {
    octave(4, 0.51, channel)
    octave(8, 0.28, channel)
    octave(16, 0.14, channel)
    octave(32, 0.07, channel)
  }
  const tex = new T.Data3DTexture(voxels, n, n, n)
  tex.format = T.RGFormat
  tex.minFilter = tex.magFilter = T.LinearFilter
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

// How fast the glow of a spell dies out in the air, by the square of its distance.
const FALLOFF = 0.018
const PUFFS = 6
// Half the width of a slice, and how far out of its own size a puff can be seen.
const WIDE = 106
const FRAY = 1.3

const elevationAt = (k: Shade): Shade =>
  k.lessThan(0.34).select(k.mul(64).sub(24), k.sub(0.34).mul(12).sub(2.24))

type Air = {
  eyeAt: Shade
  unproject: Shade
  mist: Shade
  contact: Shade
  elapsed: Shade
  layers: Shade
  boost: Shade
  above: Shade
  plumes: Shade
  low: Shade
  cloud: Shade
  steam: { value: T.Vector4[] }
}

// How much of the screen one cell of the volume covers, and how many there are.
const ACROSS = 160
const DOWN = 90
const SLICES = 10

export const froxelFog = look('froxelFog', {
  title: 'Mist worked out once in a small volume, and not again for each pixel of each slice',
  on: false,
  gpu: true,
  ms: 1.9,
  why: 'It looks the same as the mist drawn slice by slice and costs more.',
})

// Integrate back to front in horizontal slices. From this steep camera the
// ray always crosses slices in the same order. Depth testing stops the
// integral on every solid surface, including animated limbs and debris.
function slices(u: Air, { sources, radiance }: SpellLights, volume: Storage3DTexture) {
  const { layers, above, boost, elapsed, mist, contact } = u
  const { gobo, veil, slant } = sunlight
  const lights = Array.from({ length: LIGHTS }, (_, i): Shade => sources.element(i))
  // What is the same all over a slice: its height, then how deep it is, how far
  // under the court, how thick and by how much steam thickens it.
  const sliceAt = (slice: Shade) => {
    const h0 = elevationAt(slice.div(layers).add(above.mul(0.34)))
    const h1 = elevationAt(slice.add(1).div(layers).add(above.mul(0.34)))
    // Dense sampling near the fight, wider intervals down in the abyss.
    const h = h0.add(h1).mul(0.5)
    // Height and density are constant across a slice. Project the same
    // opening in the mist down every layer along the key light.
    const under = smoothstep(-9, -0.3, h).oneMinus().mul(above.oneMinus())
    const floorLayer = exp(max(0, h.sub(0.15)).mul(-0.94))
    const layer = vec4(
      h1.sub(h0),
      under,
      floorLayer.mul(0.025).add(under.mul(0.03)).add(0.002),
      mix(1, boost, smoothstep(-0.3, 1, h)),
    )
    // Spells light the air for a few metres. Most slices are out of their reach.
    const reached = lights.map((light) => {
      const rise = light.y.sub(h)
      return light.w.greaterThan(0).and(rise.mul(rise).mul(FALLOFF).lessThan(1)).select(1, 0)
    })
    return { h, layer, glow: max(...reached) as Shade }
  }
  const lean = (world: Shade, h: Shade): Shade => world.xz.add(slant.mul(max(h, 0)))
  // Everything here is constant across a slice, so its corners work it out.
  const constant = (value: Shade): Shade => varying(value).setInterpolation(T.InterpolationSamplingType.FLAT)
  const { h, layer: ofSlice, glow: near } = sliceAt(float(instanceIndex))
  const spread = above.mul(-0.79).add(1)
  // Only steam climbs into the top slices, so they are cut down to where it is.
  const corner = float(instanceIndex)
    .lessThan(u.low)
    .select(positionGeometry.xy.mul(spread), positionGeometry.xy.div(WIDE).mul(u.cloud.zw).add(u.cloud.xy))
    .toVar()
  const world = varying(vec3(corner.x, h, corner.y))
  const layer = constant(ofSlice)
  const glow = constant(near)
  const sunlit = varying(lean(world, h))

  const steam = uniformArray(u.steam.value, 'vec4')
  // The color of the air at a point of a slice, and how thick it is. `eye` looks
  // back at the camera from there.
  const thickness = Fn(([world, sunlit, layer, glow, eye]: Shade[]) => {
    const drift = vec3(-0.49, 0.085, 0.32).mul(elapsed).toVar()
    const a = mist
      .sample(vec3(sunlit.add(drift.xz).mul(0.038), elapsed.mul(0.005)))
      .level(0)
      .rg.toVar()
    const b = mist
      .sample(world.sub(drift.mul(0.45)).mul(0.089).add(a.y.mul(0.157)))
      .level(0)
      .rg.toVar()
    const cloudiness = smoothstep(0.31, 0.74, dot(vec4(a, b), vec4(0.48, 0.18, 0.22, 0.12))).toVar()
    const spot = sunlit.div(FIELD).add(0.5).toVar()
    const ao = contact.sample(spot).level(0).r.toVar()
    const beam = smoothstep(0.54, 0.7, a.y.mul(0.84).add(b.y.mul(0.16)))
      .mul(ao)
      .toVar()
    // The same light that falls on the stone hangs in the air above it.
    If(veil.greaterThan(0), () => {
      const open = gobo.sample(spot).level(0).r.toVar()
      beam.assign(beam.mul(open.mul(0.65).add(0.35)).add(open.mul(ao).mul(0.5).mul(layer.y.oneMinus())))
    })
    const density = layer.z.mul(cloudiness).add(layer.y.mul(0.021)).add(beam.mul(0.009)).mul(layer.w).toVar()
    const vapor = float(0).toVar()
    Loop(u.plumes, ({ i }: { i: Shade }) => {
      const puff = steam.element(i).toVar()
      const delta = world.sub(puff.xyz).mul(vec3(1, 1.27, 1))
      const edge = length(delta).div(puff.w).add(a.y.sub(0.5).mul(0.41))
      vapor.addAssign(smoothstep(0.19, 1.08, edge).oneMinus().mul(cloudiness.mul(0.44).add(0.14)))
    })
    density.addAssign(min(vapor, 0.54))
    const shade = mix(sunlight.mist, sunlight.abyss, layer.y).add(sunlight.shaft.mul(beam)).toVar()
    shade.assign(mix(shade, vec3(0.96, 0.94, 1), min(1, vapor.mul(3))))
    shade.mulAssign(ao.mul(0.41).add(0.59))
    If(glow.greaterThan(0), () => {
      // All three lights at once, one in each channel.
      const each = (of: (light: Shade) => Shade): Shade => vec3(...lights.map(of))
      const dx = each((l) => l.x)
        .sub(world.x)
        .toVar()
      const dy = each((l) => l.y)
        .sub(world.y)
        .toVar()
      const dz = each((l) => l.z)
        .sub(world.z)
        .toVar()
      const d = dx.mul(dx).add(dy.mul(dy)).add(dz.mul(dz)).toVar()
      const toward = max(
        0,
        eye.x
          .mul(dx)
          .add(eye.y.mul(dy))
          .add(eye.z.mul(dz))
          .negate()
          .mul(inverseSqrt(max(d, 1e-6))),
      )
      const gain = each((l) => l.w)
        .mul(max(0, d.mul(FALLOFF).oneMinus()))
        .div(d.add(1.18))
        .mul(toward.mul(0.2).add(0.17))
        .toVar()
      const light = [gain.x, gain.y, gain.z]
        .map((g, i): Shade => radiance.element(i).mul(g))
        .reduce((sum, one) => sum.add(one))
        .toVar()
      // Roll hot flashes into the mist without losing the light's hue.
      const energy = max(light.r, max(light.g, light.b))
      shade.addAssign(light.div(energy.mul(0.65).add(1)))
    })
    return vec4(shade, density)
  })
  // The mist is soft, so a few thousand points of the picture know all of it. Each
  // cell looks along its own ray to where that crosses every slice.
  const [eyeAt, unproject] = [u.eyeAt, u.unproject]
  const fill = Fn(() => {
    const i = int(instanceIndex).toVar()
    const cell = vec2(i.mod(ACROSS), i.div(ACROSS).mod(DOWN)).toVar()
    const slice = i.div(ACROSS * DOWN).toVar()
    const st = cell.add(0.5).div(vec2(ACROSS, DOWN)).toVar()
    const far = unproject.mul(vec4(st.x.mul(2).sub(1), st.y.mul(-2).add(1), 1, 1)).toVar()
    const ray = far.xyz.div(far.w).sub(eyeAt).toVar()
    const here = sliceAt(float(slice))
    const t = here.h.sub(eyeAt.y).div(ray.y).toVar()
    const found = vec4(0).toVar()
    If(t.greaterThan(0).and(float(slice).lessThan(layers)), () => {
      const p = eyeAt.add(ray.mul(min(t, 4))).toVar()
      found.assign(thickness(p, lean(p, here.h), here.layer.toVar(), here.glow, normalize(ray.negate())))
    })
    textureStore(volume, uvec3(uvec2(cell), slice), found)
  })().compute(ACROSS * DOWN * SLICES) as unknown as ComputeNode
  const kept = texture3D(volume) as Shade

  const air = Fn(() => {
    const eye = normalize(cameraPosition.sub(world)).toVar()
    const path = layer.x.div(max(0.25, eye.y))
    const seen = vec4(0).toVar()
    If(froxelFog.value.greaterThan(0), () => {
      const cell = vec3(screenCoordinate.xy.div(screenSize), float(instanceIndex).add(0.5).div(SLICES))
      seen.assign(kept.sample(cell).level(0))
    }).Else(() => {
      seen.assign(thickness(world, sunlit, layer, glow, eye))
    })
    return vec4(seen.rgb, exp(seen.a.mul(path).negate()).oneMinus())
  })
  return {
    fill,
    drawing: {
      vertexNode: cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world, 1)),
      fragmentNode: air(),
    },
  }
}

export class Atmosphere {
  private uniforms = {
    eyeAt: uniform(new T.Vector3()),
    unproject: uniform(new T.Matrix4()),
    mist: texture3D(volume()),
    contact: texture(new T.Texture()),
    elapsed: uniform(0),
    layers: uniform(10),
    boost: uniform(1),
    // Over a sea of clouds there is no dark drop to fill, only air above the stone.
    above: uniform(0),
    steam: { value: Array.from({ length: PUFFS }, () => new T.Vector4()) },
    plumes: uniform(0, 'int'),
    // How many slices there are without steam, and the middle and half the size
    // of the patch that steam covers.
    low: uniform(7),
    cloud: uniform(new T.Vector4()),
  }
  readonly root
  private readonly fill: ComputeNode
  constructor(lighting: SpellLights) {
    const volume = new Storage3DTexture(ACROSS, DOWN, SLICES)
    volume.type = T.HalfFloatType
    volume.minFilter = volume.magFilter = T.LinearFilter
    volume.generateMipmaps = false
    const { fill, drawing } = slices(this.uniforms, lighting, volume)
    this.fill = fill
    this.root = new T.InstancedMesh(
      new T.PlaneGeometry(2 * WIDE, 2 * WIDE),
      new Drawn(this.uniforms, {
        ...drawing,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
      }),
      SLICES,
    )
    this.root.frustumCulled = false
    this.root.renderOrder = 5
  }
  update(dt: number, game: Game, contact: T.Texture, high: boolean, above = false) {
    const u = this.uniforms
    u.elapsed.value += dt
    u.contact.value = contact
    u.plumes.value = 0
    let [left, right, back, front] = [Infinity, -Infinity, Infinity, -Infinity]
    for (let i = game.fields.length - 1; i >= 0 && u.plumes.value < PUFFS; i--) {
      const f = game.fields[i]
      if (f.kind !== 'steam' || f.life <= 0) continue
      const progress = 1 - f.life / f.duration
      const size = Math.max(0.04, f.r * Math.min(1, 0.68 + progress, f.life * 2))
      u.steam.value[u.plumes.value++].set(f.x, 0.35 + 1.7 * progress, f.z, size)
      left = Math.min(left, f.x - FRAY * size)
      right = Math.max(right, f.x + FRAY * size)
      back = Math.min(back, f.z - FRAY * size)
      front = Math.max(front, f.z + FRAY * size)
    }
    const total = high ? 10 : 6
    const steamy = u.plumes.value > 0
    const under = above ? (high ? 3 : 2) : 0
    u.layers.value = total
    // The haze up there is too thin for a spell's light to show in it. What it
    // would add is laid into the slices below.
    u.low.value = (high ? 7 : 4) - under
    this.root.count = steamy ? total - under : u.low.value
    if (steamy)
      u.cloud.value.set((left + right) / 2, (back + front) / 2, (right - left) / 2, (front - back) / 2)
    u.above.value = above ? 1 : 0
    u.boost.value = high ? 1.12 : 1.14
  }
  // Once the camera is where it will be for this frame.
  render(renderer: Renderer, camera: T.Camera) {
    if (!this.root.visible || !shown(froxelFog)) return
    const { eyeAt, unproject } = this.uniforms
    eyeAt.value.setFromMatrixPosition(camera.matrixWorld)
    unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    renderer.compute(this.fill)
  }
}
