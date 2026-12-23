import {
  CustomBlending,
  DstColorFactor,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
  ZeroFactor,
} from 'three'
import { onPaving } from './floorCast.ts'
import type { Footfall } from './footfalls.ts'
import type { Actor } from './model.ts'
import { floorPages, pagesShader } from './floorPages.ts'
import { closed, type Pages } from './pages.ts'
import { FORECAST, weather } from './weather.ts'

// What a boot leaves on the stone. Wet and sooty prints are carried out of a
// pool or a fire. The others are pressed into what the stage lays on its paving.
export const TRACKS = ['wet', 'soot', 'rime', 'moss', 'dust'] as const
export type Track = (typeof TRACKS)[number]
const LASTS: Record<Track, number> = { wet: 5, soot: 6, rime: 8, moss: 5, dust: 8 }
// Steps before a sole is clean again.
const CARRIED = 8
const COUNT = 128

export type Underfoot = Footfall['surface'] | 'fire'

// Which print each fighter leaves next, and how strong it is.
export class Soles {
  private carried = new Map<string, { track: Track; left: number }>()

  clear() {
    this.carried.clear()
  }

  // Ask on every frame. A runner can cross a small pool between two steps.
  wade(id: string, on: Underfoot) {
    if (on === 'water' || on === 'fire')
      this.carried.set(id, { track: on === 'water' ? 'wet' : 'soot', left: CARRIED })
    // Leaves wipe a boot.
    else if (on === 'growth') this.carried.delete(id)
  }

  step(id: string): { track: Track; strength: number } | undefined {
    const sole = this.carried.get(id)
    if (sole) {
      const strength = sole.left / CARRIED
      if (--sole.left <= 0) this.carried.delete(id)
      return { track: sole.track, strength }
    }
    const climate = FORECAST[weather.value - 1]
    if (climate === 'freeze') return { track: 'rime', strength: 1 }
    if (climate === 'overgrowth') return { track: 'moss', strength: 1 }
    if (climate === 'echo') return { track: 'dust', strength: 1 }
  }
}

const up = new Vector3(0, 1, 0)
const at = new Vector3(),
  size = new Vector3(),
  turn = new Quaternion(),
  matrix = new Matrix4()

// Each print is written once and then ages on the graphics card. It only ever
// darkens the stone, so it takes the light and the color that are already there.
export class Tracks {
  private clock = { value: 0 }
  private next = 0
  private marks = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4)
  readonly mesh: InstancedMesh

  constructor() {
    const plane = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    this.marks.setUsage(DynamicDrawUsage)
    plane.setAttribute('mark', this.marks)
    this.mesh = new InstancedMesh(
      plane,
      new ShaderMaterial({
        uniforms: { clock: this.clock, ...floorPages },
        transparent: true,
        depthWrite: false,
        ...onPaving,
        blending: CustomBlending,
        blendSrc: DstColorFactor,
        blendDst: ZeroFactor,
        vertexShader: /* glsl */ `
        attribute vec4 mark; // track, when, how long, strength
        uniform float clock;
        ${pagesShader}
        varying vec2 at;
        flat varying vec4 look;
        void main(){
          float age=(clock-mark.y)/max(mark.z,.01);
          at=vec2(position.x,-position.z);
          look=vec4(mark.x,age,mark.w,fract(mark.y*7.31));
          // A print stays on the page it was left on.
          vec4 p=instanceMatrix*vec4(position,1.);
          vec2 side=step(seam.xy,instanceMatrix[3].xz);
          if(seam.z>.5) p.xz+=pages[int(side.x+2.*side.y+.5)];
          gl_Position=age<1. ? projectionMatrix*viewMatrix*p : vec4(2.,2.,2.,1.);
        }`,
        fragmentShader: /* glsl */ `
        varying vec2 at;
        flat varying vec4 look;
        float oval(vec2 p,vec2 r){ return (length(p/r)-1.)*min(r.x,r.y); }
        void main(){
          float age=look.y;
          // Ball and heel, with the arch left bare.
          vec2 ball=at-vec2(0.,.3);
          float d=min(oval(ball,vec2(.52-.1*ball.y,.58)),oval(at+vec2(0.,.68),vec2(.4,.27)));
          // Uneven at the rim, and drying inward from it.
          d+=.05*sin(at.x*11.+look.w*40.)*sin(at.y*9.+look.w*17.);
          bool wet=look.x<.5, soot=look.x>.5 && look.x<1.5;
          d+=(wet ? .34 : .08)*age*age;
          float px=max(.02,fwidth(d));
          float body=1.-smoothstep(-px,px,d);
          float lip=1.-smoothstep(px,px*1.6+.05,abs(d+.03));
          float tread=smoothstep(.1,.3,abs(fract(at.y*3.4)-.5));
          tread=mix(tread,.8,smoothstep(.15,.5,fwidth(at.y)*3.4));
          vec3 ink=vec3(.45,.52,.64);
          float amount=body*.75+lip*.3;
          if(soot){ ink=vec3(.2,.17,.2); amount=body*(.35+.5*tread); }
          else if(!wet){
            ink=look.x<2.5 ? vec3(.52,.6,.76) : look.x<3.5 ? vec3(.33,.36,.27) : vec3(.58,.57,.64);
            amount=body*.32*tread+lip*.62;
          }
          amount*=look.z*(1.-smoothstep(.55,1.,age));
          if(amount<.01) discard;
          gl_FragColor=vec4(mix(vec3(1.),ink,min(1.,amount)),1.);
        }`,
      }),
      COUNT,
    )
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.frustumCulled = false
    // On the stone, under every spell and warning.
    this.mesh.renderOrder = 0.5
    this.mesh.count = 0
    this.mesh.visible = false
  }

  reset() {
    this.next = this.mesh.count = this.clock.value = 0
    this.mesh.visible = false
  }

  update(dt: number) {
    this.clock.value += dt
  }

  put(
    step: Footfall,
    { vx, vz, scale }: Pick<Actor, 'vx' | 'vz' | 'scale'>,
    floor: number,
    track: Track,
    strength: number,
    pages?: Pages,
  ) {
    const home = pages ? closed(pages, step) : step
    const i = this.next
    this.next = (i + 1) % COUNT
    // A dash drags the print out behind it.
    const skid = step.kind === 'dash' ? 2.3 : 1
    turn.setFromAxisAngle(up, Math.atan2(-vx, -vz))
    matrix.compose(
      at.set(home.x, floor + 0.025, home.z),
      turn,
      size.set(0.24 * scale, 1, 0.35 * scale * skid),
    )
    this.mesh.setMatrixAt(i, matrix)
    this.marks.setXYZW(i, TRACKS.indexOf(track), this.clock.value, LASTS[track], strength)
    // Several boots can land between two frames.
    this.mesh.instanceMatrix.addUpdateRange(i * 16, 16)
    this.marks.addUpdateRange(i * 4, 4)
    this.mesh.instanceMatrix.needsUpdate = this.marks.needsUpdate = true
    this.mesh.count = Math.max(this.mesh.count, i + 1)
    this.mesh.visible = true
  }
}
