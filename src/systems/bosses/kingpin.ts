// Kingpin: a bowling pin that thinks it runs the alley. Spells glance off it
// and off the pins it hides behind, but they shove the ink balls on its court.
// Clear the pins, roll a ball into it and it goes over. It bowls back.
import { reagent } from '../../alchemy.ts'
import { distance, ground, hasContactMeta, radius } from '../../collision.ts'
import { crack, emit, fracture, hurt } from '../../combat.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { RECIPES, type Actor, type Combatant, type Game, type Point, type Spell } from '../../model.ts'
import { clampTarget, layout } from '../../terrain.ts'
import { look } from '../motion.ts'
import { knock, meeting, roll, type Roll } from '../rolling.ts'
import { rand } from '../rules.ts'
import { nearest } from '../swarm.ts'
import {
  asked,
  attach,
  batter,
  paced,
  propsOf,
  spare,
  spawnProp,
  type Boss,
  type BossModule,
  type BotPlan,
} from './kit.ts'

export const GUARD = 0,
  AIM = 1,
  FLAT = 2,
  SET = 3
export const KINGPIN = {
  balls: 3,
  // How far out it stands, and how its pins stand in front of it.
  post: 6.6,
  rack: { near: 2.25, row: 1.3, gap: 1.42 },
  // Cover is a cushion to a ball, never something to break.
  ball: { drag: 0.32, brake: 1.1, top: 25, bounce: 0.86, smash: 0, gentle: 99, pen: 13.4 } satisfies Roll,
  pin: { drag: 5, brake: 5, top: 16, bounce: 0.5, smash: 0, gentle: 99, pen: 13.8 } satisfies Roll,
  // Masses. A ball loses a little to each pin and nothing to the crowd.
  mass: { ball: 1, pin: 0.2, foe: 0.12 },
  // Closing speeds that topple a pin, rock the boss and hurt a body.
  topple: 5,
  rock: 3.5,
  harm: 5,
  // Seconds a pin takes to go down, then it is swept away.
  fall: 1.6,
  // New pins drop in from this high.
  drop: 6,
  // All six inside this long is a strike.
  strike: 3.4,
  // Balls far from the middle drift back, so none is lost in a corner.
  drift: { from: 9, pull: 2.6 },
  bowl: { aim: 1.25, lock: 0.45, speed: 15.5, fury: 18.5, width: 1.05, damage: 17 },
  // A player's dash kicks a ball at this speed.
  kick: 11,
  flat: 6.5,
  set: 2.1,
  // Phase II stands a fallen pin back up this often.
  respot: 7,
  // Share of a spell that gets through while it stands, and once it is down.
  plate: 0.04,
  soft: 0.6,
  // It is swept off its feet: its middle lands this far from where it
  // stood, and is this far up from the feet.
  sprawl: 0.9,
  waist: 2.6,
  // A hit gives a bowled ball back this share of the pace it came with.
  parry: 0.65,
  // How much of a ball's line comes from the caster's aim, not from where
  // the blast caught it, once the two roughly agree.
  cue: 0.8,
  // Growth's vines haul a ball back to the caster at least this fast.
  haul: 9,
  // Shares of its health lost to each pin, a rolling hit and going over.
  toll: { pin: 0.007, rock: 0.012, flat: 0.05 },
}

// A ball's fill says what it carries, so its color travels with it.
export const PLAIN = 0,
  BOWLED = 5
const DYES = ['water', 'fire', 'spark', 'growth'] as const
const RUNES = ['ink', 'x', 'b', 'y', 'a', 'ink'] as const satisfies readonly Spell[]
export const dyeOf = (ball: { prop: { fill: number } }) => Math.round(ball.prop.fill * 5)
// What each of those looks like. A bowled one is the red of every warning.
export const dyes = [
  '#8a7ca8',
  RECIPES.x.color,
  RECIPES.b.color,
  RECIPES.y.color,
  RECIPES.a.color,
  '#ff124e',
] as const
const dye = (ball: PropRow, code: number) => {
  ball.prop.fill = code / 5
}

