import * as T from 'three'
import {
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cross,
  dFdx,
  dFdy,
  Discard,
  dot,
  float,
  Fn,
  fwidth,
  length,
  max,
  min,
  mix,
  modelViewMatrix,
  normalize,
  positionGeometry,
  pow,
  reflect,
  sin,
  smoothstep,
  sqrt,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'

import type { Actor, Game } from '../model'
import { school, RECIPES, type Spell } from '../model'

import { leafMaterial, sprig } from '../sprig'
import { onPaving } from '../floorCast'
import { Stamped, standing, tinted } from '../floorMarks'
import { Magic } from '../magic'
import type { Shade } from '../shade'
import { film, rainbow } from '../shine'
import { SpellMap } from '../spellMap'
import { type Backdrop, waterShader } from '../water'

export const tau = Math.PI * 2
export const up = new T.Vector3(0, 1, 0),
  axis = new T.Vector3(),
  pos = new T.Vector3()
const matrix = new T.Matrix4(),
  scale = new T.Vector3(),
  tint = new T.Color()
export const rot = new T.Quaternion()
const normal = new T.Quaternion()
const colorCache = new Map<string, T.Color>()

export function colorOf(hex: string): T.Color {
  let c = colorCache.get(hex)
  if (!c) {
    c = new T.Color(hex)
    colorCache.set(hex, c)
  }
  return c
}

export const hash = (i: number) => {
  const n = Math.sin(417.7 * i + 3.82) * 41938.31
  return n - Math.floor(n)
}
export const saturate = (n: number) => Math.max(0, Math.min(1, n))

export const ink = (s: Spell) => RECIPES[s].color
export const element = (s: Spell) => school(s)
// Keep the charge and release anchored to the same place on the fighter.
export const palmReach = 0.86
export const palmHeight = 1.15
export const glyphRadius = (heavy: boolean, charge: number) => (heavy ? 2.4 : 1.77) * (0.63 + charge * 0.37)
export const glyphOpacity = (charge: number) => (0.45 + charge * 0.55) * saturate(charge * 10)
export const brush = (s: Spell) => {
  const family = element(s)
  if (family === 'flame' || family === 'meteor') return 'fire'
  if (family === 'tide' || family === 'frost') return 'wave'
  if (family === 'vine') return 'leaf'
  return 'beam'
}
export const pale = '#fffde4'
export const alert = '#ff124e'
// Cracked plating, and the opening it leaves.
export const exposed = '#ffe100'
export const plating = '#c9cfe6'
export const path = Array.from({ length: 25 }, () => new T.Vector3())
// Branches and the main arc are assembled in the same call. They must not
// point at the same vectors or a late fork drags the start of the trunk.
export const segment = Array.from({ length: 10 }, () => new T.Vector3())
const channel = Array.from({ length: 49 }, () => new T.Vector3())

class Batch extends T.InstancedMesh {
  constructor(geo: T.BufferGeometry, mat: T.Material, size = 256) {
    super(geo, mat, size)
    this.frustumCulled = false
    this.count = 0
    this.setColorAt(0, tint)
    this.visible = false
  }
  put(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, orient = normal) {
    if (this.count >= this.instanceMatrix.count) return
    matrix.compose(pos.set(x, y, z), orient, scale.set(sx, sy, sz))
    this.setMatrixAt(this.count, matrix)
    this.setColorAt(this.count++, colorOf(color))
  }
  flush() {
    const count = this.count
    this.visible = count > 0
    if (count === 0) return
    this.instanceMatrix.clearUpdateRanges()
    this.instanceMatrix.addUpdateRange(0, count * 16)
    this.instanceMatrix.needsUpdate = true
    const ic = this.instanceColor!
    ic.clearUpdateRanges()
    ic.addUpdateRange(0, count * 3)
    ic.needsUpdate = true
  }
}
// A coin on edge, with a milled rim. The drop in its middle is a second piece,
// so each can have its own color.
const milled = new T.LatheGeometry(
  [
    [0, -0.07],
    [0.78, -0.07],
    [0.82, -0.13],
    [1, -0.13],
    [1, 0.13],
    [0.82, 0.13],
    [0.78, 0.07],
    [0, 0.07],
  ].map(([r, y]) => new T.Vector2(r, y)),
  18,
).rotateX(Math.PI / 2)
const inkdrop = new T.CylinderGeometry(0.46, 0.46, 0.2, 10).rotateX(Math.PI / 2).scale(0.82, 1.1, 1)
const flat = new T.MeshBasicMaterial({ side: T.DoubleSide, depthWrite: false })
const printed = (opacity = 1) =>
  new T.MeshBasicMaterial({ side: T.DoubleSide, transparent: true, opacity, depthWrite: false, fog: false })
// Drawn only where something stands in front of it.
const through = printed(0.6)
through.depthFunc = T.GreaterDepth
// The rim itself lies on the stone, so stone in the way doesn't count.
Object.assign(through, onPaving, { depthTest: true, stencilFunc: T.NotEqualStencilFunc })
export const fanAngle = Math.acos(0.23)
const band = (w: number) => new T.RingGeometry(1 - w, 1, 80).rotateX(Math.PI / 2)

// Beads of water. Each bends the court behind it and carries one highlight.
function beads(backdrop: Backdrop['uniforms']) {
  const { airborne } = waterShader(backdrop)
  const p = varying(standing.mul(vec4(positionGeometry, 1)).xyz)
  const [x, y, z] = [0, 1, 2].map((i): Shade => standing.element(i).xyz)
  const n = positionGeometry.div(vec3(dot(x, x), dot(y, y), dot(z, z)))
  const facing = varying(x.mul(n.x).add(y.mul(n.y)).add(z.mul(n.z)))
  return new Stamped(backdrop, {
    transparent: true,
    vertexNode: cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(p, 1)),
    fragmentNode: Fn(([world, normal, shade]: [Shade, Shade, Shade]) =>
      vec4(
        airborne(normalize(normal), normalize(cameraPosition.sub(world)), shade, float(0.5), float(0)).rgb,
        1,
      ),
    )(p, facing, varying(tinted)),
  })
}

