import * as T from 'three'
import { tags } from './couch.ts'
import type { Actor, Game } from './model.ts'
import { ground } from './collision.ts'
import { isDropping, isSplotch, REVIVE } from './systems/revive.ts'

// What is left of a fallen teammate: a puddle of ink with a rim in their own
// color and two eyes that look where it is going. It swells as it gathers.
// In Versus that is their team's color.
export const seatColor = (game: Pick<Game, 'actors'>, id: string) => {
  const team = game.actors.filter((a) => a.kind === 'player')
  const crew = team.find((a) => a.id === id)?.crew
  if (crew !== undefined) return tags[crew]
  return tags[
    Math.max(
      0,
      team.findIndex((a) => a.id === id),
    ) % tags.length
  ]
}
// How high above its landing a called fighter still is.
// They come down faster and faster.
export const altitude = (a: Actor) =>
  isDropping(a) ? 9.5 * (1 - (1 - Math.min(1, a.windup / REVIVE.drop)) ** 2) : 0
// The knocked-out body lies there this long before it melts, and is gone by `MELT.end`.
export const MELT = { start: 0.5, end: 0.95 }

const pool = new T.RingGeometry(0.001, 1, 60, 12).rotateX(-Math.PI / 2)
const ball = new T.SphereGeometry(1, 16, 12)
const white = new T.MeshBasicMaterial({ color: 0xfffdf0, transparent: true })
const black = new T.MeshBasicMaterial({ color: 0x120d18, transparent: true })

const OVER = 30
const ink = () =>
  new T.ShaderMaterial({
    side: T.DoubleSide,
    // Drawn after flames and smoke, so they never hide a teammate.
    transparent: true,
    uniforms: {
      splotchTime: { value: 0 },
      splotchRim: { value: new T.Color() },
      splotchGather: { value: 0 },
      splotchDrift: { value: new T.Vector2() },
    },
    vertexShader: /* glsl */ `
    uniform float splotchTime,splotchGather;
    uniform vec2 splotchDrift;
    varying vec3 seen;
    varying float edge;
    void main(){
      float r=length(position.xz),a=atan(position.z,position.x),t=splotchTime;
      float lobes=.13*sin(3.*a+t*1.9)+.09*sin(5.*a-t*2.7)+.05*sin(8.*a+t*3.4);
      vec3 p=position;
      p.xz*=1.+lobes*r;
      // It leans into a crawl and leaves a tail behind.
      float back=max(0.,-dot(normalize(p.xz+1e-4),splotchDrift));
      p.xz-=splotchDrift*back*back*r*.75;
      float dome=pow(max(0.,1.-r*r),.62);
      float breath=1.+.1*sin(t*3.1)+.16*splotchGather*sin(t*9.);
      p.y=.02+dome*(.24+.3*splotchGather)*breath;
      edge=r;
      vec4 view=modelViewMatrix*vec4(p,1.);
      seen=view.xyz;
      gl_Position=projectionMatrix*view;
    }`,
    fragmentShader: /* glsl */ `
    uniform vec3 splotchRim;
    uniform float splotchGather,splotchTime;
    varying vec3 seen;
    varying float edge;
    void main(){
      vec3 n=normalize(cross(dFdx(seen),dFdy(seen)));
      if(n.z<0.)n=-n;
      vec3 rim=sqrt(splotchRim);
      float light=dot(n,normalize(vec3(-.45,.75,.5)));
      vec3 c=mix(vec3(.07,.05,.1),vec3(.17,.13,.24),step(.62,light));
      c=mix(c,rim,.5*step(.9,light));
      c=mix(c,vec3(1.),step(.972,light)*step(edge,.8));
      float beat=splotchGather>=1.?.5+.5*sin(splotchTime*9.):0.;
      c=mix(c,rim,step(.84-.1*beat,edge));
      c=mix(c,vec3(.05,.03,.08),step(.955,edge));
      gl_FragColor=vec4(c,1.);
    }`,
  })

class Puddle {
  readonly root = new T.Group()
  readonly face = new T.Group()
  readonly material = ink()
  size = 0
  yaw = 0
  clock = Math.random() * 9
  constructor() {
    const body = new T.Mesh(pool, this.material)
    this.root.add(body, this.face)
    for (const side of [-1, 1]) {
      const eye = new T.Mesh(ball, white)
      eye.position.set(0.21 * side, 0, 0.14)
      eye.scale.set(0.15, 0.2, 0.1)
      const pupil = new T.Mesh(ball, black)
      pupil.position.set(0.21 * side, -0.01, 0.215)
      pupil.scale.set(0.068, 0.1, 0.05)
      this.face.add(eye, pupil)
    }
    this.root.traverse((part) => (part.renderOrder = OVER))
    this.root.visible = false
  }
}

export class Splotches {
  readonly root = new T.Group()
  private puddles = tags.map(() => new Puddle())
  constructor() {
    for (const p of this.puddles) this.root.add(p.root)
  }
  // Draw one during loading, so the first knockout compiles nothing.
  prepareRehearsal() {
    this.puddles[0].root.visible = true
  }
  reset() {
    for (const p of this.puddles) {
      p.size = 0
      p.root.visible = false
    }
  }
  // `lain` is how long each body has been down, by fighter.
  update(dt: number, game: Game, lain: (id: string) => number, drift: (id: string) => number, calm: boolean) {
    let seat = 0
    for (const a of game.actors) {
      if (a.kind !== 'player') continue
      const p = this.puddles[seat++]
      if (!p) return
      const out = isSplotch(game, a) && lain(a.id) > MELT.start && game.phase !== 'over'
      // It wells up from under the body and is gone in a blink when called.
      p.size += ((out ? 1 : 0) - p.size) * (1 - Math.exp(-dt * (out ? 7 : 26)))
      p.root.visible = p.size > 0.02
      if (!p.root.visible) continue
      p.clock += calm ? dt * 0.3 : dt
      const { uniforms } = p.material
      const speed = Math.hypot(a.vx, a.vz)
      uniforms.splotchTime.value = p.clock
      uniforms.splotchGather.value = a.charge
      uniforms.splotchRim.value.set(seatColor(game, a.id))
      uniforms.splotchDrift.value.set(a.vx, a.vz).multiplyScalar(0.3)
      if (out) {
        // Your own crawl is already predicted.
        const ahead = drift(a.id),
          x = a.x + a.vx * ahead,
          z = a.z + a.vz * ahead
        p.root.position.set(x, ground(game, { x, z }) + 0.03, z)
      }
      p.root.scale.setScalar(p.size * (0.86 + 0.16 * a.charge))
      // Its eyes face the camera and glance towards where it is headed.
      const to = speed > 0.3 ? Math.max(-1.1, Math.min(1.1, Math.atan2(a.vx, Math.max(0.2, a.vz)))) : 0
      p.yaw += (to - p.yaw) * (1 - Math.exp(-dt * 8))
      p.face.rotation.set(-0.62, p.yaw, 0)
      p.face.position.set(
        uniforms.splotchDrift.value.x * 0.22,
        0.33 + 0.24 * a.charge + 0.03 * Math.sin(p.clock * 3.1),
        0.1 + uniforms.splotchDrift.value.y * 0.22,
      )
      const blink = p.clock % 3.1 < 0.12 ? 0.12 : 1
      p.face.scale.set(1, blink, 1)
    }
    for (; seat < this.puddles.length; seat++) this.puddles[seat].root.visible = false
  }
}
