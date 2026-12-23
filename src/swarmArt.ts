import * as T from 'three'
import { SWARM_LIMIT, type Game } from './model'

// One inset pair of wing cases, six splayed legs and two feelers. At
// gameplay distance the paper glint and ink silhouette read as a fleck.
function insect() {
  const geometry = new T.InstancedBufferGeometry()
  const vertices: number[] = []
  const swatches: number[] = []
  function triangle(shade: number, ...xyz: number[]) {
    vertices.push(...xyz)
    swatches.push(shade, shade, shade)
  }
  for (const s of [-1, 1]) {
    triangle(0, 0, 0.025, -0.087, s * 0.058, 0.04, 0.016, 0, 0.042, 0.08)
    triangle(1, 0, 0.038, -0.066, s * 0.044, 0.05, 0.012, 0, 0.077, 0.025)
    triangle(2, 0, 0.077, 0.025, s * 0.044, 0.05, 0.012, 0, 0.052, 0.052)
    triangle(0, 0, 0.046, 0.06, s * 0.052, 0.071, 0.116, s * 0.023, 0.043, 0.041)
    for (const k of [-1, 0, 1])
      triangle(
        0,
        s * 0.018,
        0.024,
        k * 0.033 - 0.015,
        s * 0.081,
        0.01,
        k * 0.067,
        s * 0.018,
        0.024,
        k * 0.033 + 0.015,
      )
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('shade', new T.Float32BufferAttribute(swatches, 1))
  return geometry
}

export class SwarmArt {
  private pose = new T.InstancedBufferAttribute(new Float32Array(SWARM_LIMIT * 4), 4).setUsage(
    T.DynamicDrawUsage,
  )
  private state = new T.InstancedBufferAttribute(new Float32Array(SWARM_LIMIT * 2), 2).setUsage(
    T.DynamicDrawUsage,
  )
  private clock = { value: 0 }
  readonly root = new T.Mesh(
    insect(),
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { clock: this.clock },
      vertexShader: /* glsl */ `
      uniform float clock;
      attribute vec4 pose;
      attribute vec2 state;
      attribute float shade;
      varying vec3 ink;
      void main(){
        float stride=sin(clock*41.+state.x*99.);
        float angle=pose.w+stride*.16;
        vec3 p=position;
        if (abs(p.x)>.07) p.z+=stride*sign(p.x)*.022;
        float c=cos(angle),s=sin(angle);
        p.xz=mat2(c,-s,s,c)*p.xz;
        p.y+=.014+abs(stride)*.026;
        p*=1.+state.x*.22;
        vec3 shell=state.y>3.5?vec3(.52,1.,.08):
           state.y>2.5?vec3(.05,.72,1.):
           state.y>1.5?vec3(1.,.47,.01):
           state.y>.5?vec3(1.,.009,.052):vec3(.58,.005,.035);
        ink=shade<.5?vec3(.005,.002,.011):shade<1.5?shell:vec3(1.,.71,.39);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p+pose.xyz,1.);
      }
    `,
      fragmentShader: /* glsl */ `
      varying vec3 ink;
      void main(){
        gl_FragColor=vec4(ink,1.);
        #include <colorspace_fragment>
      }
    `,
    }),
  )
  constructor() {
    this.root.frustumCulled = false
    this.root.geometry.setAttribute('pose', this.pose)
    this.root.geometry.setAttribute('state', this.state)
    this.root.geometry.instanceCount = 0
    this.root.visible = false
  }
  reset() {
    this.root.geometry.instanceCount = 0
    this.root.visible = false
  }
  prepareRehearsal() {
    this.pose.setXYZW(0, 0, 0.1, 0, 0)
    this.state.setXY(0, 0, 0)
    this.root.geometry.instanceCount = 1
    this.root.visible = true
    this.pose.needsUpdate = true
    this.state.needsUpdate = true
  }
  // `extras` are only seen: the ones an entrance or a death lets loose.
  update(
    g: Game,
    drift: number,
    extras?: readonly { x: number; y: number; z: number; yaw: number; side: number }[],
  ) {
    let n = 0
    this.clock.value = g.time + drift
    for (const a of g.swarm) {
      if (a.hp <= 0) continue
      this.pose.setXYZW(n, a.x + drift * a.vx, a.y + drift * a.vy, a.z + drift * a.vz, Math.atan2(a.dx, a.dz))
      this.state.setXY(
        n++,
        a.side,
        a.root ? 4 : a.stun || a.slow ? 3 : a.burn || a.fieldHeat ? 2 : a.rush ? 1 : 0,
      )
    }
    if (extras)
      for (const a of extras) {
        if (n >= SWARM_LIMIT) break
        this.pose.setXYZW(n, a.x, a.y, a.z, a.yaw)
        this.state.setXY(n++, a.side * 4, 0)
      }
    this.root.geometry.instanceCount = n
    this.root.visible = n > 0
    if (n) {
      this.pose.clearUpdateRanges()
      this.pose.addUpdateRange(0, n * 4)
      this.state.clearUpdateRanges()
      this.state.addUpdateRange(0, n * 2)
      this.pose.needsUpdate = true
      this.state.needsUpdate = true
    }
  }
}