const balls: PropRow[] = []
const pins: PropRow[] = []
function sort(game: Game, boss: Actor) {
  balls.length = pins.length = 0
  for (const p of propsOf(game, boss)) (p.kind === 'inkball' ? balls : pins).push(p)
}
export const standing = (pin: PropRow) => pin.kind === 'pin' && pin.prop.fill === 0

const post = (turn: number): Point => ({ x: KINGPIN.post * Math.sin(turn), z: KINGPIN.post * Math.cos(turn) })
// Where pin `i` of six stands: three across the back, then two, then one.
export function pinSpot(turn: number, i: number): Point {
  const row = i < 3 ? 0 : i < 5 ? 1 : 2
  const across = (i < 3 ? i - 1 : i < 5 ? i - 3.5 : 0) * KINGPIN.rack.gap
  const out = KINGPIN.post - KINGPIN.rack.near - row * KINGPIN.rack.row
  const s = Math.sin(turn),
    c = Math.cos(turn)
  return { x: s * out + c * across, z: c * out - s * across }
}

// It keeps its alley clear. Cover under the rack goes as the pins come down.
function sweepAlley(game: Game, boss: Actor, turn: number) {
  const spots = [post(turn), ...Array.from({ length: 6 }, (_, i) => pinSpot(turn, i))]
  for (const { block } of layout(game).structMeta.filter(
    (m) => m.block.kind === 'cover' && spots.some((p) => hasContactMeta(p, 1.15, m)),
  ))
    if ((game.damage[block.id] ?? 0) < block.hp) fracture(game, block, boss.id, 'ink', block.hp, 0, 0)
}

function stand(game: Game, boss: Actor, turn: number, i: number) {
  const p = spawnProp(game, boss, 'pin', pinSpot(turn, i), 1000)
  p.dx = -Math.sin(turn)
  p.dz = -Math.cos(turn)
  return p
}
const drop = (p: PropRow, i: number) => {
  p.y += KINGPIN.drop + i * 0.7
}

function rack(game: Game, boss: Boss<'kingpin'>, falling = false) {
  const k = boss.kingpin
  sweepAlley(game, boss, k.turn)
  for (let i = 0; i < 6; i++) {
    const p = stand(game, boss, k.turn, i)
    if (falling) drop(p, i)
  }
  k.pins = 6
  k.first = 0
  k.respot = game.time + KINGPIN.respot
}

// Whoever touched a ball last earns what it does. A bowled one has no owner.
const credit = (game: Game, ball: PropRow) => (ecs(game).fighter(ball.lastHit) ? ball.lastHit : '')

// A share of the boss's health, or a blow to a body, dealt by a ball. The
// ward lets it through while this is set.
let rolled = false
function strike(game: Game, ball: PropRow, target: Combatant, power: number) {
  const owner = credit(game, ball)
  if (!owner) return
  rolled = true
  hurt(game, owner, target, power, RUNES[dyeOf(ball)], meeting.x, meeting.z)
  rolled = false
}

function down(game: Game, boss: Boss<'kingpin'>, by: PropRow, pin: PropRow, closing: number) {
  const k = boss.kingpin
  pin.prop.fill = 0.01
  pin.lastHit = by.lastHit
  look(pin, pin.vx || meeting.x, pin.vz || meeting.z)
  pin.vy = Math.min(8, 3 + closing * 0.35)
  k.pins--
  if (k.pins === 5) k.first = game.time
  emit(game, 'bowl', credit(game, by), pin, 'ink', {
    target: pin.id,
    dx: pin.dx,
    dz: pin.dz,
    r: 0.9,
    y: pin.y + 0.9,
    value: k.pins,
    charge: Math.min(1, closing / 18),
  })
  strike(game, by, boss, boss.maxHp * KINGPIN.toll.pin)
}

