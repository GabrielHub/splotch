import * as T from 'three'
import { CRATER } from './collision'
import { FIELD } from './pigment'

// Seamless turbulence in R, cell edges in G. The same coordinates advect
// flames, mist and the web of foam on a wave. Generated only once.
function flowTexture() {
  const n = 256,
    texels = new Uint8Array(n * n * 4)
  const rand = (x: number, z: number, s: number) => {
    const a = Math.sin(x * 23.15 + z * 46.1 + s * 58.93) * 49987.11
    return a - Math.floor(a)
  }
  const curve = (x: number) => x * x * (3 - 2 * x)
  const lerp = (x: number, y: number, u: number) => x + (y - x) * u
  for (let i = 0; i < n * n; i++) {
    const u = (i % n) / n,
      v = Math.floor(i / n) / n
    let grey = 0
    for (let k = 4; k <= 128; k *= 2) {
      const x = u * k,
        z = v * k,
        a = x | 0,
        b = z | 0,
        p = curve(x - a),
        q = curve(z - b)
      grey +=
        (lerp(
          lerp(rand(a, b, k), rand((a + 1) % k, b, k), p),
          lerp(rand(a, (b + 1) % k, k), rand((a + 1) % k, (b + 1) % k, k), p),
          q,
        ) *
          2) /
        k
    }
    let d1 = 10,
      d2 = 10
    const x = u * 12,
      z = v * 12
    for (let a = (x | 0) - 1; a <= (x | 0) + 1; a++)
      for (let b = (z | 0) - 1; b <= (z | 0) + 1; b++) {
        const p = (a + 12) % 12,
          q = (b + 12) % 12
        const d = (a + rand(p, q, 8) - x) ** 2 + (b + rand(p, q, 9) - z) ** 2
        if (d < d1) {
          d2 = d1
          d1 = d
        } else if (d < d2) d2 = d
      }
    texels[i * 4] = grey * 255
    texels[i * 4 + 1] = Math.max(0, 1 - (Math.sqrt(d2) - Math.sqrt(d1)) * 3) * 255
    texels[i * 4 + 2] = rand(u, v, 5) * 255
    texels[i * 4 + 3] = 255
  }
  const map = new T.DataTexture(texels, n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}
function glyphs() {
  const c = document.createElement('canvas')
  c.width = c.height = 768
  const g = c.getContext('2d')!
  g.translate(384, 384)
  g.strokeStyle = g.fillStyle = 'white'
  g.lineJoin = 'round'
  const arc = (r: number, w: number, start = 0, end = Math.PI * 2) => {
    g.lineWidth = w
    g.beginPath()
    g.arc(0, 0, r, start, end)
    g.stroke()
  }
  for (const r of [172, 185, 265, 308, 330, 360]) arc(r, r === 308 ? 5 : 2.5)
  for (let j = 0; j < 12; j++) {
    g.rotate(Math.PI / 6)
    arc(342, 7, 0.06, 0.25)
    arc(320, 3, 0.08, 0.47)
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 48)
      g.fillRect(349, 0, i % 2 ? 6 : 12, 2.5)
    }
    g.rotate(-Math.PI / 6)
    g.lineWidth = 4
    g.beginPath()
    g.moveTo(245, -21)
    g.lineTo(289, 0)
    g.lineTo(245, 21)
    g.lineTo(257, 0)
    g.closePath()
    g.stroke()
    if (j % 2 === 0) {
      g.beginPath()
      g.moveTo(234, 0)
      g.lineTo(0, 234)
      g.lineTo(-234, 0)
      g.stroke()
      g.beginPath()
      g.moveTo(318, 0)
      g.lineTo(360, -8)
      g.lineTo(383, 0)
      g.lineTo(360, 8)
      g.fill()
    }
  }
  return new T.CanvasTexture(c)
}

const noise = flowTexture(),
  sigil = glyphs()
