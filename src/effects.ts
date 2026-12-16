import * as T from 'three'
import {
  aimRange,
  SWARM_ARC,
  RUSH_SPEED,
  RUSH_TIME,
  mortarTime,
  summonRadius,
  splashRadius,
  form,
  school,
  recipe,
  RECIPES,
  type Actor,
  type Game,
  type GameEvent,
  type Spell,
  type Hazard,
  type Field,
} from './model'
import { preview, plannedSummon, opposed } from './combat'
import { fireHeat, reagent } from './alchemy'
import { sprig } from './sprig'
import { Magic } from './magic'
import { tags } from './couch'
import { ground, radius as bodyRadius } from './collision'
import { covers, outline, type Footprint } from './footprint'
import { clampTarget } from './terrain'

const tau = Math.PI * 2,
  rand = Math.random
const up = new T.Vector3(0, 1, 0),
  axis = new T.Vector3(),
  pos = new T.Vector3()
const matrix = new T.Matrix4(),
  scale = new T.Vector3(),
  tint = new T.Color(),
  rot = new T.Quaternion()
const normal = new T.Quaternion()
const hash = (i: number) => {
  const n = Math.sin(417.7 * i + 3.82) * 41938.31
  return n - Math.floor(n)
}
const saturate = (n: number) => Math.max(0, Math.min(1, n))
const sparkHot = ['#fff5df', '#ffc46a', '#f8651a']
const ink = (s: Spell) => RECIPES[s].color
const element = (s: Spell) => (s === 'xxx' ? 'tide' : s === 'bbb' ? 'flame' : school(s))
const brush = (s: Spell) => {
  const family = element(s)
  if (family === 'flame' || family === 'meteor') return 'fire'
  if (family === 'tide' || family === 'frost') return 'wave'
  if (family === 'vine') return 'leaf'
  return 'beam'
}
const pale = '#fffde4'
const alert = '#ff124e'
const path = Array.from({ length: 25 }, () => new T.Vector3())
// Branches and the main arc are assembled in the same call. They must not
// point at the same vectors or a late fork drags the start of the trunk.
const segment = Array.from({ length: 10 }, () => new T.Vector3())
const channel = Array.from({ length: 49 }, () => new T.Vector3())
type Spark = {
  x: number
  y: number
  z: number
  u: number
  v: number
  w: number
  life: number
  size: number
  color: string
  dust: boolean
}
type Burst = { e: GameEvent; t: number; life: number; slash: boolean }
// Durations in seconds, before charge and impact-size adjustments.
const lifespan: Record<GameEvent['kind'], number> = {
  spawn: 0.42,
  heal: 0.42,
  dash: 0.28,
  hit: 0.16,
  death: 0.78,
  cast: 0.16,
  impact: 0.64,
  chain: 0.215,
  dud: 0.61,
  reaction: 0.83,
  beam: 0.39,
  break: 0,
  wave: 0,
}
const sparkCounts: Partial<Record<GameEvent['kind'], number>> = {
  death: 59,
  hit: 16,
  cast: 19,
  dash: 14,
  dud: 14,
  break: 11,
}
class Batch extends T.InstancedMesh {
  constructor(geo: T.BufferGeometry, mat: T.Material, size = 256) {
    super(geo, mat, size)
    this.frustumCulled = false
    this.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.count = 0
    this.setColorAt(0, tint)
  }
  put(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, orient = normal) {
    if (this.count >= this.instanceMatrix.count) return
    matrix.compose(pos.set(x, y, z), orient, scale.set(sx, sy, sz))
    this.setMatrixAt(this.count, matrix)
    this.setColorAt(this.count++, tint.set(color))
  }
  flush() {
    this.instanceColor!.needsUpdate = this.instanceMatrix.needsUpdate = true
    this.visible = this.count > 0
  }
}
const flat = new T.MeshBasicMaterial({ side: T.DoubleSide, depthWrite: false })
const fanAngle = Math.acos(0.23)
const wedge = new T.RingGeometry(0.974, 1, 48, 1, Math.PI / 2 - fanAngle, fanAngle * 2).rotateX(Math.PI / 2)
const band = (w: number) => new T.RingGeometry(1 - w, 1, 80).rotateX(Math.PI / 2)
export class Effects {
  root = new T.Group()
  flash = 0
  private clock = 0
  private high = true
  private self = ''
  private couch = false
  private magic = new Magic(this.root)
  readonly mirror = this.magic.mirror
  private lastTime = -1
  private age = 0
  private sparks: Spark[] = []
  private bursts: Burst[] = []
  private launches = new Map<number, number>()
  private fan = new Batch(wedge, flat)
  private ring = new Batch(band(0.05), flat)
  private core = new Batch(new T.IcosahedronGeometry(1, 1), new T.MeshBasicMaterial(), 680)
  private star = new Batch(new T.OctahedronGeometry(1), flat, 2400)
  private chip = new Batch(
    new T.DodecahedronGeometry(1),
    new T.MeshStandardMaterial({ flatShading: true }),
    380,
  )
  // Frost facets use view-dependent highlights without blowing out under
  // the point lights that accompany a simultaneous group of impacts.
  private ice = new Batch(
    new T.OctahedronGeometry(1),
    new T.ShaderMaterial({
      vertexShader: /* glsl */ `
      varying vec3 viewPoint,shade,local;
      void main(){
        shade=sqrt(instanceColor);
        local=position;
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        viewPoint=p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader: /* glsl */ `
      varying vec3 viewPoint,shade,local;
      void main(){
        vec3 normal=normalize(cross(dFdx(viewPoint),dFdy(viewPoint)));
        vec3 eye=normalize(-viewPoint);
        float rim=pow(1.-clamp(dot(normal,eye),0.,1.),3.);
        float sky=reflect(-eye,normal).y*.5+.5;
        float bevel=1.-smoothstep(.0,.055,min(abs(local.x),abs(local.z)));
        float striae=pow(.5+.5*sin(local.y*33.+local.x*13.-local.z*7.),8.);
        vec3 glass=mix(shade*vec3(.16,.4,.63),shade,.22+.37*sky+.34*smoothstep(.44,.57,sky));
        glass+=vec3(.6,.86,1.)*(.46*bevel+.45*rim+.11*striae+.37*max(local.y,0.));
        float edge=min(abs(local.x),abs(local.z));
        glass=mix(vec3(.035,.08,.23),glass,smoothstep(.0,.04,edge));
        gl_FragColor=vec4(glass,1.);
      }`,
    }),
    540,
  )
  private foliage = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  private grasses = new Batch(sprig(false), this.foliage, 520)
  private flowers = new Batch(sprig(true), this.foliage, 180)
  private crystal = new Batch(
    new T.OctahedronGeometry(1),
    new T.MeshPhongMaterial({ shininess: 65, flatShading: true }),
    540,
  )
  private beam = new Batch(new T.CylinderGeometry(1, 1, 1, 4), flat, 320)
  private all = [
    this.fan,
    this.ring,
    this.core,
    this.star,
    this.beam,
    this.chip,
    this.ice,
    this.crystal,
    this.grasses,
    this.flowers,
  ]
  private lights = Array.from({ length: 3 }, () => new T.PointLight(0xffffff, 0, 10, 1.62))
  get emitters() {
    return this.lights
  }
  constructor() {
    this.root.add(...this.all, ...this.lights)
    for (const b of this.all) b.renderOrder = 4
  }
  reset() {
    this.sparks = []
    this.bursts = []
    this.lastTime = -1
    this.age = 0
    this.launches.clear()
    this.magic.reset()
    this.flash = 0
    for (const b of this.all) b.count = 0
    for (const l of this.lights) l.intensity = 0
  }
  private light(x: number, y: number, z: number, color: string, intensity: number) {
    let l = this.lights[0]
    for (const v of this.lights) {
      if (v.position.distanceToSquared(pos.set(x, y, z)) < 1.75) {
        l = v
        break
      }
      if (v.intensity < l.intensity) l = v
    }
    if (l.intensity > intensity) return
    l.position.set(x, y, z)
    l.color.set(color)
    l.intensity = intensity
  }
  event(e: GameEvent, actors: readonly Actor[], self: string) {
    const { kind, x, y, z, spell, color, heavy, dx, dz, hazard } = e
    const impact = kind === 'impact',
      ko = kind === 'death',
      cast = kind === 'cast'
    if (e.small) {
      // Keep a local splash on each shell without a hero-sized flash or
      // a light, camera impulse and particle shower per member of a rank.
      if (ko)
        for (let i = 0; i < 5 && this.sparks.length < 1900; i++) {
          const a = rand() * tau
          this.sparks.push({
            x,
            y: y + 0.1,
            z,
            u: Math.cos(a) * 2,
            v: 2 + rand() * 4,
            w: Math.sin(a) * 2,
            size: 0.043,
            life: 0.21 + rand() * 0.2,
            color: i % 2 ? color : '#ff3150',
            dust: false,
          })
        }
      return
    }
    const big = !!hazard || !!heavy
    const family = element(spell)
    const fire = family === 'meteor' || family === 'flame'
    const actor = cast ? actors.find((a) => a.id === e.owner) : undefined
    const slash = actor?.role === 'warrior' && !(actor.kind === 'boss' && !heavy)
    let life = lifespan[kind]
    if (e.shock) life = 0.38
    if (impact && big) life *= 2
    if (slash) life = 0.33
    if (kind === 'beam') life += 0.15 * (e.charge ?? 0)
    if (life) this.bursts.push({ e, t: 0, life, slash })
    if (this.bursts.length > 100) this.bursts.shift()
    if (ko || (impact && big) || (kind === 'hit' && e.target === self))
      this.flash = Math.max(this.flash, hazard ? 0.43 : ko ? 0.29 : 0.21)
    if (ko || cast || impact) this.light(x, Math.max(1.6, y), z, color, hazard ? 99 : big ? 47 : 13)
    // Each reaction is followed by its impact. Only that impact contributes
    // sparks and point lights, leaving the mixing cue clear of duplicate flashes.
    const count = impact ? (hazard ? 72 : big ? 52 : 24) : (sparkCounts[kind] ?? 0)
    for (let i = 0; i < count && this.sparks.length < 1900; i++) {
      const a = rand() * tau
      const speed = (2 + rand() * (impact ? Math.max(6, e.r * 4) : 7)) * (cast ? 0.55 : 1)
      const dust = (impact && big && i % 8 === 0) || (kind === 'break' && i % 3 === 0)
      const c = dust ? (i % 3 ? '#68606c' : '#34303a') : fire ? sparkHot[i % 3] : i % 3 ? color : pale
      const thrust = cast ? 8 : kind === 'dash' ? -8 : kind === 'hit' ? 6 : 0
      this.sparks.push({
        x,
        y: y + 0.22 + rand() * 0.46,
        z,
        u: Math.sin(a) * speed + thrust * dx,
        v: (cast ? rand() - 0.35 : rand()) * (big ? 12 : 6),
        w: Math.cos(a) * speed + thrust * dz,
        life: (0.18 + rand() * 0.5) * (big ? 1.42 : 0.82),
        size: dust ? 0.06 + rand() * 0.18 : 0.011 + rand() * 0.031,
        color: c,
        dust,
      })
    }
  }
  // A leader holds its course through several restrikes. Large bends evolve
  // slowly while the fine branches keep finding new paths to ground.
  private bolt(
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
  private spiral(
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
  // Beams use the resolved end point. The inner lance snaps on, a pair of
  // streams wind around it, then only collars and ground discharge remain.
  private lance(b: Burst, g: Game) {
    const { e, t, life } = b
    const { x, y, z, dx, dz, r, color: c, id } = e
    if (r < 0.04) return
    const m = this.magic,
      f = t / life,
      width = (0.32 + (e.charge ?? 0) * 0.19 + (e.heavy ? 0.18 : 0)) * (e.spell === 'y' ? 0.8 : 1),
      live = 1 - saturate((f - 0.27) * 1.7),
      ring = saturate(1 - f * f),
      end = r * saturate(0.58 + t * 18),
      tx = x + dx * end,
      tz = z + dz * end,
      secondary = e.spell === 'xy' ? '#7e83ff' : '#af73ff'
    for (let i = 0; i < path.length; i++) {
      const d = (end * i) / 24
      path[i].set(x + dx * d, y, z + dz * d)
    }
    m.strip(path, width * 1.9, c, live * 0.27, false, 'beam')
    m.strip(path, width * 0.8, c, live * 0.77, false, 'beam')
    if (live > 0.4) this.light(x + dx * end * 0.5, y, z + dz * end * 0.5, c, width * 34 * live)
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < path.length; i++) {
        const d = (end * i) / 24,
          a = d * 1.96 - this.clock * 24 + Math.PI * j,
          w = width * (0.73 + 0.42 * Math.sin(i * 0.51 + f * 3)) * (1.36 - live * 0.48),
          side = Math.cos(a) * w
        path[i].set(x + dx * d + dz * side, y + Math.sin(a) * w, z + dz * d - dx * side)
      }
      m.strip(path, width * 0.44, j ? c : secondary, live * 0.83, false)
    }
    const count = Math.max(1, Math.floor(r / 3))
    for (let i = 0; i < count; i++) {
      const u = (i + saturate(f * 1.8)) / count,
        d = end * u,
        px = x + dx * d,
        pz = z + dz * d,
        size = width * (1.3 + Math.sin(Math.PI * f) * 0.92)
      for (let j = 0; j < path.length; j++) {
        const a = (tau * j) / 24 + f * 8 + i * 1.7,
          h = Math.sin(a) * size,
          w = Math.cos(a) * size,
          flare = width * (1 - j / 24) * 0.66
        path[j].set(px + dz * w - dx * flare, y + h, pz - dx * w - dz * flare)
      }
      m.strip(path, 0.185, c, ring * 0.73)
      const gx = x + (dx * end * (i + 0.53)) / count,
        gz = z + (dz * end * (i + 0.53)) / count
      const floor = ground(g, { x: gx, z: gz })
      m.stamp('seams', gx, floor, gz, 1.26, c, ring * 0.78, f, id + i)
      if (f < 0.72)
        this.bolt(gx, y, gz, dx * 0.53, floor + 0.09 - y, dz * 0.53, secondary, id + i, ring * 0.5)
      m.stamp(
        'smoke',
        gx,
        floor + 0.1 + f * 0.78,
        gz,
        0.62 * (1 + f),
        '#7a6b80',
        Math.sin(Math.PI * f) * 0.6,
        f,
        id + i,
      )
    }
    if (t < 0.23) this.bolt(x, y, z, dx * end, 0, dz * end, secondary, id, live)
    m.stamp('glow', x, y, z, width * 4, c, live * 0.87)
    m.stamp('flash', tx, y, tz, width * 6.1, c, ring * 0.85)
    m.stamp('glow', tx, y, tz, width * 4.15, c, live)
    this.light(tx, y, tz, c, live * 24)
  }
  private misfire(x: number, y: number, z: number, size: number, fade: number) {
    // A fractured cross sits on the caster before the release and snaps shut.
    for (const i of [-1, 1]) {
      for (let j = 0; j < segment.length; j++) {
        const q = j / 4.5 - 1
        segment[j].set(x + q * size, y + 0.1 * q, z + i * q * size)
      }
      this.magic.strip(segment, size * 0.27, '#ff003c', fade, false, 'beam')
    }
  }
  private blast(b: Burst, g: Game) {
    const { e, t, life } = b
    const { x, z, kind, spell, dx, dz, id, heavy, hazard } = e
    const m = this.magic,
      c = e.color,
      f = t / life,
      fade = 1 - f,
      floor = ground(g, e),
      y = Math.max(e.y, floor) + 0.14
    const r = Math.max(0.86, e.r)
    const family = element(spell)
    const shape: Footprint = { x, z, r, spell, turn: Math.atan2(dx, dz) }
    if (kind === 'reaction') {
      const front = 1 - (1 - saturate(f * 1.8)) ** 3
      if (spell === 'xy' || spell === 'xa') {
        m.mark('foam', shape, front * 1.16, '#08c6ff', fade * 0.76, f, id)
        m.surfaces.sheet(
          shape,
          front,
          Math.min(1.53, r) * Math.sin(Math.sqrt(f) * Math.PI),
          c,
          f,
          true,
          fade * 0.88,
          id,
        )
      }
      for (let i = 0; i < 4; i++) {
        const dye = ink(spell[i % 2] as Spell)
        this.spiral(
          x,
          y + 0.14,
          z,
          r * front * 0.92,
          0.86 * fade,
          id + f * 6 + i * tau * 0.25,
          dye,
          fade,
          2.32,
        )
      }
      return
    }
    if (kind === 'beam') return this.lance(b, g)
    if (kind === 'dud') {
      // Show both rejected ingredients collapsing into the same warning.
      for (let j = 0; j < 4; j++) {
        const a = (j * tau) / 4 + t * 6
        const d = 1.57 * fade * fade
        m.stamp(
          'glow',
          x + Math.cos(a) * d,
          y + 0.54,
          z + Math.sin(a) * d,
          0.39,
          ink(spell[j] as Spell),
          fade,
        )
      }
      const k = 1 - saturate(f * 1.55)
      this.misfire(x, y + 0.69, z, 0.18 + k * 1.31, fade)
      for (let i = 0; i < 4; i++)
        this.spiral(
          x,
          y + 0.32,
          z,
          0.16 + k * 1.44,
          k * 0.75,
          id - t * 9 + i * tau * 0.25,
          i % 2 ? c : '#57103c',
          fade,
          2.9,
        )
      m.stamp('smoke', x, y + 0.35 + f, z, 1.1 + f * 0.7, '#392c41', fade, f, id)
      m.stamp('flash', x, y + 0.41, z, 2, c, saturate(1 - t * 8), f, id, 0.7)
      return
    }
    if (kind === 'chain') {
      this.bolt(x, y, z, dx * r, 0, dz * r, c, id, fade)
      return
    }
    if (kind === 'spawn' || kind === 'heal') {
      if (kind === 'heal') m.stamp('glow', x, y + f * 0.57, z, 0.68 * fade, '#afffb2', fade * 0.63)
      m.mark('wave', shape, 0.5 + f, c, fade)
      return
    }
    if (kind === 'dash') {
      for (let j = -1; j <= 1; j += 2) {
        for (let i = 0; i < path.length; i++) {
          const q = 3.2 * f - i * 0.125
          path[i].set(x + q * dx + 0.43 * dz * j, y + 0.52, z + q * dz - 0.43 * dx * j)
        }
        m.strip(path, 0.47, c, fade, true, 'beam')
      }
      return
    }
    if (b.slash) {
      for (let j = 0; j < (heavy ? 2 : 1); j++) {
        const a = Math.atan2(dx, dz) + Math.PI * j + 2.4 * f + 0.26
        for (let i = 0; i < path.length; i++) {
          const q = i / 24,
            theta = a - 2.95 * q,
            d = r * (0.5 + 0.52 * Math.sin(f ** 0.6 * Math.PI)) * (1 - q * 0.17)
          path[i].set(x + Math.sin(theta) * d, y + (q - 0.5) * 1.46, z + Math.cos(theta) * d)
        }
        m.strip(path, 0.81, c, Math.sin(Math.sqrt(f) * Math.PI), true, brush(spell))
        m.strip(path, 0.192, pale, fade)
        m.stamp('glow', path[0].x, path[0].y, path[0].z, 1.1, c, fade)
      }
      return
    }
    if (kind === 'hit' || kind === 'cast') {
      if (e.shock) {
        const target = g.actors.find((a) => a.id === e.target)
        if (target && target.hp > 0) {
          const s = target.scale
          for (const side of [-1, 1]) {
            const angle = t * 13 + id + side * 1.8
            this.bolt(
              target.x + side * s * 0.42,
              target.y + s * (1.48 + 0.26 * Math.sin(angle)),
              target.z,
              side * s * (0.33 + 0.27 * Math.cos(angle)),
              -1.14 * s,
              Math.sin(angle) * 0.39 * s,
              '#9275ff',
              id + side,
              0.72 * saturate(fade * 2),
            )
          }
        }
        if (t >= lifespan.hit) return
      }
      const tint = e.friendly ? '#ff174a' : c
      const flash = e.shock ? t / lifespan.hit : f
      m.stamp(
        'flash',
        x,
        y,
        z,
        kind === 'hit' ? 2.42 : 1.6,
        tint,
        1 - flash,
        flash,
        id,
        e.friendly ? 0.83 : hash(id) * 0.8 - 0.4,
      )
      m.stamp('glow', x, y, z, 1.04, tint, 1 - flash)
      if (e.friendly) m.stamp('flash', x, y, z, 2.42, tint, fade, f, id, -0.83)
      return
    }
    // Knockouts already carry an impact, persistent pigment and a ragdoll.
    // Keep the ink crown low to preserve the silhouette of the falling body.
    if (kind === 'death') {
      const d = 1 - 0.89 * fade ** 4
      m.mark('wave', shape, d * 1.33, c, fade ** 2, f, id)
      m.surfaces.sheet(shape, d, 0.74 * Math.sin(Math.PI * Math.sqrt(f)), c, f, true, fade * 0.76, id)
      m.stamp('flash', x, y + 0.64, z, r * 1.53, c, fade ** 8, f, id, hash(id) - 0.5)
      return
    }
    const big = !!hazard || heavy
    const water = family === 'tide',
      fire = family === 'meteor' || family === 'flame'
    const boom = family === 'prism' || fire
    const steam = spell === 'xb' || spell === 'xxb' || spell === 'xba' || spell === 'xxxb'
    const burning = reagent(spell) === 'fire'
    const charged = spell === 'xyy' || spell === 'yaa' || spell === 'yaaa' || spell === 'ya'
    const front = 1 - (1 - saturate(t / 0.47)) ** 3
    const flash = saturate(1 - t / (big ? 0.24 : 0.15))
    const center = y + 0.31
    const duration = saturate(1 - t / (big ? 0.63 : 0.33))
    const thrust = Math.sin(Math.sqrt(f) * Math.PI)
    if (family === 'frost' || family === 'vine') {
      m.mark(family === 'frost' ? 'rime' : 'roots', shape, front * 1.19, c, fade, f, id)
    } else if (family === 'vortex' || family === 'prism') {
      m.mark('spiral', shape, front * 1.15, c, fade * 0.89, f, id)
    } else if (big && !water && !steam && family !== 'bolt') {
      m.mark('crack', shape, 1.14, c, fade, f, id)
    }
    // Secondary reactions stay subordinate to the main shape and timing.
    if (charged && t < 0.39) {
      const power = 1 - t / 0.39
      for (let j = 0; j < 3; j++) {
        const a = id + (j * tau) / 3 + t * 2
        this.bolt(
          x,
          center,
          z,
          Math.cos(a) * r * front,
          0.36,
          Math.sin(a) * r * front,
          spell === 'xyy' ? '#c3edff' : '#ffed66',
          id + j,
          0.56 * power,
        )
      }
    }
    if (burning && !fire) {
      for (let j = 0; j < 5; j++) {
        const a = id + j * 2.4 + f * 2
        const d = r * front * (0.36 + 0.46 * hash(id + j))
        m.stamp(
          'ember',
          x + Math.cos(a) * d,
          center + f * 0.78,
          z + Math.sin(a) * d,
          Math.min(1.2, r * 0.38) * thrust,
          '#ff7217',
          fade * 0.89,
          f,
          id + j,
        )
      }
    }
    if (RECIPES[spell].field === 'heal') {
      for (let j = 0; j < 5; j++) {
        const a = id + (j * tau) / 5 + f
        const d = r * (0.35 + 0.46 * hash(id - j)) * front
        m.stamp(
          'flash',
          x + d * Math.cos(a),
          center + f * 1.8,
          z + d * Math.sin(a),
          0.46 * thrust,
          '#bdffcb',
          fade,
          f,
          id + j,
          a,
        )
      }
    }
    if (water) {
      m.mark('foam', shape, front * 1.23, c, fade * 0.85, f, id)
      m.surfaces.sheet(
        shape,
        front * 1.08,
        Math.min(4.2, r) * thrust * (big ? 0.94 : 0.72),
        c,
        f,
        true,
        fade * 1.29,
        id,
      )
    } else if (big) {
      m.surfaces.sheet(shape, front * 1.22, Math.min(r, 4) * duration * 0.52, c, f, false, duration, id)
    }
    m.mark('wave', shape, front * 1.32, c, duration * 0.76, f, id)
    if (steam || boom) {
      const h = Math.min(4.3, r) * (0.16 + 0.67 * front + 0.3 * f)
      const vapor = steam || family === 'prism'
      const heat = vapor ? -2 : 1.18 - f * 2.32
      const reach = r * (0.18 + 0.61 * front + 0.24 * f)
      if (this.high)
        m.surfaces.plume(
          x + 0.24 * f,
          y + h * (0.36 + 0.86 * f),
          z,
          reach,
          h,
          c,
          f,
          heat,
          fade * (steam ? 0.71 : 0.67),
          id,
        )
      if (big && this.high)
        for (let i = 0; i < 3; i++) {
          const a = id + (tau * i) / 3
          const px = x + reach * 0.62 * Math.sin(a),
            pz = z + reach * 0.62 * Math.cos(a)
          m.surfaces.plume(
            px,
            y + h * (0.21 + f * hash(id + i)),
            pz,
            reach * 0.59,
            h * (0.46 + 0.61 * hash(id - i)),
            c,
            f,
            heat + 0.06,
            fade * 0.5,
            id + i * 21,
          )
        }
      if (fire) {
        m.mark('seams', shape, front * 1.17, '#ff9800', fade, f, id)
        // Delayed jets of molten debris fan out through the cooling gas.
        if (big && t < 0.62)
          for (let i = 0; i < 8; i++) {
            const a = i * 2.4 + id
            const dist = r * (0.84 + 0.55 * hash(id + 7 * i))
            const lift = r * (0.35 + 0.47 * hash(id - 2 * i))
            const phase = saturate((t - 0.06 * hash(id + i)) / 0.58)
            for (let j = 0; j < segment.length; j++) {
              const u = Math.max(0, phase - (0.26 * j) / 9)
              const d = dist * Math.sqrt(u),
                h = lift * Math.sin(Math.PI * u)
              segment[j].set(x + Math.sin(a) * d, y + h, z + Math.cos(a) * d)
            }
            const tip = segment[0]
            const alpha = Math.sin(Math.PI * phase) * 0.88
            m.strip(segment, 0.074 * r, '#ff5506', alpha, true, 'fire')
            m.stamp('glow', tip.x, tip.y, tip.z, 0.095 * r, '#ff9a30', alpha)
          }
      }
      if (t < 0.6) this.light(x, y + 1.25, z, fire ? '#ff7122' : c, (big ? 58 : 22) * (1 - t / 0.6))
      if (steam || spell === 'ba') {
        for (let j = 0; j < 5; j++) {
          const a = id + (tau * j) / 5
          for (let i = 0; i < path.length; i++) {
            const q = i / 24,
              theta = a + q * 1.6 - f * 4,
              d = reach * (0.96 - q * 0.72)
            path[i].set(x + d * Math.cos(theta), y + h * (0.25 + q * 1.36) * thrust, z + d * Math.sin(theta))
          }
          m.strip(
            path,
            h * 0.12,
            steam ? (j % 2 ? '#59e9ff' : '#fb9572') : '#61fc49',
            fade * 0.86,
            true,
            steam ? 'wave' : 'leaf',
          )
        }
      }
    }
    if (family === 'bolt') m.mark('seams', shape, front * 1.36, c, fade, f, id)
    if (family === 'vortex' || family === 'prism') {
      for (let i = 0; i < 3; i++)
        this.spiral(
          x,
          floor + 0.3,
          z,
          (0.36 + 0.64 * front) * r,
          1.4,
          this.clock * -9 + (tau * i) / 3,
          family === 'prism' ? ink((['x', 'b', 'y'] as const)[i]) : c,
          fade,
          3.45,
        )
    }
    if (boom || steam || big) {
      const n = big ? (r > 3.45 ? 7 : 5) : 3
      for (let j = 0; j < n; j++) {
        const a = j * 2.4 + id,
          d = front * r * (0.18 + 0.62 * hash(j + id))
        const px = x + Math.cos(a) * d,
          pz = z + Math.sin(a) * d
        const size = r * (0.24 + 0.3 * hash(j - id)) * (0.48 + 0.63 * front)
        const lift = (0.24 + hash(3 * j + id)) * t * (boom ? 3.1 : 1.25)
        m.stamp(
          'smoke',
          px,
          y + lift,
          pz,
          size * (0.8 + f),
          water || steam ? '#deedf5' : boom ? '#39323d' : '#aea6bc',
          fade * (boom || steam ? 0.28 : water ? 0.19 : 0.38),
          f,
          a,
        )
        if (boom && t < 0.82)
          m.stamp(
            'flame',
            px,
            y + 0.26 + 1.34 * lift,
            pz,
            size * 1.21,
            c,
            (this.high ? 0.27 : 0.58) * saturate(1.15 - t * 2.24),
            t * 1.38,
            a,
          )
      }
    }
    if (family === 'bolt' && t < 0.29) {
      const amount = 1 - t / 0.29
      if (big) {
        this.bolt(x, y, z, 1.2, 16, -1.8, '#bd9fff', id, amount * 1.42)
        this.bolt(x, y, z, -0.8, 13, 1.6, c, id + 141, amount * 0.63)
      }
      for (let i = 0; i < 5; i++) {
        const a = (i * tau) / 5 + id
        this.bolt(x, y, z, Math.sin(a) * r, 0.13, Math.cos(a) * r, c, i + id, amount * 0.82)
      }
    }
    if (family === 'frost') {
      // Snow drifts after the ice spikes have started to recede.
      for (let i = 0; i < (this.high ? 12 : 6); i++) {
        const a = id + i * 2.4,
          d = r * (0.38 + 0.6 * hash(id + i * 3)) * front
        const u = saturate((f - 0.14 * hash(id - i)) * 1.23)
        const h = (1 - u) * (0.74 + 1.42 * hash(id + i))
        m.stamp(
          'snow',
          x + Math.sin(a) * d + 0.36 * Math.sin(a + u * 4),
          floor + 0.16 + h,
          z + Math.cos(a) * d,
          0.095 + 0.113 * hash(id + i * 5),
          pale,
          Math.sin(u * Math.PI) * 0.88,
          f,
          id + i,
          a + u * 2.7,
        )
      }
    }
    if (family === 'frost' || family === 'vine' || water) {
      const count = water ? 16 : 14
      const size = Math.sin(Math.PI * Math.sqrt(f)) * Math.min(r, 3.2)
      for (let i = 0; i < count; i++) {
        const a = (i * tau) / count + id,
          sn = Math.sin(a),
          cs = Math.cos(a)
        const d = front * r * (0.48 + 0.37 * hash(i * 9 + id))
        const px = x + sn * d,
          pz = z + cs * d,
          h = size * (0.18 + hash(i + id) * 0.57)
        const bottom = ground(g, { x: px, z: pz })
        if (water) {
          for (let j = 0; j < segment.length; j++) {
            const v = j / 9
            const offset = h * v * v * 0.65,
              curl = h * v * 0.18
            segment[j].set(
              px + sn * offset + cs * curl,
              bottom + h * Math.sin(v * 2.04) * 1.18,
              pz + cs * offset - sn * curl,
            )
          }
          m.strip(segment, size * 0.114, i % 4 ? c : pale, fade, true, 'wave')
          const tip = segment[9]
          this.core.put(tip.x, tip.y + h * 0.13, tip.z, h * 0.029, h * 0.055, h * 0.029, '#c9faff')
        } else if (family === 'vine') {
          for (let j = 0; j < segment.length; j++) {
            const v = j / 9,
              angle = a + v * 3 + f * 1.24
            segment[j].set(
              px + Math.sin(angle) * h * v * 0.45,
              bottom + h * 1.12 * v,
              pz + Math.cos(angle) * h * v * 0.45,
            )
          }
          m.strip(segment, size * 0.117, c, fade, true, 'leaf')
          const tip = segment[8]
          const crown = Math.min(0.95, h * 0.66)
          const plant = i % 3 === 0 ? this.flowers : this.grasses
          plant.put(
            tip.x,
            tip.y,
            tip.z,
            crown,
            crown * 0.66,
            crown,
            burning ? '#ff994e' : '#ffffff',
            rot.setFromAxisAngle(up, a + f),
          )
        } else {
          const q = rot.setFromUnitVectors(up, axis.set(sn * 0.45, 1, cs * 0.45).normalize())
          this.ice.put(px, bottom + h * 0.54, pz, h * 0.26, h * 1.08, h * 0.22, i % 4 ? c : '#acdeff', q)
          if (i % 3 === 0)
            m.stamp(
              'flash',
              px + sn * h * 0.36,
              bottom + h * 1.44,
              pz + cs * h * 0.36,
              h * 0.48,
              pale,
              fade,
              f,
              id + i,
              a,
            )
        }
      }
    }
    const flare = family === 'bolt' ? 0.68 : 0.85
    m.stamp('glow', x, center, z, r * (1.36 + flash), c, flash * flare * 0.72)
    m.stamp('flash', x, center, z, r * 2.64, pale, flash ** 2 * flare)
    if (big) m.stamp('flash', x, center, z, r * 1.83, c, flash * flare * 0.69, f, id, 1.29)
  }
  // Follow moving allies both while aiming and after the marks have landed.
  private dangerToTeam(g: Game, owner: string, spell: Spell, at: Footprint, sweep?: Actor) {
    if (g.mode === 'training' || RECIPES[spell].field === 'heal') return false
    return g.actors.some((ally) => {
      if (ally.kind !== 'player' || ally.hp <= 0 || ally.dash > 0 || opposed(g, owner, ally)) return false
      if (ally.id === owner && ally.role === 'warrior') return false
      const dx = ally.x - at.x,
        dz = ally.z - at.z
      const d = Math.hypot(dx, dz)
      if (!sweep) return covers(at, ally, bodyRadius(ally))
      return d <= at.r + bodyRadius(ally) && dx * sweep.dx + dz * sweep.dz >= 0.23 * d
    })
  }
  // Friendly marks step back so that enemies and their warnings stand out.
  // On a shared couch in Versus, everybody's marks are a warning to someone.
  private quiet(g: Game, owner: string) {
    if (g.mode === 'pvp') return !this.couch && owner === this.self ? 0.5 : 1
    return this.hostile(g, owner) ? 1 : 0.5
  }
  // A spell outlives the monster that cast it and is still aimed at players.
  private hostile(g: Game, owner: string) {
    const source = g.actors.find((a) => a.id === owner)
    return source ? source.kind !== 'player' : owner.startsWith('mob-')
  }
  private hazard(g: Game, h: Hazard) {
    const { x, z, r, color: c, id, kind } = h
    const life = Math.max(0, h.life - this.age),
      f = 1 - life / h.duration
    const y = ground(g, h) + 0.097,
      m = this.magic
    const t = this.clock
    const bright = 0.41 + 0.49 * f
    // Show exactly the affected ground even when a crater cuts the ring.
    const enemy = this.hostile(g, h.owner)
    const shape: Footprint = { x, z, r, spell: h.spell, turn: Math.atan2(h.dx, h.dz) }
    const risk = !enemy && this.dangerToTeam(g, h.owner, h.spell, shape)
    const danger = enemy || risk ? '#ff1450' : c
    const quiet = this.quiet(g, h.owner)
    m.mark(
      !enemy && RECIPES[h.spell].field === 'heal' ? 'sanctuary' : 'danger',
      shape,
      1,
      danger,
      (0.79 + 0.21 * f) * (risk ? 1 : quiet),
      f,
      id,
    )
    if (risk) this.misfire(x, y + 0.085, z, Math.min(0.95, r * 0.44), 0.8)
    if (g.hazards.length <= 4 || kind === 'meteor')
      m.mark('glyph', shape, 0.87, c, bright * 0.72 * quiet, f, id, t * 0.78)
    if (kind === 'meteor' && life < 0.65) {
      const p = life / 0.65,
        height = 13 * p * (1.4 - 0.4 * p)
      const size = r * 0.257,
        px = x - height * 0.46,
        py = y + height + size * 0.57,
        pz = z - height * 0.19
      m.rock(px, py, pz, size, t)
      for (let j = 0; j < 3; j++) {
        for (let i = 0; i < path.length; i++) {
          const u = i / 24,
            d = u * size * 7.3,
            a = t * 9 + u * 7 + (j * tau) / 3
          path[i].set(px - d * 0.46 + Math.sin(a) * size, py + d, pz - d * 0.19 + Math.cos(a) * size)
        }
        m.strip(path, size * 0.57, c, 0.77, true, 'fire')
      }
      for (let j = 10; j >= 0; j--) {
        const v = j * 0.1,
          d = j * size * 0.62
        const a = px - d * 0.46 + Math.sin(t * 22 + j) * size * 0.34,
          b = py + d,
          o = pz - d * 0.19 + Math.cos(t * 15 + j) * size * 0.28
        m.stamp('flame', a, b, o, size * (1.78 - v * 0.84), c, 0.71 * (1 - v * v), v * 0.83, id + j)
        if (j % 2 === 0)
          m.stamp('smoke', a, b + 0.58, o, size * 1.68, '#514352', v * (1 - v) * 2.6, v, id + j)
      }
      for (let i = 0; i < 20; i++) {
        const d = ((i / 20 + t * 1.54) % 1) * size * 7,
          a = i * 2.4
        this.star.put(
          px - d * 0.46 + Math.cos(a) * size * 1.16,
          py + d,
          pz - d * 0.19 + Math.sin(a) * size * 1.16,
          0.031,
          0.34,
          0.031,
          i % 2 ? c : pale,
          rot.setFromUnitVectors(up, axis.set(-0.46, 1, -0.19).normalize()),
        )
      }
      m.stamp('glow', px, py, pz, size * 2.56, c, 0.6)
      this.light(px, py + size, pz, c, 54)
    } else if (kind === 'bolt') {
      if (life < 0.31) {
        const h = 13 * (1 - life / 0.31)
        this.bolt(x, y, z, h * 0.064, h, -h * 0.13, '#be92ff', id, 0.56)
        m.stamp('glow', x, y, z, 1.9, c, bright)
        this.light(x, y + 1, z, c, bright * 19)
      }
      m.stamp('flash', x, y, z, r, c, bright)
    } else if (kind === 'vortex' || kind === 'nova') {
      m.mark('spiral', shape, 1.07, c, 0.9 * quiet, f, id, t)
      for (let j = 0; j < 3; j++)
        this.spiral(x, y + 0.18, z, r * (1 - f * 0.76), r * 0.48, t * 7 + (j * tau) / 3, c, bright)
      if (kind === 'nova') {
        m.stamp('glow', x, y + 0.98, z, r * bright, c, 0.85)
        m.stamp('flash', x, y + 0.98, z, r * bright * 1.55, pale, 0.87)
        this.light(x, y + 1.8, z, c, bright * 32)
      }
    } else
      for (let i = 0; i < 12; i++) {
        const a = i * 2.4,
          d = r * hash(id + i * 7)
        this.star.put(
          x + d * Math.sin(a),
          y + 0.47 * ((i / 12 + t) % 1),
          z + d * Math.cos(a),
          0.031,
          0.18,
          0.031,
          c,
        )
      }
  }
  private line(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    s: number,
    color: string,
  ) {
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
  private indicator(a: Actor, radius: number, color: string, opacity: number, age: number) {
    const { x, z, dx, dz } = a
    const y = a.y + 0.09
    if (a.attack === 'light') {
      const angle = Math.atan2(dx, dz)
      this.fan.put(x, y, z, radius, 1, radius, color, rot.setFromAxisAngle(up, angle))
      for (const i of [-1, 1]) {
        const rad = angle + i * fanAngle
        this.line(x, y, z, Math.sin(rad) * radius, 0, Math.cos(rad) * radius, 0.023, color)
      }
    } else {
      const shape = { x, z, r: radius, spell: recipe(a.queue), turn: Math.atan2(dx, dz) }
      this.magic.mark('danger', shape, 1, color, opacity, age, 0)
    }
  }
  private stance(g: Game, a: Actor, tag?: string) {
    const { x, y, z, dx, dz, charge } = a
    const floor = ground(g, a)
    const spell = recipe(a.queue),
      c = ink(spell),
      m = this.magic,
      t = this.clock
    const turn = Math.atan2(dx, dz)
    const quiet = this.quiet(g, a.id)
    if (tag) {
      this.ring.put(x, floor + 0.052, z, 0.86, 1, 0.86, '#16131b')
      this.ring.put(x, floor + 0.064, z, 0.806, 1, 0.806, tag)
      for (const i of [-1, 1])
        this.line(
          x + dx * 1.53,
          floor + 0.1,
          z + dz * 1.53,
          -dx * 0.44 + dz * i * 0.28,
          0,
          -dz * 0.44 - dx * i * 0.28,
          0.075,
          tag,
        )
      if (a.attack) {
        const dist = aimRange(a),
          heavy = a.attack === 'heavy',
          delivery = form(spell, a.role, a.attack)
        if (RECIPES[spell].summon) {
          const marks = plannedSummon(g, a)
          for (const [i, p] of marks.entries()) {
            if (i && marks[0].x === p.x && marks[0].z === p.z) continue
            const shape = { x: p.x, z: p.z, r: p.r, spell, turn }
            const risk = this.dangerToTeam(g, a.id, spell, shape)
            const heal = RECIPES[spell].field === 'heal'
            m.mark(
              heal ? 'sanctuary' : 'danger',
              shape,
              1,
              risk ? '#ff1447' : c,
              risk ? 0.9 : quiet * (i ? 0.6 : 1),
              0.06,
            )
            if (risk) this.misfire(p.x, ground(g, p) + 0.18, p.z, Math.min(1, p.r * 0.46), 0.78)
          }
        }
        if (delivery === 'spin' || delivery === 'sweep') {
          const shape = { x, z, r: dist, spell, turn }
          const risk = this.dangerToTeam(g, a.id, spell, shape, heavy ? undefined : a)
          this.indicator(a, dist, risk ? '#ff1447' : c, risk ? 0.9 : quiet, 0.06)
          if (risk) this.misfire(x + dx * dist * 0.6, floor + 0.18, z + dz * dist * 0.6, 0.56, 0.86)
        } else if (delivery !== 'dud' && delivery !== 'summon') {
          const stop = preview(g, a)
          const p = stop ?? { x: x + dx * dist, z: z + dz * dist, y: y + 1.1 }
          const length = Math.hypot(p.x - x, p.z - z)
          const mortar = delivery === 'mortar'
          const fan = delivery === 'fan' ? (charge >= 0.9 ? 2 : 1) : 0
          const center = clampTarget(g, { x: x + dx * dist, z: z + dz * dist })
          const u = Math.min(1, length / Math.max(0.01, Math.hypot(center.x - x, center.z - z)))
          const time = mortar ? mortarTime(dist) * u : 0
          if (stop) {
            const { mark, friendly } = stop
            const heal = RECIPES[mark.spell].field === 'heal'
            const warn = friendly ? '#ff1447' : ink(mark.spell)
            m.mark(heal ? 'sanctuary' : 'danger', mark, 1, warn, friendly ? 0.9 : quiet, 0.06)
            if (friendly)
              this.misfire(mark.x, ground(g, mark) + 0.18, mark.z, Math.min(1.2, mark.r * 0.52), 0.73)
            m.stamp('glow', p.x, p.y, p.z, 0.47, warn, 0.75)
          }
          for (let j = -fan; j <= fan; j++) {
            const angle = Math.atan2(dx, dz) - 0.135 * j
            const side = j ? preview(g, a, j * 0.135) : undefined
            const reach = j ? (side ? Math.hypot(side.x - x, side.z - z) : dist) : length
            if (side?.friendly)
              this.misfire(side.mark.x, ground(g, side.mark) + 0.18, side.mark.z, 0.39, 0.82)
            for (let i = 1.34; i < reach; i += 0.58) {
              const q = i / reach
              const px = j ? x + Math.sin(angle) * i : x + q * (p.x - x),
                pz = j ? z + Math.cos(angle) * i : z + q * (p.z - z)
              const py = y + 1.1 + q * (p.y - y - 1.1) + 14 * time * time * q * (1 - q)
              const size = 0.046 + 0.026 * Math.sin(i * 2.4 - t * 9) ** 4
              this.core.put(px, py, pz, size, size, size, side?.friendly ? '#ff1447' : c)
            }
          }
        }
      }
    }
    if (a.windup > 0) {
      const radius = aimRange(a)
      if (a.brood?.sent === 0) {
        const bearing = Math.atan2(dx, dz)
        const len = RUSH_SPEED * RUSH_TIME + bodyRadius(a) + 0.32
        for (let j = -2; j <= 2; j++) {
          const angle = bearing + (j * SWARM_ARC) / 2
          const nx = Math.sin(angle),
            nz = Math.cos(angle)
          for (let i = 0; i < segment.length; i++) {
            const d = 1 + ((len - 1) * i) / (segment.length - 1)
            const p = { x: x + nx * d, z: z + nz * d }
            segment[i].set(p.x, ground(g, p) + 0.09, p.z)
          }
          m.strip(segment, Math.abs(j) === 2 ? 0.13 : 0.07, alert, 0.85, false)
          const d = 1 + (len - 1) * a.charge
          const p = { x: x + nx * d, z: z + nz * d }
          m.stamp('glow', p.x, ground(g, p) + 0.13, p.z, 0.32, alert, 0.95)
        }
      } else if (a.kind === 'pouncer' || a.kind === 'sower') {
        const distance = a.range ?? 0
        const p = clampTarget(g, { x: x + dx * distance, z: z + dz * distance })
        const bottom = ground(g, p)
        m.mark('danger', { ...p, r: radius, spell, turn }, 1, alert, 0.96, 1 - saturate(a.windup))
        if (a.kind === 'sower') {
          const time = 0.6 + distance / 22,
            h = y + 1.1 * a.scale
          for (let i = 0; i < segment.length; i++) {
            const q = i / 9
            segment[i].set(
              x + (p.x - x) * q,
              h + (bottom - h) * q + 14 * time * time * q * (1 - q),
              z + (p.z - z) * q,
            )
          }
          m.strip(segment, 0.14, alert, 0.74)
        }
      } else if (a.kind === 'arcwing' || a.kind === 'gunner') {
        const n = a.kind === 'arcwing' ? 1 : 0
        const h = y + 1.1 * a.scale
        m.stamp('glow', x, h, z, 0.54 + 0.74 * (1 - saturate(a.windup)), alert, 0.78)
        for (let i = -n; i <= n; i++) {
          const angle = Math.atan2(dx, dz) + i * 0.27
          for (let j = 0; j < segment.length; j++) {
            const d = (radius * j) / 9
            segment[j].set(x + Math.sin(angle) * d, h, z + Math.cos(angle) * d)
          }
          m.strip(segment, 0.127, alert, 0.81, false)
          const p = segment[Math.floor(((t * 2) % 1) * 10)]
          m.stamp('glow', p.x, p.y, p.z, 0.28, alert, 0.8)
        }
      } else if (a.kind === 'boss' && a.queue.length >= 3) {
        const distance = a.range ?? radius
        const p = clampTarget(g, { x: x + dx * distance, z: z + dz * distance })
        const w = summonRadius(spell, 'mage', false, 1)
        const shape = { ...p, r: w, spell, turn }
        m.mark('danger', shape, 1, alert, 0.94, 1 - saturate(a.windup))
        m.mark('glyph', shape, 0.91, alert, 0.71, 0, 0, t)
      } else if (a.kind === 'boss' && a.attack === 'light') {
        const double = g.wave % 6 === 0
        const n = (a.hp < a.maxHp / 2 ? 16 : 12) - (double ? 4 : 0)
        for (let j = 0; j < n * (double ? 2 : 1); j++) {
          const angle = Math.atan2(dx, dz) + (tau * (j + (j >= n ? 0.5 : 0))) / n,
            len = j >= n ? 4 : 7
          this.line(x, y + 0.12, z, Math.sin(angle) * len, 0, Math.cos(angle) * len, 0.03, alert)
        }
      } else {
        this.indicator(a, radius, alert, 0.96, 1 - saturate(a.windup))
        if (a.attack === 'light') this.indicator(a, radius / (1 + a.windup * 1.7), pale, 1, 0)
      }
    }
    if (a.burn > 0 || a.slow > 0 || a.root > 0 || a.stun > 0) {
      // Keep the stun stars clear above the head.
      if (a.burn > 0) {
        const heat = saturate(a.burn * 5)
        for (let i = 0; i < 3; i++) {
          const angle = (i * tau) / 3 + t * 1.4
          const f = (t * 1.53 + i / 3) % 1
          const s = a.scale
          const px = x + s * (Math.sin(angle) * 0.34 + f * f * 0.36) - a.vx * f * 0.054
          const py = y + s * (1.46 + 1.44 * f)
          const pz = z + s * 0.33 * Math.cos(angle) - a.vz * f * 0.054
          const fade = heat * Math.sin(f * Math.PI)
          m.stamp(
            'smoke',
            px,
            py,
            pz,
            s * (0.42 + 0.72 * f),
            '#413748',
            0.78 * fade,
            0.35 + 0.65 * f,
            i + 0.45,
          )
          m.stamp('glow', px, py - 0.11, pz, 0.14 * s, '#ff921d', fade)
          m.stamp(
            'ember',
            x + s * 0.46 * Math.cos(angle),
            y + s * 0.43,
            z + s * 0.46 * Math.sin(angle),
            s * 0.53,
            '#ff7421',
            heat * 0.8,
            0,
            i,
          )
        }
      }
      if (a.slow > 0) {
        for (let i = 0; i < 5; i++) {
          const f = (t * 1.87 + i * 0.2) % 1
          const angle = i * 2.4 + Math.floor(t * 1.87 + i * 0.2)
          const dx = 0.48 * Math.cos(angle) * a.scale
          const dz = 0.48 * Math.sin(angle) * a.scale
          const s = 0.043 * saturate(a.slow * 4) * Math.sin(f * Math.PI) * a.scale
          const py = y + a.scale * (1.61 - 1.56 * f * f)
          this.core.put(x + dx, py, z + dz, s, s * (1 + 2 * f), s, '#37ceff')
          this.core.put(x + dx, py + s, z + dz + s * 0.48, s * 0.67, s, s * 0.67, pale)
        }
      }
      if (a.root > 0 || a.slow > 0) {
        m.mark(
          a.root > 0 ? 'roots' : 'rime',
          { x, z, r: 1.12, spell: a.root > 0 ? 'a' : 'xxy' },
          1,
          a.root > 0 ? '#86ff59' : '#72dcff',
          0.87 * saturate(Math.max(a.slow, a.root) * 5),
          0,
          0,
        )
      }
      if (a.root > 0) {
        const growth = saturate(a.root * 5)
        for (let j = 0; j < 2; j++) {
          for (let i = 0; i < path.length; i++) {
            const f = i / (path.length - 1)
            const angle = j * Math.PI + f * 6.8 + Math.sin(t * 3) * 0.11
            const r = (0.58 - 0.19 * f) * a.scale
            path[i].set(x + r * Math.cos(angle), y + 0.09 + f * a.scale * growth, z + r * Math.sin(angle))
          }
          m.strip(path, 0.135 * a.scale, '#75ed37', growth, true, 'leaf')
        }
      }
      const color = a.stun > 0 ? '#ffef24' : a.root > 0 ? '#76fa3f' : a.burn > 0 ? '#ff365f' : '#00cfff'
      for (let i = 0; i < 6; i++) {
        const angle = (i * tau) / 6 + t * 4
        this.star.put(
          x + Math.sin(angle) * 0.57,
          y + (a.stun > 0 ? 2.18 : 0.4 + 0.2 * Math.sin(angle * 3)),
          z + Math.cos(angle) * 0.57,
          0.09,
          0.22,
          0.09,
          color,
        )
      }
    }
    if (a.kind !== 'player' && a.kind !== 'boss') return
    const error = RECIPES[spell].dud
    if (error) this.misfire(x, y + 0.22, z, 1.1 + 0.1 * Math.sin(t * 24), 0.84)
    if (!a.attack) {
      for (let i = 0; i < a.queue.length; i++) {
        const angle = t * (error ? -7 : 3) + (i * tau) / a.queue.length
        this.spiral(x, y + 1 + 0.4 * Math.sin(angle), z, 0.94, 0.31, angle, ink(a.queue[i]), 0.8, 1.2)
      }
      return
    }
    const heavy = a.attack === 'heavy',
      px = x + dx,
      py = y + 1.31,
      pz = z + dz,
      s = 0.15 + 0.29 * charge + 0.017 * Math.sin(t * 23),
      r = (heavy ? 2.4 : 1.77) * (0.63 + charge * 0.37),
      family = element(spell),
      count = Math.max(2, a.queue.length)
    const seal = { x, z, r, spell, turn }
    m.mark('glyph', seal, 1, c, (0.45 + charge * 0.55) * (error ? 0.48 : quiet), charge, 0, -t)
    if (heavy) m.mark('wave', seal, 1.31 - (t % 1) * 0.88, c, charge * 0.52 * quiet * (1 - (t % 1)))
    m.stamp('glow', px, py, pz, s * 3.82, c, 0.7)
    m.stamp('flash', px, py, pz, s * 6, c, charge * 0.82, charge, 0, 0.13)
    this.core.put(px, py, pz, s * 0.64, s * 0.64, s * 0.64, pale)
    this.light(px, py, pz, c, charge * 19 + 4)
    // Each loaded color is drawn from the glyph, bends up around the
    // fighter and feeds into a single point at the front of the cast.
    for (let i = 0; i < count; i++) {
      const theta = t * (error ? -11 : 5.2) + (i * tau) / count
      const ingredient = a.queue.length ? a.queue[i % a.queue.length] : spell
      const dye = error ? c : ink(ingredient)
      for (let j = 0; j < path.length; j++) {
        const q = j / 24,
          w = q * q * (3 - 2 * q),
          a = theta - q * 5.33,
          arc = r * (0.16 + Math.sin(q * 2.23) * 0.71),
          h = (1 - w) * 1.31 + Math.sin(Math.PI * q) * (0.21 + Math.cos(a) * 0.62)
        path[j].set(x + dx * (1 - w) + arc * Math.cos(a), y + 0.07 + h, z + dz * (1 - w) + arc * Math.sin(a))
      }
      m.strip(path, s * 0.72, dye, 0.82, true, brush(error ? spell : ingredient))
      m.strip(path, s * 0.16, pale, 0.54)
      const p = path[Math.floor(23 * (1 - ((t * 1.57 + i * 0.36) % 1)))]
      m.stamp('glow', p.x, p.y, p.z, s * 1.47, dye, 0.79)
    }
    if (family === 'frost') {
      for (let i = 0; i < 5; i++) {
        const a = t * 3.4 + (i * tau) / 5
        const q = rot.setFromUnitVectors(up, axis.set(Math.cos(a), 0.66, Math.sin(a)).normalize())
        this.ice.put(
          px + s * 1.31 * Math.cos(a),
          py + s * Math.sin(a * 2),
          pz + s * 1.31 * Math.sin(a),
          s * 0.19,
          s * 0.54,
          s * 0.16,
          c,
          q,
        )
      }
    } else if (family === 'bolt') {
      const a = t * 11
      this.bolt(px, py, pz, Math.cos(a) * r, -1.14, Math.sin(a) * r, '#9a7fff', 7, charge * 0.65)
    } else if (family === 'tide') {
      for (let i = 0; i < 9; i++) {
        const phase = i * 2.4 + t * 3.2
        const d = s * (1.32 + 0.6 * Math.sin(phase * 1.7))
        const drop = s * (0.07 + 0.08 * hash(i))
        this.core.put(
          px + d * Math.cos(phase),
          py + s * Math.sin(phase * 2),
          pz + d * Math.sin(phase),
          drop,
          drop * 1.42,
          drop,
          '#b6f6ff',
        )
      }
    } else if (brush(spell) === 'fire') {
      m.stamp('flame', px, py, pz, s * 1.59, c, 0.82, 0.18, 1)
      for (let i = 0; i < 10; i++) {
        const u = (i / 10 + t * 1.26) % 1,
          theta = i * 2.4 + u * 2.17
        const d = s * (1 + u * 1.84)
        m.stamp(
          'ember',
          px + d * Math.cos(theta),
          py + u * 1.63,
          pz + d * Math.sin(theta),
          s * 0.43,
          c,
          1 - u,
          u,
          i,
        )
      }
    }
  }
  // Ease down nearby detail without changing the footprint of an active spell.
  private clearance(g: Game, x: number, z: number) {
    let value = 1
    for (const actor of g.actors) {
      if (actor.hp <= 0) continue
      const dist2 = (x - actor.x) ** 2 + (z - actor.z) ** 2
      value = Math.min(value, 0.14 + 0.86 * saturate((dist2 - 0.24) / 1.15))
    }
    return value
  }

  // Only live simulation fields animate. Death pigment and retired
  // splashes must never look like a hazard or a usable healing pool.
  private field(g: Game, p: Field) {
    const { x, z, r, id, kind, color: c } = p
    const elapsed = p.duration - p.life + this.age
    const m = this.magic,
      fade = saturate((p.life - this.age) * 3.1),
      age = saturate(elapsed / p.duration)
    const floor = ground(g, p)
    if (element(p.spell) === 'frost') {
      for (let i = 0; i < (this.high ? 6 : 3); i++) {
        const u = (elapsed * 0.73 + i * 0.381) % 1,
          a = id + i * 2.4
        const d = r * outline(p, a) * (0.35 + 0.54 * hash(id + i))
        m.stamp(
          'snow',
          x + Math.sin(a) * d + 0.22 * Math.sin(a + u * 5),
          floor + 0.21 + (1 - u) * 1.12,
          z + Math.cos(a) * d,
          0.11 + 0.085 * hash(id - i),
          pale,
          fade * 0.84 * Math.sin(Math.PI * u),
          u,
          id + i,
          a + u * 2,
        )
      }
    }
    if (kind === 'water' || kind === 'storm') {
      if (kind === 'storm') {
        const now = Math.floor(elapsed * 6)
        const theta = hash(id + now) * tau
        const reach = r * outline(p, theta)
        m.mark('seams', p, 1.17, c, 0.6 * fade, age, id)
        this.bolt(
          x,
          floor + 0.19,
          z,
          reach * Math.sin(theta),
          0.22,
          reach * Math.cos(theta),
          '#af83ff',
          id,
          0.58 * fade,
        )
      }
      return
    }
    if (kind === 'steam') {
      for (let i = 0; i < 6; i++) {
        const t = (elapsed * 0.76 + i / 6) % 1,
          a = i * 2.4 + id,
          d = r * outline(p, a) * Math.sqrt(hash(id - i)) * 0.69
        m.stamp(
          'smoke',
          x + Math.sin(a) * d,
          floor + 0.23 + t * r * 0.57,
          z + Math.cos(a) * d,
          r * (0.34 + 0.22 * t),
          '#dee5ff',
          fade * Math.sin(t * Math.PI) * 0.61,
          t,
          id + i,
        )
      }
      return
    }
    const fire = kind === 'fire'
    const heat = fire ? fireHeat(p.life - this.age) : 1
    if (kind === 'growth' || (kind === 'heal' && element(p.spell) === 'vine')) {
      const count = Math.min(this.high ? 33 : 16, Math.ceil(r * r * 2.1))
      for (let i = 0; i < count; i++) {
        const a = i * 2.4 + id,
          d = r * outline(p, a) * Math.sqrt((i + 0.45) / count) * 0.93
        const px = x + d * Math.sin(a),
          pz = z + d * Math.cos(a)
        const bud = hash(id * 3 + i)
        const sprout = saturate((elapsed - (0.18 * d) / r - 0.1 * bud) * 5) * fade
        const clearance = this.clearance(g, px, pz)
        const size = (0.41 + 0.52 * bud) * sprout * (0.7 + 0.3 * clearance)
        if (size < 0.01) continue
        const flower = i % 5 === 0 || (p.spell === 'aaaa' && i % 3 === 0)
        const sway = Math.sin(this.clock * 2.9 + px + pz) * 0.14
        const plant = flower ? this.flowers : this.grasses
        plant.put(
          px,
          ground(g, { x: px, z: pz }) + 0.11,
          pz,
          size,
          size * (0.8 + 0.48 * sprout + sway) * clearance,
          size,
          kind === 'heal' ? '#beffff' : '#ffffff',
          rot.setFromAxisAngle(up, a + sway),
        )
      }
    }
    const count = fire ? 7 : kind === 'growth' ? 4 : 10
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + id,
        d = r * outline(p, a) * Math.sqrt((i + 0.5) / count)
      const f = (elapsed * (fire ? 1.08 : 0.73) + i * 0.31) % 1
      const s = Math.sin(Math.PI * f) * fade * Math.min(0.068, r * 0.034) * heat
      const px = x + Math.sin(a) * d,
        pz = z + Math.cos(a) * d
      const y = ground(g, { x: px, z: pz }) + 0.09 + f * 0.77
      if (kind === 'heal' && i % 2) {
        this.line(px - 0.14, y, pz, 0.28, 0, 0, s * 0.64, pale)
        this.line(px, y, pz - 0.11, 0, 0.1, 0.22, s * 0.64, pale)
      } else {
        this.star.put(
          px,
          y,
          pz,
          s * (fire ? 0.33 : 0.62),
          s * (fire ? 1.42 : 1.62),
          s * (fire ? 0.33 : 0.62),
          fire ? '#ffc445' : '#bbff92',
        )
      }
      if (fire) {
        const h =
          Math.min(0.81, r * 0.33) *
          (0.58 + 0.51 * hash(id + i * 7)) *
          (1 + 0.09 * Math.sin(elapsed * 7 + i)) *
          Math.sqrt(heat)
        const base = y - f * 0.77
        const clearance = this.clearance(g, px, pz)
        const flame = fade * clearance
        m.stamp('ember', px, base + h * 0.44, pz, h * 1.29, c, flame * 0.82, f, id + i * 0.13)
        // Reserve the shared sprite budget for gameplay cues in crowded fights.
        const detail = this.high && g.fields.length <= 16
        if (detail) {
          m.surfaces.plume(px, base + h * 0.83, pz, h * 1.12, h * 1.75, c, elapsed, 2, flame * 0.92, id + i)
          const drift = f * f * 0.34
          const spark = fade * Math.sin(f * Math.PI)
          m.stamp(
            'glow',
            px + drift,
            base + 0.26 + f * 1.28,
            pz + drift * Math.sin(a),
            0.095 * h,
            '#ff8827',
            spark,
          )
        }
        if (detail && i % 3 === 0)
          m.stamp(
            'smoke',
            px + f * 0.36,
            base + 0.4 + f * 1.24,
            pz,
            h * (0.57 + f * 0.85),
            '#554452',
            flame * 0.42 * Math.sin(f * Math.PI),
            0.5 + 0.5 * f,
            id + i,
          )
      } else if (kind === 'heal') {
        m.stamp('glow', px, y, pz, s * 5, '#aaffde', 0.48, f, id + i * 0.13)
      } else {
        rot.setFromUnitVectors(up, axis.set(Math.sin(a + f * 5), 0.56, Math.cos(a + f * 5)).normalize())
        this.crystal.put(px, y, pz, s * 1.16, s * 2.87, s * 0.46, c, rot)
      }
    }
    if (fire) this.light(x, floor + 1.28, z, '#ff7727', (15 + 3 * Math.sin(elapsed * 17 + id)) * fade * heat)
  }
  update(
    dt: number,
    g: Game,
    cam: T.Camera,
    self: string,
    online: boolean,
    couch: boolean,
    elevation: T.Texture,
    high = true,
  ) {
    this.high = high
    this.self = self
    this.couch = couch
    this.age = online && g.time === this.lastTime ? Math.min(0.05, this.age + dt) : 0
    this.lastTime = g.time
    this.clock += dt
    const t = this.clock,
      m = this.magic
    m.begin(t, cam, elevation)
    m.fields.update(g.fields, this.age, (x, z, size) => m.stamp('surface', x, 0, z, size, pale))
    this.flash = Math.max(0, this.flash - dt * 1.52)
    for (const l of this.lights) l.intensity *= Math.exp(-dt * 9.8)
    for (const b of this.all) b.count = 0
    for (const a of g.actors)
      if (a.hp > 0) {
        const tag =
          couch && a.kind === 'player' ? tags[Number(a.id.slice(1)) - 1] : a.id === self ? tags[0] : undefined
        this.stance(g, a, tag)
      }
    for (const h of g.hazards) this.hazard(g, h)
    this.bursts = this.bursts.filter((b) => {
      b.t += dt
      if (b.t > b.life) return false
      this.blast(b, g)
      return true
    })
    this.sparks = this.sparks.filter((d) => {
      d.life -= dt
      if (d.life <= 0) return false
      d.x += d.u * dt
      d.z += d.w * dt
      d.y += d.v * dt
      d.v -= dt * 21
      if (d.y < 0 && d.y < ground(g, d)) {
        if (!d.dust || d.v > -2.8) return false
        d.v *= -0.48
        d.y = ground(g, d)
        d.u *= 0.56
        d.w *= 0.56
      }
      const s = d.size * saturate(d.life * 5)
      const speed = axis.set(d.u, d.v, d.w).length()
      const q = rot.setFromUnitVectors(up, axis.normalize())
      if (d.dust) this.chip.put(d.x, d.y, d.z, s * 0.8, s, s * 0.54, d.color, q)
      else {
        this.star.put(d.x, d.y, d.z, s, s * (1 + speed * 0.58), s, d.color, q)
        if (d.size > 0.034) m.stamp('glow', d.x, d.y, d.z, s * 7, d.color, 0.64)
      }
      return true
    })
    for (const id of this.launches.keys())
      if (!g.projectiles.some((p) => p.id === id)) this.launches.delete(id)
    for (const p of g.projectiles) {
      if (!this.launches.has(p.id)) this.launches.set(p.id, t - dt)
      const elapsed = t - this.launches.get(p.id)!
      const style = brush(p.spell)
      const c = p.color,
        s = Math.max(0.18, p.r) * (1 + p.charge * 0.33),
        age = Math.min(this.age, p.life)
      const x = p.x + p.vx * age,
        y = p.y + p.vy * age - (p.lob ? 14 * age * age : 0),
        z = p.z + p.vz * age
      const speed = Math.hypot(p.vx, p.vz) || 1
      for (let j = -1; j <= 1; j++) {
        for (let i = 0; i < path.length; i++) {
          const v = i / 24,
            d = v * Math.min(elapsed, p.lob ? 0.27 : p.heavy ? 0.18 : 0.138),
            a = t * 18 + i * 0.39 + j * 2,
            stretch = s * saturate(elapsed * 9) * (0.21 + 0.91 * Math.sin(v * 2.22)),
            height = stretch * Math.sin(a) * j,
            width = stretch * Math.cos(a) * j
          path[i].set(
            x - p.vx * d + (width * p.vz) / speed,
            y - (p.vy * d + (p.lob ? 14 * d * d : 0)) + height,
            z - p.vz * d - (width * p.vx) / speed,
          )
        }
        m.strip(path, s * (j ? 0.82 : 2.13), c, j ? 0.74 : 0.94, true, style)
        if (!j) {
          m.strip(path, s * 0.53, pale, 0.91)
          if (style === 'fire')
            for (let i = 4; i <= 24; i += 4) {
              const q = path[i]
              m.stamp(
                'smoke',
                q.x,
                q.y + 0.06,
                q.z,
                s * (1.1 + i * 0.06),
                '#422e41',
                0.52 - i * 0.015,
                i / 24,
                p.id + i,
              )
              m.stamp('flame', q.x, q.y, q.z, s * 1.68, c, 0.76 - i * 0.028, i / 34, p.id + i)
            }
        }
      }
      if (p.lob) {
        const hit = { x: p.x + p.vx * p.life, z: p.z + p.vz * p.life }
        const heal = p.placed || RECIPES[p.spell].field === 'heal'
        const enemy = this.hostile(g, p.owner)
        m.mark(
          heal ? 'sanctuary' : 'danger',
          { ...hit, r: splashRadius(p.spell, p.splash), spell: p.spell, turn: Math.atan2(p.vx, p.vz) },
          1,
          enemy ? alert : c,
          enemy ? 0.95 : 0.9 * this.quiet(g, p.owner),
          elapsed / (elapsed + p.life),
          p.id,
        )
      }
      m.stamp('glow', x, y, z, s * 4.3, c, 0.83)
      if (style === 'fire') m.stamp('flame', x, y, z, s * 2.4, c, 0.87)
      m.stamp('flash', x, y, z, s * 3.16, c, 0.87, 0, p.id, t * 0.58)
      this.core.put(x, y, z, s * 0.74, s * 0.74, s * 0.74, pale)
      this.light(x, y + 0.2, z, c, s * 39)
    }
    for (const field of g.fields) this.field(g, field)
    for (const b of this.all) b.flush()
    m.end()
  }
}
