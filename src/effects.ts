import * as T from 'three'
import {
  aimRange,
  splashRadius,
  recipe,
  RECIPES,
  type Actor,
  type Game,
  type GameEvent,
  type Spell,
} from './model.ts'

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
type Drop = {
  x: number
  y: number
  z: number
  u: number
  v: number
  w: number
  s: number
  life: number
  color: string
  steam: boolean
}
type Ripple = {
  life: number
  age: number
  x: number
  z: number
  y: number
  r: number
  color: string
  style: 'wave' | 'slash' | 'electric' | 'bloom' | 'pull' | 'crown'
  angle: number
}

function radialTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 96
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
  for (const [i, a] of [
    [0, 1],
    [0.22, 0.6],
    [0.48, 0.24],
    [0.7, 0.07],
    [1, 0],
  ])
    g.addColorStop(i, 'rgba(255,255,255,' + a + ')')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 96, 96)
  return new T.CanvasTexture(c)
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
function band(width: number, arc = tau) {
  const g = new T.RingGeometry(1 - width, 1, 72, 1, -arc / 2 + Math.PI / 2, arc)
  if (arc !== tau) {
    const p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const f = 1 - 0.18 * Math.pow((i % 73) / 72, 2)
      p.setXY(i, p.getX(i) * f, p.getY(i) * f)
    }
  }
  return g.rotateX(Math.PI / 2)
}
// The lip of a liquid impact rises in thin fingers around a lower sheet.
function crownGeometry() {
  const v: number[] = [],
    triangles: number[] = [],
    color: number[] = []
  for (let i = 0; i <= 128; i++) {
    const theta = (tau * i) / 128
    const spike = (0.5 + 0.5 * Math.sin(11 * theta + 1.5 * Math.sin(theta * 3))) ** 4
    const wave = Math.cos(7 * theta) * 0.1
    const height = 0.18 + spike * (0.58 + 0.28 * Math.sin(theta * 5)) + wave
    for (let j = 0; j < 4; j++) {
      const h = [0, 0.39, 0.89, 1][j]
      const r = 0.75 + wave * 0.4 + h * (0.17 + height * 0.32)
      const a = theta - 0.08 * h
      v.push(Math.sin(a) * r, h * height, Math.cos(a) * r)
      const c = [0.29, 0.91, 1.15, 1.65][j]
      color.push(c, c, c)
      const k = i * 4 + j
      if (i && j) triangles.push(k - 5, k - 4, k, k - 5, k, k - 1)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(v, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geo.setIndex(triangles)
  return geo
}
const colorOf = (spell: Spell) => RECIPES[spell].color
const plane = new T.PlaneGeometry(1, 1)
const flat = new T.MeshBasicMaterial({ side: T.DoubleSide, depthWrite: false })
const sphere = new T.IcosahedronGeometry(1, 1)
const fanAngle = Math.acos(0.23)
const wedge = new T.RingGeometry(0.972, 1, 48, 1, Math.PI / 2 - fanAngle, fanAngle * 2).rotateX(Math.PI / 2)
const dropMat = new T.MeshPhongMaterial({ shininess: 36, specular: 0xaaaaaa, flatShading: true })
dropMat.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `
    float edge = max(0.0,dot(normal, normalize(vViewPosition)));
    float coat = max(0.,dot(normal,normalize(vec3(-.36,.52,.86))));
    outgoingLight += diffuseColor.rgb*.2;
    outgoingLight = mix(vec3(.008,.004,.014),outgoingLight,smoothstep(.12,.29,edge));
    outgoingLight += smoothstep(.945,.99,coat)*vec3(.8,.77,.72);
    #include <opaque_fragment>
  `,
  )
}
export class Effects {
  root = new T.Group()
  drops: Drop[] = []
  rings: Ripple[] = []
  flash = 0
  private clock = 0
  private lastTime = -1
  private age = 0
  private splashes = new Batch(
    crownGeometry(),
    new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true }),
    60,
  )
  private fan = new Batch(wedge, flat)
  private light = new T.PointLight(0xffffff, 0, 6, 1.55)
  private beads = new Batch(sphere, dropMat, 1300)
  private core = new Batch(sphere, new T.MeshBasicMaterial(), 650)
  private ring = new Batch(band(0.055), flat)
  private arc = new Batch(band(0.17, Math.PI * 0.92), flat)
  private star = new Batch(new T.OctahedronGeometry(1), flat, 750)
  private beam = new Batch(new T.CylinderGeometry(1, 1, 1, 4), flat, 300)
  private mist = new Batch(
    plane,
    new T.MeshBasicMaterial({
      map: radialTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.59,
      blending: T.AdditiveBlending,
    }),
    550,
  )
  private all = [
    this.splashes,
    this.fan,
    this.beads,
    this.core,
    this.ring,
    this.arc,
    this.star,
    this.beam,
    this.mist,
  ]
  constructor() {
    this.root.add(...this.all, this.light)
    // Flat arcs must follow the opaque terrain before transparent glows.
    for (const b of this.all) b.renderOrder = 4
    this.mist.renderOrder = 7
  }
  reset() {
    this.drops = []
    this.rings = []
    this.light.intensity = this.flash = 0
    for (const b of this.all) b.count = 0
  }
  event(e: GameEvent, actors: Actor[], mine: string) {
    const { x, y, z, spell, color, kind, r, dx, dz } = e
    const actor = actors.find((a) => a.id === e.owner)
    const melee = kind === 'cast' && actor?.role === 'warrior' && !(actor.kind === 'boss' && !e.heavy)
    const pulse = (style: Ripple['style'], radius: number, life: number, angle = 0, height = 0.08) => {
      this.rings.push({ age: 0, x, z, y: height, r: radius, color, life, style, angle })
    }
    if (kind === 'chain') {
      pulse('electric', r, 0.18, Math.atan2(dx, dz), 1.1)
      return
    }
    if (melee) {
      pulse('slash', r || 3, 0.24, Math.atan2(dx, dz), 1.06)
      if (e.heavy) pulse('slash', r || 3, 0.26, Math.atan2(dx, dz) + Math.PI, 0.75)
    }
    if (kind === 'impact' || kind === 'death' || kind === 'spawn' || kind === 'heal') {
      const radius = Math.max(0.6, r)
      pulse(spell === 'ya' ? 'pull' : 'wave', radius, 0.34)
      if (kind === 'impact' && (e.heavy || radius > 1.35))
        pulse('crown', Math.min(4, radius) * 0.83, 0.46, rand() * tau, 0.022)
      if (spell.includes('a') && spell !== 'ya') pulse('bloom', radius, 0.55)
      if (e.heavy || kind === 'death') pulse('wave', radius * 1.18, 0.5)
      if (kind === 'death' || (e.heavy && e.owner === mine))
        this.flash = Math.max(this.flash, kind === 'death' ? 0.23 : 0.12)
    }
    if (kind === 'hit' && e.target === mine) this.flash = 0.24
    const count =
      kind === 'death'
        ? 45
        : kind === 'impact'
          ? e.heavy
            ? 52
            : 27
          : kind === 'dash'
            ? 15
            : kind === 'cast'
              ? 12
              : kind === 'break'
                ? 14
                : kind === 'hit'
                  ? 9
                  : kind === 'heal'
                    ? 7
                    : 0
    for (let i = 0; i < count && this.drops.length < 950; i++) {
      const a = rand() * tau
      const speed = (1 + rand() * Math.min(9, Math.max(3, r * 2.8))) * (kind === 'hit' ? 0.7 : 1)
      const steam = spell === 'xb' && i % 3 === 0
      const size = rand() ** 2
      const pure =
        i % 5 === 0 ? '#fffbdc' : spell.length === 2 && i % 3 === 0 ? colorOf(spell[i % 2] as Spell) : color
      this.drops.push({
        x,
        y: Math.max(0.14, y) + rand() * 0.37,
        z,
        u: Math.cos(a) * speed,
        v: rand() * 7 + 0.4,
        w: Math.sin(a) * speed,
        s: (0.037 + 0.15 * size) * (steam ? 2 : 1),
        life: 0.24 + rand() * 0.49,
        color: pure,
        steam,
      })
    }
    if (kind === 'impact' || kind === 'cast' || kind === 'death') {
      this.light.position.set(x, Math.max(1.5, y), z)
      this.light.color.set(color)
      this.light.intensity = e.heavy ? 20 : 9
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
    if (a.attack === 'light') {
      const angle = Math.atan2(dx, dz)
      this.fan.put(x, 0.09, z, radius, 1, radius, color, rot.setFromAxisAngle(up, angle))
      for (const i of [-1, 1]) {
        const rad = angle + i * fanAngle
        this.line(x, 0.08, z, Math.sin(rad) * radius, 0, Math.cos(rad) * radius, 0.023, color)
      }
    } else this.ring.put(x, 0.09, z, radius, 1, radius, color)
  }
  update(dt: number, g: Game, cam: T.Camera, self: string, online: boolean) {
    // Extrapolate only between packets. The server still owns every collision.
    this.age = online && g.time === this.lastTime ? Math.min(0.05, this.age + dt) : 0
    this.lastTime = g.time
    this.clock += dt
    const t = this.clock
    this.light.intensity *= Math.exp(-dt * 11)
    this.flash = Math.max(0, this.flash - dt)
    for (const b of this.all) b.count = 0
    const glow = (x: number, y: number, z: number, s: number, color: string) =>
      this.mist.put(x, y, z, s, s, 1, color, cam.quaternion)
    this.drops = this.drops.filter((d) => {
      d.life -= dt
      d.x += d.u * dt
      d.z += d.w * dt
      d.y += d.v * dt
      d.v -= dt * (d.steam ? 5 : 21)
      if (d.life <= 0 || d.y < 0) return false
      const s = d.s * Math.min(1, d.life * 6)
      if (d.steam) {
        glow(d.x, d.y, d.z, s * 8, '#efd6ff')
        return true
      }
      const q = rot.setFromUnitVectors(up, axis.set(d.u, d.v, d.w).normalize())
      if (s < 0.063) this.star.put(d.x, d.y, d.z, s, s * 5, s, d.color, q)
      else this.beads.put(d.x, d.y, d.z, s, s * (1 + 0.14 * axis.set(d.u, d.v, d.w).length()), s, d.color, q)
      return true
    })
    this.rings = this.rings.filter((o) => {
      o.age += dt
      const f = o.age / o.life
      if (f >= 1) return false
      const { x, z, y, color, style, angle } = o
      const r = o.r * (1 - (1 - f) ** 3)
      if (style === 'electric') {
        let lx = x,
          lz = z
        for (let i = 1; i <= 8; i++) {
          const nx = x + (Math.sin(angle) * o.r * i) / 8 + (i === 8 ? 0 : rand() - 0.5) * 0.8
          const nz = z + (Math.cos(angle) * o.r * i) / 8 + (i === 8 ? 0 : rand() - 0.5) * 0.8
          this.line(lx, y, lz, nx - lx, 0, nz - lz, 0.14 * (1 - f), color)
          glow(nx, y, nz, 0.98, color)
          lx = nx
          lz = nz
        }
      } else if (style === 'crown') {
        const rise = Math.sin(Math.PI * Math.sqrt(f)) ** 2
        const size = o.r * (1 - (1 - f) ** 2)
        this.splashes.put(
          x,
          y,
          z,
          size,
          rise * Math.min(o.r, 1.75),
          size,
          color,
          rot.setFromAxisAngle(up, angle + f * 0.09),
        )
      } else if (style === 'slash') {
        const q = rot.setFromAxisAngle(up, angle + (f - 0.5) * 1.75)
        this.arc.put(x, y, z, r, 1, r, color, q)
        this.arc.put(x, y + 0.02, z, r * 0.89, 1, r * 0.89, '#fffde2', q)
      } else if (style === 'bloom') {
        for (let i = 0; i < 12; i++) {
          const s = Math.sin(f * Math.PI),
            a = (i * tau) / 12
          this.star.put(
            x + Math.sin(a) * r * 0.84,
            s * 0.44,
            z + Math.cos(a) * r * 0.84,
            0.19 * s,
            0.78 * s,
            0.19 * s,
            color,
            rot.setFromUnitVectors(up, axis.set(0.6 * Math.sin(a), 1, 0.6 * Math.cos(a)).normalize()),
          )
        }
      } else {
        const size = style === 'pull' ? o.r * (1 - f) : r
        this.ring.put(x, y, z, size, 1, size, color)
        if (f < 0.55) this.ring.put(x, y + 0.02, z, size * 0.91, 1, size * 0.91, '#fffde2')
      }
      return true
    })
    for (const p of g.projectiles) {
      const { color } = p,
        s = Math.max(0.17, p.r) * (1 + p.charge * 0.35)
      const age = Math.min(this.age, p.life)
      const x = p.x + p.vx * age,
        y = p.y + p.vy * age - (p.lob ? 14 * age * age : 0),
        z = p.z + p.vz * age
      const speed = axis.set(p.vx, p.vy, p.vz).length()
      const q = rot.setFromUnitVectors(up, axis.normalize())
      this.beads.put(x, y, z, s * 1.15, s * 1.65, s * 1.15, color, q)
      this.core.put(x + s * 0.18, y + s * 0.8, z + s * 0.39, s * 0.38, s * 0.87, s * 0.38, '#fffad8', q)
      for (let i = 1; i < 8; i++) {
        const d = i * 0.019 * speed,
          w = (s * (8 - i)) / 7
        this.beads.put(
          x - axis.x * d,
          y - axis.y * d - 0.007 * i * i,
          z - axis.z * d,
          w,
          w * 1.75,
          w,
          color,
          q,
        )
      }
      glow(x, y, z, s * 11, color)
      this.ring.put(x, 0.06, z, s, 1, s, color)
    }
    // Rising flecks distinguish live pools from pigment that has dried.
    for (let j = g.paint.length - 1; j >= 0; j--) {
      const p = g.paint[j],
        elapsed = g.time - p.time
      if (elapsed > 3.2) break
      if (p.spell !== 'xa' && p.spell !== 'bb') continue
      const warmth = p.spell === 'bb'
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4 + p.id
        const f = (elapsed * (warmth ? 1.5 : 0.89) + i * 0.31) % 1,
          s = Math.sin(Math.PI * f) * 0.078 * Math.min(1, 3.2 - elapsed)
        const r = Math.sqrt(i / 11) * p.r
        const x = p.x + Math.sin(a) * r,
          z = p.z + Math.cos(a) * r
        this.star.put(x, 0.17 + f * 0.92, z, s, s * (warmth ? 3 : 1.42), s, warmth ? '#ffbc21' : '#dbff96')
        glow(x, 0.32 + f * 0.64, z, s * 19, warmth ? '#ff480d' : '#72ffca')
      }
    }
    for (const a of g.actors) {
      if (a.hp <= 0) continue
      const { x, y, z, charge, dx, dz } = a
      const color = colorOf(recipe(a.queue)),
        me = a.id === self
      if (me) {
        this.ring.put(x, 0.052, z, 0.86, 1, 0.86, '#16131b')
        this.ring.put(x, 0.064, z, 0.806, 1, 0.806, '#ffe400')
        for (const i of [-1, 1])
          this.line(
            x + dx * 1.53,
            0.1,
            z + dz * 1.53,
            -dx * 0.44 + dz * i * 0.28,
            0,
            -dz * 0.44 - dx * i * 0.28,
            0.08,
            '#ffe400',
          )
        if (a.attack) {
          const dist = aimRange(a)
          if (a.role === 'mage' && a.attack === 'heavy') {
            const r = splashRadius(recipe(a.queue), 2.65 + 1.25 * charge)
            this.ring.put(x + dx * dist, 0.1, z + dz * dist, r, 1, r, color)
          }
          if (a.role === 'warrior') this.indicator(a, dist, color)
          else {
            const extra = a.role === 'ranger' && a.attack === 'heavy' ? (charge >= 0.9 ? 2 : 1) : 0
            for (let j = -extra; j <= extra; j++) {
              const aim = Math.atan2(dx, dz) + 0.145 * j
              for (let i = 2; i < dist; i += 0.66)
                this.core.put(x + Math.sin(aim) * i, 0.14, z + Math.cos(aim) * i, 0.059, 0.047, 0.059, color)
            }
          }
        }
      }
      if (a.windup > 0) {
        const radius = aimRange(a)
        const alert = '#ff124e'
        if (a.kind === 'gunner') this.line(x, 0.25, z, dx * 12, 0, dz * 12, 0.045, alert)
        else if (a.kind === 'boss' && a.attack === 'light') {
          const double = g.wave % 6 === 0
          const n = (a.hp < a.maxHp / 2 ? 16 : 12) - (double ? 4 : 0)
          for (let j = 0; j < n * (double ? 2 : 1); j++) {
            const aim = Math.atan2(dx, dz) + (tau * (j + (j >= n ? 0.5 : 0))) / n
            const len = j >= n ? 4 : 7
            this.line(x, 0.12, z, Math.sin(aim) * len, 0, Math.cos(aim) * len, 0.03, alert)
          }
        } else {
          this.indicator(a, radius, alert)
          this.indicator(a, radius / (1 + a.windup * 1.7), '#fffdf0')
        }
      }
      if (a.burn > 0 || a.slow > 0 || a.root > 0 || a.stun > 0) {
        const c = a.stun > 0 ? '#ffef24' : a.root > 0 ? '#76fa3f' : a.burn > 0 ? '#ff365f' : '#00cfff'
        for (let i = 0; i < 6; i++) {
          const angle = (i * tau) / 6 + t * 4
          this.star.put(
            x + Math.sin(angle) * 0.57,
            y + (a.stun > 0 ? 2.18 : 0.4 + 0.2 * Math.sin(angle * 3)),
            z + Math.cos(angle) * 0.57,
            0.09,
            0.22,
            0.09,
            c,
          )
        }
      }
      for (let i = 0; i < a.queue.length; i++) {
        const angle = t * 4 + i * Math.PI
        const c = colorOf(a.queue[i])
        const px = x + Math.sin(angle) * 0.96,
          py = y + 1.1 + 0.25 * Math.cos(angle * 2),
          pz = z + Math.cos(angle) * 0.96
        this.beads.put(px, py, pz, 0.15, 0.15, 0.15, c)
        glow(px, py, pz, 1.44, c)
      }
      if (a.attack) {
        const px = x + dx,
          py = y + 1.2,
          pz = z + dz
        const s = 0.14 + 0.31 * charge + 0.025 * Math.sin(t * 32)
        this.beads.put(px, py, pz, s, s, s, color)
        glow(px, py, pz, s * 9, color)
        for (let i = 0; i < 9; i++) {
          const angle = t * 9 + (i * tau) / 9,
            dist = s * (2 + Math.sin(angle * 3))
          this.star.put(
            px + Math.sin(angle) * dist,
            py + Math.cos(angle + t * 3) * dist,
            pz + Math.cos(angle) * dist,
            0.048,
            0.13,
            0.048,
            charge === 1 ? '#fffbeb' : color,
          )
        }
      }
    }
    for (const b of this.all) b.flush()
  }
}
