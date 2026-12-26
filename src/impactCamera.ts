import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { obstacle } from './collision'
import type { Game, HitStop } from './model'
import { PRINT_SECONDS } from './impactFrames'
import { shown } from './looks'
import { lenses, NORMAL, PORTRAIT, type Glass } from './optics'

const eye = new Vector3()
const anchor = new Vector3()
const ray = new Vector3()
const orientation = new Quaternion()
const angle = new Euler(0, 0, 0, 'YXZ')
const { smoothstep, clamp } = MathUtils
// A longer lens than the fight's, so the court falls away behind the two of them.
const LONGER = PORTRAIT / NORMAL

// Stay on the usual side of the court. Try to see across the blow, switching
// shoulders if cover would cross the shot, then looking down if boxed in.
function shoulder(game: Game, hit: HitStop) {
  const side = Math.sign(-hit.dx * hit.dz) || Math.sign(hit.dx) || 1
  const turn = (0.2 + Math.abs(hit.dz) * 0.35) * (hit.kind === 'ko' ? 0.9 : 0.68)
  for (const sign of [side, -side]) if (open(game, hit, sign * turn, 5)) return sign * turn
  return 0
}
// Whether the blow can be seen from there, all the way round to it.
const open = (game: Game, hit: HitStop, turn: number, far: number) =>
  [0.6, 0.8, 1].every((k) => {
    eye.set(hit.x + Math.sin(turn * k) * far, hit.y, hit.z + Math.cos(turn * k) * far)
    return !obstacle(game, hit, eye)
  })

// Ease into a steady glide and brake gently. Integrating a smoothstep
// velocity gives zero speed and zero acceleration at either end.
function glide(t: number) {
  const ramp = 0.3
  const x = Math.max(0, Math.min(t, 1 - t))
  const u = x / ramp
  const travel = x < ramp ? ramp * u ** 3 * (1 - u * 0.5) : x - ramp / 2
  const progress = travel / (1 - ramp)
  return t < 0.5 ? progress : 1 - progress
}

// Seconds of movement for debris and the first lift of a KO. Slow from
// real time into a drift, then reach real time again just as play resumes.
function sparks(age: number, duration: number) {
  const drift = 0.032
  const launch = 0.16 * (1 - Math.max(0, 1 - age / 0.16) ** 3)
  const returnTime = 0.26 * Math.max(0, 1 - (duration - age) / 0.26) ** 3
  return drift * age + ((1 - drift) * (launch + returnTime)) / 3
}

// The court camera stays put under the shot, including the ray through the
// mouse. A room sends several copies of the same blow at the same match time.
export class ImpactCamera {
  private court = new PerspectiveCamera()
  private stamp = -1
  private age = 0
  private yaw = 0
  // Whether there is room to step back for the longer lens.
  private room = false
  hit?: HitStop
  first = false
  strength = 0
  burst = 0
  hud = 1
  // The lens of a close-up, how much longer than usual it is by now, what it is
  // focused on and how far around that stays sharp.
  readonly glass: Partial<Glass> = {}
  long = 1
  readonly focus = new Vector3()
  deep = 1

  get aim() {
    return this.hit && this.court
  }

  clear() {
    this.stamp = -1
    this.hit = undefined
    this.strength = this.burst = 0
    this.hud = 1
    this.first = false
  }

