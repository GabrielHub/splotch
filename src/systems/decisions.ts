import { affinity, enemies, hopping, horde, isBoss, lacquerTargets } from '../enemies.ts'
import {
  ELEMENTS,
  MAX_MIX,
  RECIPES,
  form,
  mortarTime,
  shotSpeed,
  lane,
  recipe,
  loaded,
  type Actor,
  type Combatant,
  type Element,
  broken,
  type Game,
  type Hazard,
  type Input,
  type Prop,
  type Reagent,
} from '../model.ts'
import { mix, reagent } from '../alchemy.ts'
import { across, cast, emit, endPour, monsterCast, looms, opposed, pour, pouring } from '../combat.ts'
import { hasContactMeta, distance, ground, obstacle, radius, route } from '../collision.ts'
import { activeIn, layout, type Layout } from '../terrain.ts'
import { ecs, type CombatWorld } from '../ecs/world.ts'
import { BEATS, MANA, rivals, rand } from './rules.ts'
import { resume } from './hitStop.ts'
import { footing, isWeather, skids, swims } from './climate.ts'
import { contents } from './props.ts'
import { lands } from './drift.ts'
import { mods } from './cards.ts'
import { allied } from '../crews.ts'
import { calling, canRevive, codeOf, isSplotch, isWhole, matched, REVIVE, yielded } from './revive.ts'
import { lean, nearestCoin } from './coins.ts'
import { forage } from './magpies.ts'
import { deal, streak, wildTurn } from './boons.ts'
import { followed } from './chests.ts'
import { walk, look, movePlayer } from './motion.ts'
import { pagePlan } from './crown.ts'
import { type BotPlan, botPlan, busy } from './bosses/index.ts'
import { flutter } from './moths.ts'
import { DECK, grade, onDeck } from './tower.ts'

const IDLE: Input = Object.freeze({
  mx: 0,
  mz: 0,
  ax: 0,
  az: 0,
  press: Object.freeze([]) as unknown as Element[],
  light: false,
  heavy: false,
  dash: false,
  clear: false,
})

const botInput: Input = {
  mx: 0,
  mz: 0,
  ax: 0,
  az: 0,
  press: [],
  light: false,
  heavy: false,
  dash: false,
  clear: false,
}

function targetFor(game: Game, world: CombatWorld, map: Layout, a: Actor, ax = 0, az = 0, mouse = false) {
  let best = Infinity,
    target: Combatant | undefined
  const aim = Math.sqrt(ax * ax + az * az)
  const invAim = aim > 0 ? 1 / aim : 0
  const isPlayer = a.kind === 'player'
  const pvp = game.mode === 'pvp'
  const list = isPlayer ? world.bodies : world.team
  const ax0 = a.x,
    az0 = a.z,
    aid = a.id,
    lock = a.lock
  const baseCone = mouse ? 0.9994 : a.role === 'warrior' ? 0.91 : 0.989
  const lockedCone = mouse ? 0.9994 : baseCone - 0.006
  // A team bot leaves a boss's props to the boss's bot plan.
  const props = !!a.bot
  for (let i = 0; i < list.length; i++) {
    const other = list[i] as Combatant & Partial<Prop>
    if (other.hp <= 0 || other.id === aid) continue
    if (pvp ? (other as Partial<Actor>).crew === a.crew : isPlayer === (other.kind === 'player')) continue
    if (props && other.prop) continue
    // A hand in the air or a serpent under the floor cannot be aimed at.
    if (isPlayer && !pvp && other.invuln > 0) continue
    const dx = other.x - ax0,
      dz = other.z - az0
    const d2 = dx * dx + dz * dz
    if (d2 < 1e-6) continue
    const locked = lock === other.id
    if (aim === 0) {
      const bound = best + (locked ? 1.4 : 0)
      if (d2 >= bound * bound) continue
    }
    const d = Math.sqrt(d2)
    const dot = aim > 0 ? ((ax * dx + az * dz) * invAim) / d : 1
    if (dot < (locked ? lockedCone : baseCone)) continue
    const cost = d + (1 - dot) * 200 - (locked ? 1.4 : 0)
    if (cost >= best) continue
    const coverPenalty = obstacle(game, a, other, map) ? 9 : 0
    // Opponents crossing paths shouldn't pull aim back and forth every frame.
    const score = cost + coverPenalty
    if (score < best) {
      best = score
      target = other
    }
  }
  return target
}

