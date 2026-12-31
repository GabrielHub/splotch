// How Dollop and the small slimes move: jelly on a spring, with whatever they
// wear a moment behind.
import { ease, type Inks, type Rig } from '../carved'
import { hopping } from '../enemies'
import type { Pose } from '../hero'
import type { Actor } from '../model'
import { GLOW } from '../sculpt'
import { MOODS, sculpt, type Mood, type SlimeKind } from '../slimes'
import { DOLLOP, FLAT, HOP, SWELL, slimeAt } from '../systems/bosses/dollop'
import { Creature } from './creature'
import { SoftBody } from './softBody'

const inks: Record<SlimeKind, Inks> = {
  dollop: [0xb25cff, 0x5a2bb0, 0xfff6d8],
  tideslime: [0x2fb8f5, 0x1767c4, 0x9be4ff],
  emberslime: [0xff5a2a, 0xc41f3a, 0xffd24a],
  sparkslime: [0xffd21f, 0xe08a00, 0xffee6b],
  rootslime: [0x5fd03c, 0x1f8a4a, 0xc9f04e],
}
const casts: { [K in SlimeKind]?: ReturnType<typeof sculpt> } = {}

abstract class Jelly extends Creature {
  protected readonly kind: SlimeKind
  protected squash = 0
  protected wobble = 0
  protected airborne = false
  protected readonly flesh = new SoftBody()
  constructor(kind: SlimeKind) {
    super(inks[kind], (casts[kind] ??= sculpt(kind)))
    this.kind = kind
    this.art.effects.jelly.value = 1
  }
  protected start(dt: number, pose: Pose, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    this.relax()
    // Its face floats on the front of it.
    const { x, z } = this.flesh.update(dt, this.bone)
    for (const key of ['visor', ...MOODS]) {
      if (!this.bone[key]) continue
      this.bone[key].position.x += x
      // The skin beside it gives way less than the front does. Any deeper and it
      // would go under.
      this.bone[key].position.z += Math.max(z, -0.15)
    }
    this.art.effects.palette.value[GLOW].set(inks[this.kind][2]).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
  }
  override buffet(dx: number, dz: number, power: number) {
    if (this.dead >= 0) return
    const { y } = this.root.rotation
    const c = Math.cos(y),
      s = Math.sin(y)
    this.flesh.hit(dx * c - dz * s, dx * s + dz * c, power)
  }
  override reset() {
    super.reset()
    this.flesh.settle()
  }
  // Jelly on a spring. It is pulled toward `rest` and carries on past it.
  protected jiggle(dt: number, rest: number, stiff: number, damp: number) {
    // Short steps, or a slow frame would throw it across the court.
    for (let left = Math.min(dt, 0.1); left > 0; left -= 0.012) {
      const step = Math.min(left, 0.012)
      this.wobble += ((rest - this.squash) * stiff - this.wobble * damp) * step
      this.squash += this.wobble * step
    }
    this.squash = Math.min(0.62, Math.max(-0.45, this.squash))
    return this.squash
  }
  // Squash is a share of its height. The sides take up what the top loses.
  protected press(squash: number, size = 1) {
    const high = 1 - squash
    this.skin.scale.set(size / Math.sqrt(high), size * high, size / Math.sqrt(high))
  }
  // Lights one shape in the glass and puts out the rest. `open` narrows it.
  protected say(mood: Mood, open = 1, lift = 0) {
    for (const key of MOODS) {
      const b = this.bone[key]
      if (!b) continue
      b.scale.set(key === mood ? 1 : 0.001, key === mood ? Math.max(0.12, open) : 0.001, 1)
      b.position.y += lift
      // Out of sight behind the glass.
      if (key !== mood) b.position.z -= 0.2
    }
    this.bone.visor.position.y += lift
  }
  // It has no bones to fall over. It spreads out and is gone.
  protected melt(small: boolean) {
    const f = Math.min(1, this.dead / (small ? 0.34 : 1.5))
    const out = small ? 1 + 0.9 * f : 1 + 0.75 * ease(f)
    const high = Math.max(0.001, small ? (1 - f) * (1 + f) : 1 - ease(f * 1.02))
    this.skin.scale.set(out, high, out)
    this.skin.visible = f < 1
    this.skin.position.y = 0
    if (this.contour) this.contour.visible = false
  }
}