function tip(game: Game, boss: Boss<'kingpin'>, by: PropRow, clean: boolean) {
  const k = boss.kingpin
  k.state = FLAT
  k.clock = paced(game, KINGPIN.flat)
  // It always goes over across the screen, where lying down reads as lying down.
  const side = meeting.x < 0 ? -1 : 1
  look(boss, -side * 0.94, -Math.sign(meeting.z || 1) * 0.34)
  k.fx = boss.x
  k.fz = boss.z
  crack(game, credit(game, by) || boss.id, boss, 'ink', meeting.x, meeting.z)
  boss.stun = boss.exposed = k.clock
  strike(game, by, boss, boss.maxHp * KINGPIN.toll.flat)
  emit(game, 'strike', credit(game, by), boss, RUNES[dyeOf(by)], {
    r: boss.scale * 1.3,
    y: 0,
    heavy: clean,
    dx: meeting.x,
    dz: meeting.z,
  })
}

function clack(game: Game, a: PropRow, closing: number, r = 0.7) {
  if (closing < 2.5) return
  emit(
    game,
    'bowl',
    credit(game, a),
    { x: a.x + meeting.x * radius(a), z: a.z + meeting.z * radius(a) },
    'ink',
    {
      y: a.y + radius(a),
      r,
      dx: meeting.x,
      dz: meeting.z,
      charge: Math.min(1, closing / 18),
      value: 9,
    },
  )
}

// Balls, then pins, then everything either of them runs into.
function physics(game: Game, boss: Boss<'kingpin'>, dt: number) {
  const k = boss.kingpin
  const world = ecs(game)
  for (const b of balls) {
    const out = Math.hypot(b.x, b.z)
    if (out > KINGPIN.drift.from) {
      b.vx -= (b.x / out) * KINGPIN.drift.pull * dt
      b.vz -= (b.z / out) * KINGPIN.drift.pull * dt
    }
    const bump = roll(game, b, dt, KINGPIN.ball, b.lastHit || boss.id)
    if (bump > 5)
      emit(game, 'bowl', credit(game, b), b, 'ink', { y: b.y + 1, r: 0.8, charge: bump / 25, value: 8 })
    if (dyeOf(b) === BOWLED && k.state !== AIM && Math.hypot(b.vx, b.vz) < KINGPIN.harm) dye(b, PLAIN)
  }
  for (let i = 0; i < balls.length; i++)
    for (let j = 0; j < i; j++) {
      const a = balls[i],
        b = balls[j]
      const quick = Math.hypot(a.vx, a.vz) >= Math.hypot(b.vx, b.vz)
      const closing = knock(a, b, 1, 1, 0.94)
      if (!closing) continue
      clack(game, a, closing)
      // The struck ball answers to whoever set the other one going.
      if (quick) b.lastHit = a.lastHit
      else a.lastHit = b.lastHit
    }
  for (const p of pins) {
    if (p.prop.fill) {
      roll(game, p, dt, KINGPIN.pin)
      continue
    }
    // A pin still standing is rooted. No pull or shove carries it off.
    p.vx = p.vz = 0
    if (p.y > 0 || p.vy) {
      p.vy -= 26 * dt
      p.y = Math.max(ground(game, p), p.y + p.vy * dt)
      if (p.y <= ground(game, p)) p.vy = 0
    }
  }
  for (const pin of pins) {
    const up = standing(pin)
    for (const b of balls) {
      const closing = knock(b, pin, KINGPIN.mass.ball, KINGPIN.mass.pin, 0.55, up && k.state === SET)
      if (up && closing >= KINGPIN.topple && standing(pin)) down(game, boss, b, pin, closing)
      else if (standing(pin)) pin.vx = pin.vz = 0
    }
    if (!up) continue
    for (const other of pins) {
      if (other === pin || standing(other) || !standing(pin)) continue
      const closing = knock(other, pin, 1, 1, 0.1)
      if (closing >= KINGPIN.topple) down(game, boss, other, pin, closing)
      else pin.vx = pin.vz = 0
    }
  }
  for (const b of balls) {
    if (k.state !== SET) {
      const closing = knock(b, boss, 1, 1, 0.7, true)
      boss.vx = boss.vz = 0
      if (closing >= KINGPIN.rock) {
        clack(game, b, closing, 1.4)
        if (k.state === FLAT) strike(game, b, boss, boss.maxHp * KINGPIN.toll.rock * 2)
        else if (k.pins <= 0 && credit(game, b)) tip(game, boss, b, false)
        else strike(game, b, boss, boss.maxHp * KINGPIN.toll.rock)
      }
    }
    for (const foe of world.monsters) {
      if (foe === boss || foe.hp <= 0) continue
      const closing = knock(b, foe, KINGPIN.mass.ball, KINGPIN.mass.foe, 0.5)
      if (closing < KINGPIN.harm) continue
      foe.vy = Math.max(foe.vy, 3.5)
      foe.stun = Math.max(foe.stun, 0.6)
      clack(game, b, closing)
      strike(game, b, foe, closing * 3.2)
    }
    const speed = Math.hypot(b.vx, b.vz)
    for (const p of world.team) {
      if (p.hp <= 0) continue
      const dx = p.x - b.x,
        dz = p.z - b.z
      if (Math.hypot(dx, dz) > radius(p) + radius(b) + 0.12 || p.y > b.y + 1.7) continue
      if (p.dash > 0) {
        // A dash into a ball kicks it.
        const run = Math.hypot(p.vx, p.vz) || 1
        const ux = p.vx / run,
          uz = p.vz / run
        if (ux * -dx + uz * -dz <= 0 || b.vx * ux + b.vz * uz >= KINGPIN.kick) continue
        b.vx = ux * KINGPIN.kick
        b.vz = uz * KINGPIN.kick
        b.lastHit = p.id
        dye(b, PLAIN)
        meeting.x = ux
        meeting.z = uz
        clack(game, b, KINGPIN.kick)
      } else if (dyeOf(b) === BOWLED && k.state !== AIM && speed >= KINGPIN.harm && b.vx * dx + b.vz * dz > 0)
        batter(game, boss, p, KINGPIN.bowl.damage, 'ink', b.vx, b.vz, 12)
    }
  }
}

