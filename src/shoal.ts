import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  type IUniform,
} from 'three'
import { gusts, gustShader } from './gusts.ts'
import { sunlight, sunwardShader } from './sunlight.ts'

// What swims through the air of the Drowned Quarter: shoals, rays, jellies, one
// whale and the weed they come out of. It all moves on the graphics card, along
// paths made from the clock. A blast scatters whatever is near it. Nothing here
// is part of the match.
type V = [number, number, number]
const TAU = Math.PI * 2
// How a body moves: its tail beats from side to side, its wings do, its bell
// squeezes, its flukes go up and down, or it is rooted and leans on the water.
const TAIL = 0,
  WINGS = 1,
  BELL = 2,
  FLUKES = 3,
  WEED = 4,
  CORAL = 5

// Closed forms in loops of points, with their outline carved into the same
// mesh: a second skin turned inside out, a little larger, which only shows
// where it stands out past the first.
class Flesh {
  private position: number[] = []
  private finish: number[] = []
  private readonly gait: number
  private readonly nib: number
  constructor(gait: number, nib: number) {
    this.gait = gait
    this.nib = nib
  }
  private tri(a: V, b: V, c: V, shade: number) {
    for (const p of [a, b, c]) {
      this.position.push(...p)
      this.finish.push(shade, this.gait)
    }
  }
  // Shade 0 to 1 is body to belly. 2 is ink and 3 the second color.
  body(loops: readonly (readonly V[])[], shades: (loop: number, side: number) => number) {
    const n = loops[0].length
    const core = loops.map((loop) =>
      loop.reduce<V>((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n, s[2] + p[2] / n], [0, 0, 0]),
    )
    const grown = loops.map((loop, i) =>
      loop.map((p): V => {
        const d = Math.hypot(p[0] - core[i][0], p[1] - core[i][1], p[2] - core[i][2]) || 1
        const k = 1 + this.nib / Math.max(d, this.nib)
        const end = i === 0 ? 1 : i === loops.length - 1 ? -1 : 0
        const next = core[i === 0 ? 1 : i - 1]
        const run = end
          ? Math.hypot(core[i][0] - next[0], core[i][1] - next[1], core[i][2] - next[2]) || 1
          : 1
        return [0, 1, 2].map(
          (j) => core[i][j] + (p[j] - core[i][j]) * k + (end ? ((core[i][j] - next[j]) / run) * this.nib : 0),
        ) as V
      }),
    )
    // Loops may run either way along a body. Find which side is out.
    let out = 0
    for (let i = 1; i < loops.length; i++)
      for (let j = 0; j < n; j++) {
        const [a, b, c] = [loops[i - 1][j], loops[i - 1][(j + 1) % n], loops[i][(j + 1) % n]]
        const [ux, uy, uz, vx, vy, vz] = [
          b[0] - a[0],
          b[1] - a[1],
          b[2] - a[2],
          c[0] - a[0],
          c[1] - a[1],
          c[2] - a[2],
        ]
        const o = core[i - 1]
        out +=
          (uy * vz - uz * vy) * (a[0] - o[0]) +
          (uz * vx - ux * vz) * (a[1] - o[1]) +
          (ux * vy - uy * vx) * (a[2] - o[2])
      }
    const tri = (a: V, b: V, c: V, shade: number) =>
      out < 0 ? this.tri(a, c, b, shade) : this.tri(a, b, c, shade)
    for (let i = 1; i < loops.length; i++)
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n
        const [a, b, c, d] = [loops[i - 1][j], loops[i - 1][k], loops[i][k], loops[i][j]]
        const shade = shades(i, j)
        tri(a, b, c, shade)
        tri(a, c, d, shade)
        const [e, f, g, h] = [grown[i - 1][j], grown[i - 1][k], grown[i][k], grown[i][j]]
        tri(e, g, f, 2)
        tri(e, h, g, 2)
      }
  }
  // A thin plate, drawn on both sides with an ink edge.
  fin(rim: readonly V[], shade = 3) {
    const c = rim.reduce<V>(
      (s, p) => [s[0] + p[0] / rim.length, s[1] + p[1] / rim.length, s[2] + p[2] / rim.length],
      [0, 0, 0],
    )
    for (let i = 0; i < rim.length; i++) {
      const a = rim[i],
        b = rim[(i + 1) % rim.length]
      const inner = (p: V): V => {
        const d = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])
        const k = Math.max(0.2, 1 - (this.nib * 1.4) / d)
        return [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k, c[2] + (p[2] - c[2]) * k]
      }
      const ia = inner(a),
        ib = inner(b)
      for (const flip of [false, true]) {
        const t = (x: V, y: V, z: V, s: number) => (flip ? this.tri(x, z, y, s) : this.tri(x, y, z, s))
        t(c, ia, ib, shade)
        t(ia, a, b, 2)
        t(ia, b, ib, 2)
      }
    }
  }
  geometry() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    g.setAttribute('finish', new Float32BufferAttribute(this.finish, 2))
    g.setIndex(Array.from({ length: this.position.length / 3 }, (_, i) => i))
    return g
  }
}
// A loop across the body at `z`, head towards +Z.
const loop = (z: number, w: number, h: number, y = 0, n = 6): V[] =>
  Array.from({ length: n }, (_, i): V => {
    const a = ((i + 0.5) * TAU) / n
    return [w * Math.sin(a), y + h * Math.cos(a), z]
  })