export class Dollop extends Jelly {
  private girth = 0
  private swell = 0
  // How many colors it is carrying, eased, so the rest make room.
  private full = 0
  constructor() {
    super('dollop')
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    this.start(dt, pose, rig)
    const t = this.clock
    const k = rig ? undefined : actor?.dollop
    const { crown, bail } = this.bone
    const flat = k?.state === FLAT
    const swell = k?.state === SWELL ? 1 : 0
    const high = rig ? 0 : (actor?.y ?? 0) / DOLLOP.height
    const air = high > 0.03
    if (this.airborne && !air) {
      this.wobble += 7
      this.flesh.splat(1.6)
    }
    this.airborne = air
    this.wobble += (pose.hit ?? 0) > 0.95 ? 0.5 : 0
    this.swell += (swell - this.swell) * (1 - Math.exp(-(swell ? 2.4 : 11) * dt))
    const crouch = k?.state === HOP && !air ? 0.27 : 0
    const rest = flat ? 0.36 : air ? -0.2 : crouch + 0.03 * Math.sin(t * 2.3) - this.swell * 0.1
    const s = this.jiggle(dt, rest, 150, flat ? 9 : 7)
    // The match steps its size down as it is worn away. Ease between steps.
    const size = actor?.scale ?? DOLLOP.size[0]
    this.girth = this.girth ? this.girth + (size - this.girth) * (1 - Math.exp(-4 * dt)) : size
    this.press(s, (this.girth / size) * (1 + 0.17 * this.swell + 0.02 * this.swell * Math.sin(t * 34)))
    this.skin.rotation.z = flat ? 0.05 * Math.sin(t * 9) : 0.03 * Math.sin(t * 1.9)
    // The tin is always a moment behind, and its handle a moment behind that.
    const tip = -this.wobble * 0.05 + 0.05 * Math.sin(t * 2.1)
    crown.rotation.z = bail.rotation.z = tip
    crown.rotation.x = this.wobble * 0.03 + (flat ? 0.12 : 0)
    crown.position.y += Math.max(0, -this.wobble) * 0.02
    bail.rotation.x = crown.rotation.x + 0.12 * Math.sin(t * 3.1) - Math.abs(this.wobble) * 0.09
    // Two calm bars. Wide before it spits, narrow in a rage, crossed out when
    // it is winded.
    const roar = rig?.roar ?? 0
    const mood =
      flat || (rig && this.dead < 0 && rig.limp > 0.5)
        ? 'dizzy'
        : swell || roar > 0.3 || pose.menu
          ? 'wide'
          : (k?.fury ?? false)
            ? 'angry'
            : 'calm'
    const blink = Math.sin(t * 0.83) > 0.988 ? 0.1 : 1
    this.say(
      mood,
      (1 - 0.9 * (rig?.shut ?? 0)) * (1 + 0.35 * roar + 0.2 * this.swell) * (mood === 'calm' ? blink : 1),
      0.02 * Math.sin(t * 2.3 + 1),
    )
    // Popped: only the tin is left, somewhere above the floor.
    if (rig?.fold) {
      for (const key of ['body', 'visor', ...MOODS]) {
        this.bone[key].scale.setScalar(0.001)
        this.bone[key].position.y = -2
      }
      for (const b of [crown, bail]) {
        b.position.y += rig.crown / size - this.pivots.crown[1]
        b.rotation.set(rig.look * 0.7, rig.look * 0.4, rig.look)
      }
    }
    const { cores, dyes: inside } = this.art.effects
    const load = rig?.load?.length ?? (pose.menu ? 4 : (k?.load ?? 0))
    // They hang in a row across its brow, in the order they will come out,
    // where neither its face nor its tin is in the way.
    const count = Math.min(load, cores.value.length)
    this.full = this.full ? this.full + (count - this.full) * (1 - Math.exp(-6 * dt)) : count
    const risen = rig ? rig.court : 1
    for (let i = 0; i < cores.value.length; i++) {
      const c = cores.value[i]
      const x =
        (i - (this.full - 1) / 2) * Math.min(0.25, 0.86 / Math.max(1, this.full)) * (1 - 0.12 * this.swell)
      const want = i < load ? Math.min(0.12, 0.5 / count) + 0.025 * this.swell : 0
      c.set(
        x,
        // The camera is low for an entrance or a death, so they sink below its face.
        0.17 + 0.38 * risen + 0.03 * Math.sin(t * 1.3 + i * 2.1),
        0.26 - 0.12 * risen - 0.7 * x * x + 0.02 * Math.sin(t * 1.7 + i),
        c.w + (want - c.w) * (1 - Math.exp(-6 * dt)),
      )
      // An entrance or a death sets them outright.
      if (rig?.load) c.w = 0.12 * (rig.load[i] ?? 0)
      if (i < load) inside.value[i].set(inks[slimeAt((actor?.dollop?.beat ?? 0) + i)][0])
    }
    this.art.effects.power.value = k?.fury ? 0.1 + 0.06 * Math.sin(t * 6) : 0
    this.art.effects.pigment.value.set(0xff4fd0)
    // The time to hit it is no time to lose it in smoke.
    this.bare(flat)
    this.clean(0.3)
    if (this.dead >= 0) this.melt(false)
  }
}