// Bubbles of air, which are all edge: clear in the middle, bright round the
// rim, with an ink line that keeps them off a pale floor.
const bubble = Fn(([at, shade, place]: Shade[]) => {
  const r = length(at).toVar()
  const soft = fwidth(r).toVar()
  const body = smoothstep(soft.oneMinus(), soft.add(1), r).oneMinus().toVar()
  Discard(body.lessThanEqual(0))
  const line = smoothstep(soft.negate().add(0.93), soft.add(0.93), r).toVar()
  const rim = smoothstep(0.5, 0.93, r).toVar()
  // Light comes in at the top left and pools at the bottom right.
  const spot = length(at.sub(vec2(-0.38, 0.42)).mul(vec2(1, 1.25)))
  const glint = smoothstep(soft.negate().add(0.13), soft.add(0.13), spot).oneMinus().toVar()
  const pool = smoothstep(0.62, 0.72, r)
    .mul(smoothstep(0.8, 0.86, r).oneMinus())
    .mul(smoothstep(0.55, 0.85, dot(at.div(max(r, 0.001)), vec2(0.68, -0.73))))
    .toVar()
  const color = mix(shade, vec3(1), max(glint, pool)).toVar()
  const cover = max(rim.mul(rim).mul(0.5).add(0.07), max(glint, pool.mul(0.9))).toVar()
  // The skin drains to the bottom and slides about, so its colors run in bands.
  const slide = sin(
    at.x
      .mul(3.1)
      .add(sin(at.y.mul(4.3).add(place.x)).mul(1.4))
      .add(place.y.mul(1.7)),
  )
  const hues = rainbow(sqrt(max(0, r.mul(r).oneMinus())), slide.mul(85).sub(at.y.mul(150)).add(430))
  const shows = film.value
    .mul(smoothstep(0.25, 0.8, r))
    .mul(max(glint, pool).oneMinus())
    .toVar()
  color.assign(mix(color, hues.mul(1.15), shows.mul(0.8)))
  cover.assign(max(cover, shows.mul(0.55)))
  return vec4(mix(color, vec3(0.05, 0.13, 0.2), line), body.mul(mix(cover, 0.72, line)))
})
// Each faces the eye.
function bubbles() {
  const at = positionGeometry.xy
  const middle = modelViewMatrix.mul(vec4(standing.element(3).xyz, 1))
  const reach = at.mul(vec2(length(standing.element(0).xyz), length(standing.element(1).xyz)))
  return new Stamped(
    {},
    {
      transparent: true,
      depthWrite: false,
      vertexNode: cameraProjectionMatrix.mul(middle.add(vec4(reach, 0, 0))),
      fragmentNode: bubble(varying(at), varying(tinted), varying(standing.element(3).xyz)),
    },
  )
}

