// Calling a fallen teammate back: the call going up, the mark under the fall
// and the splash as they come down.
import type { Actor, Game, GameEvent } from '../model'
import { ground } from '../collision'
import type { Footprint } from '../footprint'
import { altitude, seatColor } from '../splotch'
import { isDropping, isSplotch, isWhole, landing, REVIVE } from '../systems/revive'
import { type EffectDraw, hash, pale, path, saturate, tau } from './draw'

const shape: Footprint = { x: 0, z: 0, r: 1, spell: 'ink', turn: 0 }
const at = (x: number, z: number, r: number) => {
  shape.x = x
  shape.z = z
  shape.r = r
  return shape
}

// A splotch is low and flat. A ring around it shows through a crowd, and a
// thin light over it marks the spot in a fire.
function beacon(fx: EffectDraw, g: Game, a: Actor) {
  const color = seatColor(g, a.id)
  const age = a.id === fx.self ? 0 : fx.age
  const x = a.x + a.vx * age,
    z = a.z + a.vz * age,
    y = ground(g, a)
  const beat = 0.5 + 0.5 * Math.sin(fx.clock * (isWhole(a) ? 10 : 3.4))
  const r = 1.25 + 0.12 * beat
  fx.magic.circle(x, z, r, r + 0.12, color, 0.75 + 0.25 * beat, 1)
  fx.behind(x, y + 0.15, z, r, color)
  for (let i = 0; i < path.length; i++)
    path[i].set(x, y + 0.5 + (i / (path.length - 1)) * (isWhole(a) ? 3.6 : 2.4), z)
  fx.magic.strip(path, 0.3, color, 0.4 + 0.35 * beat, true, 'beam')
}

export function drawFall(fx: EffectDraw, g: Game, a: Actor) {
  if (isSplotch(g, a)) return beacon(fx, g, a)
  if (!isDropping(a)) return
  const { magic: m, clock: t } = fx
  const color = seatColor(g, a.id)
  const due = saturate(a.windup / REVIVE.drop)
  const age = a.id === fx.self ? 0 : fx.age
  const x = a.x + a.vx * age,
    z = a.z + a.vz * age,
    floor = ground(g, a),
    high = floor + altitude(a)
  m.mark('sanctuary', at(x, z, REVIVE.r), 1, color, 0.95, 1 - due)
  m.circle(x, z, REVIVE.r * due, REVIVE.r * due + 0.16, color, 0.9, 1)
  m.stamp('glow', x, floor + 0.3, z, 1.2 + 1.5 * (1 - due), color, 0.5)
  // A ribbon of ink trails the falling body.
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < path.length; i++) {
      const f = i / (path.length - 1),
        turn = t * 9 + (j * tau) / 3 + f * 5
      path[i].set(x + 0.42 * f * Math.sin(turn), high + 1 + f * 5.5, z + 0.42 * f * Math.cos(turn))
    }
    m.strip(path, 0.5, j ? color : pale, 0.85, true, 'beam')
  }
  m.stamp('glow', x, high + 1, z, 2.2, color, 0.7)
  fx.light(x, Math.min(high, floor + 3) + 0.6, z, color, 30 * (1.2 - due))
}

// Where the loaded call would bring them down.
export function drawCall(fx: EffectDraw, g: Game, a: Actor, mate: Actor) {
  const to = landing(g, a)
  const color = seatColor(g, mate.id)
  const ready = isWhole(mate)
  const beat = 0.5 + 0.5 * Math.sin(fx.clock * 10)
  fx.magic.mark('sanctuary', at(to.x, to.z, REVIVE.r), 1, color, ready ? 0.8 + 0.2 * beat : 0.35, 0)
  if (ready) fx.magic.stamp('glow', to.x, ground(g, to) + 0.6, to.z, 1.4, color, 0.3 + 0.3 * beat)
}

export function drawRecall(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const { magic: m } = fx
  const color = e.target ? seatColor(g, e.target) : pale
  const caster = fx.actorById.get(e.owner)
  const fade = (1 - f) ** 1.5
  if (e.small) {
    // Too early. The call shakes apart above the caster's hand.
    if (caster) fx.misfire(caster.x, caster.y + 2.2, caster.z, 0.4, fade)
    return
  }
  if (caster) {
    // A flare goes up from the caller and comes over to the mark.
    const reach = saturate(f * 2.6)
    for (let i = 0; i < path.length; i++) {
      const q = Math.max(0, reach - (i / (path.length - 1)) * 0.5)
      path[i].set(
        caster.x + (e.x - caster.x) * q,
        caster.y + 1.2 + 7 * Math.sin(Math.PI * Math.min(1, q * 0.94)),
        caster.z + (e.z - caster.z) * q,
      )
    }
    m.strip(path, 0.62, color, fade, false, 'beam')
    m.stamp('flash', path[0].x, path[0].y, path[0].z, 1.6, color, fade, f, e.id)
    m.mark('wave', at(caster.x, caster.z, 1.6), 0.4 + f, color, fade)
  }
}

export function drawReturn(fx: EffectDraw, g: Game, e: GameEvent, f: number) {
  const { magic: m } = fx
  const color = e.target ? seatColor(g, e.target) : pale
  const fade = (1 - f) ** 2
  const front = 1 - (1 - saturate(f * 1.9)) ** 3
  const floor = ground(g, e)
  m.surfaces.sheet(
    at(e.x, e.z, REVIVE.r),
    front,
    1.9 * Math.sin(Math.PI * Math.sqrt(f)),
    color,
    f,
    true,
    fade,
    e.id,
  )
  m.mark('wave', shape, 0.4 + front, pale, fade * 0.45, f, e.id)
  m.mark('wave', shape, 0.2 + front * 1.3, color, fade, f, e.id + 1)
  m.stamp('flash', e.x, floor + 0.9, e.z, 4, color, 0.7 * (1 - f) ** 9, f, e.id, hash(e.id) - 0.5)
  if (f < 0.4) fx.light(e.x, floor + 1.4, e.z, color, 80 * (1 - f / 0.4))
}