// A thumbstick has no cursor depth. Prefer an injured ally along the
// indicated line, or the most hurt nearby ally if the stick is neutral.
function aidTarget(game: Game, world: CombatWorld, map: Layout, a: Actor, ax: number, az: number) {
  if (game.mode === 'training') return
  const aim = Math.sqrt(ax * ax + az * az)
  const invAim = aim > 0 ? 1 / aim : 0
  const team = world.team
  let best = Infinity,
    target: Actor | undefined
  for (let i = 0; i < team.length; i++) {
    const other = team[i]
    if (other === a || other.hp <= 0 || other.hp >= other.maxHp || !allied(game, a, other)) continue
    const dx = other.x - a.x,
      dz = other.z - a.z
    const d2 = dx * dx + dz * dz
    if (d2 < 1e-4 || d2 > 324) continue
    const d = Math.sqrt(d2)
    const dot = aim ? ((ax * dx + az * dz) * invAim) / d : 1
    if (dot < 0.94 || obstacle(game, a, other, map)) continue
    const score = other.hp / other.maxHp + d * 0.015 + 10 * (1 - dot)
    if (score < best) {
      best = score
      target = other
    }
  }
  return target
}

const leadOut = { x: 0, z: 0 }

// Iterate flight time against the moving endpoint. Brief impulses and
// dashes are poor estimates of sustained travel.
function intercept(a: Actor, target: Combatant, delivery: ReturnType<typeof form>, bloom: boolean) {
  let x = target.x - a.x,
    z = target.z - a.z
  if (target.dash || target.launch || target.vx * target.vx + target.vz * target.vz > 100) {
    leadOut.x = x
    leadOut.z = z
    return leadOut
  }
  if (delivery === 'projectile' || delivery === 'fan' || delivery === 'mortar') {
    for (let i = 0; i < 4; i++) {
      const d = Math.sqrt(x * x + z * z)
      const t =
        delivery === 'mortar' ? mortarTime(Math.min(18, d)) : d / (bloom ? 23 : shotSpeed(a.role, delivery))
      x = target.x - a.x + target.vx * t
      z = target.z - a.z + target.vz * t
    }
  }
  leadOut.x = x
  leadOut.z = z
  return leadOut
}