  // `flat` is a page stood on its edge. Everyone on it is drawn to be seen from the
  // front, so the camera goes straight in and never round them.
  apply(game: Game, camera: PerspectiveCamera, dt: number, online: boolean, shared: boolean, flat = false) {
    const hit = game.hitStop
    if (!hit || game.phase !== 'playing') return this.clear()
    this.hit = hit
    this.court.copy(camera, false)
    this.court.updateMatrixWorld()
    this.first = this.stamp !== game.time
    const small = hit.kind === 'smash'
    const ko = hit.kind === 'ko'
    if (this.first) {
      this.stamp = game.time
      this.yaw = small || flat ? 0 : shoulder(game, hit)
      this.room = shown(lenses) && !!this.yaw && open(game, hit, this.yaw, 5 * LONGER)
    }
    // Between broadcasts, coast for at most one packet. After a stall
    // recover the missing time over several frames instead of skipping
    // part of the move. The last broadcast is already on the court.
    const due = hit.duration - hit.left
    const before = this.first ? 0 : this.age
    const next = Math.min(before + 1.4 * dt, Math.max(before + dt, due))
    this.age = online && !this.first ? Math.max(before, Math.min(next, due + 0.05)) : due
    this.age = Math.min(this.age, hit.duration)
    this.burst = sparks(this.age, hit.duration) - sparks(before, hit.duration)

    // The print takes the HUD with it. Give the caster time to clear
    // the bottom of the frame before bringing the controls back.
    const left = hit.duration - this.age
    this.hud = small ? 1 : 1 - smoothstep(this.age, 0, 0.17) * smoothstep(left, 0.02, 0.24)
    const t = (this.age - PRINT_SECONDS) / (hit.duration - PRINT_SECONDS - 0.07)
    this.strength = 0
    this.long = 1
    if (t <= 0 || t >= 1) return
    this.strength = small ? Math.sin(Math.PI * t) ** 2 : glide(t / 0.4) * glide((1 - t) / 0.46)

    const scale = Math.max(1, game.actors.find((a) => a.id === hit.target)?.scale ?? 1)
    anchor.set(hit.x, hit.y, hit.z)
    const owner = game.actors.find((a) => a.id === hit.owner)
    if (owner && Math.hypot(hit.x - owner.x, hit.y - owner.y - owner.scale, hit.z - owner.z) < 4)
      anchor.lerp(eye.set(owner.x, owner.y + owner.scale, owner.z), 0.28)
    if (ko) anchor.y += 0.28 * scale

    // Move the subject along a smooth path on screen. Interpolating the
    // world-space eye instead accelerates past the subject at close range.
    ray.copy(anchor).applyMatrix4(this.court.matrixWorldInverse)
    const depth = -ray.z
    if (depth <= 0) return
    // Lead the push with the pan, then open the view before panning
    // home. Staggering these keeps the subject legible through both moves.
    const pan = small ? this.strength * 0.13 : glide(t / 0.37) * glide((1 - t) / 0.42)
    const push = small ? this.strength : glide(t / 0.445) * glide((1 - t) / 0.5)
    const half = Math.max(ko ? 2.85 : 3.55, 2.1 / camera.aspect)
    const distance = (half * scale * (shared ? 1.18 : 1)) / Math.tan(MathUtils.degToRad(camera.fov / 2))
    const zoom = small ? 1.13 : clamp(depth / distance, 1, ko ? 3.1 : 2.55)
    ray.x *= 1 - pan
    ray.y *= 1 - pan
    if (this.room) this.long = MathUtils.lerp(1, LONGER, push)
    ray.multiplyScalar(zoom ** -push * this.long)
    this.glass.mm = NORMAL * this.long
    this.focus.copy(anchor)
    this.deep = 0.9 * scale

    if (!small && !flat) {
      // The orbit is already travelling home during the close-up. Its
      // widest turn no longer coincides with the fastest part of the zoom.
      const sweep = smoothstep(t, 0, 0.36) * (1 - smoothstep(t, 0.36, 0.96))
      const pitch = this.yaw ? (ko ? 0.47 : 0.64) : 1.38
      angle.set(-pitch, 0, 0)
      camera.quaternion.slerp(orientation.setFromEuler(angle), push)
      angle.set(0, this.yaw * sweep, 0)
      camera.quaternion.premultiply(orientation.setFromEuler(angle))
    }
    camera.position.copy(anchor).sub(ray.applyQuaternion(camera.quaternion))
  }
}