export class Slime extends Jelly {
  constructor(kind: string) {
    super(kind as SlimeKind)
    this.art.effects.grain.value = 40
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor) {
    this.start(dt, pose)
    const t = this.clock
    const phase = actor ? Number(actor.id.slice(4)) : 0
    const { crown } = this.bone
    const wind = actor?.attack ? Math.min(1, actor.charge) : 0
    const still = !actor || wind > 0 || actor.stun > 0
    const beat = still ? undefined : hopping(actor.kind as SlimeKind, actor.id, pose.time ?? t)
    const thrown = actor && actor.y > 0.5
    const lift = beat && !thrown ? beat.lift : 0
    const air = !!thrown || lift > 0.02
    if (this.airborne && !air) {
      this.wobble += 5.5
      this.flesh.splat(1.1)
    }
    this.airborne = air
    const lunge = Math.max(0, 1 - this.attackTime / 0.3)
    const s = this.jiggle(dt, air ? -0.14 : wind * 0.36 - lunge * 0.3 + (pose.hit ?? 0) * 0.16, 260, 11)
    this.press(s)
    this.skin.position.y = lift * 0.62
    this.skin.rotation.x = air ? 0.22 * Math.cos((beat?.u ?? 0) * 5) : -wind * 0.25 + lunge * 0.4
    // Seen from above, what is on its head has to stand out.
    crown.scale.setScalar(1.35)
    crown.rotation.z = 0.16 * Math.sin(t * 4 + phase) - this.wobble * 0.05
    crown.rotation.x = this.wobble * 0.06
    this.say(
      (actor?.stun ?? 0) > 0 ? 'dizzy' : wind > 0 ? 'angry' : 'calm',
      Math.sin(t * 0.9 + phase * 2.4) > 0.985 ? 0.15 : 1,
    )
    const core = this.art.effects.cores.value[0]
    core.set(
      0.05 * Math.sin(t * 2 + phase),
      0.42 + 0.06 * Math.sin(t * 2.7 + phase),
      -0.02,
      0.2 + 0.05 * wind,
    )
    this.art.effects.dyes.value[0].set(inks[this.kind][1])
    if (this.dead >= 0) this.melt(true)
  }
}