function control(
  game: Game,
  world: CombatWorld,
  map: Layout,
  a: Actor,
  input: Input,
  dt: number,
  first: boolean,
  preTarget?: Combatant,
) {
  if (game.phase === 'draft' || game.phase === 'ascend') {
    // A straggler is in the air until the lift sets them down.
    if (game.phase === 'ascend' && !onDeck(a)) return
    look(a, input.mx, input.mz)
    movePlayer(game, game.time, a, input, dt, first, false, mods(game).dash)
    return
  }
  const dealt = wildTurn(game, a)
  if (a.buffered) {
    input = resume(a, input, first, game.time, dealt)
    first = true
  }
  if (input.clear || (a.tap && game.time > a.tap.until)) a.tap = undefined
  if (a.stun > 0 && !a.attack && !input.clear && !a.cancelled && (input.light || input.heavy)) {
    const { ax, az, mouse, aimDistance } = input
    a.tap = { until: game.time + 0.15, attack: input.heavy ? 'heavy' : 'light', ax, az, mouse, aimDistance }
  }
  if (!a.stun && a.tap) {
    if (!input.light && !input.heavy) {
      a.attack = a.tap.attack
      input = { ...input, ...a.tap }
    }
    a.tap = undefined
  }
  const { mx, mz, ax, az } = input
  // Include a final element sampled on the trigger release in the aim
  // decision, especially when it changes a shot into a heal or mortar.
  // Under Wild Card the fourth hand is dealt, and stays until it is cast. A
  // held stream counts as cast from its first drop, so let it run out first.
  if (dealt && !pouring(a)) deal(game, a)
  if (first && !input.clear && !dealt && input.press.length) {
    // A new color cuts a running stream short and starts the next mix.
    if (pouring(a)) endPour(a)
    for (let i = 0; i < input.press.length; i++) {
      const button = input.press[i]
      if (!ELEMENTS.includes(button)) continue
      if (a.queue.length === MAX_MIX) a.queue.shift()
      a.queue.push(button)
    }
  }
  const aim = ax * ax + az * az > 0.0144
  const attacking = !input.clear && !a.cancelled && (a.attack || input.heavy || input.light)
  // In Versus lower tiers commit to a line early. A sidestep can beat them.
  const committed = a.bot && game.mode === 'pvp' && a.attack && a.charge >= rivals[game.difficulty].aimTime
  if (attacking && !committed) {
    const attack = a.attack ?? (input.heavy ? 'heavy' : 'light')
    const spell = loaded(a, attack)
    const bloom = spell === 'xa' && a.role !== 'warrior'
    // A pointer chooses a ground point for area magic. Keep a short snap
    // radius around a fighter, so a target behind the cursor cannot steal it.
    const point =
      aim &&
      input.aimDistance !== undefined &&
      (calling(game, a) ||
        (a.role !== 'warrior' &&
          (bloom || RECIPES[spell].summon || form(spell, a.role, attack) === 'mortar')))
    let target = bloom
      ? point
        ? undefined
        : aidTarget(game, world, map, a, aim ? ax : 0, aim ? az : 0)
      : !aim && !input.mouse && preTarget !== undefined
        ? preTarget
        : targetFor(game, world, map, a, aim ? ax : 0, aim ? az : 0, input.mouse)
    if (point && target && Math.abs(distance(a, target) - input.aimDistance!) > 1.7) target = undefined
    a.lock = target?.id
    const lead = target && intercept(a, target, form(spell, a.role, attack), bloom)
    if (lead) a.range = Math.min(18, Math.sqrt(lead.x * lead.x + lead.z * lead.z))
    else if (point) a.range = Math.max(bloom ? 0 : 0.6, Math.min(18, input.aimDistance!))
    else if (bloom) a.range = aim ? 7 + 4 * a.charge : 0
    else a.range = undefined
    if (lead) look(a, lead.x, lead.z)
    else if (aim) look(a, ax, az)
    else look(a, mx, mz)
  } else if (!attacking && a.aimHold <= 0) {
    a.lock = a.range = undefined
    if (mx * mx + mz * mz > 0.0064) look(a, mx, mz)
    else if (aim) look(a, ax, az)
  }
  if (first) {
    if (input.clear) {
      if (!dealt) a.queue = []
      a.charge = 0
      a.attack = null
      a.cancelled = input.light || input.heavy
    }
  }
  const dash = movePlayer(game, game.time, a, input, dt, first, !!attacking, mods(game).dash)
  if (dash) {
    emit(game, 'dash', a.id, a, loaded(a), { ...dash, r: 1.2 })
    if (mods(game).trail) streak(a)
  }
  if (!input.light && !input.heavy) a.cancelled = false
  if (a.stun > 0 || a.cancelled) return
  if (!a.attack) a.attack = input.heavy ? 'heavy' : input.light ? 'light' : null
  if (!a.attack) return
  if (a.attack === 'light' && form(loaded(a), a.role, 'light') === 'stream') {
    pour(game, a, dt, input.light)
    // Out of mana. Wait for a fresh press instead of charging a Pulse.
    if (!a.attack && input.light) a.cancelled = true
  } else if (input[a.attack])
    a.charge = Math.min(
      1,
      a.charge + (a.attack === 'heavy' ? (dt * mods(game).heavyCharge) / 1.05 : dt / 0.66),
    )
  else if (a.cooldown <= 0) cast(game, a, a.attack)
}

// The fallen teammate this bot sees to: the closest one it is the closest bot to.
function tend(game: Game, world: CombatWorld, a: Actor) {
  let best: Actor | undefined
  for (const mate of world.team) {
    if (mate.hp > 0 || !allied(game, a, mate) || !isSplotch(game, mate)) continue
    if (best && distance(a, best) <= distance(a, mate)) continue
    const taken = world.rivals.some(
      (b) =>
        b !== a &&
        b.hp > 0 &&
        allied(game, a, b) &&
        (distance(b, mate) < distance(a, mate) || matched(codeOf(game, mate), b.queue) === 3),
    )
    if (!taken) best = mate
  }
  return best
}

// The rune for each element, the rune that beats it, and the rune that
// turns its mark into Storm or Wildfire.
const RUNES = {} as Record<Reagent, Element>
const COUNTER = {} as Record<Reagent, Element>
for (const rune of ELEMENTS) {
  const element = reagent(rune)!
  RUNES[element] = rune
  COUNTER[BEATS[element]] = rune
}
const FOLLOW: Record<Reagent, Element> = { water: 'y', fire: 'a', spark: 'x', growth: 'b' }

// A Horde bot plays the wheel with single runes. It sets off a live mark
// with another element, opens on the one an affine monster is weak to, and
// primes plating with whatever it rolled. Anything else gets its usual mix.
function tactic(target: Combatant, rolled: Element) {
  const { kind, mark } = target
  if (kind === 'player' || kind === 'roach') return
  const own = affinity(kind)
  const counter = own && COUNTER[own]
  if (mark) return counter && counter !== RUNES[mark] ? counter : FOLLOW[mark]
  return counter ?? (target.armor! > 0 ? rolled : undefined)
}

