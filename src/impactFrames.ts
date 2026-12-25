import * as T from 'three'
import { RECIPES, type Actor, type GameEvent } from './model'
import type { ImpactCamera } from './impactCamera'

// Damage is capped at remaining HP. Recognize a charged finisher even when
// its victim only had one HP, but never trigger on a miss or friendly fire.
function contact(hit: GameEvent, events: GameEvent[]) {
  if (hit.small || hit.kind !== 'hit' || hit.friendly || !hit.value) return
  // The simulation emits the footprint just after the hits it resolved.
  // Anchor an explosion there even if a secondary target had more HP.
  const blast = events.find(
    (e) =>
      e.kind === 'impact' &&
      !e.small &&
      e.id > hit.id &&
      e.owner === hit.owner &&
      e.spell === hit.spell &&
      (e.hazard || e.r >= 3) &&
      Math.hypot(e.x - hit.x, e.z - hit.z) <= e.r + 1,
  )
  if (hit.value < 60 && !(blast?.heavy && (blast.charge ?? 0) >= 0.85)) return
  return { hit, point: blast?.hazard ? blast : hit, damage: hit.value }
}

function project(e: Pick<GameEvent, 'x' | 'y' | 'z'>, camera: T.Camera) {
  const p = new T.Vector3(e.x, e.y, e.z).project(camera)
  if (Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1) return p
}

// One short spring response along the blow. Keep the strongest impulse
// in a volley so a crowd hit can't stack up camera displacement.
export class CameraKick {
  private direction = new T.Vector2()
  private age = 0
  private strength = 0

  clear() {
    this.strength = 0
  }

  event(e: GameEvent, incoming: boolean, camera: T.Camera) {
    if (e.small) return
    let force = 0
    if (e.kind === 'hit' && incoming) force = Math.min(0.18, (e.value ?? 0) * 0.004)
    if (e.kind === 'death' || e.kind === 'crack') force = 0.14
    if (e.kind === 'impact' && (e.heavy || e.hazard))
      force = e.hazard && e.hazard !== 'echo' ? 0.18 : 0.045 + 0.06 * (e.charge ?? 0)
    if (e.kind === 'wash' && e.heavy) force = 0.05 + 0.08 * (e.charge ?? 0)
    if (e.kind === 'press' || e.kind === 'shift') force = 0.5
    if (e.kind === 'tint') force = 0.3
    if (force <= this.strength) return
    const p = project(e, camera)
    if (!p) return
    force *= 1 - 0.5 * Math.max(p.x ** 2, p.y ** 2)
    if (force <= this.strength) return
    this.strength = force
    this.age = 0
    this.direction.set(e.dx, e.dz).normalize()
    if (!this.direction.lengthSq()) this.direction.y = 1
  }

  apply(camera: T.Camera, dt: number, shared: boolean) {
    if (!this.strength) return
    const pull = this.strength * Math.cos(this.age * 53) * (shared ? 0.62 : 1)
    camera.position.x -= pull * this.direction.x
    camera.position.z -= pull * this.direction.y
    // A blow from the side tips the frame, and any strong one bumps the lens in.
    camera.rotateZ(pull * this.direction.x * 0.07)
    if (this.strength > 0.09) camera.translateZ(-0.9 * this.strength * Math.exp(-this.age * 9))
    this.age += dt
    this.strength *= Math.exp(-dt * 16)
    if (this.age >= 0.23) this.clear()
  }
}

// Seconds a contact print stays up.
export const PRINT_SECONDS = 0.094