// Frost facets use view-dependent highlights without blowing out under
// the point lights that accompany a simultaneous group of impacts.
const frost = Fn(([seen, shade, local]: [Shade, Shade, Shade]) => {
  const normal = normalize(cross(dFdx(seen), dFdy(seen))).toVar()
  const eye = normalize(seen.negate()).toVar()
  const rim = pow(dot(normal, eye).clamp(0, 1).oneMinus(), 3)
  const sky = reflect(eye.negate(), normal).y.mul(0.5).add(0.5).toVar()
  const edge = min(local.x.abs(), local.z.abs()).toVar()
  const bevel = smoothstep(0, 0.055, edge).oneMinus()
  const striae = pow(
    sin(local.y.mul(33).add(local.x.mul(13)).sub(local.z.mul(7)))
      .mul(0.5)
      .add(0.5),
    8,
  )
  const glow = sky
    .mul(0.37)
    .add(smoothstep(0.44, 0.57, sky).mul(0.34))
    .add(0.22)
  const shine = bevel.mul(0.46).add(rim.mul(0.45)).add(striae.mul(0.11)).add(max(local.y, 0).mul(0.37))
  const glass = mix(shade.mul(vec3(0.16, 0.4, 0.63)), shade, glow).add(vec3(0.6, 0.86, 1).mul(shine))
  return vec4(mix(vec3(0.035, 0.08, 0.23), glass, smoothstep(0, 0.04, edge)), 1)
})
function ice() {
  const seen = modelViewMatrix.mul(standing).mul(vec4(positionGeometry, 1)).xyz
  return new Stamped(
    {},
    {
      vertexNode: cameraProjectionMatrix.mul(vec4(seen, 1)),
      fragmentNode: frost(varying(seen), varying(tinted), varying(positionGeometry)),
    },
  )
}

export type Glow = { x: number; z: number; intensity: number; color: T.Color }
const GLOWS = 26

export class EffectDraw {
  root = new T.Group()

  clock = 0
  high = true
  // Whether the flames of a field have a body behind them. A crowded floor
  // keeps its sprites for what a player has to read.
  bodied = true
  self = ''
  couch = false
  magic = new Magic(this.root)
  actorById = new Map<string, Actor>()

  age = 0