const joint: BotPlan = {}
function both(page: BotPlan | undefined, boss: BotPlan | undefined) {
  if (!page || !boss) return page ?? boss
  return Object.assign(joint, { target: undefined, rune: undefined, hold: undefined }, boss, {
    move: page.move,
    dash: page.dash,
  })
}

// What the stage has coming, as opposed to what a rival aimed.
const staged = (h: Hazard) => h.kind === 'cask' || isWeather(h) || (h.kind === 'quake' && h.spell === 'ink')
const heeded: BotPlan = {}
const clear = { x: 0, z: 0 }
// A rival steps out from under a falling rack or an echo, and out of a cask's way.
function sidestep(game: Game, a: Actor, heed: number): BotPlan | undefined {
  if (!heed) return
  for (const h of game.hazards) {
    if (!staged(h) || !opposed(game, h.owner, a) || !looms(game, h, a, heed)) continue
    const out = across(h, a) < 0 ? -1 : 1
    const x = h.kind === 'cask' ? h.dz * out : a.x - h.x
    const z = h.kind === 'cask' ? -h.dx * out : a.z - h.z
    const d = Math.hypot(x, z) || 1
    clear.x = a.x + (x / d) * 3
    clear.z = a.z + (z / d) * 3
    heeded.move = clear
    return heeded
  }
}

// A prop beside a foe is worth more than the foe alone. What it holds never hurts
// whoever sets it off, so all it takes is the color that mixes and a clear line.
const bait = { x: 0, y: 0, z: 0, vx: 0, vz: 0, hp: 1, maxHp: 1, id: 'bait', kind: 'player' } as Combatant
const baited: BotPlan = {}
const BAIT = { beside: 2.7, near: 3.4, far: 13 }
function lure(game: Game, map: Layout, a: Actor, foe: Combatant): BotPlan | undefined {
  // Mid-charge, only what is already loaded will do.
  const loaded = a.queue.length === 1 ? reagent(a.queue[0]) : undefined
  if (a.attack && !loaded) return
  for (const b of map.vessels) {
    const held = broken(game, b) ? undefined : contents(game, b)
    if (!held || distance(b, foe) > BAIT.beside || (a.attack && !mix(loaded, held))) continue
    const d = distance(a, b)
    if (a.role === 'warrior' ? d > BAIT.near : d < BAIT.near || d > BAIT.far) continue
    if (obstacle(game, a, b, map) !== b) continue
    bait.x = b.x
    bait.z = b.z
    baited.target = bait
    baited.rune = a.attack ? a.queue[0] : FOLLOW[held]
    return baited
  }
}

// What a bot knows that doesn't come from its own aim: the page, the boss in
// Horde, and in Versus the stage.
function planFor(game: Game, map: Layout, a: Actor, own: Combatant | undefined) {
  if (game.mode !== 'pvp') return both(pagePlan(game, a), botPlan(game, a, own))
  const { heed } = rivals[game.difficulty]
  return both(pagePlan(game, a) ?? sidestep(game, a, heed), heed && own ? lure(game, map, a, own) : undefined)
}

// The pool of the team's own fire, live water or Growth this bot stands in, on
// a run whose cards let it hurt.
function scorched(game: Game, a: Actor) {
  const { everburn, sparks, bite, wildfire } = mods(game)
  if (!everburn && !sparks && !bite && !wildfire) return
  return game.fields.find(
    (f) =>
      ((f.kind === 'fire' && (everburn || wildfire)) ||
        (f.kind === 'storm' && sparks) ||
        (f.kind === 'growth' && bite)) &&
      distance(f, a) < f.r + 0.4,
  )
}

