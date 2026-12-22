import { MathUtils, Vector3, type PerspectiveCamera } from 'three'
import type { Hero } from '../hero.ts'
import type { Room } from './performer.ts'
import { duration, type Move } from './pose.ts'

const TAU = Math.PI * 2
// Anyone who keeps switching sends off more fighters than the stage has room for.
const MOST = 2

const ray = new Vector3()
const edge = (camera: PerspectiveCamera, x: number, y: number, z: number) => {
  const from = camera.position
  ray.set(x, y, 0.5).unproject(camera).sub(from)
  return ray.multiplyScalar((z - from.z) / ray.z).add(from)
}
// How far someone standing at (x, z) goes before the picture ends.
export function offstage(camera: PerspectiveCamera, x: number, z: number): Room {
  camera.updateMatrixWorld()
  const side = edge(camera, 1, 0, z).x - x + 0.9
  // They go up a little further back, where the picture reaches higher.
  const up = edge(camera, 0, 1, z - 0.7).y + 0.15
  return { side: Math.min(9, side), up: Math.min(9, up) }
}

type Leaver = { hero: Hero; yaw: number; length: number }
// Fighters on their way out, while whoever replaced them comes in.
export class Wings {
  leavers: Leaver[] = []

  // `yaw` is which way to face, for someone who has been turned about.
  send(hero: Hero, move: Move, yaw: number, room: Room) {
    hero.perform(move, false, 0, room)
    const turned = hero.root.rotation.y - yaw
    hero.root.rotation.y = yaw + turned - Math.round(turned / TAU) * TAU
    this.leavers.push({ hero, yaw, length: duration(move) })
    while (this.leavers.length > MOST) this.leavers.shift()!.hero.dispose()
  }

  update(dt: number) {
    for (const { hero, yaw } of this.leavers) {
      hero.root.rotation.y = MathUtils.damp(hero.root.rotation.y, yaw, 14, dt)
      hero.animate(dt, { menu: true })
    }
    this.leavers = this.leavers.filter(({ hero }) => {
      if (hero.gone) hero.dispose()
      return !hero.gone
    })
  }

  clear() {
    for (const { hero } of this.leavers.splice(0)) hero.dispose()
  }
}