  ring = new Batch(band(0.05), flat)
  core = new Batch(new T.IcosahedronGeometry(1, 1), new T.MeshBasicMaterial(), 680)
  drops = new Batch(new T.IcosahedronGeometry(1, 2), beads(this.magic.backdrop.uniforms), 680)
  bubbles = new Batch(new T.PlaneGeometry(2.2, 2.2), bubbles(), 420)
  star = new Batch(new T.OctahedronGeometry(1), flat, 2400)
  // Wet paint and slime, cut like the slimes themselves.
  goo = new Batch(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshPhongMaterial({ shininess: 90, specular: '#b8b8b8', flatShading: true }),
    720,
  )
  chip = new Batch(new T.DodecahedronGeometry(1), new T.MeshLambertMaterial({ flatShading: true }), 380)
  // Blocks of metal type, thrown up by the Hellbox.
  type = new Batch(new T.BoxGeometry(), new T.MeshLambertMaterial({ flatShading: true }), 560)
  coin = new Batch(
    milled,
    new T.MeshPhongMaterial({ flatShading: true, shininess: 40, specular: 0x8a6a30, emissive: 0x4a2c08 }),
    160,
  )
  pip = new Batch(inkdrop, new T.MeshBasicMaterial(), 160)
  ice = new Batch(new T.OctahedronGeometry(1), ice(), 540)
  foliage = leafMaterial(() => this.clock)
  grasses = new Batch(sprig(false), this.foliage, 520)
  flowers = new Batch(sprig(true), this.foliage, 180)
  crystal = new Batch(
    new T.OctahedronGeometry(1),
    new T.MeshPhongMaterial({ shininess: 65, flatShading: true }),
    540,
  )
  beam = new Batch(new T.CylinderGeometry(1, 1, 1, 4), flat, 320)
  // Notation is printed over every spell on the floor. Only solid things hide it.
  sheet = {
    halo: new Batch(new T.IcosahedronGeometry(1, 2), printed(), 64),
    edge: new Batch(new T.BoxGeometry(), printed(), 160),
    head: new Batch(new T.IcosahedronGeometry(1, 2), printed(), 64),
    rule: new Batch(new T.BoxGeometry(), printed(), 160),
    hidden: new Batch(band(0.11), through, 32),
  }
  all = [
    this.ring,
    this.core,
    this.goo,
    this.drops,
    this.bubbles,
    this.star,
    this.beam,
    this.chip,
    this.type,
    this.coin,
    this.pip,
    this.ice,
    this.crystal,
    this.grasses,
    this.flowers,
    ...Object.values(this.sheet),
  ]
  lights: T.PointLight[]
  // Every light a spell asked for of late. The scene has three real ones. The
  // Lamp House draws all of these into its picture of the light.
  readonly glows: Glow[] = []
  // The same for every other floor, with whole lines among them.
  readonly spells = new SpellMap()

  constructor(lights?: T.PointLight[]) {
    this.grasses.castShadow = this.flowers.castShadow = true
    this.lights = lights ?? Array.from({ length: 3 }, () => new T.PointLight(0xffffff, 0, 10, 1.62))
    this.root.add(...this.all)
    // Solid pieces go before the paving, which then marks only the stone in view.
    for (const b of this.all) b.renderOrder = (b.material as T.Material).depthWrite ? 1 : 4
    // Opaque things draw first, so beads wait for the court behind them.
    this.drops.renderOrder = this.bubbles.renderOrder = 9.5
    this.drops.onBeforeRender = this.magic.backdrop.before()
    Object.values(this.sheet).forEach((b, i) => (b.renderOrder = 13 + i * 0.1))
  }

  glow(x: number, z: number, color: string, intensity: number) {
    const { glows } = this
    let at: Glow | undefined
    for (const g of glows) if ((g.x - x) ** 2 + (g.z - z) ** 2 < 1.3) at = g
    if (!at && glows.length < GLOWS) glows.push((at = { x, z, intensity: 0, color: new T.Color() }))
    at ??= glows.reduce((a, b) => (b.intensity < a.intensity ? b : a))
    if (at.intensity > intensity) return
    at.x = x
    at.z = z
    at.intensity = intensity
    at.color.copy(colorOf(color))
  }

  // Once a frame. A flash lingers for a moment after its spell stops asking.
  dim(dt: number) {
    const decay = Math.exp(-dt * 9.8)
    for (const l of this.lights) l.intensity *= decay
    for (const g of this.glows) g.intensity *= decay
    this.spells.dim(decay)
  }

