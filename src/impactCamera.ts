import { MathUtils, PerspectiveCamera, Vector3 } from 'three'
import { obstacle } from './collision'
import type { Game, HitStop } from './model'

const eye = new Vector3()
const look = new Vector3()
const sparks = (age: number) => Math.min(0.07, age + 1 / 60)

// Stay on the usual side of the court. Try to see across the blow, switching
// shoulders if cover would cross the shot, then looking down if boxed in.
function shoulder(game: Game, hit: HitStop) {
  const side = Math.sign(-hit.dx * hit.dz) || Math.sign(hit.dx) || 1
  const turn = 0.16 + Math.abs(hit.dz) * 0.66
  for (const sign of [side, -side]) {
    const clear = [turn - 0.2, turn, turn + 0.2].every((a) => {
      eye.set(hit.x + sign * Math.sin(a) * 5, hit.y, hit.z + Math.cos(a) * 5)
      return !obstacle(game, hit, eye)
    })
    if (clear) return sign * turn
  }
  return 0
}

// The court camera stays put under the cut, including the ray through the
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

  clear() {
    this.stamp = -1
    this.hit = undefined
    this.strength = this.burst = 0
    this.first = false
  }

  apply(game: Game, camera: PerspectiveCamera, focus: Vector3, dt: number, online: boolean, shared: boolean) {
    const hit = game.hitStop
    if (!hit || game.phase !== 'playing') return this.clear()
    this.hit = hit
    this.court.copy(camera, false)
    this.court.updateMatrixWorld()
    this.first = this.stamp !== game.time
    if (this.first) {
      this.stamp = game.time
      this.yaw = shoulder(game, hit)
    }
    // Only the first few sparks get out from under the contact print. The
    // lens carries on between room packets, by at most one broadcast.
    const due = hit.duration - hit.left
    const before = this.first ? 0 : this.age
    this.age = online && !this.first ? MathUtils.clamp(before + dt, due, due + 0.05) : due
    this.burst = sparks(this.age) - (this.first ? 0 : sparks(before))
    const t = this.age / hit.duration
    this.strength = 1 - MathUtils.smoothstep(t, 0.47, 1)
    if (!this.strength) return

    const power = hit.kind === 'ko' ? 1 : hit.kind === 'combo' ? 0.65 : 0.36
    const arc = MathUtils.smoothstep(t, 0, 0.75) - 0.5
    const sign = Math.sign(this.yaw)
    const yaw = this.yaw + sign * arc * 0.4 * power
    const pitch = this.yaw ? 0.74 - 0.4 * power + arc * 0.1 : 1.44
    const scale = Math.max(1, game.actors.find((a) => a.id === hit.target)?.scale ?? 1)
    const half = Math.max(4.25 - 1.8 * power, 1.85 / camera.aspect)
    const distance =
      (half * scale * (shared ? 1.23 : 1) * (1 - arc * 0.11)) / Math.tan(MathUtils.degToRad(camera.fov / 2))
    look.set(hit.x, hit.y, hit.z)
    // Keep a close striker in the picture with the body they struck.
    const owner = game.actors.find((a) => a.id === hit.owner)
    if (owner && Math.hypot(hit.x - owner.x, hit.y - owner.y - owner.scale, hit.z - owner.z) < 4)
      look.lerp(eye.set(owner.x, owner.y + owner.scale, owner.z), 0.32)
    if (hit.kind === 'ko') look.y += 0.22 * scale
    const reach = distance * Math.cos(pitch)
    eye.set(reach * Math.sin(yaw), distance * Math.sin(pitch), reach * Math.cos(yaw)).add(look)
    camera.position.lerp(eye, this.strength)
    camera.lookAt(look.lerp(focus, 1 - this.strength))
    camera.rotateZ(sign * 0.085 * power * this.strength)
  }
}
