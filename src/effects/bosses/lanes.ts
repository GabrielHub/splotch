import { alert, pale, path, saturate, type EffectDraw } from '../draw'
import { lanes, jet, sweep } from '../../systems/bosses/lanes'
import { paced } from '../../systems/bosses/kit'
import { ground } from '../../collision'
import type { Actor, Game, GameEvent } from '../../model'
// A line on the floor between two points: its exact edges in ink, a wash that
// deepens as the telegraph runs, and two sparks that meet in the middle as it fires.
export function telegraph(
  fx: EffectDraw,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  f: number,
  width: number,
) {
  const ex = bx - ax,
    ez = bz - az
  fx.magic.lane(ax, az, bx, bz, width, alert, f)
  const run = 0.5 * f
  for (const u of [run, 1 - run])
    fx.magic.stamp('glow', ax + ex * u, ay + (by - ay) * u + 0.3, az + ez * u, 0.3 + 0.25 * f, pale, 0.9)
}

export function drawLanes(fx: EffectDraw, g: Game, boss: Actor, left: number) {
  const duration = boss.kiln ? jet.windup : sweep.windup * (boss.monolith?.beat === 2 ? 0.78 : 1)
  const f = saturate(1 - left / paced(g, duration))
  lanes(boss, (a, b, width) => telegraph(fx, a.x, ground(g, a), a.z, b.x, ground(g, b), b.z, f, width))
}
export function laneBurst(fx: EffectDraw, e: GameEvent, f: number) {
  const fire = e.kind === 'vent'
  const c = fire ? '#ff822b' : '#ff2641'
  const width = fire ? jet.width : sweep.width
  const fade = 1 - f
  for (let i = 0; i < path.length; i++) {
    const u = i / (path.length - 1)
    const x = e.x + e.dx * u * e.r,
      z = e.z + e.dz * u * e.r
    path[i].set(x, e.y + 0.12, z)
    if (i % 2 === 0) {
      const life = saturate((1 - f) * 1.5 - u * 0.5)
      if (fire) fx.magic.stamp('flame', x, e.y + 0.4 + f, z, 1.9 * life, c, life)
      else
        for (const s of [-1, 0, 1]) {
          const side = width * s * 0.64
          fx.line(x + e.dz * side, e.y + 0.18, z - e.dx * side, e.dx * 1.52, 0, e.dz * 1.52, 0.1 * life, pale)
        }
    }
  }
  fx.magic.strip(path, width, c, fade, false, 'beam')
  fx.light(e.x + e.dx * 5, e.y + 1, e.z + e.dz * 5, c, 22 * fade)
}