const vertex = `
attribute vec4 data;
uniform sampler2D elevation;
varying vec4 parameters;
varying vec3 dye;
varying vec2 st;
void main(){
  parameters=data;
  dye=sqrt(instanceColor);
  st=uv;
  vec4 p=instanceMatrix*vec4(position,1.);
  if(data.x==2. || (data.x>=5. && data.x<=8.)){
    p.y=.105-texture2D(elevation,p.xz/float(${FIELD})+.5).r*float(${CRATER});
  }
  gl_Position=projectionMatrix*modelViewMatrix*p;
}`
const fragment = `
uniform sampler2D flow;
uniform sampler2D seal;
uniform float clock;
varying vec4 parameters;
varying vec3 dye;
varying vec2 st;
void main(){
  vec2 p=st*2.-1.;
  float r=length(p);
  float mode=parameters.x;
  float age=parameters.y;
  float fade=parameters.z;
  float seed=parameters.w;
  float time=clock*.65+seed;
  vec3 c=dye;
  float alpha=1.,light=0.;
  if(mode<.5){
    // Light diffraction and a short white core.
    float f=exp(-5.*r*r);
    light=f*.64+2.*exp(-22.*r*r);
    c+=vec3(exp(-18.*r*r));
    alpha=f*.42;
  }else if(mode<1.5){
    float f=exp(-p.x*p.x*4.-abs(p.y)*9.);
    c+=vec3(f);
    light=2.9*f;
    alpha=.33*f;
  }else if(mode<2.5){
    float lines=texture2D(seal,st).a;
    float rim=exp(-abs(r-.924)*22.);
    c+=vec3(lines*.27);
    alpha=lines+rim*.4;
    light=lines*.66+rim*.48;
  }else{
    vec2 drift=vec2(seed,-time*.55);
    vec2 bend=vec2(texture2D(flow,p*.73+drift).r,texture2D(flow,p*.7-drift.yx).r)-.5;
    vec2 q=p*.55+drift+bend*.32;
    float n=texture2D(flow,q).r;
    float detail=texture2D(flow,q*3.2+time*.17).r;
    float f=n*.66+detail*.34;
    float radius=r+(f-.5)*.64;
    if(mode<3.5){
      // A flame front cools from white through amber to carbon.
      float wisps=texture2D(flow,p*vec2(2.,1.1)+drift*1.8+bend*.48).r;
      float turbulence=(f-.5)*1.98+(wisps-.5)*.57;
      float heat=clamp((.91-r)*1.31+turbulence-age*1.39,0.,1.);
      c=mix(vec3(.105,.064,.09),dye*vec3(1.,.46,.22),smoothstep(.03,.34,heat));
      c=mix(c,vec3(1.,.69,.13),smoothstep(.3,.58,heat));
      c=mix(c,vec3(1.,.98,.78),smoothstep(.61,.94,heat));
      alpha=(1.-smoothstep(.59,.975,r-turbulence*.48))*smoothstep(.0,.31,heat+.08);
      light=alpha*heat*.76;
    }else if(mode<4.5){
      // Billowing, backlit dust.
      c=dye*(.45+f)+vec3(1.,.53,.24)*max(0.,1.-age*3.)*(1.-r);
      alpha=(1.-smoothstep(.3,.94,radius))*smoothstep(.07,.69,f)*.88;
    }else if(mode<5.5){
      float edge=radius-.78;
      float foam=texture2D(flow,p*.87+bend*.23+seed).g;
      float veins=pow(foam,3.)*.88+smoothstep(.48,.75,detail)*.44;
      float swell=exp(-abs(edge)*19.);
      c=mix(dye*.44,vec3(.83,1.,1.),clamp(veins+swell,0.,1.));
      alpha=(1.-smoothstep(.77,.945,radius))*clamp(veins+swell+.28,0.,1.);
      light=alpha*(.16+veins*.51+swell*.64);
    }else if(mode<6.5){
      float edge=abs(r+(f-.5)*.23-.83);
      float wave=exp(-edge*32.);
      c+=vec3(wave*.45);
      alpha=wave*.93;
      light=wave+.29*exp(-edge*11.);
    }else if(mode<7.5){
      float veins=texture2D(flow,p*.42+bend*.046+seed).g;
      float m=pow(veins,6.)*(.3+f);
      alpha=(1.-smoothstep(.15,.96,radius));
      c=mix(vec3(.095,.054,.085),dye*1.22,m);
      light=alpha*m*(1.1-age);
      alpha*=.5+.5*m;
    }else if(mode>8.5){
      float u=st.y;
      float plume=abs(p.x+bend.x*u*2.25)+u*.68;
      float heat=(n*.94+detail*.65)+.22-plume;
      alpha=smoothstep(.22,.58,heat)*smoothstep(.0,.22,u)*(1.-smoothstep(.63,1.,u));
      c=mix(vec3(.94,.12,.01),vec3(1.,.89,.32),smoothstep(.46,.97,heat));
      light=alpha*.62;
    }else{
      // An inward spiral with a dark eye.
      float theta=atan(p.y,p.x)+radius*5.+time*4.;
      float whirl=texture2D(flow,vec2(cos(theta),sin(theta))*r+seed).r;
      float spiral=smoothstep(.43,.69,whirl)*smoothstep(.08,.43,r);
      c=mix(vec3(.02,.006,.08),dye,spiral);
      alpha=1.-smoothstep(.38,.97,radius);
      light=alpha*spiral*1.05;
    }
    float border=1.-smoothstep(.86,1.,r);
    light*=border;
    alpha*=border;
  }
  gl_FragColor=vec4(c*(alpha+light),min(1.,alpha))*fade;
}`
const plane = new T.PlaneGeometry(2, 2)
const m = new T.Matrix4(),
  q = new T.Quaternion(),
  position = new T.Vector3(),
  scale = new T.Vector3(),
  color = new T.Color()