// The ball with the best run at a target: far enough away to be seen coming.
function pick(target: Point) {
  let best = -1,
    score = -Infinity
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i]
    const d = distance(b, target)
    if (d < 3.6 || Math.hypot(b.vx, b.vz) > 5) continue
    const s = -Math.abs(d - 8)
    if (s > score) {
      score = s
      best = i
    }
  }
  return best
}

function mind(game: Game, boss: Boss<'kingpin'>, dt: number) {
  const k = boss.kingpin
  const target = nearest(ecs(game).team, boss)
  if (k.clock > 0) k.clock = Math.max(0, k.clock - dt)
  if (k.state === GUARD) {
    if (target) look(boss, target.x - boss.x, target.z - boss.z)
    if (k.fury && k.pins > 0 && k.pins < 6 && game.time >= k.respot) {
      k.respot = game.time + KINGPIN.respot
      for (let i = 0; i < 6; i++) {
        const at = pinSpot(k.turn, i)
        if (pins.some((p) => distance(p, at) < 0.9) || balls.some((b) => distance(b, at) < 1.7)) continue
        drop(stand(game, boss, k.turn, i), 0)
        k.pins++
        k.first = -1e3
        break
      }
    }
    if (game.time < k.next || !target) return
    // Bowl at a different player each time, so one person isn't hounded.
    const team = ecs(game).team.filter((p) => p.hp > 0)
    const prey = team[k.beat % team.length]
    const i = pick(prey)
    if (i < 0) {
      k.next = game.time + 0.35
      return
    }
    k.beat = (k.beat + 1) % 200
    k.state = AIM
    k.clock = paced(game, KINGPIN.bowl.aim)
    k.ball = i
    k.x = prey.x
    k.z = prey.z
    dye(balls[i], BOWLED)
    balls[i].lastHit = ''
    balls[i].vx = balls[i].vz = 0
  } else if (k.state === AIM) {
    const b = balls[k.ball]
    // Somebody got to it first.
    if (!b || dyeOf(b) !== BOWLED) {
      k.state = GUARD
      k.next = game.time + asked(game, 1.6)
      return
    }
    if (k.clock > paced(game, KINGPIN.bowl.lock)) {
      const prey = nearest(ecs(game).team, { x: k.x, z: k.z } as Combatant)
      if (prey) {
        k.x = prey.x
        k.z = prey.z
      }
    }
    look(boss, b.x - boss.x, b.z - boss.z)
    if (k.clock) return
    const d = distance(b, k) || 1
    const speed = k.fury ? KINGPIN.bowl.fury : KINGPIN.bowl.speed
    b.vx = ((k.x - b.x) / d) * speed
    b.vz = ((k.z - b.z) / d) * speed
    meeting.x = b.vx / speed
    meeting.z = b.vz / speed
    clack(game, b, speed, 1.2)
    k.state = GUARD
    // Phase II sends a second one straight after.
    k.again = k.fury && !k.again ? 1 : 0
    k.next = game.time + (k.again ? 0.35 : asked(game, 3.3))
  } else if (k.state === FLAT) {
    // The body that can be hit lies where the picture of it does.
    const f = Math.min(1, (paced(game, KINGPIN.flat) - k.clock) / 0.3)
    boss.x = k.fx - boss.dx * KINGPIN.sprawl * f
    boss.z = k.fz - boss.dz * KINGPIN.sprawl * f
    if (k.clock) return
    boss.stun = boss.exposed = 0
    for (const p of pins) ecs(game).destroy(p)
    k.state = SET
    k.clock = paced(game, KINGPIN.set)
    k.fx = boss.x
    k.fz = boss.z
    // A third of the way round, one side or the other.
    k.turn = (k.turn + (rand(game) < 0.5 ? 1 : 2) * ((Math.PI * 2) / 3)) % (Math.PI * 2)
    Object.assign(k, post(k.turn))
  } else {
    spare(boss)
    const f = 1 - k.clock / paced(game, KINGPIN.set)
    const e = f * f * (3 - 2 * f)
    boss.x = k.fx + (k.x - k.fx) * e
    boss.z = k.fz + (k.z - k.fz) * e
    boss.y = 4 * 3.2 * f * (1 - f)
    look(boss, -boss.x || 0.01, -boss.z)
    // Balls roll clear of where the rack is about to land.
    const at = pinSpot(k.turn, 3.5)
    for (const b of balls) {
      const d = distance(b, at)
      if (d > 3.6) continue
      b.vx += ((b.x - at.x) / (d || 1) - Math.sin(k.turn)) * 9 * dt
      b.vz += ((b.z - at.z) / (d || 1) - Math.cos(k.turn)) * 9 * dt
    }
    if (k.clock) return
    boss.y = 0
    boss.invuln = 0
    rack(game, boss, true)
    k.state = GUARD
    k.next = game.time + asked(game, 2)
  }
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const kingpin: BossModule<'kingpin'> = {
  equip(game, boss) {
    const k = attach(game, boss, 'kingpin')
    k.turn = Math.PI
    Object.assign(boss, post(k.turn))
    look(boss, -boss.x, -boss.z)
    rack(game, boss as Boss<'kingpin'>)
    for (let i = 0; i < KINGPIN.balls; i++) {
      const a = k.turn + Math.PI + (i - 1) * 0.95
      const b = spawnProp(
        game,
        boss,
        'inkball',
        clampTarget(game, { x: 5 * Math.sin(a), z: 5 * Math.cos(a) }),
        1000,
      )
      b.dx = 0
      b.dz = 1
    }
    k.next = game.time + asked(game, 3)
  },
  tick(game, boss, dt) {
    const k = boss.kingpin
    boss.vx = boss.vz = 0
    sort(game, boss)
    physics(game, boss, dt)
    // Six in one go puts it over with them.
    if (k.state !== FLAT && k.state !== SET && k.pins === 0 && k.first) {
      const last = pins.find((p) => ecs(game).fighter(p.lastHit))
      if (last && game.time - k.first < KINGPIN.strike) tip(game, boss, last, true)
      k.first = 0
    }
    for (const p of pins)
      if (p.prop.fill) {
        p.prop.fill += dt / KINGPIN.fall
        if (p.prop.fill >= 1) ecs(game).destroy(p)
      }
    mind(game, boss, dt)
    for (const b of balls) {
      b.prop.px = b.vx
      b.prop.pz = b.vz
    }
  },
  busy: () => true,
  ward(game, boss, target, hit) {
    if (rolled) return
    if (target === boss) {
      hit.power *= boss.kingpin.state === FLAT ? KINGPIN.soft : KINGPIN.plate
      return
    }
    hit.power = 0
    const ball = target as PropRow
    if (ball.kind !== 'inkball' || !hit.direct) return
    // The strike has already pushed it. A ball goes where it was sent: most
    // of what it was doing before is gone, so a hit returns a bowled one.
    const { px = 0, pz = 0 } = ball.prop
    const ix = ball.vx - px,
      iz = ball.vz - pz
    let push = Math.hypot(ix, iz)
    const element = reagent(hit.spell)
    const from = ecs(game).fighter(hit.owner)
    const hauled =
      !!from && element === 'growth' && push > 0.1 && ix * (from.x - ball.x) + iz * (from.z - ball.z) > 0
    if (hauled) push = Math.max(push, KINGPIN.haul)
    if (push > 1.5) {
      const met = Math.hypot(ix, iz)
      let ux = ix / met,
        uz = iz / met
      if (from && ux * from.dx + uz * from.dz > 0.7) {
        ux += (from.dx - ux) * KINGPIN.cue
        uz += (from.dz - uz) * KINGPIN.cue
        const l = Math.hypot(ux, uz)
        ux /= l
        uz /= l
      }
      const back = dyeOf(ball) === BOWLED ? Math.hypot(px, pz) * KINGPIN.parry : 0
      ball.vx = ux * (push + back) + px * 0.1
      ball.vz = uz * (push + back) + pz * 0.1
    }
    ball.prop.px = ball.vx
    ball.prop.pz = ball.vz
    ball.lastHit = hit.owner
    dye(ball, element ? DYES.indexOf(element) + 1 : PLAIN)
  },
  sealed: (boss, target) => !rolled && (target !== boss || boss.kingpin.state !== FLAT),
  bot(game, boss, a, target) {
    const k = boss.kingpin
    plan.move = plan.target = plan.hold = plan.dash = undefined
    if (k.state === FLAT) {
      plan.target = boss
      return plan
    }
    sort(game, boss)
    // Step off the line of a ball that is coming, or about to.
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]
      if (dyeOf(b) !== BOWLED) continue
      const aiming = k.state === AIM && k.ball === i
      const vx = aiming ? k.x - b.x : b.vx,
        vz = aiming ? k.z - b.z : b.vz
      const v = Math.hypot(vx, vz)
      if (v < 0.5) continue
      const dx = a.x - b.x,
        dz = a.z - b.z
      const ahead = (dx * vx + dz * vz) / v,
        side = (dx * vz - dz * vx) / v
      if (ahead < 0 || ahead > 13 || Math.abs(side) > 1.9) continue
      const s = side < 0 ? -1 : 1
      spot.x = a.x + (vz / v) * s * 3
      spot.z = a.z - (vx / v) * s * 3
      plan.move = spot
      plan.dash = !aiming && ahead < 4
      return plan
    }
    if (target && target !== boss && distance(target, a) < 5) return
    // Line a ball up with a pin, or with the boss once they are down.
    let best = Infinity,
      ball: PropRow | undefined
    const reach = a.role === 'warrior' ? 2 : 3.6
    for (const b of balls) {
      let goal: Point = boss,
        near = Infinity
      for (const p of pins)
        if (standing(p) && distance(p, b) < near) {
          near = distance(p, b)
          goal = p
        }
      const d = distance(goal, b) || 1
      const at = clampTarget(game, {
        x: b.x - ((goal.x - b.x) / d) * reach,
        z: b.z - ((goal.z - b.z) / d) * reach,
      })
      const cost = distance(at, a) + 0.4 * d
      if (cost >= best) continue
      best = cost
      ball = b
      spot.x = at.x
      spot.z = at.z
      const ax = b.x - a.x,
        az = b.z - a.z
      const l = Math.hypot(ax, az) || 1
      plan.hold = (ax * (goal.x - b.x) + az * (goal.z - b.z)) / (l * d) < 0.965
    }
    if (!ball) return
    plan.target = ball
    if (plan.hold || a.role === 'warrior') plan.move = spot
    return plan
  },
}
