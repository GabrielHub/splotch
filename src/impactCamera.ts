import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { obstacle } from './collision'
import type { Game, HitStop } from './model'
import { PRINT_SECONDS } from './impactFrames'

const eye = new Vector3()
const anchor = new Vector3()
const ray = new Vector3()
const orientation = new Quaternion()
const angle = new Euler(0, 0, 0, 'YXZ')
const { smoothstep, clamp } = MathUtils

// Stay on the usual side of the court. Try to see across the blow, switching
// shoulders if cover would cross the shot, then looking down if boxed in.
function shoulder(game: Game, hit: HitStop) {
  const side = Math.sign(-hit.dx * hit.dz) || Math.sign(hit.dx) || 1
  const turn = 0.2 + Math.abs(hit.dz) * 0.35
  for (const sign of [side, -side]) {
    const clear = [turn - 0.18, turn, turn + 0.18].every((a) => {
      eye.set(hit.x + sign * Math.sin(a) * 5, hit.y, hit.z + Math.cos(a) * 5)
      return !obstacle(game, hit, eye)
    })
    if (clear) return sign * turn
  }
  return 0
}

// The first bits of debris break loose at full speed. Let the rest drift
// during the hold, then pick up speed as the view opens back out.
function sparks(t: number) {
  return 0.055 * (1 - (1 - Math.min(1, t * 8)) ** 3) + 0.05 * t + 0.045 * t ** 6
}

// The court camera stays put under the shot, including the ray through the
// mouse. A room sends several copies of the same blow at the same match time.
export class ImpactCamera {
  private court = new PerspectiveCamera()
  private stamp = -1
  private age = 0
  private yaw = 0
  hit?: HitStop
  first = false
  strength = 0
  burst = 0

  get aim() {
    return this.hit && this.court
  }

  get cinema() {
    return !!this.hit && this.hit.kind !== 'smash' && this.hit.left > 0.46
  }

  clear() {
    this.stamp = -1
    this.hit = undefined
    this.strength = this.burst = 0
    this.first = false
  }

  apply(game: Game, camera: PerspectiveCamera, dt: number, online: boolean, shared: boolean) {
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
      this.yaw = small ? 0 : shoulder(game, hit)
    }
    // Carry on between packets by at most one broadcast. Leave the final
    // broadcast on the court so a room never drops the last part of the move.
    const due = hit.duration - hit.left
    const before = this.first ? 0 : this.age
    this.age = online && !this.first ? Math.max(before, clamp(before + dt, due, due + 0.05)) : due
    this.age = Math.min(this.age, hit.duration)
    this.burst = sparks(this.age / hit.duration) - sparks(before / hit.duration)

    // Print the contact from the player's viewpoint. Only move once that
    // image has lifted. The return takes longer than the approach.
    const t = (this.age - PRINT_SECONDS) / (hit.duration - PRINT_SECONDS - 0.07)
    const approach = smoothstep(t, 0, 0.35)
    const release = smoothstep(t, 0.56, 1)
    const weight = approach * (1 - release)
    this.strength = weight
    if (!weight) return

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
    const arc = smoothstep(t, 0.17, 0.76) - 0.5
    const half = Math.max(ko ? 2.85 : 3.55, 2.1 / camera.aspect)
    const distance = (half * scale * (shared ? 1.18 : 1)) / Math.tan(MathUtils.degToRad(camera.fov / 2))
    const zoom = small ? 1.13 : clamp(depth / distance, 1, ko ? 3.1 : 2.55) * (1 + 0.065 * arc)
    const pan = small ? 0.13 : 1
    ray.x *= 1 - weight * pan
    ray.y *= 1 - weight * pan
    ray.multiplyScalar(zoom ** -weight)

    if (!small) {
      const sign = Math.sign(this.yaw)
      const yaw = this.yaw * (ko ? 1 : 0.72) + sign * arc * 0.27
      const pitch = this.yaw ? (ko ? 0.47 : 0.64) - arc * 0.06 : 1.38
      angle.set(-pitch, yaw, sign * (ko ? 0.035 : 0.018))
      camera.quaternion.slerp(orientation.setFromEuler(angle), weight)
    }
    camera.position.copy(anchor).sub(ray.applyQuaternion(camera.quaternion))
  }
}