const up = new T.Vector3(0, 1, 0),
  east = new T.Vector3(1, 0, 0),
  flat = new T.Quaternion().setFromAxisAngle(east, -Math.PI * 0.5)
const twist = new T.Quaternion()
const modes = [
  'glow',
  'flash',
  'glyph',
  'flame',
  'smoke',
  'foam',
  'wave',
  'crack',
  'spiral',
  'ember',
] as const
type Mode = (typeof modes)[number]
const capacity = 960
export class Magic {
  private attrs = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  private uniforms = {
    elevation: { value: null as T.Texture | null },
    flow: { value: noise },
    seal: { value: sigil },
    clock: { value: 0 },
  }
  private mesh = new T.InstancedMesh(
    plane.clone(),
    new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
    }),
    capacity,
  )
  private decals = new T.InstancedMesh(new T.PlaneGeometry(2, 2, 20, 20), this.mesh.material, 180)
  private terrainData = new T.InstancedBufferAttribute(new Float32Array(180 * 4), 4)
  private camera = new T.Quaternion()
  private ribbons = new Ribbons()
  private stone = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 3),
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `varying vec3 local;
      void main(){
        local=position;
        vec3 rock=position*(1.+.1*sin(position.y*8.+position.x*6.)*cos(position.z*11.));
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(rock,1.);
      }`,
      fragmentShader: `uniform sampler2D flow;
      varying vec3 local;
      void main(){
        vec3 d=pow(abs(normalize(local)),vec3(5.));
        vec3 f=(d.x*texture2D(flow,local.yz*.23).rgb+d.y*texture2D(flow,local.xz*.23).rgb+d.z*texture2D(flow,local.xy*.23).rgb)/(d.x+d.y+d.z);
        vec3 c=mix(vec3(.14,.048,.04),vec3(1.,.27,.025),smoothstep(.36,.78,f.g));
        c+=vec3(.32,.69,.11)*smoothstep(.79,.99,f.g);
        gl_FragColor=vec4(c+f.r*.12+f.b*.085,1.);
      }`,
    }),
    32,
  )
  constructor(root: T.Group) {
    this.mesh.geometry.setAttribute('data', this.attrs)
    this.mesh.setColorAt(0, color)
    this.decals.geometry.setAttribute('data', this.terrainData)
    this.decals.setColorAt(0, color)
    this.decals.renderOrder = 7
    this.decals.frustumCulled = false
    this.mesh.renderOrder = 8
    this.mesh.frustumCulled = this.stone.frustumCulled = false
    root.add(this.mesh, this.decals, this.ribbons.mesh, this.stone)
    this.reset()
  }
  reset() {
    this.mesh.count = this.stone.count = this.decals.count = 0
    this.ribbons.reset()
  }
  begin(t: number, camera: T.Camera, elevation: T.Texture) {
    this.uniforms.elevation.value = elevation
    this.reset()
    this.uniforms.clock.value = t
    this.camera.copy(camera.quaternion)
    this.ribbons.eye.copy(camera.position)
  }
  rock(x: number, y: number, z: number, size: number, t: number) {
    if (this.stone.count >= 32) return
    q.setFromAxisAngle(up, t * 2).multiply(twist.setFromAxisAngle(east, t * 3))
    m.compose(position.set(x, y, z), q, scale.setScalar(size))
    this.stone.setMatrixAt(this.stone.count++, m)
  }
  stamp(
    mode: Mode,
    x: number,
    y: number,
    z: number,
    size: number,
    tint: string,
    opacity = 1,
    age = 0,
    seed = 0,
    rotation = 0,
  ) {
    const ground =
      mode === 'glyph' || mode === 'foam' || mode === 'crack' || mode === 'wave' || mode === 'spiral'
    const batch = ground ? this.decals : this.mesh,
      attr = ground ? this.terrainData : this.attrs
    const i = batch.count
    if (i >= attr.count || opacity <= 0 || size < 0.01) return
    if (ground) q.setFromAxisAngle(up, rotation).multiply(flat)
    else q.copy(this.camera)
    m.compose(
      position.set(x, y, z),
      q,
      scale.set(mode === 'ember' ? size * 0.62 : size, mode === 'flash' ? size * 0.18 : size, 1),
    )
    batch.setMatrixAt(i, m)
    batch.setColorAt(i, color.set(tint))
    attr.setXYZW(i, modes.indexOf(mode), age, opacity, seed)
    batch.count++
  }
  strip(path: T.Vector3[], width: number, c: string, amount = 1, taper = true) {
    this.ribbons.strip(path, width, c, amount, taper)
  }
  end() {
    this.attrs.needsUpdate =
      this.mesh.instanceMatrix.needsUpdate =
      this.mesh.instanceColor!.needsUpdate =
        true
    this.terrainData.needsUpdate =
      this.decals.instanceMatrix.needsUpdate =
      this.decals.instanceColor!.needsUpdate =
        true
    this.stone.instanceMatrix.needsUpdate = true
    this.ribbons.end()
  }
}