// Hold one print of the actual contact pose beneath the damage numbers.
// A time stop keeps the opening view still until this print has lifted.
export class ImpactFrames {
  private pending: { hit: GameEvent; point: GameEvent; damage: number }[] = []
  private elapsed = Infinity
  private slip = 0
  private readonly lastView = new T.Matrix4()
  private capture = false
  private readonly toward = new T.Vector2(1, 0)
  private uniforms = {
    slip: { value: new T.Vector2() },
    frame: { value: new T.FramebufferTexture(1, 1) },
    center: { value: new T.Vector2() },
    accent: { value: new T.Color() },
    elapsed: { value: 0 },
    stroke: { value: 0 },
    shutter: { value: 0 },
    depth: { value: 0 },
    previous: { value: new T.Matrix4() },
  }
  readonly root = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
      varying vec2 st;
      void main(){
        st=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform sampler2D frame;
      uniform vec3 accent;
      uniform float elapsed, stroke, shutter, depth;
      uniform mat4 previous;
      uniform vec2 center, slip;
      varying vec2 st;

      // Each group of rays shares a point but has a different taper.
      float rays(float angle,float radius,float count,float reach){
        float cell=angle*count;
        float seed=fract(52.531*fract(floor(cell)*.618034));
        float w=abs(fract(cell)-.5);
        float nib=clamp((radius-reach*seed)*(.21+seed),-.04,.32);
        return 1.-smoothstep(nib,nib+.038,w);
      }
      void main(){
        vec2 size=vec2(textureSize(frame,0));
        // A blow to the player knocks the color plates out of register.
        if(dot(slip,slip)>0.){
          vec2 off=slip*size.y/size;
          gl_FragColor=vec4(texture2D(frame,st+off).r,texture2D(frame,st).g,texture2D(frame,st-off).b,1.);
          return;
        }
        vec2 delta=(st-center)*size/min(size.x,size.y);
        float r=length(delta);
        float a=atan(delta.y,delta.x)*.159155+.5;
        vec3 ink=vec3(.044,.032,.073), paper=vec3(1.,.99,.93);
        // Let the outer strokes of the print carry into the live shot.
        float shadow=0.;
        if(stroke>0.){
          float edge=smoothstep(.24,.65,r);
          float lines=rays(a,r,93.,1.22)+.53*rays(a+.013,r,189.,.85);
          float trim=smoothstep(.40,.51,abs(st.y-.5));
          shadow=stroke*(edge*(.18+.37*lines)+trim*.28);
        }
        if(elapsed>=${PRINT_SECONDS}){
          if(shutter>0.){
            // Project this point at the depth of the blow into the last
            // view. Expose only the passing scenery along its direction
            // of travel, never the fighter at the center of the print.
            vec4 prior=previous*vec4(2.*st-1.,depth,1.);
            vec2 v=.5+.5*prior.xy/max(.01,prior.w)-st;
            v*=shutter*smoothstep(.15,.58,r);
            v/=max(1.,length(v*size)/(.018*min(size.x,size.y)));
            vec3 scene=texture2D(frame,st).rgb*4.;
            for(int i=1;i<=3;i++){
              vec2 offset=v*(float(i)/6.);
              scene+=(4.-float(i))*(texture2D(frame,st+offset).rgb+texture2D(frame,st-offset).rgb);
            }
            gl_FragColor=vec4(mix(scene/16.,ink,shadow),1.);
          }else gl_FragColor=vec4(ink,shadow);
          return;
        }
        float kick=1.-smoothstep(.015+.028*smoothstep(.1,.6,r),${PRINT_SECONDS},elapsed);
        vec3 source=texture2D(frame,st).rgb;
        float gray=dot(source,vec3(.25,.63,.12));
        float chroma=max(source.r,max(source.g,source.b))-min(source.r,min(source.g,source.b));
        vec2 grid=mat2(.92,.39,-.39,.92)*gl_FragCoord.xy/(6.*max(1.,size.y/1080.));
        float dots=1.-smoothstep(.18,.29,length(fract(grid)-.5));
        vec3 print=mix(paper,ink,smoothstep(.53,.59,gray));
        print+=accent*dots*.3*smoothstep(.16,.49,r);
        print=mix(print,accent*mix(.42,1.,smoothstep(.19,.58,gray)),smoothstep(.19,.38,chroma));
        float rush=rays(a,r,139.,.9)*.48+rays(a,r,51.,1.06);
        print=mix(print,paper,min(1.,rush)*smoothstep(.14,.75,r));
        float burst=rays(a+.013,.35-r,23.,.31);
        float streak=rays(a,.21-r,43.,.19);
        float flare=max(burst,streak);
        print=mix(print,accent,flare*(1.-smoothstep(.14,.36,r)));
        print=mix(print,paper,max(1.-smoothstep(.025,.043,r),streak*step(r,.16)));
        float alpha=mix(shadow,1.,kick);
        gl_FragColor=vec4(mix(ink,print,kick/max(alpha,.0001)),alpha);
      }`,
    }),
  )

  constructor() {
    this.root.renderOrder = 16
    this.root.visible = this.root.frustumCulled = false
    this.root.onBeforeRender = (renderer) => {
      if (!this.capture) return
      const { width, height } = renderer.domElement
      const frame = this.uniforms.frame
      if (frame.value.image.width !== width || frame.value.image.height !== height) {
        frame.value.dispose()
        frame.value = new T.FramebufferTexture(width, height)
        frame.value.magFilter = frame.value.minFilter = T.LinearFilter
      }
      renderer.copyFramebufferToTexture(frame.value)
    }
  }

  clear() {
    this.elapsed = Infinity
    this.capture = false
    this.slip = this.pending.length = 0
    this.root.visible = false
  }

  // The blow that ends a boss always prints, however light it was.
  finish(a: Pick<Actor, 'x' | 'z' | 'scale'>) {
    const hit = { x: a.x, y: a.scale, z: a.z, color: '#ffce4a' } as GameEvent
    this.pending.push({ hit, point: hit, damage: Infinity })
  }

  // Print the next frames out of register, further apart for a harder blow.
  jar(e: GameEvent) {
    const value = e.value ?? 0
    if (value < 9) return
    this.slip = Math.max(this.slip, 0.35 + 0.65 * Math.min(1, value / 45))
    this.toward.set(e.dx, -e.dz * 0.6)
    if (this.toward.lengthSq() < 0.01) this.toward.x = 1
    this.toward.normalize()
  }

  events(events: GameEvent[]) {
    if (this.elapsed < 1) return
    for (const e of events) {
      const candidate = contact(e, events)
      if (candidate) this.pending.push(candidate)
    }
  }

  update(dt: number, camera: T.Camera, enabled: boolean, cut?: ImpactCamera, full = true) {
    if (!enabled) return this.clear()
    this.capture = false
    this.elapsed += dt
    const u = this.uniforms
    u.shutter.value = u.stroke.value = 0
    if (cut?.hit) {
      // A hit, a reaction and a death can all arrive in the same packet.
      // Only the match's chosen blow gets a print. Never flash on a late join.
      this.slip = this.pending.length = 0
      const hit = cut.hit
      const p = project(hit, camera)
      const broad = hit.kind !== 'smash'
      u.stroke.value = cut.strength * (broad ? 0.72 : 0.3)
      if (p) {
        // A room can deliver contact a frame or two into the print.
        const due = hit.duration - hit.left
        if (cut.first && due < PRINT_SECONDS && this.elapsed >= 0.5) {
          this.elapsed = due
          this.capture = true
          u.accent.value.set(RECIPES[hit.spell].color).convertLinearToSRGB()
        }
        if (this.capture || this.elapsed >= PRINT_SECONDS)
          u.center.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5)
        if (broad) {
          u.stroke.value += 0.48 * (1 - T.MathUtils.smoothstep(this.elapsed, PRINT_SECONDS, 0.37))
          // One short exposure of the current frame. No stored image
          // trails a moving actor or survives a stalled room packet.
          if (full && !cut.first && cut.strength > 0 && cut.strength < 1 && this.elapsed >= PRINT_SECONDS) {
            u.shutter.value = Math.min(1, 0.011 / dt) * (1 - T.MathUtils.smoothstep(cut.strength, 0.8, 1))
            u.depth.value = p.z
            u.previous.value
              .copy(this.lastView)
              .multiply(camera.matrixWorld)
              .multiply(camera.projectionMatrixInverse)
          }
        }
      }
      if (broad) this.lastView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    }
    let strongest = 0
    for (const { hit, point, damage } of this.pending) {
      if (damage <= strongest) continue
      const victim = project(hit, camera)
      if (!victim) continue
      strongest = damage
      const center = point === hit ? victim : (project(point, camera) ?? victim)
      u.center.value.set(center.x * 0.5 + 0.5, center.y * 0.5 + 0.5)
      u.accent.value.set(hit.color).convertLinearToSRGB()
      this.capture = true
      this.elapsed = 0
    }
    this.pending.length = 0
    // A captured contact print goes first. The plates are still sliding after it.
    const printing = this.elapsed < PRINT_SECONDS
    this.slip = this.slip < 0.05 ? 0 : this.slip * Math.exp(-dt * 13)
    this.capture ||= !printing && (this.slip > 0 || u.shutter.value > 0)
    u.slip.value.copy(this.toward).multiplyScalar(printing ? 0 : this.slip * 0.0055)
    this.root.visible = printing || this.slip > 0 || u.stroke.value > 0
    u.elapsed.value = this.elapsed
  }
}
