// The eye prints on the nearest player's position. The footprint is fixed
// for the entire sequence. A clean dodge leaves the iris exposed.
import { emit, hurt } from '../../combat.ts'
import { radius } from '../../collision.ts'
import { ecs } from '../../ecs/world.ts'
import { horde } from '../../enemies.ts'
import { look, walk } from '../motion.ts'
import { nearest } from '../swarm.ts'
import { asked, attach, paced, stagger, type BossModule, type BotPlan } from './kit.ts'

export const IRIS = { inside: 4.6, outside: 10, delay: 1.7, flip: 1.12 }
export const irisTime = (beat: number) => (beat === 1 ? IRIS.delay : IRIS.flip)
const move = { x: 0, z: 0 }
const plan: BotPlan = { move }
export const overprint: BossModule<'overprint'> = {
  equip(game, boss) {
    // Show the crossing once before a pull or a volley can obscure it.
    attach(game, boss, 'overprint').next = game.time
  },
  tick(game, boss, dt) {
    const eye = boss.overprint
    const team = ecs(game).team
    if (!eye.pulse) {
      if (game.time < eye.next || boss.stun > 0 || boss.attack) return
      const target = nearest(team, boss)
      if (!target) return
      eye.x = target.x
      eye.z = target.z
      eye.caught = 0
      eye.beat = 1
      eye.pulse = paced(game, irisTime(1))
      look(boss, eye.x - boss.x, eye.z - boss.z)
    }
    walk(boss, 0, 0, 0, dt)
    if (boss.stun > 0) return
    eye.pulse = Math.max(0, eye.pulse - dt)
    if (eye.pulse > 0) return
    const disk = eye.beat === 2
    const power = 16 * (1 + 0.035 * (game.wave - 1)) * horde[game.difficulty].damage
    for (const p of team) {
      if (p.hp <= 0 || p.dash > 0 || p.invuln > 0) continue
      const x = p.x - eye.x,
        z = p.z - eye.z
      const d = Math.hypot(x, z)
      if (disk ? d > IRIS.inside + radius(p) : d < IRIS.inside - radius(p) || d > IRIS.outside + radius(p))
        continue
      eye.caught = 1
      hurt(game, boss.id, p, power, 'ink', x / (d || 1), z / (d || 1))
    }
    emit(game, 'iris', boss.id, eye, 'ink', { r: disk ? IRIS.inside : IRIS.outside, heavy: disk })
    if (eye.beat < (eye.fury ? 3 : 2)) {
      eye.beat++
      eye.pulse = paced(game, irisTime(eye.beat))
      return
    }
    eye.beat = 0
    eye.next = game.time + asked(game, 7.5)
    if (!eye.caught) stagger(game, boss, 2.8)
    else boss.cooldown = paced(game, 0.65)
  },
  busy: (boss) => boss.overprint.pulse > 0,
  bot(_game, boss, a) {
    const eye = boss.overprint
    if (!eye.pulse) return
    const x = a.x - eye.x,
      z = a.z - eye.z
    const d = Math.hypot(x, z)
    if (d > IRIS.outside + radius(a)) return
    const goal = IRIS.inside + (eye.beat === 2 ? 1.7 : -1.7)
    move.x = eye.x + (d ? x / d : 0) * goal
    move.z = eye.z + (d ? z / d : eye.z > 0 ? -1 : 1) * goal
    plan.target = boss
    return plan
  },
}