function bot(game: Game, world: CombatWorld, map: Layout, a: Actor, dt: number) {
  const own = targetFor(game, world, map, a)
  // A live boss gimmick may redirect a Horde bot's aim, rune, footing or patience.
  // Where it has to stand for the page to miss it comes before where the boss would have it.
  const plan = planFor(game, map, a, own)
  const target = plan?.target ?? own
  if (!target) return walk(game, a, 0, 0, 0, dt)
  const difficulty = game.mode === 'pvp' ? game.difficulty : 'hard'
  const skill = rivals[difficulty]
  const d = distance(a, target)
  const melee = a.role === 'warrior'
  // A strip only reaches so far, so a Mage steps in to land one.
  const strip = a.role === 'mage' && a.attack && lane(loaded(a), a.attack === 'heavy', a.charge, a.scale)
  const forward = melee
    ? d > 2
      ? 1
      : 0
    : strip
      ? d > strip.length * 0.8
        ? 1
        : d < 2.6
          ? -0.52
          : 0
      : d > 10
        ? 0.8
        : d < 6
          ? -0.52
          : 0
  const side = melee ? 0 : Math.sin(game.time * 1.45 + a.deaths + 2 * a.skin) * 0.8 * skill.strafe
  const t = botInput
  t.ax = 0
  t.az = 0
  t.press.length = 0
  t.light = false
  t.heavy = false
  t.dash = false
  t.clear = false
  const next = route(game, a, target, map)
  const travel = Math.max(0.01, distance(a, next))
  const nx = (next.x - a.x) / travel,
    nz = (next.z - a.z) / travel
  t.mx = (next === target ? nx * forward - nz * side * 0.8 : nx) * skill.pace
  t.mz = (next === target ? nz * forward + nx * side * 0.8 : nz) * skill.pace
  const detour = next !== target && obstacle(game, a, next, map)
  if (detour) {
    t.ax = nx
    t.az = nz
  }
  // Short of mana, it goes for whatever is lying about.
  const poor = lean(game)
  const coin = poor && !plan?.move ? nearestCoin(game, a, a.mana < 40 ? 13 : a.mana < 75 ? 5 : 0) : undefined
  const move = plan?.move ?? coin
  if (move) {
    const goal = route(game, a, move as Combatant, map)
    const far = distance(a, goal)
    t.mx = far > 0.3 ? ((goal.x - a.x) / far) * skill.pace : 0
    t.mz = far > 0.3 ? ((goal.z - a.z) / far) * skill.pace : 0
    if (plan?.dash && a.dashCd <= 0) t.dash = true
  }
  const mate = canRevive(game, a) ? tend(game, world, a) : undefined
  if (mate && !plan?.move && !isWhole(mate) && distance(a, mate) > REVIVE.near * 0.8) {
    const goal = route(game, a, mate, map)
    const far = Math.max(0.01, distance(a, goal))
    t.mx = ((goal.x - a.x) / far) * skill.pace
    t.mz = ((goal.z - a.z) / far) * skill.pace
  }
  // A card can turn the team's own floor on it. Step off before anything else,
  // unless the target is out of reach beyond it. A fire can lie there for good.
  const beyond = d > (melee ? 4 : strip ? strip.length : 15)
  const hot = plan?.hold || beyond ? undefined : scorched(game, a)
  if (hot) {
    const far = distance(a, hot) || 1
    t.mx = (a.x - hot.x) / far
    t.mz = (a.z - hot.z) / far
  }
  if (mate && isWhole(mate) && !a.attack && !yielded(game, mate)) {
    // Fighting waits while it loads the call, which takes it about as long as a person.
    if (a.stun <= 0 && a.cooldown <= 0 && rand(game) < dt * 1.5) {
      t.press.push(...codeOf(game, mate))
      t.light = true
    }
  } else if (
    !plan?.hold &&
    !a.attack &&
    a.stun <= 0 &&
    a.cooldown <= 0 &&
    (!poor || a.mana >= MANA.heavy) &&
    (detour || (melee ? d < 3.7 || !!obstacle(game, a, target, map) : d < 15))
  ) {
    const roll = rand(game)
    let count = 1
    const mixes = skill.mixes
    for (let i = 0; i < mixes.length; i++) if (roll >= mixes[i]) count++
    for (let i = 0; i < count; i++) t.press.push(ELEMENTS[Math.floor(rand(game) * 4)])
    const rune = game.mode === 'horde' ? tactic(target, t.press[0]) : undefined
    if (rune) {
      t.press.length = 1
      t.press[0] = rune
    } else if (difficulty !== 'easy' && count <= 2 && (target.slow || target.burn))
      t.press[0] = target.slow ? 'y' : 'x'
    if (difficulty === 'hard') while (RECIPES[recipe(t.press)].dud) t.press.pop()
    if (difficulty !== 'easy' && a.hp < 0.35 * a.maxHp && count === 2) {
      t.press[0] = 'x'
      t.press[1] = 'a'
    } else if (recipe(t.press) === 'xa') {
      t.press[0] = 'x'
      t.press[1] = 'y'
    }
    const finish = difficulty !== 'easy' && !plan?.rune && a.combo
    if (finish) {
      t.press.length = 0
      t.press.push(finish[0] as Element, finish[1] as Element)
    }
    if (plan?.rune) {
      t.press.length = 1
      t.press[0] = plan.rune
    }
    t.heavy = rand(game) < (difficulty === 'easy' ? 0.28 : 0.5) || !!finish
    t.light = !t.heavy
  } else if (a.attack) {
    const full = loaded(a).length === 4 || (difficulty === 'hard' && a.role === 'ranger' && d > 6)
    let parry = false
    if (difficulty === 'hard' && melee && a.attack === 'light' && a.charge >= 0.2) {
      const projs = game.projectiles
      for (let i = 0; i < projs.length; i++) {
        const p = projs[i]
        const pdx = p.x - a.x,
          pdz = p.z - a.z
        if (pdx * pdx + pdz * pdz < 4 && pdx * p.vx + pdz * p.vz < 0 && opposed(game, p.owner, a)) {
          parry = true
          break
        }
      }
    }
    const ready = a.attack === 'heavy' ? (full ? 0.9 : 0.54) : pouring(a) ? 0.95 : 0.32
    // Hold a strip until the target is inside it. A full charge waits no longer
    // when something else has come close.
    const short = !!strip && d > strip.length
    t[a.attack] = !parry && (a.charge < ready || (short && !pouring(a)))
  }
  if (a.dashCd <= 0 && difficulty !== 'easy') {
    if (melee && d > 4 && d < 7.5) t.dash = true
    if (a.role === 'mage' && d < 2.8 && a.attack) t.dash = true
    if (difficulty === 'hard' && game.hazards.length) {
      const hazards = game.hazards
      for (let i = 0; i < hazards.length; i++) {
        const h = hazards[i]
        if (!opposed(game, h.owner, a)) continue
        if (looms(game, h, a, 0.24)) {
          t.dash = true
          if (game.mode === 'pvp' && h.kind === 'cask') {
            // Out of its way, to the side they already stand on.
            const out = across(h, a) < 0 ? -1 : 1
            t.mx = h.dz * out
            t.mz = -h.dx * out
          } else {
            t.mx = a.x - h.x
            t.mz = a.z - h.z
          }
          break
        }
      }
    }
  }
  // Off its feet, a dodge finds them again.
  if (
    game.mode === 'pvp' &&
    skill.heed &&
    a.dashCd <= 0 &&
    !a.attack &&
    a.stun <= 0 &&
    (swims(game, a) || (a.launch && skids(game, a)) || footing(game, a).grip < 1)
  )
    t.dash = true
  if (t.dash && game.shift && !lands(game, a, t.mx, t.mz)) t.dash = false
  const casts = a.casts
  control(game, world, map, a, t, dt, true, detour ? undefined : target)
  if (game.mode === 'pvp' && a.casts !== casts) a.cooldown += skill.recovery
}