const tangent = new T.Vector3(),
  side = new T.Vector3()
class Ribbons {
  eye = new T.Vector3()
  private geometry = new T.BufferGeometry()
  private count = 0
  private data = new T.InterleavedBuffer(new Float32Array(30000 * 9), 9).setUsage(T.DynamicDrawUsage)
  mesh = new T.Mesh(
    this.geometry,
    new T.ShaderMaterial({
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `attribute vec4 shade; varying vec4 col;varying vec2 coord;
      void main(){col=shade;coord=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec4 col;varying vec2 coord;
      void main(){
        float edge=abs(coord.y);
        float f=pow(max(0.,1.-edge),3.);
        float hot=exp(-edge*20.);
        vec3 c=col.rgb*(f+hot*.45)+vec3(hot);
        gl_FragColor=vec4(c*1.6,f)*col.a;
      }`,
    }),
  )
  constructor() {
    this.geometry.setAttribute('position', new T.InterleavedBufferAttribute(this.data, 3, 0))
    this.geometry.setAttribute('uv', new T.InterleavedBufferAttribute(this.data, 2, 3))
    this.geometry.setAttribute('shade', new T.InterleavedBufferAttribute(this.data, 4, 5))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 9
  }
  reset() {
    this.count = 0
  }
  strip(path: T.Vector3[], width: number, c: string, amount: number, taper: boolean) {
    const n = path.length
    if (this.count + 6 * n >= this.data.count || amount < 0.01) return
    color.set(c).convertLinearToSRGB()
    const v = this.data.array
    for (let i = 0; i < n; i++) {
      const p = path[i],
        u = i / (n - 1)
      const step = this.count * 9
      if (i > 1) {
        v.copyWithin(step, step - 18, step)
        this.count += 2
      }
      tangent.subVectors(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)])
      side
        .subVectors(this.eye, p)
        .cross(tangent)
        .normalize()
        .multiplyScalar(width * (taper ? 1 - u * 0.89 : 1))
      for (let b = -1; b <= 1; b += 2) {
        const k = this.count++ * 9
        v[k] = p.x + side.x * b
        v[k + 1] = p.y + side.y * b
        v[k + 2] = p.z + side.z * b
        v[k + 3] = u
        v[k + 4] = b
        v[k + 5] = color.r
        v[k + 6] = color.g
        v[k + 7] = color.b
        v[k + 8] = amount * (taper ? 1 - u * u : 1)
      }
      if (i > 0) {
        // A B C | B C D, leaving C D at the end for the next segment.
        const at = (this.count - 1) * 9
        v.copyWithin(at + 18, at, at + 9)
        v.copyWithin(at, at - 18, at)
        this.count += 2
      }
    }
  }
  end() {
    this.geometry.setDrawRange(0, this.count)
    this.data.clearUpdateRanges()
    this.data.addUpdateRange(0, this.count * 9)
    this.data.needsUpdate = this.count > 0
  }
}