  // A long light: `intensity` is what each few metres of it give off.
  along(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    color: string,
    intensity: number,
    wide?: number,
  ) {
    this.spells.shed([x, y, z], [x + dx, y + dy, z + dz], colorOf(color), intensity, wide)
  }

  // A lamp overhead, `dx, dy, dz` from the middle of the pool it throws.
  spot(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    round: number,
    color: string,
    intensity: number,
  ) {
    this.spells.aim([x + dx, y + dy, z + dz], [x, y, z], round, colorOf(color), intensity)
  }

  light(x: number, y: number, z: number, color: string, intensity: number) {
    this.glow(x, z, color, intensity)
    this.along(x, y, z, 0, 0, 0, color, intensity)
    let l = this.lights[0]
    for (let i = 0; i < this.lights.length; i++) {
      const v = this.lights[i]
      if (v.position.distanceToSquared(pos.set(x, y, z)) < 1.75) {
        l = v
        break
      }
      if (v.intensity < l.intensity) l = v
    }
    if (l.intensity > intensity) return
    l.position.set(x, y, z)
    l.color.copy(colorOf(color))
    l.intensity = intensity
  }

  // A leader holds its course through several restrikes. Large bends evolve
  // slowly while the fine branches keep finding new paths to ground.
  bolt(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    c: string,
    seed: number,
    power: number,
  ) {
    if (power < 0.045) return
    const length = Math.hypot(dx, dy, dz)
    const spread = Math.min(1.9, length * 0.19)
    const pulse = this.clock * 17 + hash(seed)
    const k = seed * 7.31 + Math.floor(pulse)
    const trunk = seed + Math.floor(pulse / 3)
    const long = length > 3 && this.high
    const line = long ? channel : path
    const last = line.length - 1
    const intensity = Math.min(1, power * (0.94 + 0.28 * Math.exp(-4 * (pulse % 1))))
    // Subdivide between fixed endpoints. Each split adds a smaller kink.
    for (let i = 0; i <= 3; i++) {
      const f = i / 3,
        deviation = i === 0 || i === 3 ? 0 : spread
      line[(i * last) / 3].set(
        x + dx * f + deviation * (hash(trunk + i) - 0.5),
        y + dy * f + deviation * (hash(trunk - i) - 0.5) * 0.6,
        z + dz * f + deviation * (hash(trunk - 3 * i) - 0.5),
      )
    }
    for (let half = last / 6; half >= 1; half /= 2) {
      const kink = spread * (half / last) ** 0.78 * 2.38
      for (let i = half; i < last; i += half * 2) {
        const s = (half > last / 12 ? trunk : k) + i * 13.31
        const p = line[i].lerpVectors(line[i - half], line[i + half], 0.45 + 0.1 * hash(s))
        p.x += kink * (hash(s + 1) - 0.5)
        p.y += kink * (hash(s + 2) - 0.5)
        p.z += kink * (hash(s + 3) - 0.5)
      }
    }
    const width = (0.14 + 0.32 * power) * Math.min(1, 0.58 + 0.06 * length)
    // A long arc lights the ground all the way along.
    if (length > 1.4) {
      this.along(x, y, z, dx, dy, dz, c, 20 * intensity)
      for (let i = 0, n = Math.ceil(length / 2.6); i <= n; i++)
        this.glow(x + (dx * i) / n, z + (dz * i) / n, c, 38 * intensity)
    }
    this.magic.strip(line, width, c, intensity, false, 'discharge')
    for (let i = 0; i < (long ? 6 : 3); i++) {
      const a = k + i * 8.23
      const origin = line[Math.floor(last * (0.1 + 0.72 * hash(a)))]
      const reach = spread * (0.42 + 1.26 * hash(a + 7))
      const sx = dx * 0.14 + Math.sin(a) * reach,
        sz = dz * 0.14 + Math.cos(a) * reach
      segment[0].copy(origin)
      for (let j = 1; j < segment.length; j++) {
        const p = segment[j].copy(segment[j - 1])
        p.x += sx / 9 + (hash(a + j) - 0.5) * reach * 0.23
        p.y += dy * 0.018 + (hash(a - j * 3) - 0.5) * reach * 0.17
        p.z += sz / 9 + (hash(a + j * 7) - 0.5) * reach * 0.23
      }
      this.magic.strip(segment, width * 0.46, c, intensity * 0.85, true, 'discharge')
    }
    this.magic.stamp('glow', x, y, z, 0.94 * power, c, 0.34 * power)
  }
  spiral(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    angle: number,
    c: string,
    alpha: number,
    span = 4,
  ) {
    for (let i = 0; i < path.length; i++) {
      const f = i / 24,
        a = angle - f * span,
        d = r * (1 - f * 0.42)
      path[i].set(x + d * Math.cos(a), y + h * f, z + d * Math.sin(a))
    }
    this.magic.strip(path, 0.46 * r, c, alpha)
    this.magic.stamp('glow', path[0].x, y, path[0].z, 0.4 * r, c, alpha)
  }

