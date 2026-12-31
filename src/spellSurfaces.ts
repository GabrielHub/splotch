import * as T from 'three'
import {
  attribute,
  bool,
  Break,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  Discard,
  dot,
  exp,
  float,
  Fn,
  fract,
  fwidth,
  If,
  int,
  length,
  Loop,
  max,
  mix,
  normalize,
  positionGeometry,
  pow,
  screenCoordinate,
  sin,
  smoothstep,
  sqrt,
  texture,
  texture3D,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { NodeMaterial } from 'three/webgpu'
import { floorOn } from './floorCast'
import { grainOr } from './blueNoise.ts'
import { bulk } from './bulk.ts'
import { flat, KEY, Stamped, standing, tinted } from './floorMarks'
import { family, type Footprint } from './footprint'
import { contour, FAMILIES, halftone, plates } from './inkShaders'
import { look, shown } from './looks.ts'
import { penWeight } from './resolution'
import { LOCAL_INK } from './layers'
import { onScreen, type Shade } from './shade'
import { type Backdrop, waterShader } from './water'

// A small, tileable volume shared by all plumes. Packing octaves here keeps
// the cost of sampling smoke independent of the number of noise layers.
function densityMap() {
  const size = 64,
    cells = size ** 3
  const data = new Uint8Array(cells * 4)
  let seed = 4729
  const lArr = new Int32Array(size),
    rArr = new Int32Array(size),
    uArr = new Float32Array(size)
  for (let layer = 0; layer < 4; layer++) {
    const n = 4 << layer,
      mask = n - 1,
      stride = n / size
    const points = new Float32Array(n * n * n)
    for (let k = 0; k < points.length; k++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      points[k] = seed * (255 / 4294967296)
    }
    for (let x = 0; x < size; x++) {
      const fx = x * stride,
        left = fx | 0,
        t = fx - left
      lArr[x] = left
      rArr[x] = (left + 1) & mask
      uArr[x] = t * t * (3 - 2 * t)
    }
    for (let z = 0; z < size; z++) {
      const fz = z * stride,
        i = fz | 0,
        tz = fz - i,
        w = tz * tz * (3 - 2 * tz)
      const z0 = i * n,
        z1 = ((i + 1) & mask) * n,
        zOut = z * size
      for (let y = 0; y < size; y++) {
        const fy = y * stride,
          j = fy | 0,
          ty = fy - j,
          v = ty * ty * (3 - 2 * ty)
        const a = (z0 + j) * n,
          b = (z0 + ((j + 1) & mask)) * n,
          c = (z1 + j) * n,
          d = (z1 + ((j + 1) & mask)) * n
        let out = (zOut + y) * size * 4 + layer
        for (let x = 0; x < size; x++) {
          const left = lArr[x],
            right = rArr[x],
            u = uArr[x]
          const pa = points[a + left],
            va = pa + (points[a + right] - pa) * u
          const pb = points[b + left],
            vb = pb + (points[b + right] - pb) * u
          const pc = points[c + left],
            vc = pc + (points[c + right] - pc) * u
          const pd = points[d + left],
            vd = pd + (points[d + right] - pd) * u
          const ab = va + (vb - va) * v
          const cd = vc + (vd - vc) * v
          data[out] = (ab + (cd - ab) * w + 0.5) | 0
          out += 4
        }
      }
    }
  }
  const tex = new T.Data3DTexture(data, size, size, size)
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping
  tex.minFilter = tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

const OCTAVES = vec4(0.38, 0.3, 0.205, 0.115)
const SUN = vec3(-0.42, 0.84, 0.34)

// In a crowd only the flat flames are drawn. The bodies behind them used to vanish
// and come back from one frame to the next. Now they break up into dots.
export const dotFade = look('dotFade', {
  title: 'Flames that break up into dots when a crowded floor drops their bodies',
  on: true,
  free: true,
  ms: 0,
})
// How much of the bodies is there, from 0 to 1.
const whole = uniform(1)

// A ball of fire, smoke or steam. `eye` and `vertex` are where the camera and
// the surface are, with the ball as the unit. `phase` holds its age, its heat,
// what is left of it and a number of its own. A heat of 2 is a burning field and
// 3 a lamp, which burns on whatever the crowd. `center` and `size` put the ball
// back in the world, to ask what stands in it.
export const cloud = (volume: Shade) => {
  const gasAt = (p: Shade): Shade => volume.sample(p).level(0)
  return Fn(([eye, vertex, dye, phase, center, size, holds]: Shade[]) => {
    const ray = normalize(vertex.sub(eye)).toVar()
    const mid = eye.sub(ray.mul(dot(ray, eye))).toVar()
    const h = dot(mid, mid).oneMinus().toVar()
    Discard(h.lessThanEqual(0))
    const { x: age, y: heat, z: left, w: seed } = phase
    // Cooling explosions cross zero. Steam and sustained fires are separate
    // modes outside the temperature range of a cooling blast.
    const mist = heat.lessThanEqual(-1.5).toVar()
    const fire = heat.greaterThan(1.5).toVar()
    const steps = mist.select(int(11), int(9)).toVar()
    const span = sqrt(h).toVar()
    const stride = span.mul(2).div(float(steps)).toVar()
    // A stable sub-step offset breaks up banding along grazing rays.
    // Printed plates need clean edges, so only steam is dithered.
    const woven = fract(fract(dot(onScreen, vec2(0.06711, 0.0058388))).mul(52.982))
    const grain = grainOr(screenCoordinate.xy, woven)
    const jitter = mist.select(grain.mul(0.44).add(0.28), 0.5)
    const p = mid.sub(ray.mul(span.sub(jitter.mul(stride)))).toVar()
    const advection = vec3(
      seed.mul(0.171),
      seed.mul(0.057).sub(age.mul(fire.select(0.82, 0.52))),
      seed.mul(0.093),
    ).toVar()
    const scale = fire.select(vec3(0.62, 0.38, 0.62), vec3(age.mul(0.14).add(0.615))).toVar()
    const shift = vec3(0, age.mul(-0.14), age.mul(0.08)).toVar()
    const ext = stride.mul(mist.select(1.78, 4.1)).toVar()
    const result = vec4(0).toVar()
    const burning = float(0).toVar(),
      relief = float(0).toVar(),
      lit = float(0.65).toVar()
    const shadowStep = bool(true).toVar()
    // Nothing is seen past the first solid thing in the way, and the smoke thins
    // out on its way there.
    const wall = float(9).toVar()
    If(holds.greaterThan(0), () => {
      const from = mid.sub(ray.mul(span)).mul(size).add(center)
      wall.assign(
        bulk
          .reach(from, ray.mul(span.mul(2)).mul(size))
          .mul(span)
          .mul(2),
      )
    })
    const gone = jitter.mul(stride).toVar()
    Loop(steps, () => {
      const room = smoothstep(-0.04, 0.3, wall.sub(gone)).toVar()
      If(room.lessThan(0.02), () => {
        Break()
      })
      gone.addAssign(stride)
      const dist = length(p).toVar()
      const q = p.mul(scale).add(advection).toVar()
      const warp = gasAt(q).toVar()
      const warped = q.mul(1.34).add(warp.rgb.mul(0.147)).add(shift).toVar()
      const gas = gasAt(warped).toVar()
      const n = dot(gas, OCTAVES).sub(0.5).toVar()
      const edge = n.mul(0.86).add(warp.r.sub(0.5).mul(0.29)).sub(dist).add(0.77)
      const density = smoothstep(-0.11, 0.14, edge).mul(room).toVar()
      If(density.greaterThan(0.001), () => {
        // Estimate self-shadow toward the sun every other dense step.
        If(shadowStep, () => {
          const cover = dot(gasAt(warped.add(SUN.mul(0.14))).sub(gas), OCTAVES)
          const thick = cover.mul(2.3).add(0.39).sub(dot(p, SUN).mul(0.71))
          lit.assign(exp(max(0, thick).mul(-2.5)))
        })
        shadowStep.assign(shadowStep.not())
        const vapour = mix(vec3(0.41, 0.48, 0.61), vec3(1.08), lit)
        const k = heat
          .add(n.mul(1.17))
          .add(gas.a.sub(0.5).mul(0.41))
          .sub(dist.mul(0.57))
          .sub(p.y.mul(0.27))
          .toVar()
        If(fire, () => {
          // Rising fuel thins into curling filaments, then soot. Warp the
          // column in 3D before taking the distance to the flame axis.
          const rise = p.y.mul(0.5).add(0.5).toVar()
          const axis = p.xz.add(warp.rg.sub(0.5).mul(rise.mul(0.73).add(0.48)))
          k.assign(
            n
              .mul(1.46)
              .add(gas.b.sub(0.5).mul(0.53))
              .sub(rise.mul(1.63))
              .sub(length(axis).mul(1.08))
              .add(1.51),
          )
          density.mulAssign(mix(0.24, 1, smoothstep(-0.08, 0.19, k)))
        })
        const c = vapour.add(dye.mul(lit.mul(0.18).add(0.05)))
        const opacity = exp(ext.mul(density).negate()).oneMinus().mul(result.a.oneMinus()).toVar()
        result.addAssign(vec4(c, 1).mul(opacity))
        burning.addAssign(k.mul(opacity))
        relief.addAssign(lit.mul(opacity))
        If(result.a.greaterThan(0.976), () => {
          Break()
        })
      })
      p.addAssign(ray.mul(stride))
    })
    If(mist, () => {
      result.mulAssign(left)
    }).Else(() => {
      // Flatten the fireball into ink. Soot takes two tones of shadow, and the
      // key line falls where the gas thins out or burns through the soot.
      const mass = max(0.001, result.a).toVar()
      relief.divAssign(mass)
      // Tear holes in the smoke as it thins so it never hides a fight for long.
      const thin = smoothstep(fire.select(0.04, 0.14), fire.select(0.5, 0.62), left).oneMinus()
      const gap = dot(gasAt(mid.mul(0.62).add(advection)), vec4(0.34, 0.33, 0.2, 0.13)).sub(0.36)
      const cover = result.a
        .sub(0.36)
        .sub(thin.mul(gap.mul(2.3).add(0.62)))
        .toVar()
      const dots = halftone(onScreen.div(penWeight.mul(7))).toVar()
      cover.subAssign(fire.and(heat.lessThan(2.5)).select(whole.oneMinus(), 0).mul(dots.mul(0.45).add(0.75)))
      Discard(cover.lessThan(-0.1))
      const w = clamp(fwidth(relief), 0.01, 0.1).toVar()
      const tone = relief.add(dots.mul(0.06)).toVar()
      const dark = mix(KEY, vec3(0.2, 0.16, 0.235), smoothstep(w.negate(), w, tone.sub(0.3)))
      const soot = mix(dark, vec3(0.47, 0.42, 0.46), smoothstep(w.negate(), w, tone.sub(0.62)))
      const flame = fire.select(0.24, 0.34).add(burning.div(mass).mul(0.95)).toVar()
      const edge = clamp(fwidth(flame), 0.01, 0.1).toVar()
      const burnt = mix(soot, plates(flame, dots), smoothstep(edge.negate(), edge, flame.sub(0.03)))
      const rim = clamp(fwidth(cover).mul(0.7), 0.01, 0.12).toVar()
      const c = mix(KEY, burnt, smoothstep(rim.negate(), rim, cover.sub(0.13)))
      result.assign(
        vec4(c, 1)
          .mul(smoothstep(rim.negate(), rim, cover))
          .mul(smoothstep(0, 0.25, left)),
      )
    })
    return result
  })
}
function cloudNodes(volume: Shade): Partial<NodeMaterial> {
  const center = standing.element(3).xyz
  const size = vec3(standing.element(0).x, standing.element(1).y, standing.element(2).z)
  const place = center.add(size.mul(positionGeometry))
  return {
    vertexNode: cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(place, 1)),
    fragmentNode: cloud(volume)(
      varying(cameraPosition.sub(center).div(size)),
      varying(positionGeometry),
      varying(tinted),
      varying(attribute('state', 'vec4')),
      flat(center),
      flat(size),
      flat(bulk.holds(center, size)),
    ),
  }
}

// One annular grid, bent in the vertex shader into a breaking wave or a
// fast-moving pressure front. `state` is the same as the phase of a cloud.
export const billow = Fn(([at, state, cut]: [Shade, Shade, Shade]) => {
  const { x: age, y: water, w: seed } = state
  const v = at.y
  const a = at.x.mul(6.2831853).add(seed).toVar()
  const peaks = sin(a.mul(5).add(age.mul(1.5)))
    .mul(0.12)
    .add(cos(a.mul(13).sub(age)).mul(0.09))
    .add(sin(a.mul(27).add(v.mul(2))).mul(0.05))
    .toVar()
  const curl = a
    .mul(11)
    .add(sin(a.mul(4)).mul(2.1))
    .add(age.mul(2))
  const spume = pow(sin(curl).mul(0.5).add(0.5), 3)
  const tip = v.mul(v).toVar()
  const angle = a.add(age.mul(0.48)).sub(v.mul(0.14)).sub(tip.mul(0.087)).toVar()
  const surge = v
    .mul(0.115)
    .add(tip.mul(0.18))
    .add(peaks.mul(0.32))
    .add(sin(a.mul(3)).mul(0.044))
    .add(0.66)
  const crest = sin(v.mul(2.16)).mul(peaks.add(spume.mul(0.39)).add(0.66))
  const front = v.mul(0.39).add(peaks.mul(0.06)).add(0.64)
  const wall = sin(v.mul(3.14159)).mul(peaks.add(0.7))
  const dry = water.lessThan(0.5).toVar()
  const radius = dry.select(front, surge).mul(contour(cut, angle)).toVar()
  return vec3(sin(angle).mul(radius), dry.select(wall, crest), cos(angle).mul(radius))
})
// Heights follow the same map as the floor.
export const rolled = (elevation: Shade) => {
  const { floorAt } = floorOn(elevation)
  return Fn(([matrix, local]: [Shade, Shade]) => {
    const world = matrix.mul(vec4(local, 1)).xyz.toVar()
    return world.add(vec3(0, floorAt(world.xz), 0))
  })
}

export const sheet = (flow: Shade, backdrop: Backdrop['uniforms']) => {
  const { airborne, swell } = waterShader(backdrop)
  return Fn(([world, dye, phase, coord]: [Shade, Shade, Shade, Shade]) => {
    const age = phase.x
    const v = coord.y
    const st = vec2(coord.x.mul(8).add(phase.w), v.mul(0.82).sub(age.mul(0.85))).toVar()
    const bend = flow.sample(st.mul(0.5)).r.sub(0.5).toVar()
    const broad = flow.sample(st.add(vec2(bend.mul(0.36), age.mul(0.33)))).toVar()
    const fine = flow.sample(st.mul(vec2(2, 1.37)).add(bend.mul(0.64))).toVar()
    const foam = broad.g.mul(broad.g).mul(0.7).add(fine.g.mul(fine.g).mul(0.3)).toVar()
    const n = normalize(cross(dFdx(world), dFdy(world))).toVar()
    const view = normalize(cameraPosition.sub(world)).toVar()
    const rim = pow(dot(view, n).abs().oneMinus(), 2).toVar()
    const c = vec3(0).toVar(),
      alpha = float(0).toVar()
    If(phase.y.greaterThan(0.5), () => {
      const { slope } = swell(
        vec2(world.x.add(world.z.mul(0.4)), world.y.mul(1.6).sub(age.mul(5))),
        float(0),
        age.mul(4),
      )
      const facing = dot(n, view).lessThan(0).select(n.negate(), n)
      const chop = slope.mul(1.8).toVar()
      const lean = normalize(facing.add(vec3(chop.x, chop.y.mul(0.6), chop.x.mul(-0.51))))
      const crest = smoothstep(0.45, 0.94, v.add(broad.r.sub(0.5).mul(0.55)))
      const holes = smoothstep(0.25, 0.69, fine.r.add(broad.r.sub(0.5).mul(0.5))).toVar()
      // Solid at the foot, then sheets with holes, then nothing but spray.
      const white = clamp(
        foam.mul(v.mul(0.7).add(0.18)).add(crest.mul(holes).mul(0.62)).add(rim.mul(0.12)),
        0,
        1,
      )
      const water = airborne(lean, view, dye, v.mul(-0.62).add(0.95), white).toVar()
      c.assign(water.rgb)
      alpha.assign(
        water.a
          .mul(smoothstep(0, 0.1, v))
          .mul(mix(1, holes, smoothstep(0.3, 0.75, v)))
          .mul(smoothstep(0.57, 0.99, v).mul(holes.oneMinus()).oneMinus())
          .mul(smoothstep(0.93, 1, v).oneMinus()),
      )
    }).Else(() => {
      const lip = pow(max(0, v.sub(0.8).abs().oneMinus()), 18).toVar()
      c.assign(mix(dye, vec3(1), lip.mul(0.53).add(0.28)))
      alpha.assign(
        broad.r
          .mul(0.7)
          .add(0.34)
          .mul(rim.mul(0.22).add(lip.mul(0.84)).add(foam.mul(0.21)))
          .mul(sin(v.mul(3.14159))),
      )
    })
    return vec4(c.mul(alpha), alpha).mul(phase.z)
  })
}
function sheetNodes(elevation: Shade, flow: Shade, backdrop: Backdrop['uniforms']): Partial<NodeMaterial> {
  const state: Shade = attribute('state', 'vec4')
  const world = varying(rolled(elevation)(standing, billow(uv(), state, attribute('cut', 'vec4'))))
  return {
    vertexNode: cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world, 1)),
    fragmentNode: sheet(flow, backdrop)(world, varying(tinted), varying(state), varying(uv())),
  }
}

