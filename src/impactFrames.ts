import * as T from 'three'
import {
  atan,
  clamp,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  positionGeometry,
  smoothstep,
  step,
  texture,
  textureSize,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { RECIPES, type Actor, type GameEvent } from './model'
import type { ImpactCamera } from './impactCamera'
import { rehearsing, type Renderer } from './passes.ts'
import { Drawn, SCREEN, type Shade } from './shade.ts'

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

// Each group of rays shares a point but has a different taper.
export const rays = Fn(([angle, radius, count, reach]: [Shade, Shade, Shade, Shade]) => {
  const cell = angle.mul(count).toVar()
  const seed = fract(fract(floor(cell).mul(0.618034)).mul(52.531)).toVar()
  const w = fract(cell).sub(0.5).abs()
  const nib = clamp(radius.sub(reach.mul(seed)).mul(seed.add(0.21)), -0.04, 0.32).toVar()
  return smoothstep(nib, nib.add(0.038), w).oneMinus()
}).setLayout({
  name: 'rays',
  type: 'float',
  inputs: [
    { name: 'angle', type: 'float' },
    { name: 'radius', type: 'float' },
    { name: 'count', type: 'float' },
    { name: 'reach', type: 'float' },
  ],
})

const fresh = () => ({
  slip: uniform(new T.Vector2()),
  frame: texture(new T.FramebufferTexture(1, 1)),
  center: uniform(new T.Vector2()),
  accent: uniform(new T.Color()),
  elapsed: uniform(0),
  stroke: uniform(0),
  shutter: uniform(0),
  depth: uniform(0),
  previous: uniform(new T.Matrix4()),
})

// `at` runs up the picture from its lower left corner, in shares of its size.
export const printed = (from: ReturnType<typeof fresh>, at: Shade) => {
  const { accent, elapsed, stroke, shutter, depth, previous, center, slip } = from
  const ray = (angle: Shade, radius: Shade, count: number, reach: number): Shade =>
    rays(angle, radius, float(count), float(reach))
  // The copy is read from the top down.
  const frame = (p: Shade): Shade => from.frame.sample(vec2(p.x, p.y.oneMinus())).level(0).rgb
  return Fn(() => {
    const out = vec4(0).toVar()
    const st = vec2(at.xy).toVar()
    const size = vec2(textureSize(from.frame, int(0))).toVar()
    // A blow to the player knocks the color plates out of register.
    If(dot(slip, slip).greaterThan(0), () => {
      const off = slip.mul(size.y).div(size).toVar()
      out.assign(vec4(frame(st.add(off)).r, frame(st).g, frame(st.sub(off)).b, 1))
    }).Else(() => {
      const delta = st.sub(center).mul(size).div(min(size.x, size.y)).toVar()
      const r = length(delta).toVar()
      const a = atan(delta.y, delta.x).mul(0.159155).add(0.5).toVar()
      const ink = vec3(0.044, 0.032, 0.073)
      const paper = vec3(1, 0.99, 0.93)
      // Let the outer strokes of the print carry into the live shot.
      const shadow = float(0).toVar()
      If(stroke.greaterThan(0), () => {
        const edge = smoothstep(0.24, 0.65, r)
        const lines = ray(a, r, 93, 1.22).add(ray(a.add(0.013), r, 189, 0.85).mul(0.53))
        const trim = smoothstep(0.4, 0.51, st.y.sub(0.5).abs())
        shadow.assign(stroke.mul(edge.mul(lines.mul(0.37).add(0.18)).add(trim.mul(0.28))))
      })
      If(elapsed.greaterThanEqual(PRINT_SECONDS), () => {
        If(shutter.greaterThan(0), () => {
          // Project this point at the depth of the blow into the last
          // view. Expose only the passing scenery along its direction
          // of travel, never the fighter at the center of the print.
          const prior = previous.mul(vec4(st.mul(2).sub(1), depth, 1)).toVar()
          const v = prior.xy.mul(0.5).div(max(0.01, prior.w)).add(0.5).sub(st).toVar()
          v.mulAssign(shutter.mul(smoothstep(0.15, 0.58, r)))
          v.divAssign(max(1, length(v.mul(size)).div(min(size.x, size.y).mul(0.018))))
          const scene = frame(st).mul(4).toVar()
          Loop({ start: int(1), end: int(3), type: 'int', condition: '<=' }, ({ i }: { i: Shade }) => {
            const offset = v.mul(i.toFloat().div(6)).toVar()
            scene.addAssign(
              frame(st.add(offset))
                .add(frame(st.sub(offset)))
                .mul(float(4).sub(i.toFloat())),
            )
          })
          out.assign(vec4(mix(scene.div(16), ink, shadow), 1))
        }).Else(() => {
          out.assign(vec4(ink, shadow))
        })
      }).Else(() => {
        const kick = smoothstep(smoothstep(0.1, 0.6, r).mul(0.028).add(0.015), PRINT_SECONDS, elapsed)
          .oneMinus()
          .toVar()
        const source = frame(st).toVar()
        const gray = dot(source, vec3(0.25, 0.63, 0.12)).toVar()
        const chroma = max(source.r, max(source.g, source.b)).sub(min(source.r, min(source.g, source.b)))
        const grid = SCREEN.mul(st.mul(size)).div(max(1, size.y.div(1080)).mul(6))
        const dots = smoothstep(0.18, 0.29, length(fract(grid).sub(0.5))).oneMinus()
        const print = mix(paper, ink, smoothstep(0.53, 0.59, gray)).toVar()
        print.addAssign(
          accent
            .mul(dots)
            .mul(0.3)
            .mul(smoothstep(0.16, 0.49, r)),
        )
        print.assign(
          mix(print, accent.mul(mix(0.42, 1, smoothstep(0.19, 0.58, gray))), smoothstep(0.19, 0.38, chroma)),
        )
        const rush = ray(a, r, 139, 0.9)
          .mul(0.48)
          .add(ray(a, r, 51, 1.06))
        print.assign(mix(print, paper, min(1, rush).mul(smoothstep(0.14, 0.75, r))))
        const burst = ray(a.add(0.013), float(0.35).sub(r), 23, 0.31)
        const streak = ray(a, float(0.21).sub(r), 43, 0.19).toVar()
        const flare = max(burst, streak)
        print.assign(mix(print, accent, flare.mul(smoothstep(0.14, 0.36, r).oneMinus())))
        print.assign(
          mix(print, paper, max(smoothstep(0.025, 0.043, r).oneMinus(), streak.mul(step(r, 0.16)))),
        )
        const alpha = mix(shadow, 1, kick).toVar()
        out.assign(vec4(mix(ink, print, kick.div(max(alpha, 0.0001))), alpha))
      })
    })
    return out
  })()
}

// Hold one print of the actual contact pose beneath the damage numbers.
// A time stop keeps the opening view still until this print has lifted.
export class ImpactFrames {
  private pending: { hit: GameEvent; point: GameEvent; damage: number }[] = []
  private elapsed = Infinity
  private slip = 0
  private readonly lastView = new T.Matrix4()
  private capture = false
  private readonly toward = new T.Vector2(1, 0)
  private uniforms = fresh()
  readonly root = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new Drawn(this.uniforms, {
      vertexNode: vec4(positionGeometry.xy, 0, 1),
      fragmentNode: printed(this.uniforms, uv()),
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  )

  constructor() {
    this.root.renderOrder = 16
    this.root.visible = this.root.frustumCulled = false
    this.root.onBeforeRender = (by) => {
      if (!this.capture || rehearsing()) return
      const renderer = by as unknown as Renderer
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
