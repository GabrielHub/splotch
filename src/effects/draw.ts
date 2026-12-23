import * as T from 'three'

import type { Actor, Game } from '../model'
import { school, RECIPES, type Spell } from '../model'

import { leafMaterial, sprig } from '../sprig'
import { Magic } from '../magic'
import { waterLight, waterShader } from '../water'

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
    this.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.count = 0
    this.setColorAt(0, tint)
    this.instanceColor!.setUsage(T.DynamicDrawUsage)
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
export const fanAngle = Math.acos(0.23)
const wedge = new T.RingGeometry(0.974, 1, 48, 1, Math.PI / 2 - fanAngle, fanAngle * 2).rotateX(Math.PI / 2)
const band = (w: number) => new T.RingGeometry(1 - w, 1, 80).rotateX(Math.PI / 2)

export type Glow = { x: number; z: number; intensity: number; color: T.Color }
const GLOWS = 26

export class EffectDraw {
  root = new T.Group()

  clock = 0
  high = true
  self = ''
  couch = false
  magic = new Magic(this.root)
  actorById = new Map<string, Actor>()

  age = 0

  fan = new Batch(wedge, flat)
  ring = new Batch(band(0.05), flat)
  core = new Batch(new T.IcosahedronGeometry(1, 1), new T.MeshBasicMaterial(), 680)
  // Beads of water. Each bends the court behind it and carries one highlight.
  drops = new Batch(
    new T.IcosahedronGeometry(1, 2),
    new T.ShaderMaterial({
      transparent: true,
      uniforms: { ...this.magic.backdrop.uniforms, ...waterLight },
      vertexShader: /* glsl */ `
      varying vec3 world,shade,facing;
      void main(){
        shade=sqrt(instanceColor);
        vec4 p=instanceMatrix*vec4(position,1.);
        world=p.xyz;
        facing=mat3(instanceMatrix)*(position/vec3(
          dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz),
          dot(instanceMatrix[1].xyz,instanceMatrix[1].xyz),
          dot(instanceMatrix[2].xyz,instanceMatrix[2].xyz)));
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
      fragmentShader: /* glsl */ `
      varying vec3 world,shade,facing;
      ${waterShader}
      void main(){
        float shine;
        vec4 water=airborne(normalize(facing),normalize(cameraPosition-world),shade,.5,0.,shine);
        gl_FragColor=vec4(water.rgb,1.);
      }`,
    }),
    680,
  )
  // Bubbles of air, which are all edge: clear in the middle, bright round the
  // rim, with an ink line that keeps them off a pale floor. Each faces the eye.
  bubbles = new Batch(
    new T.PlaneGeometry(2.2, 2.2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
      varying vec2 at;
      varying vec3 shade;
      void main(){
        at=position.xy;
        shade=sqrt(instanceColor);
        vec4 p=modelViewMatrix*vec4(instanceMatrix[3].xyz,1.);
        p.xy+=at*vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader: /* glsl */ `
      varying vec2 at;
      varying vec3 shade;
      void main(){
        float r=length(at),soft=fwidth(r);
        float body=1.-smoothstep(1.-soft,1.+soft,r);
        if(body<=0.)discard;
        float line=smoothstep(.93-soft,.93+soft,r);
        float rim=smoothstep(.5,.93,r);
        // Light comes in at the top left and pools at the bottom right.
        float glint=1.-smoothstep(.13-soft,.13+soft,length((at-vec2(-.38,.42))*vec2(1.,1.25)));
        float pool=smoothstep(.62,.72,r)*(1.-smoothstep(.8,.86,r))*smoothstep(.55,.85,dot(at/max(r,.001),vec2(.68,-.73)));
        vec3 color=mix(shade,vec3(1.),max(glint,pool));
        float cover=max(.07+.5*rim*rim,max(glint,pool*.9));
        color=mix(color,vec3(.05,.13,.2),line);
        gl_FragColor=vec4(color,body*mix(cover,.72,line));
      }`,
    }),
    420,
  )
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
  // Frost facets use view-dependent highlights without blowing out under
  // the point lights that accompany a simultaneous group of impacts.
  ice = new Batch(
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
  foliage = leafMaterial()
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
    paper: new Batch(new T.CircleGeometry(1, 40).rotateX(-Math.PI / 2), printed(0.74), 32),
    halo: new Batch(new T.IcosahedronGeometry(1, 2), printed(), 64),
    edge: new Batch(new T.BoxGeometry(), printed(), 160),
    ring: new Batch(band(0.11), printed(), 64),
    head: new Batch(new T.IcosahedronGeometry(1, 2), printed(), 64),
    rule: new Batch(new T.BoxGeometry(), printed(), 160),
    hidden: new Batch(band(0.11), through, 32),
  }
  all = [
    this.fan,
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

  constructor(lights?: T.PointLight[]) {
    this.grasses.castShadow = this.flowers.castShadow = true
    this.lights = lights ?? Array.from({ length: 3 }, () => new T.PointLight(0xffffff, 0, 10, 1.62))
    this.root.add(...this.all)
    for (const b of this.all) b.renderOrder = 4
    // Opaque things draw first, so beads wait for the court behind them.
    this.drops.renderOrder = this.bubbles.renderOrder = 9.5
    this.drops.onBeforeRender = this.magic.backdrop.before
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
  }

  light(x: number, y: number, z: number, color: string, intensity: number) {
    this.glow(x, z, color, intensity)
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
    if (length > 1.4)
      for (let i = 0, n = Math.ceil(length / 2.6); i <= n; i++)
        this.glow(x + (dx * i) / n, z + (dz * i) / n, c, 38 * intensity)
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

  misfire(x: number, y: number, z: number, size: number, fade: number) {
    // A fractured cross sits on the caster before the release and snaps shut.
    for (let i = -1; i <= 1; i += 2) {
      for (let j = 0; j < segment.length; j++) {
        const q = j / 4.5 - 1
        segment[j].set(x + q * size, y + 0.1 * q, z + i * q * size)
      }
      this.magic.strip(segment, size * 0.27, '#ff003c', fade, false, 'beam')
    }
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
  target(x: number, y: number, z: number, r: number, color: string, due: number) {
    const { paper, ring } = this.sheet
    paper.put(x, y, z, r, 1, r, pale)
    ring.put(x, y, z, r, 1, r, color)
    const inner = r * due
    if (inner > 0.1) ring.put(x, y, z, inner, 1, inner, color)
  }

  // The rim of a target again, over whoever is standing in the way of it.
  behind(x: number, y: number, z: number, r: number, color: string) {
    this.sheet.hidden.put(x, y, z, r, 1, r, color)
  }

  // Friendly marks step back so that enemies and their warnings stand out.
  // On a shared couch in Versus, everybody's marks are a warning to someone.
  quiet(g: Game, owner: string) {
    if (g.mode === 'pvp') return !this.couch && owner === this.self ? 0.5 : 1
    return this.hostile(g, owner) ? 1 : 0.5
  }
  // A spell outlives the monster that cast it and is still aimed at players.
  hostile(_g: Game, owner: string) {
    const source = this.actorById.get(owner)
    return source ? source.kind !== 'player' : owner.startsWith('mob-')
  }
}