function batch(
  geometry: T.BufferGeometry,
  uniforms: Record<string, unknown>,
  nodes: Partial<NodeMaterial>,
  size: number,
  sheet = false,
) {
  const mesh = new T.InstancedMesh(
    geometry,
    new Stamped(uniforms, {
      ...nodes,
      depthWrite: false,
      transparent: true,
      premultipliedAlpha: true,
      // A wave or a column of flame can rise in front of a whole fighter.
      // Keep the local silhouette, with sparks, smoke and light still on it.
      stencilWrite: true,
      stencilFunc: T.NotEqualStencilFunc,
      stencilRef: LOCAL_INK,
      side: sheet ? T.DoubleSide : T.FrontSide,
      forceSinglePass: true,
    }),
    size,
  )
  const data = new T.InstancedBufferAttribute(new Float32Array(4 * size), 4)
  const cuts = sheet ? new T.InstancedBufferAttribute(new Float32Array(4 * size), 4) : undefined
  geometry.setAttribute('state', data)
  if (cuts) geometry.setAttribute('cut', cuts)
  mesh.frustumCulled = false
  mesh.renderOrder = sheet ? 8 : 9
  const transform = new T.Matrix4(),
    colors = new Map<string, T.Color>()
  mesh.setColorAt(0, new T.Color())
  mesh.count = 0
  mesh.visible = false
  return {
    mesh,
    emit(
      x: number,
      y: number,
      z: number,
      r: number,
      h: number,
      dye: string,
      age: number,
      heat: number,
      fade: number,
      seed: number,
      shape?: Footprint,
    ) {
      if (fade < 0.008 || r < 0.03 || h < 0.01 || mesh.count === size) return
      const i = mesh.count++
      let c = colors.get(dye)
      if (!c) colors.set(dye, (c = new T.Color(dye)))
      mesh.setMatrixAt(i, transform.makeScale(r, h, r).setPosition(x, y, z))
      mesh.setColorAt(i, c)
      data.setXYZW(i, age, heat, Math.min(1, fade), seed % 431)
      if (shape && cuts)
        cuts.setXYZW(i, shape.x, shape.z, FAMILIES.indexOf(family(shape.spell)), shape.turn ?? 0)
    },
    flush() {
      const n = mesh.count
      mesh.visible = n > 0
      if (n) {
        mesh.instanceMatrix.clearUpdateRanges()
        mesh.instanceMatrix.addUpdateRange(0, n * 16)
        mesh.instanceColor!.clearUpdateRanges()
        mesh.instanceColor!.addUpdateRange(0, n * 3)
        data.clearUpdateRanges()
        data.addUpdateRange(0, n * 4)
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = data.needsUpdate = true
        if (cuts) {
          cuts.clearUpdateRanges()
          cuts.addUpdateRange(0, n * 4)
          cuts.needsUpdate = true
        }
      }
    },
  }
}
export class SpellSurfaces {
  // Whether any of the fronts is a wave.
  private wet = false
  private elevation = texture(new T.Texture())
  private volume = texture3D(densityMap())
  readonly fronts
  readonly clouds = batch(
    new T.IcosahedronGeometry(1.072, 1),
    { volume: this.volume, pen: penWeight },
    cloudNodes(this.volume),
    24,
  )
  constructor(root: T.Group, flow: Shade, backdrop: Backdrop) {
    this.fronts = batch(
      new T.PlaneGeometry(1, 1, 64, 8),
      { flow, elevation: this.elevation, ...backdrop.uniforms },
      sheetNodes(this.elevation, flow, backdrop.uniforms),
      48,
      true,
    )
    this.fronts.mesh.onBeforeRender = backdrop.before(() => this.wet)
    root.add(this.fronts.mesh, this.clouds.mesh)
  }
  // How far the bodies of the flames are drawn. `wanted` says whether there is
  // room for them now.
  body(wanted: boolean, dt: number) {
    const to = Number(wanted)
    whole.value = shown(dotFade)
      ? T.MathUtils.clamp(whole.value + Math.sign(to - whole.value) * dt * 2.6, 0, 1)
      : to
    return whole.value > 0
  }
  begin(elevation: T.Texture) {
    this.elevation.value = elevation
    this.fronts.mesh.count = this.clouds.mesh.count = 0
    this.wet = false
  }
  plume(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    c: string,
    age: number,
    heat: number,
    fade: number,
    seed: number,
  ) {
    this.clouds.emit(x, y, z, r, h, c, age, heat, fade, seed)
  }
  sheet(
    shape: Footprint,
    scale: number,
    h: number,
    c: string,
    age: number,
    water: boolean,
    fade: number,
    seed: number,
  ) {
    const { x, z, r } = shape
    if (water) this.wet = true
    this.fronts.emit(x, 0.095, z, r * scale, h, c, age, water ? 1 : 0, fade, seed, shape)
  }
  end() {
    this.fronts.flush()
    this.clouds.flush()
  }
}