// Commit to the last free spot before cover or a body. The landing
// marker must stay on the same side of a wall as the pouncer.
function pounceRange(game: Game, world: CombatWorld, map: Layout, a: Actor, limit: number) {
  const point = { x: a.x, z: a.z }
  const r = radius(a)
  const meta = map.structMeta
  const blocks = map.blocks
  const damage = game.damage
  const solid = world.solid
  for (let d = 0.1; d < limit; d += 0.1) {
    point.x = a.x + a.dx * d
    point.z = a.z + a.dz * d
    for (let i = 0; i < meta.length; i++) {
      const m = meta[i]
      const b = m.block
      if ((damage[b.id] ?? 0) >= b.hp) continue
      if (b.gate !== undefined && !activeIn(game, blocks, b)) continue
      if (hasContactMeta(point, r, m)) return d - 0.1
    }
    for (let i = 0; i < solid.length; i++) {
      const other = solid[i]
      if (other === a || other.hp <= 0) continue
      const dx = other.x - point.x,
        dz = other.z - point.z
      const lim = r + radius(other)
      if (dx * dx + dz * dz < lim * lim) return d - 0.1
    }
  }
  return limit
}

function crowdedShot(world: CombatWorld, a: Actor, range: number) {
  const solid = world.solid
  for (let i = 0; i < solid.length; i++) {
    const other = solid[i]
    if (other === a || other.kind === 'player' || other.hp <= 0) continue
    const dx = other.x - a.x,
      dz = other.z - a.z
    const along = a.dx * dx + a.dz * dz
    if (along > 0 && along < range && Math.abs(a.dx * dz - a.dz * dx) < radius(other) + 0.18) return true
  }
  return false
}

function interrupt(a: Actor, recovery: number) {
  a.charge = a.windup = 0
  a.attack = null
  a.leaping = false
  a.queue = []
  a.cooldown = recovery
}

// The most hurt packmate in reach and in sight, below the mend threshold.
function mendTarget(game: Game, world: CombatWorld, map: Layout, a: Actor) {
  const { range, below } = enemies.binder.mend
  const monsters = world.monsters
  let best: number = below,
    mate: Actor | undefined
  for (let i = 0; i < monsters.length; i++) {
    const other = monsters[i]
    if (other === a || other.hp <= 0) continue
    const share = other.hp / other.maxHp
    if (share >= best || distance(a, other) > range || obstacle(game, a, other, map)) continue
    best = share
    mate = other
  }
  return mate
}