const belly = (n: number) => (_: number, side: number) => (Math.abs(side - (n - 1) / 2) < n * 0.2 ? 1 : 0)

// Half a metre of nothing much. There are a lot of them.
function darter() {
  const m = new Flesh(TAIL, 0.035)
  m.body(
    [
      loop(-0.62, 0.03, 0.05),
      loop(-0.2, 0.12, 0.2),
      loop(0.18, 0.16, 0.25),
      loop(0.44, 0.1, 0.15),
      loop(0.6, 0.01, 0.02),
    ],
    (i, side) => (i === 2 ? 3 : belly(6)(i, side)),
  )
  m.fin([
    [0, 0, -0.52],
    [0, 0.32, -0.98],
    [0, 0, -0.84],
    [0, -0.32, -0.98],
  ])
  return m.geometry()
}
// Tall and flat, with long trailing fins and a band behind the eye.
function angel() {
  const m = new Flesh(TAIL, 0.045)
  m.body(
    [
      loop(-0.62, 0.04, 0.12),
      loop(-0.3, 0.11, 0.52),
      loop(0.1, 0.15, 0.66),
      loop(0.42, 0.13, 0.42),
      loop(0.72, 0.03, 0.1),
    ],
    (i, side) => (i === 1 || i === 3 ? 3 : belly(6)(i, side)),
  )
  m.fin([
    [0, 0.08, -0.56],
    [0, 0.44, -1.04],
    [0, 0, -0.9],
    [0, -0.44, -1.04],
    [0, -0.08, -0.56],
  ])
  m.fin(
    [
      [0, 0.6, 0.16],
      [0, 1.24, -0.86],
      [0, 0.42, -0.44],
    ],
    0,
  )
  m.fin(
    [
      [0, -0.6, 0.16],
      [0, -0.42, -0.44],
      [0, -1.24, -0.86],
    ],
    0,
  )
  return m.geometry()
}
// A ray four metres across. It is the one that makes people look up.
function ray() {
  const m = new Flesh(WINGS, 0.06)
  const at = (x: number, lead: number, trail: number, thick: number): V[] => [
    [x, thick, lead * 0.3 + trail * 0.7],
    [x, thick, lead * 0.75 + trail * 0.25],
    [x, 0, lead],
    [x, -thick, lead * 0.5 + trail * 0.5],
    [x, 0, trail],
  ]
  const span: [number, number, number, number][] = [
    [-2.1, -0.62, -0.72, 0.01],
    [-1.5, 0.02, -0.72, 0.05],
    [-0.75, 0.62, -0.78, 0.13],
    [-0.3, 0.86, -0.92, 0.22],
    [0.3, 0.86, -0.92, 0.22],
    [0.75, 0.62, -0.78, 0.13],
    [1.5, 0.02, -0.72, 0.05],
    [2.1, -0.62, -0.72, 0.01],
  ]
  m.body(span.map((s) => at(...s)).toReversed(), (i, side) =>
    side === 2 || side === 3 ? 1 : i === 4 ? 3 : 0,
  )
  for (const s of [-1, 1])
    m.fin(
      [
        [s * 0.24, 0, 0.8],
        [s * 0.46, 0.05, 1.2],
        [s * 0.4, 0, 0.74],
      ],
      0,
    )
  m.body([loop(-2.5, 0.01, 0.01, 0, 4), loop(-0.85, 0.05, 0.05, 0, 4)], () => 0)
  return m.geometry()
}
// A bell with a frilled hem and six trailing ribbons.
function jelly() {
  const m = new Flesh(BELL, 0.04)
  const ring = (y: number, r: number): V[] =>
    Array.from({ length: 10 }, (_, i): V => {
      const a = (i * TAU) / 10
      return [r * Math.sin(a), y, r * Math.cos(a)]
    })
  m.body(
    [
      ring(-0.06, 0.4),
      ring(-0.02, 0.7),
      ring(0.18, 0.74),
      ring(0.44, 0.6),
      ring(0.62, 0.32),
      ring(0.68, 0.02),
    ],
    (i, side) => (i === 1 ? 1 : i === 2 || side % 2 ? 3 : 0),
  )
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6
    const long = i % 2 ? 1.5 : 2.2
    let last: V[] | undefined
    for (let k = 0; k <= 5; k++) {
      const y = -0.05 - (k / 5) * long,
        w = 0.1 * (1 - k / 6)
      const c = [Math.sin(a) * 0.42, Math.cos(a) * 0.42]
      const pair: V[] = [
        [c[0] - Math.cos(a) * w, y, c[1] + Math.sin(a) * w],
        [c[0] + Math.cos(a) * w, y, c[1] - Math.sin(a) * w],
      ]
      if (last) m.fin([last[0], last[1], pair[1], pair[0]], i % 2 ? 1 : 0)
      last = pair
    }
  }
  return m.geometry()
}
// As long as the court is wide. It keeps its distance.
function whale() {
  const m = new Flesh(FLUKES, 0.12)
  m.body(
    [
      loop(-8.4, 0.24, 0.2, 0.1, 10),
      loop(-5.4, 0.7, 0.75, 0.1, 10),
      loop(-1.6, 1.75, 1.7, 0, 10),
      loop(2.6, 2.2, 2, -0.1, 10),
      loop(5.8, 1.9, 1.6, -0.2, 10),
      loop(7.9, 1, 0.8, -0.3, 10),
      loop(8.5, 0.2, 0.2, -0.35, 10),
    ],
    (i, side) => (side >= 3 && side <= 6 && i > 2 ? (side % 2 ? 1 : 0.7) : 0),
  )
  m.fin(
    [
      [0, 0.12, -7.8],
      [2.9, 0.12, -10],
      [1.1, 0.12, -9.6],
      [0, 0.12, -9],
      [-1.1, 0.12, -9.6],
      [-2.9, 0.12, -10],
    ],
    0,
  )
  for (const s of [-1, 1])
    m.fin(
      [
        [s * 1.8, -0.8, 3.6],
        [s * 5, -1.7, 0.7],
        [s * 4, -1.5, 0.4],
        [s * 1.8, -0.9, 1.9],
      ],
      0,
    )
  return m.geometry()
}
// A stalk one unit tall with a leaf at every joint.
function weed() {
  const m = new Flesh(WEED, 0.012)
  const joints = 9
  for (let k = 0; k < joints; k++) {
    const y = k / joints,
      h = 1 / joints
    const w = 0.013 * (1.2 - y)
    m.fin(
      [
        [-w, y, 0],
        [w, y, 0],
        [w, y + h * 1.04, 0],
        [-w, y + h * 1.04, 0],
      ],
      0,
    )
    const s = k % 2 ? 1 : -1
    const l = 0.13 * (1.15 - y)
    const z = (k % 3) * 0.03 - 0.03
    m.fin(
      [
        [0, y + h * 0.3, 0],
        [s * l * 0.6, y + h * 0.9, z],
        [s * l, y + h * 2, z],
        [s * l * 0.3, y + h * 1.2, z],
      ],
      k % 3 ? 0 : 3,
    )
  }
  return m.geometry()
}

