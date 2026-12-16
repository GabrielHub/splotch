import * as T from 'three'
import {
  aimRange,
  summonRadius,
  splashRadius,
  pool,
  school,
  recipe,
  RECIPES,
  type Actor,
  type Game,
  type GameEvent,
  type Spell,
  type Hazard,
} from './model'
import { Magic } from './magic'
import { tags } from './couch'
import { ground } from './collision'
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
const pale = '#fffde4'
const path = Array.from({ length: 25 }, () => new T.Vector3())
const segment = path.slice(0, 10)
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
type Burst = { e: GameEvent; t: number; life: number }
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
  private magic = new Magic(this.root)
  private lastTime = -1
  private age = 0
  private sparks: Spark[] = []
  private bursts: Burst[] = []
  private fan = new Batch(wedge, flat)
  private ring = new Batch(band(0.05), flat)
  private warning = new Batch(band(0.014), flat)
  private core = new Batch(new T.IcosahedronGeometry(1, 1), new T.MeshBasicMaterial(), 680)
  private star = new Batch(new T.OctahedronGeometry(1), flat, 2400)
  private chip = new Batch(
    new T.DodecahedronGeometry(1),
    new T.MeshStandardMaterial({ flatShading: true }),
    380,
  )
  private crystal = new Batch(
    new T.OctahedronGeometry(1),
    new T.MeshPhongMaterial({ shininess: 65, flatShading: true }),
    540,
  )
  private beam = new Batch(new T.CylinderGeometry(1, 1, 1, 4), flat, 320)
  private all = [this.fan, this.ring, this.core, this.star, this.beam, this.chip, this.crystal, this.warning]
  private lights = Array.from({ length: 3 }, () => new T.PointLight(0xffffff, 0, 10, 1.62))
  constructor() {
    this.root.add(...this.all, ...this.lights)
    for (const b of this.all) b.renderOrder = 4
  }
  reset() {
    this.sparks = []
    this.bursts = []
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
  event(e: GameEvent, actors: Actor[], self: string) {
    const { kind, x, y, z, spell, color, heavy, dx, dz, hazard } = e
    const impact = kind === 'impact',
      ko = kind === 'death',
      cast = kind === 'cast'
    const big = !!hazard || !!heavy
    const family = element(spell)
    const fire = family === 'meteor' || family === 'flame'
    const actor = actors.find((a) => a.id === e.owner)
    const slash = cast && actor?.role === 'warrior' && !(actor.kind === 'boss' && !e.heavy)
    const life = impact
      ? big
        ? 1.28
        : 0.56
      : ko
        ? 0.78
        : slash
          ? 0.33
          : kind === 'chain'
            ? 0.215
            : kind === 'spawn' || kind === 'heal'
              ? 0.42
              : kind === 'dash'
                ? 0.28
                : kind === 'hit'
                  ? 0.13
                  : cast
                    ? 0.16
                    : 0
    if (life) this.bursts.push({ e, t: 0, life })
    if (this.bursts.length > 100) this.bursts.shift()
    if (ko || (impact && big) || (kind === 'hit' && e.target === self))
      this.flash = Math.max(this.flash, hazard ? 0.43 : ko ? 0.29 : 0.21)
    if (ko || cast || impact) this.light(x, Math.max(1.6, y), z, color, hazard ? 99 : big ? 47 : 13)
    const count = impact
      ? hazard
        ? 115
        : heavy
          ? 69
          : 27
      : ko
        ? 59
        : kind === 'hit'
          ? 16
          : cast
            ? 19
            : kind === 'dash'
              ? 14
              : kind === 'break'
                ? 11
                : 0
    for (let i = 0; i < count && this.sparks.length < 1900; i++) {
      const a = rand() * tau
      const speed = (2 + rand() * (impact ? Math.max(6, e.r * 4) : 7)) * (cast ? 0.55 : 1)
      const dust = (impact && big && i % 8 === 0) || (kind === 'break' && i % 3 === 0)
      const c = dust ? (i % 2 ? '#68606c' : '#34303a') : fire ? sparkHot[i % 3] : i % 3 ? pale : color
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
  // Animated, forked discharge. Hold the path for ~50ms to avoid white noise.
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
    const k = seed + Math.floor(this.clock * 19)
    const spread = Math.min(1.6, Math.hypot(dx, dy, dz) * 0.13)
    for (let i = 0; i < path.length; i++) {
      const f = i / 24,
        r = spread * Math.sin(f * Math.PI)
      path[i].set(
        x + dx * f + r * (hash(k + 3 * i) - 0.5),
        y + dy * f + r * (hash(k - 5 * i) - 0.5),
        z + dz * f + r * (hash(k - 7 * i) - 0.5),
      )
      if (i % 6 === 2) {
        const a = k + i * 8.23
        for (let j = 0; j < segment.length; j++) {
          const t = j / 9
          segment[j].copy(path[i])
          segment[j].x += t * (dx * 0.2 + Math.sin(a) * spread * 1.68) + (hash(k + j) - 0.5) * spread * 0.29
          segment[j].y += dy * t * 0.16
          segment[j].z += t * (dz * 0.2 + Math.cos(a) * spread * 1.68) + (hash(k - j) - 0.5) * spread * 0.29
        }
        this.magic.strip(segment, 0.16 * power, c, power)
      }
    }
    this.magic.strip(path, 0.52 * power, c, power, false)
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
    if (kind === 'chain') {
      this.bolt(x, y, z, dx * r, 0, dz * r, c, id, fade)
      return
    }
    if (kind === 'spawn' || kind === 'heal') {
      m.stamp('wave', x, floor + 0.13, z, r * (0.5 + f), c, fade)
      return
    }
    if (kind === 'dash') {
      for (let j = -1; j <= 1; j += 2) {
        for (let i = 0; i < path.length; i++) {
          const q = 3.2 * f - i * 0.125
          path[i].set(x + q * dx + 0.43 * dz * j, y + 0.52, z + q * dz - 0.43 * dx * j)
        }
        m.strip(path, 0.47, c, fade)
      }
      return
    }
    if (kind === 'cast' && life === 0.33) {
      for (let j = 0; j < (heavy ? 2 : 1); j++) {
        const a = Math.atan2(dx, dz) + Math.PI * j + 2.4 * f + 0.26
        for (let i = 0; i < path.length; i++) {
          const q = i / 24,
            theta = a - 2.95 * q,
            d = r * (0.5 + 0.52 * Math.sin(f ** 0.6 * Math.PI)) * (1 - q * 0.17)
          path[i].set(x + Math.sin(theta) * d, y + (q - 0.5) * 1.46, z + Math.cos(theta) * d)
        }
        m.strip(path, 1.04, c, Math.sin(Math.sqrt(f) * Math.PI))
      }
      return
    }
    if (kind === 'hit' || kind === 'cast') {
      m.stamp('flash', x, y, z, kind === 'hit' ? 2.3 : 1.6, c, fade)
      m.stamp('glow', x, y, z, 1.04, c, fade)
      return
    }
    const big = !!hazard || heavy
    const water = family === 'tide',
      fire = family === 'meteor' || family === 'flame'
    const boom = family === 'prism' || fire
    const front = 1 - (1 - saturate(t / 0.47)) ** 3
    const flash = saturate(1 - t / (big ? 0.24 : 0.15))
    const center = kind === 'death' ? y + 0.68 : y
    const duration = saturate(1 - t / (big ? 0.63 : 0.33))
    if (big && t < 1.15) m.stamp('crack', x, floor + 0.052, z, r * 1.14, c, fade, f, id)
    if (water) m.stamp('foam', x, floor + 0.14, z, r * front * 1.23, c, fade, f, id)
    m.stamp('wave', x, floor + 0.12, z, r * front * 1.32, c, duration, f, id)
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
    if (boom || spell === 'xb' || kind === 'death' || big) {
      const n = big ? (r > 3.45 ? 10 : 6) : 4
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
          water || spell === 'xb' ? '#deedf5' : boom ? '#39323d' : '#aea6bc',
          fade * (boom ? 1.15 : 0.78),
          f,
          a,
        )
        if (boom && t < 0.82)
          m.stamp(
            'flame',
            px,
            y + 0.26 + 1.34 * lift,
            pz,
            size * 1.6,
            c,
            saturate(1.34 - t * 1.8),
            t * 1.38,
            a,
          )
      }
    }
    if (family === 'bolt' && t < 0.29) {
      const amount = 1 - t / 0.29
      if (big) this.bolt(x, y, z, 1.2, 16, -1.8, '#bd9fff', id, amount * 1.42)
      for (let i = 0; i < 5; i++) {
        const a = (i * tau) / 5 + id
        this.bolt(x, y, z, Math.sin(a) * r, 0.13, Math.cos(a) * r, c, i + id, amount * 0.82)
      }
    }
    if (family === 'frost' || family === 'vine' || water) {
      const spike = family === 'frost' || family === 'vine'
      const count = water ? 22 : 14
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
            segment[j].set(px + sn * v * h * 0.44, bottom + h * 1.32 * v, pz + cs * v * h * 0.44)
          }
          m.strip(segment, size * 0.24, i % 4 ? '#8ae5ff' : pale, fade)
        } else if (spike) {
          const q = rot.setFromUnitVectors(up, axis.set(sn * 0.45, 1, cs * 0.45).normalize())
          this.crystal.put(px, bottom + h * 0.48, pz, h * 0.21, h * 0.86, h * 0.18, i % 4 ? c : pale, q)
          m.stamp('glow', px, bottom + h * 0.91, pz, h * 0.65, c, fade)
        }
      }
    }
    const flare = kind === 'death' ? 0.42 : family === 'bolt' ? 0.68 : 0.85
    m.stamp('glow', x, center, z, r * (1.6 + flash), c, flash * flare)
    m.stamp('flash', x, center, z, r * 2.35, pale, flash ** 2 * flare)
  }
  private hazard(g: Game, h: Hazard) {
    const { x, z, r, color: c, id, kind } = h
    const life = Math.max(0, h.life - this.age),
      f = 1 - life / h.duration
    const y = ground(g, h) + 0.097,
      m = this.magic
    const t = this.clock
    const bright = 0.41 + 0.49 * f
    m.stamp('glyph', x, y, z, r * 1.07, c, bright, f, id, t * 0.78)
    this.warning.put(x, y + 0.01, z, r, 1, r, c)
    this.warning.put(x, y + 0.02, z, r * f, 1, r * f, pale)
    if (kind === 'meteor' && life < 0.65) {
      const p = life / 0.65,
        height = 13 * p * (1.4 - 0.4 * p)
      const size = r * 0.257,
        px = x - height * 0.46,
        py = y + height + size * 0.57,
        pz = z - height * 0.19
      m.rock(px, py, pz, size, t)
      for (let j = 10; j >= 0; j--) {
        const v = j * 0.1,
          d = j * size * 0.62
        const a = px - d * 0.46 + Math.sin(t * 22 + j) * size * 0.34,
          b = py + d,
          o = pz - d * 0.19 + Math.cos(t * 15 + j) * size * 0.28
        m.stamp('flame', a, b, o, size * (2 - v * 0.97), c, 1 - v * v, v * 0.83, id + j)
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
      if (life < 0.25) this.bolt(x, y, z, 1.18, 14, -1.86, '#be92ff', id, 0.48)
      m.stamp('flash', x, y, z, r, c, bright)
    } else if (kind === 'vortex' || kind === 'nova') {
      m.stamp('spiral', x, y, z, r * 1.07, c, 0.9, f, id, t)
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
  private indicator(a: Actor, radius: number, color: string) {
    const { x, z, dx, dz } = a
    const y = a.y + 0.09
    if (a.attack === 'light') {
      const angle = Math.atan2(dx, dz)
      this.fan.put(x, y, z, radius, 1, radius, color, rot.setFromAxisAngle(up, angle))
      for (const i of [-1, 1]) {
        const rad = angle + i * fanAngle
        this.line(x, y, z, Math.sin(rad) * radius, 0, Math.cos(rad) * radius, 0.023, color)
      }
    } else this.warning.put(x, y, z, radius, 1, radius, color)
  }
  private stance(g: Game, a: Actor, tag?: string) {
    const { x, y, z, dx, dz, charge } = a
    const floor = ground(g, a)
    const spell = recipe(a.queue),
      c = ink(spell),
      m = this.magic,
      t = this.clock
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
          heavy = a.attack === 'heavy'
        const r = summonRadius(spell, a.role, heavy, charge)
        if (r || (a.role === 'mage' && heavy)) {
          const reach = a.role !== 'warrior' ? dist : heavy ? 0 : dist * 0.64
          const p = clampTarget(g, { x: x + dx * reach, z: z + dz * reach })
          const width = r || splashRadius(spell, 2.65 + 1.25 * charge)
          this.warning.put(p.x, ground(g, p) + 0.09, p.z, width, 1, width, c)
        }
        if (a.role === 'warrior') this.indicator(a, dist, c)
        else {
          const extra = a.role === 'ranger' && heavy ? (charge >= 0.9 ? 2 : 1) : 0
          for (let j = -extra; j <= extra; j++) {
            const angle = Math.atan2(dx, dz) + 0.145 * j
            for (let i = 2; i < dist; i += 0.68) {
              const px = x + Math.sin(angle) * i,
                pz = z + Math.cos(angle) * i
              this.core.put(px, ground(g, { x: px, z: pz }) + 0.14, pz, 0.056, 0.043, 0.056, c)
            }
          }
        }
      }
    }
    if (a.windup > 0) {
      const radius = aimRange(a),
        alert = '#ff124e'
      if (a.kind === 'gunner') this.line(x, y + 0.25, z, dx * 12, 0, dz * 12, 0.045, alert)
      else if (a.kind === 'boss' && a.queue.length >= 3) {
        const distance = a.range ?? radius
        const p = clampTarget(g, { x: x + dx * distance, z: z + dz * distance })
        const w = summonRadius(spell, 'mage', false, 1)
        this.warning.put(p.x, 0.12, p.z, w, 1, w, alert)
        m.stamp('glyph', p.x, 0.12, p.z, w, alert, 0.86, 0, 0, t)
      } else if (a.kind === 'boss' && a.attack === 'light') {
        const double = g.wave % 6 === 0
        const n = (a.hp < a.maxHp / 2 ? 16 : 12) - (double ? 4 : 0)
        for (let j = 0; j < n * (double ? 2 : 1); j++) {
          const angle = Math.atan2(dx, dz) + (tau * (j + (j >= n ? 0.5 : 0))) / n,
            len = j >= n ? 4 : 7
          this.line(x, y + 0.12, z, Math.sin(angle) * len, 0, Math.cos(angle) * len, 0.03, alert)
        }
      } else {
        this.indicator(a, radius, alert)
        this.indicator(a, radius / (1 + a.windup * 1.7), pale)
      }
    }
    if (a.burn > 0 || a.slow > 0 || a.root > 0 || a.stun > 0) {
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
    for (let i = 0; i < a.queue.length; i++) {
      const angle = t * (3 + charge * 4) + (i * tau) / a.queue.length
      this.spiral(
        x,
        y + 1 + 0.4 * Math.sin(angle),
        z,
        0.89 + charge * 0.61,
        0.31,
        angle,
        ink(a.queue[i]),
        0.77,
        1 + charge * 1.25,
      )
    }
    if (!a.attack) return
    const px = x + dx,
      py = y + 1.29,
      pz = z + dz
    const s = 0.15 + 0.31 * charge + 0.018 * Math.sin(t * 28)
    const r = (a.attack === 'heavy' ? 2.27 : 1.66) * (0.6 + charge * 0.4)
    m.stamp('glyph', x, floor + 0.1, z, r, c, 0.35 + charge * 0.62, 0, 0, -t)
    m.stamp('glow', px, py, pz, s * 4, c)
    m.stamp('flash', px, py, pz, s * 5, c, charge * 0.77)
    this.light(px, py, pz, c, charge * 18)
    for (let i = 0; i < 3; i++) {
      const theta = t * 9 + (i * tau) / 3
      for (let j = 0; j < path.length; j++) {
        const q = j / 24,
          d = s * (0.7 + q * 3),
          angle = theta - q * 4.27
        path[j].set(
          px + d * Math.cos(angle),
          py + d * Math.sin(angle) * 0.84,
          pz + d * Math.sin(angle + theta),
        )
      }
      m.strip(path, s * 0.67, c, 0.85)
    }
  }
  update(
    dt: number,
    g: Game,
    cam: T.Camera,
    self: string,
    online: boolean,
    couch: boolean,
    elevation: T.Texture,
  ) {
    this.age = online && g.time === this.lastTime ? Math.min(0.05, this.age + dt) : 0
    this.lastTime = g.time
    this.clock += dt
    const t = this.clock,
      m = this.magic
    m.begin(t, cam, elevation)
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
    for (const p of g.projectiles) {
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
            d = v * (p.heavy ? 0.22 : 0.135),
            a = t * 18 + i * 0.39 + j * 2,
            height = s * Math.sin(a) * j,
            width = s * Math.cos(a) * j
          path[i].set(
            x - p.vx * d + (width * p.vz) / speed,
            y - (p.vy * d + (p.lob ? 14 * d * d : 0)) + height,
            z - p.vz * d - (width * p.vx) / speed,
          )
        }
        m.strip(path, s * (j ? 1.28 : 3.76), c, j ? 0.85 : 1)
      }
      m.stamp('glow', x, y, z, s * 4.3, c)
      if (element(p.spell) === 'flame') m.stamp('flame', x, y, z, s * 2.45, c)
      this.core.put(x, y, z, s * 0.74, s * 0.74, s * 0.74, pale)
      this.light(x, y + 0.2, z, c, s * 29)
    }
    for (let j = g.paint.length - 1; j >= 0; j--) {
      const p = g.paint[j],
        elapsed = g.time - p.time
      if (elapsed > 3.2) break
      const field = pool(p.spell)
      if (!field) continue
      const fire = field === 'burn'
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4 + p.id,
          f = (elapsed * (fire ? 1.52 : 0.87) + i * 0.31) % 1
        const s = Math.sin(Math.PI * f) * 0.065 * Math.min(1, 3.2 - elapsed)
        const r = Math.sqrt(i / 11) * p.r
        const x = p.x + Math.sin(a) * r,
          z = p.z + Math.cos(a) * r,
          y = ground(g, { x, z })
        this.star.put(
          x,
          y + 0.14 + f * 0.82,
          z,
          s * 0.66,
          s * (fire ? 2.2 : 1.46),
          s * 0.66,
          fire ? '#ffc42e' : '#ceffa2',
        )
        m.stamp(
          fire ? 'ember' : 'glow',
          x,
          y + 0.12 + f * 0.32,
          z,
          s * (fire ? 14 : 8),
          p.color,
          0.77,
          f,
          p.id + i * 0.13,
        )
      }
    }
    for (const b of this.all) b.flush()
    m.end()
  }
}