function monster(game: Game, world: CombatWorld, map: Layout, a: Actor, dt: number) {
  if (a.kind === 'player') return
  const species = enemies[a.kind]
  const fragile = 'interruptedRecovery' in species
  if (a.stun > 0 || (fragile && a.root > 0)) {
    // Bramble or a stun breaks a pounce, a lit fuse or a mend. A crack stuns.
    if (fragile && a.windup > 0) interrupt(a, species.interruptedRecovery)
    return walk(game, a, 0, 0, 0, dt)
  }
  const tier = horde[game.difficulty]
  const duration = species.windup * tier.windup
  // The tether follows its packmate. Range and facing carry it to replicas.
  if (a.windup > 0 && 'mend' in species && a.attack === 'light') {
    const mate = a.lock === undefined ? undefined : world.fighter(a.lock)
    if (!mate || mate.hp <= 0 || distance(a, mate) > species.mend.range * 1.25)
      return interrupt(a, species.interruptedRecovery)
    look(a, mate.x - a.x, mate.z - a.z)
    a.range = distance(a, mate)
  }
  // Spat out and not down yet.
  if (a.kin && a.launch && a.y - ground(game, a) > 0.3) return walk(game, a, 0, 0, 0, dt)
  let speed = species.speed * tier.speed * Math.min(1.5, 1 + 0.024 * (grade(game.wave) - 1))
  if ('hop' in species) {
    // It only covers ground while it is off it.
    speed = hopping(a.kind, a.id, game.time)!.up ? speed / species.hop.air : 0
  }
  if ('flame' in species && flutter(game, a, speed, dt)) return
  if (a.kind === 'magpie' && forage(game, a, speed, dt)) return
  const target = targetFor(game, world, map, a)
  if (!target) return
  const d = distance(a, target)
  const boss = isBoss(a.kind),
    gun = a.kind === 'gunner',
    pouncer = a.kind === 'pouncer',
    moth = a.kind === 'arcwing',
    lob = 'seed' in species
  if (a.windup > 0) {
    if (pouncer && a.windup <= enemies.pouncer.flight) {
      // Fixed takeoff vector. Windup includes the flight so the on-screen
      // landing marker counts down to impact, even while the beast travels.
      if (!a.leaping) {
        const range = a.range ?? 0
        const landing = { x: a.x + a.dx * range, z: a.z + a.dz * range }
        const flight = Math.max(dt, Math.ceil(a.windup / dt - 1) * dt)
        a.vx = (a.dx * range) / flight
        a.vz = (a.dz * range) / flight
        a.vy = 13 * (flight + dt) + (ground(game, landing) - a.y) / flight
        a.leaping = true
      }
      a.range = Math.max(0, (a.range ?? 0) - dt * Math.sqrt(a.vx * a.vx + a.vz * a.vz))
    } else walk(game, a, 0, 0, 0, dt)
    a.windup = Math.max(0, a.windup - dt)
    a.charge = 1 - a.windup / duration
    if (a.windup === 0) {
      if (a.leaping) {
        a.leaping = false
        a.range = 0
        a.vx = a.vz = 0
      }
      monsterCast(game, a)
      a.cooldown += tier.recovery
    }
    return
  }
  look(a, target.x - a.x, target.z - a.z)
  a.lock = target.id
  // Support casts come before an attack. A mend fixes its packmate in the
  // lock, and a coat is rechecked on release, as its warning is every frame.
  if (a.cooldown <= 0 && 'mend' in species) {
    const mate = mendTarget(game, world, map, a)
    if (mate) {
      a.windup = duration
      a.attack = 'light'
      a.queue = ['x', 'a']
      a.lock = mate.id
      a.range = distance(a, mate)
      look(a, mate.x - a.x, mate.z - a.z)
      return
    }
  }
  if (a.cooldown <= 0 && 'lacquer' in species && a.casts % 2 === 0 && lacquerTargets(game.actors, a).length) {
    a.windup = duration
    a.attack = 'light'
    a.queue = []
    a.range = species.lacquer.range
    return
  }
  const next = route(game, a, target, map)
  const block = obstacle(game, a, next, map)
  const range = species.engage
  const blocked = block && hasContactMeta(a, range, map.metaById[block.id]!)
  const ready = (d <= range && next === target) || blocked || (boss && a.casts % 2 === 0)
  if (ready && a.cooldown <= 0 && !(moth && crowdedShot(world, a, d))) {
    if (blocked && next !== target && !boss) look(a, next.x - a.x, next.z - a.z)
    a.windup = duration
    a.attack = boss && a.casts % 2 === 1 ? 'heavy' : species.attack
    a.queue = [...species.queue]
    // A Misprint throws back whatever color its target last loaded.
    if ('mimic' in species) {
      const mix = (target as Actor).queue
      a.queue = [mix[mix.length - 1] ?? ELEMENTS[a.casts % 4]]
    }
    if (pouncer || moth || lob) {
      a.range = moth ? species.reach : Math.min(range, distance(a, next))
      if (pouncer) a.range = pounceRange(game, world, map, a, a.range)
      // Lock the telegraphed firing point before takeoff or release.
      a.vx = a.vz = 0
    } else if (a.kind === 'monolith') {
      const pattern = enemies.monolith
      if (a.casts % 4 === 0) {
        a.range = d
        a.queue = [...pattern.queue]
      } else a.queue = [pattern.palette[a.casts % 4]]
    }
    return
  }
  const forward = 'retreat' in species && d < species.retreat ? -species.backpedal : d > range * 0.68 ? 1 : 0
  const side = moth
    ? (a.casts % 2 === 0 ? 1 : -1) * enemies.arcwing.strafe
    : gun
      ? Math.sin(game.time * enemies.gunner.frequency) * enemies.gunner.strafe
      : 'mimic' in species
        ? Math.sin(game.time * 1.4 + a.id.length + a.skin) * species.strafe
        : 0
  if (next !== target) {
    look(a, next.x - a.x, next.z - a.z)
    return walk(game, a, a.dx, a.dz, speed, dt)
  }
  walk(game, a, a.dx * forward - a.dz * side, a.dz * forward + a.dx * side, speed, dt)
}