// A fan of coral that forks three times, pale at the tips.
function coral() {
  const m = new Flesh(CORAL, 0.05)
  const grow = (from: V, a: number, b: number, r: number, l: number, left: number) => {
    const way: V = [Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b)]
    const to: V = [from[0] + way[0] * l, from[1] + way[1] * l, from[2] + way[2] * l]
    const ring = (p: V, w: number) =>
      Array.from({ length: 5 }, (_, i): V => {
        const t = (i * TAU) / 5
        const x = Math.cos(t) * w,
          z = Math.sin(t) * w
        return [p[0] + x * Math.cos(a), p[1] - x * Math.sin(a), p[2] + z]
      })
    const tip: V = [to[0] + way[0] * r, to[1] + way[1] * r, to[2] + way[2] * r]
    m.body(
      left ? [ring(from, r), ring(to, r * 0.74)] : [ring(from, r), ring(to, r * 0.95), ring(tip, r * 0.4)],
      (i) => (left ? 0 : i > 1 ? 1 : 3),
    )
    if (!left) return
    grow(to, a - 0.42 - 0.1 * left, b + 0.22, r * 0.74, l * 0.8, left - 1)
    grow(to, a + 0.5, b - 0.2, r * 0.7, l * 0.88, left - 1)
  }
  grow([0, 0, 0], -0.1, 0, 0.3, 1.1, 3)
  return m.geometry()
}