  // This will hurt the team: a cross on the ground that nothing covers.
  misfire(x: number, z: number, size: number, fade: number) {
    this.magic.cross(x, z, size, '#ff003c', fade)
  }

  line(x: number, y: number, z: number, dx: number, dy: number, dz: number, s: number, color: string) {
    axis.set(dx, dy, dz)
    const length = axis.length()
    if (length > 0)
      this.beam.put(
        x + dx / 2,
        y + dy / 2,
        z + dz / 2,
        s,
        length,
        s,
        color,
        rot.setFromUnitVectors(up, axis.normalize()),
      )
  }

  // A ruled stroke of notation with a paper edge around it.
  rule(x: number, y: number, z: number, dx: number, dy: number, dz: number, s: number, color: string) {
    axis.set(dx, dy, dz)
    const length = axis.length()
    if (length === 0) return
    rot.setFromUnitVectors(up, axis.normalize())
    x += dx / 2
    y += dy / 2
    z += dz / 2
    this.sheet.edge.put(x, y, z, s + 0.16, length + 0.14, s + 0.16, pale, rot)
    this.sheet.rule.put(x, y, z, s, length, s, color, rot)
  }
  // A printed note standing off the page: head, stem and flag.
  note(x: number, y: number, z: number, s: number, color: string, flag: boolean) {
    const { halo, head } = this.sheet
    halo.put(x, y, z, 0.6 * s, 0.48 * s, 0.48 * s, pale)
    head.put(x, y, z, 0.5 * s, 0.37 * s, 0.37 * s, color)
    this.rule(x + 0.43 * s, y, z, 0, 1.75 * s, 0, 0.13 * s, color)
    if (flag) this.rule(x + 0.43 * s, y + 1.72 * s, z, 0.52 * s, -0.62 * s, 0, 0.15 * s, color)
  }
  // Clean paper where a note will land. A second ring closes on the rim as it falls due.
  target(x: number, z: number, r: number, color: string, due: number) {
    this.magic.target(x, z, r, r * due, color)
  }

  // The rim of a target again, over whoever is standing in the way of it.
  behind(x: number, y: number, z: number, r: number, color: string) {
    this.sheet.hidden.put(x, y, z, r, 1, r, color)
  }

  // Friendly marks step back so that enemies and their warnings stand out.
  // On a shared couch in Versus, everybody's marks are a warning to someone.
  quiet(g: Game, owner: string) {
    if (g.mode === 'pvp') {
      const [me, by] = [this.actorById.get(this.self), this.actorById.get(owner)]
      return !this.couch && (owner === this.self || (me && by && me.crew === by.crew)) ? 0.5 : 1
    }
    return this.hostile(g, owner) ? 1 : 0.5
  }
  // A spell outlives the monster that cast it and is still aimed at players.
  hostile(_g: Game, owner: string) {
    const source = this.actorById.get(owner)
    return source ? source.kind !== 'player' : owner.startsWith('mob-')
  }
}