// Between floors a bot walks to the station the people are standing by, and
// keeps to its own side of it. With nothing settled it waits by the lift.
function stroll(game: Game, map: Layout, a: Actor, i: number): Input {
  const at = followed(game)
  if (game.phase !== 'draft' || (at === undefined && Math.hypot(a.x, a.z) < DECK)) return IDLE
  const side = (i - 1) * 0.8 + 0.3
  const spot = at === undefined ? { x: side * 2, z: 1 } : game.draft!.spots[at]
  const goal =
    at === undefined ? spot : { x: spot.x + Math.sin(side) * 1.6, z: spot.z + Math.cos(side) * 1.6 }
  if (distance(a, goal) < 0.35) return IDLE
  const next = route(game, a, goal as Combatant, map)
  const d = Math.max(0.01, distance(a, next))
  let mx = (next.x - a.x) / d,
    mz = (next.z - a.z) / d
  // Walk around cover that stands in the way, on the side it already leans to.
  const block = obstacle(game, a, next, map)
  if (block && distance(a, block) < Math.hypot(block.w, block.d) / 2 + radius(a) + 0.6) {
    const turn = (block.x - a.x) * mz - (block.z - a.z) * mx < 0 ? 1 : -1
    ;[mx, mz] = [turn * mz, -turn * mx]
  }
  return { ...IDLE, mx: 0.8 * mx, mz: 0.8 * mz }
}

export function playerActions(game: Game, inputs: Record<string, Input>, dt: number, first: boolean) {
  const world = ecs(game)
  const map = layout(game)
  const humans = world.humans
  for (let i = 0; i < humans.length; i++) {
    const a = humans[i]
    if (a.hp > 0) control(game, world, map, a, inputs[a.id] ?? IDLE, dt, first)
  }
  const bots = world.rivals
  for (let i = 0; i < bots.length; i++) {
    const a = bots[i]
    if (a.hp <= 0) continue
    if (game.phase !== 'draft' && game.phase !== 'ascend') bot(game, world, map, a, dt)
    else control(game, world, map, a, stroll(game, map, a, i), dt, first)
  }
}
export function enemyActions(game: Game, dt: number) {
  const world = ecs(game)
  const dummies = world.dummies
  for (let i = 0; i < dummies.length; i++) {
    const a = dummies[i]
    if (a.hp > 0) walk(game, a, 0, 0, 0, dt)
  }
  const monsters = world.monsters
  if (!monsters.length) return
  const map = layout(game)
  for (let i = 0; i < monsters.length; i++) {
    const a = monsters[i]
    if (a.hp > 0 && (world.brood(a.id)?.brood.sent ?? -1) < 0 && !busy(a)) monster(game, world, map, a, dt)
  }
}