const vertex = /* glsl */ `
attribute vec2 finish;
attribute vec4 route, place, tint, second;
uniform float seconds;
uniform vec3 mist, abyss;
${gustShader}
varying vec3 at;
varying vec4 paint;
varying float deep;
// Where a swimmer has got to, a radius that wanders so it never draws a ring.
vec3 path(float t){
  float a=route.z+t*route.w;
  float r=route.x+2.6*sin(a*3.+route.z*7.)+1.3*sin(a*5.+route.z);
  // The camera looks in from the near side. There they swing wide and low, so
  // that nothing ever swims between it and the fight.
  float near=smoothstep(-.35,.5,cos(a))*(1.-smoothstep(24.,30.,route.x));
  r+=near*10.;
  return vec3(sin(a)*r,route.y-near*max(0.,route.y+5.)+.9*sin(a*2.+route.z*3.),cos(a)*r*.86);
}
void main(){
  vec3 p=position;
  float gait=finish.y, size=place.w, own=route.z*9.+place.x*3.1+place.z*2.3;
  vec3 world;
  if(gait>3.5){
    // Weed. A slow swell runs up it, and the tip goes furthest.
    float h=p.y;
    p*=size;
    vec3 root=vec3(route.x,route.y,route.z);
    float yaw=route.w, c=cos(yaw), s=sin(yaw);
    world=root+vec3(p.x*c+p.z*s,p.y,p.z*c-p.x*s);
    float lean=gait>4.5 ? 0. : h*h*size*.13;
    world.x+=lean*(sin(seconds*.7+root.x*.21-h*2.4)+.4*sin(seconds*1.3+root.z*.4-h*4.));
    world.z+=lean*.7*cos(seconds*.6+root.z*.23-h*2.1);
    if(gait<4.5) world+=blown(root.xz)*h*h*.6;
  }else{
    float t=seconds;
    vec3 here=path(t), next=path(t+.25);
    vec3 way=normalize(next-here);
    if(gait>1.5 && gait<2.5){
      // A jelly climbs on each squeeze and sinks between them.
      float beat=seconds*1.7+own;
      float squeeze=.5+.5*sin(beat);
      p.xz*=1.+(p.y<.3?.2:.08)*(squeeze-.5)*(p.y<-.06?.5:1.);
      p.y*=1.-.12*(squeeze-.5);
      float hang=max(0.,-p.y);
      p.x+=hang*.22*sin(seconds*1.3+own-hang*2.2);
      p.z+=hang*.2*cos(seconds*1.1+own-hang*1.9);
      world=here+place.xyz+p*size;
      world.y+=.45*sin(beat-1.1)+.5*sin(seconds*.23+own);
    }else{
      if(gait<.5){
        float beat=seconds*(7.-2.4*min(size,2.))+own*5.;
        p.x+=.17*smoothstep(.55,-1.,p.z)*sin(beat+p.z*2.6);
      }else if(gait<1.5){
        float out_=abs(p.x);
        p.y+=.34*pow(out_,1.35)*sin(seconds*1.5+own-out_*.8);
      }else{
        float back=smoothstep(4.,-9.,p.z);
        p.y+=back*back*1.9*sin(seconds*.75-back*1.4);
      }
      vec3 side=normalize(cross(vec3(0.,1.,0.),way)), top=cross(way,side);
      // Each fish keeps its own place in the shoal, and never quite still.
      vec3 spot=place.xyz+.22*vec3(sin(seconds*.9+own),sin(seconds*1.3+own*2.),cos(seconds*.7+own*3.));
      if(gait>.5) spot=place.xyz;
      world=here+side*(spot.x+p.x*size)+top*(spot.y+p.y*size)+way*(spot.z+p.z*size);
    }
    // They bolt from a blast, and drift home. The whale does not care.
    if(gait<2.6) world+=blown(world.xz)*exp(-.12*max(0.,world.y))*.8;
  }
  at=world;
  float shade=finish.x;
  paint=shade>2.5 ? vec4(second.rgb,1.) : shade>1.5 ? vec4(vec3(.012,.014,.04),0.) : vec4(mix(tint.rgb,vec3(.93,.95,.9),shade*.75),1.);
  // Far down and far off, everything goes the color of the water.
  vec3 away=world-vec3(0.,0.,0.);
  deep=clamp(max(smoothstep(-1.,-20.,world.y),smoothstep(22.,46.,length(away.xz))*.8)+tint.a,0.,.93);
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
const fragment = /* glsl */ `
uniform vec3 abyss, mist, keyTint, inkTint;
${sunwardShader}
varying vec3 at;
varying vec4 paint;
varying float deep;
void main(){
  vec3 n=normalize(cross(dFdx(at),dFdy(at)));
  if(!gl_FrontFacing) n=-n;
  float lit=smoothstep(.02,.06,dot(n,sunward()));
  // Light through moving water runs along whatever swims under it.
  vec3 c=paint.rgb*mix(inkTint*.52,keyTint,lit);
  if(paint.a<.5) c=paint.rgb;
  gl_FragColor=vec4(mix(c,pow(mix(abyss,mist,smoothstep(-16.,3.,at.y)*.6)*.8,vec3(2.2)),deep),1.);
  #include <colorspace_fragment>
}`

// Shafts of light let down from the surface. Each is one plate that leans with
// the sun and turns to face the camera, and swells and fades on its own.
const SHAFTS = 26
const shaftVertex = /* glsl */ `
attribute vec4 place;
uniform float seconds;
uniform vec2 slant;
varying vec2 across;
varying float glow;
void main(){
  vec3 up=normalize(vec3(-slant.x,1.,-slant.y));
  vec3 foot=vec3(place.x+.9*sin(seconds*.11+place.w),place.z,place.y);
  vec3 mid=foot+up*position.y*24.;
  vec3 side=normalize(cross(up,cameraPosition-mid));
  float wide=(.5+1.5*fract(place.w*7.3))*(1.-.35*position.y);
  across=vec2(position.x*2.,position.y);
  float swell=.5+.5*sin(seconds*(.23+.2*fract(place.w*3.1))+place.w*5.);
  glow=swell*swell;
  gl_Position=projectionMatrix*viewMatrix*vec4(mid+side*position.x*2.*wide,1.);
}`
const shaftFragment = /* glsl */ `
uniform vec3 keyTint;
varying vec2 across;
varying float glow;
void main(){
  float soft=1.-across.x*across.x;
  float a=soft*soft*smoothstep(0.,.3,across.y)*(1.-smoothstep(.45,1.,across.y));
  gl_FragColor=vec4(vec3(.6,.95,.95)*keyTint*a*glow*.3,1.);
}`

export type Swimmer = {
  mesh: InstancedMesh
  put: (route: Four, place: Four, tint: Four, second: Four) => void
}
type Four = readonly [number, number, number, number]
export const hue = (hex: number, a = 0): Four => {
  const c = [16, 8, 0].map((s) => (((hex >> s) & 255) / 255) ** 2.2)
  return [c[0], c[1], c[2], a]
}

const KINDS = { darter, angel, ray, jelly, whale, weed, coral }
const LIMITS = { darter: 132, angel: 16, ray: 3, jelly: 12, whale: 1, weed: 46, coral: 34 } as const
const still = new Matrix4()

export class Shoal {
  readonly root = new Group()
  private readonly seconds: IUniform<number>
  constructor(seconds: IUniform<number>) {
    this.seconds = seconds
    const material = new ShaderMaterial({
      uniforms: {
        seconds,
        gusts,
        slant: sunlight.slant,
        keyTint: sunlight.keyTint,
        inkTint: sunlight.inkTint,
        mist: sunlight.mist,
        abyss: sunlight.abyss,
      },
      vertexShader: vertex,
      fragmentShader: fragment,
    })
    let seed = 1
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    const fill: Record<keyof typeof KINDS, (put: Swimmer['put'], limit: number) => void> = {
      darter(put, limit) {
        // Six shoals, each its own color. The third and the last go over the court.
        const shoals = [
          { r: 19, y: 1.5, w: 0.17, c: 0xffb59a, s: 0xf26a4b },
          { r: 25, y: -5, w: -0.12, c: 0xffe39a, s: 0x3c4c8c },
          { r: 14.5, y: 4.6, w: 0.21, c: 0xbfe8ee, s: 0x2f6f9c },
          { r: 27, y: 2.5, w: 0.13, c: 0xf6c4d4, s: 0xa04c86 },
          { r: 18, y: -9, w: 0.15, c: 0xffb59a, s: 0xf26a4b },
          { r: 16, y: 5.4, w: -0.18, c: 0xffe39a, s: 0xe58a3c },
        ]
        const each = limit / shoals.length
        shoals.forEach(({ r, y, w, c, s }, i) => {
          const phase = i * 1.31 + 0.4
          for (let k = 0; k < each; k++) {
            const along = (random() + random() - 1) * 4.6
            const wide = 1.7 * Math.sqrt(1 - Math.min(1, (along / 4.6) ** 2)) + 0.3
            put(
              [r, y, phase, w],
              [(random() * 2 - 1) * wide, (random() * 2 - 1) * wide * 0.55, along, 0.62 + random() * 0.34],
              hue(c),
              hue(s),
            )
          }
        })
      },
      angel(put, limit) {
        for (let i = 0; i < limit; i++) {
          const pair = i >> 1
          put(
            [
              17 + (pair % 4) * 3,
              -4 + (pair % 3) * 3.6,
              pair * 0.83,
              (pair % 2 ? -1 : 1) * (0.055 + 0.01 * (pair % 3)),
            ],
            [i % 2 ? 1.1 : 0, i % 2 ? 0.4 : 0, i % 2 ? -1.6 : 0, 0.9 + random() * 0.5],
            hue([0xfff0cf, 0xffd36e, 0xe9ddff][pair % 3]),
            hue([0x2c3a78, 0x7a3f8a, 0xe0603f][pair % 3]),
          )
        }
      },
      ray(put) {
        put([18, 5.4, 2.6, 0.12], [0, 0, 0, 1.15], hue(0x54709e), hue(0x86a6cf))
        put([18, 5.9, 2.3, 0.12], [1.5, 0.4, -1, 0.72], hue(0x54709e), hue(0x86a6cf))
        put([24, -6, 3.4, -0.08], [0, 0, 0, 1.5], hue(0x4a5f8c), hue(0x7390ba))
      },
      jelly(put, limit) {
        for (let i = 0; i < limit; i++) {
          const a = (i / limit) * TAU + 0.35
          const r = 18.5 + (i % 3) * 4.4
          const near = Math.cos(a)
          put(
            [r, near > 0.3 ? -4.5 - (i % 3) * 2 : 1.2 + (i % 4) * 1.3, a, 0.012 + 0.006 * (i % 3)],
            [0, 0, 0, 1 + random() * 0.9],
            hue([0xf7b6cf, 0xbfe3f7, 0xd9c6ff][i % 3]),
            hue([0xe884ae, 0x86bfe6, 0xab8fe8][i % 3]),
          )
        }
      },
      whale: (put) => put([39, -3, 2.3, 0.035], [0, 0, 0, 1], hue(0x3f5580), hue(0x3f5580)),
      coral(put, limit) {
        for (let i = 0; i < limit; i++) {
          const a = i * 2.4
          const r = 15.5 + random() * 10
          put(
            [Math.sin(a) * r, -7.5 - random() * 4.5, Math.cos(a) * r, random() * TAU],
            [0, 0, 0, 1.2 + random() * 1.7],
            hue([0xf2768c, 0xf3a25e, 0xb98be0, 0xf0d37c][i % 4]),
            hue([0xf79fae, 0xf7c48e, 0xd3b3f0, 0xf7e6ad][i % 4]),
          )
        }
      },
      weed(put, limit) {
        for (let i = 0; i < limit; i++) {
          // Tall stands on the far side and at the corners, short ones up close.
          const a = i * 2.399
          const near = Math.cos(a)
          const r = 19.5 + random() * 11
          const base = -17 - random() * 4
          const top = near > 0.1 ? -4 - random() * 3 : 0.5 + random() * 5.5 * Math.min(1, -near + 0.5)
          put(
            [Math.sin(a) * r, base, Math.cos(a) * r, random() * TAU],
            [0, 0, 0, top - base],
            hue([0x5d9a6e, 0x7fae5e, 0x43807c][i % 3]),
            hue([0x93bd76, 0xc0c46c, 0x68a592][i % 3]),
          )
        }
      },
    }
    for (const kind of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
      const limit = LIMITS[kind]
      const g = KINDS[kind]()
      const rows = ['route', 'place', 'tint', 'second'].map((name) => {
        const row = new InstancedBufferAttribute(new Float32Array(limit * 4), 4)
        g.setAttribute(name, row)
        return row
      })
      const mesh = new InstancedMesh(g, material, limit)
      let n = 0
      fill[kind]((...all) => {
        mesh.setMatrixAt(n, still)
        all.forEach((v, i) => rows[i].setXYZW(n, ...(v as [number, number, number, number])))
        n++
      }, limit)
      mesh.count = n
      mesh.frustumCulled = false
      this.root.add(mesh)
    }
    this.root.add(this.shafts(random))
    this.root.visible = false
  }
  private shafts(random: () => number) {
    const plate = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
    const place = new Float32Array(SHAFTS * 4)
    for (let i = 0; i < SHAFTS; i++) {
      // A third of them stand on the court, the rest reach down past its edge.
      const over = i % 3 === 0
      const a = i * 2.4,
        r = over ? 3 + random() * 9 : 16 + random() * 16
      place.set([Math.sin(a) * r, Math.cos(a) * r - (over ? 0 : 5), over ? 0 : -13, random() * 20], i * 4)
    }
    plate.setAttribute('place', new InstancedBufferAttribute(place, 4))
    const material = new ShaderMaterial({
      uniforms: { seconds: this.seconds, slant: sunlight.slant, keyTint: sunlight.keyTint },
      vertexShader: shaftVertex,
      fragmentShader: shaftFragment,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
    })
    const mesh = new InstancedMesh(plate, material, SHAFTS)
    for (let i = 0; i < SHAFTS; i++) mesh.setMatrixAt(i, still)
    mesh.frustumCulled = false
    mesh.renderOrder = 3
    return mesh
  }
  dispose() {
    for (const mesh of this.root.children as InstancedMesh[]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}
