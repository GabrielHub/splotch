import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Object3D,
  ShaderMaterial,
  Vector3,
} from 'three'
import { penWeight } from './resolution.ts'
import { sunlight, sunwardShader } from './sunlight.ts'

// Heaped cloud, for a court that stands in the sky. Each heap is a few balls
// in one drawing, shaded in flat tones like the banks below it. It is solid,
// so a sky full of it costs no more than any other scenery.
type Ball = readonly [x: number, y: number, z: number, r: number]

// `y` is measured from the flat foot every cloud in a layer shares.
const HEAPS: readonly (readonly Ball[])[] = [
  [
    [0, 0.42, 0, 0.95],
    [-0.95, 0.12, 0.12, 0.68],
    [0.98, 0.16, -0.08, 0.74],
    [0.32, 0.1, 0.72, 0.6],
    [-0.42, 0.14, -0.66, 0.62],
    [1.62, -0.06, 0.18, 0.42],
    [-1.52, -0.06, -0.1, 0.4],
  ],
]

// Set small heads over the crowns of the big ones, spread by the golden angle.
function billow(balls: readonly Ball[], each: number): Ball[] {
  const out = [...balls]
  for (const [i, [x, y, z, r]] of balls.entries())
    for (let k = 0; k < each; k++) {
      const h = 0.12 + (0.78 * (k + 0.5)) / each
      const a = k * 2.4 + i * 1.7
      const w = Math.sqrt(1 - h * h) * 0.86
      const s = r * (0.3 + 0.14 * Math.abs(Math.sin(i * 5.1 + k * 2.3)))
      out.push([x + Math.sin(a) * w * r, y + h * r * 0.8, z + Math.cos(a) * w * r, s])
    }
  return out
}

function heap(balls: readonly Ball[], detail: number) {
  const pos: number[] = [],
    nor: number[] = []
  const ball = new IcosahedronGeometry(1, detail)
  const p = ball.getAttribute('position')
  const v = new Vector3(),
    whole = new Vector3()
  for (const [x, y, z, r] of balls)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      // Lean each head's shading towards the shape of the whole heap, so they
      // read as one cloud and not as a pile of balls.
      whole.set(x + v.x * r, (y + v.y * r) * 1.5 + 0.25, z + v.z * r).normalize()
      whole.lerp(v, 0.42).normalize()
      nor.push(whole.x, whole.y, whole.z)
      // Flat below, so a heap sits on the air instead of rolling on it.
      pos.push(x + v.x * r, Math.max(-0.34, y + v.y * r * 0.92), z + v.z * r)
    }
  ball.dispose()
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  return g
}

const time = { value: 0 }
const material = () =>
  new ShaderMaterial({
    uniforms: { time, pen: penWeight, slant: sunlight.slant },
    vertexShader: /* glsl */ `
    uniform float time;
    varying vec3 world, bump;
    varying float deep;
    void main(){
      vec4 at=instanceMatrix*vec4(position,1.);
      vec3 n=normalize(mat3(instanceMatrix)*normal);
      float phase=dot(instanceMatrix[3].xz,vec2(.7,1.1));
      // It breathes where it stands, so nothing underfoot seems to slide.
      at.xyz+=n*.05*sin(time*.9+phase+dot(at.xyz,vec3(1.3,.9,1.7)));
      at.y+=.07*sin(time*.6+phase);
      vec4 w=modelMatrix*at;
      world=w.xyz;
      bump=n;
      deep=smoothstep(-2.,-27.,w.y);
      gl_Position=projectionMatrix*viewMatrix*w;
    }`,
    fragmentShader: /* glsl */ `
    uniform float time, pen;
    varying vec3 world, bump;
    varying float deep;
    ${sunwardShader}
    float hash(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
    float noise(vec3 p){
      vec3 i=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      vec2 e=vec2(0.,1.);
      return mix(mix(mix(hash(i),hash(i+e.yxx),f.x),mix(hash(i+e.xyx),hash(i+e.yyx),f.x),f.y),
                 mix(mix(hash(i+e.xxy),hash(i+e.yxy),f.x),mix(hash(i+e.xyy),hash(i+1.),f.x),f.y),f.z);
    }
    void main(){
      vec3 n=normalize(bump);
      // Small heads on the big ones, only in the shading.
      float lump=noise(world*1.25+vec3(0.,time*.05,0.))-.5;
      vec3 eye=normalize(cameraPosition-world);
      vec3 sun=normalize(sunward()*vec3(1.7,.62,1.7));
      float lit=dot(n,sun)*.72+n.y*.3+lump*.5-.04;
      float rim=1.-max(0.,dot(n,eye));
      vec2 grid=mat2(.92,.39,-.39,.92)*gl_FragCoord.xy/(5.5*pen);
      float dots=length(fract(grid)-.5)-.36;
      float w=max(.012,fwidth(lit)*.8);
      float a=smoothstep(-w,w,lit-.0+.09*dots);
      float b=smoothstep(-w,w,lit-.36+.11*dots);
      float c=smoothstep(-w,w,lit-.74+.09*dots);
      vec3 color=mix(vec3(.60,.53,.76),vec3(.90,.68,.74),a);
      color=mix(color,vec3(1.,.87,.79),b);
      color=mix(color,vec3(1.,.97,.89),c);
      // The low sun comes through the thin edge of a cloud.
      float edge=smoothstep(.62,.9,rim+.35*lump)*smoothstep(-.35,.35,dot(n,sun));
      color=mix(color,vec3(1.,.8,.5),edge*.75);
      color=mix(color,vec3(.47,.36,.62),deep*.72);
      gl_FragColor=vec4(color,1.);
    }`,
  })

const scratch = new Object3D()
export class Cumulus {
  readonly mesh: InstancedMesh
  constructor(limit: number, detail = 2) {
    this.mesh = new InstancedMesh(heap(billow(HEAPS[0], 5), detail), material(), limit)
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.clear()
  }
  clear() {
    this.mesh.count = 0
    this.mesh.visible = false
  }
  put(x: number, y: number, z: number, yaw: number, w: number, h = w, d = w) {
    if (this.mesh.count >= this.mesh.instanceMatrix.count) return
    scratch.position.set(x, y, z)
    scratch.rotation.set(0, yaw, 0)
    scratch.scale.set(w, h, d)
    scratch.updateMatrix()
    this.mesh.setMatrixAt(this.mesh.count++, scratch.matrix)
  }
  flush() {
    this.mesh.visible = this.mesh.count > 0
    this.mesh.instanceMatrix.needsUpdate = true
  }
  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as ShaderMaterial).dispose()
    this.mesh.dispose()
  }
}
export const driftClouds = (seconds: number) => void (time.value = seconds)
export const SKY = new Color('#f3b9a4')
