import { bossFor, enemies, enemyArmor, enemyHp, horde, isBoss, type EnemyKind } from '../enemies.ts'
import {
  PVP_TIME,
  PVP_KILLS,
  vitality,
  type Game,
  type Input,
  type Actor,
  type Kind,
  type Mode,
  type Point,
  type Player,
  type Difficulty,
} from '../model.ts'
import { ecs } from '../ecs/world.ts'
import { ground, hasContactMeta, distance, confine } from '../collision.ts'
import { activeIn, layout } from '../terrain.ts'
import { emit } from '../combat.ts'
import { MANA, rivals, rand } from './rules.ts'
import { equipBrood } from './swarm.ts'
import { equipBoss } from './bosses/index.ts'
import { CARD_IDS, mods, openDraft, vote, type CardId } from './cards.ts'
import {
  BOARDING,
  LIFT_READY,
  LIFT_WAIT,
  RIDE,
  RUN_WAVES,
  onDeck,
  floorOf,
  floorSeed,
  introSeconds,
  isBossWave,
  waveInFloor,
} from './tower.ts'

const HP = { mage: 112, ranger: 128, warrior: 180 }
const PI2 = Math.PI * 2
function polar(angle: number, r: number): Point {
  return { x: r * Math.sin(angle), z: r * Math.cos(angle) }
}
export function actor(player: Player, p: Point, kind: Kind = 'player', hp = HP[player.role]): Actor {
  const d = Math.hypot(p.x, p.z)
  return {
    ...player,
    x: p.x,
    z: p.z,
    y: 0,
    dx: d ? -p.x / d : 0,
    dz: d ? -p.z / d : -1,
    vx: 0,
    vz: 0,
    vy: 0,
    kind,
    scale: kind === 'player' ? 1 : enemies[kind].scale,
    ...vitality(hp),
    armor: 0,
    maxArmor: 0,
    mark: undefined,
    markTime: 0,
    exposed: 0,
    rearm: 0,
    kills: 0,
    deaths: 0,
    damage: 0,
    casts: 0,
    mana: kind === 'player' ? MANA.max : 0,
    respawn: 0,
    dash: 0,
    dashCd: 0,
    attack: null,
    aimHold: 0,
    charge: 0,
    cooldown: 0,
    queue: [],
    dashRequest: undefined,
    tap: undefined,
    cancelled: false,
    windup: 0,
    lastHit: '',
    lastHitAt: -10,
  }
}
function safest(game: Game, r: number, guardian = false): Point {
  let p: Point = { x: 0, z: 0 },
    best = -Infinity
  const { floors, structMeta, blocks, walls } = layout(game)
  const damage = game.damage
  const solid = ecs(game).solid
  const start = Math.floor(rand(game) * floors.length)
  for (let i = 0; i < floors.length; i++) {
    const candidate = floors[(start + i) % floors.length]
    const radial = Math.sqrt(candidate.x * candidate.x + candidate.z * candidate.z)
    if (r > 10 ? radial < 10 : Math.abs(radial - r) > 1.25) continue
    if (candidate.gate !== undefined && !activeIn(game, blocks, candidate)) continue
    let blocked = false
    for (let j = 0; j < structMeta.length; j++) {
      const m = structMeta[j]
      const b = m.block
      if ((damage[b.id] ?? 0) >= b.hp) continue
      if (b.gate !== undefined && !activeIn(game, blocks, b)) continue
      if (hasContactMeta(candidate, guardian ? 1.55 : 1, m)) {
        blocked = true
        break
      }
    }
    if (blocked) continue
    let gap = 30
    for (let j = 0; j < solid.length; j++) {
      const a = solid[j]
      if (a.hp <= 0) continue
      const d = distance(candidate, a)
      const weighted = a.kind === 'player' ? d : 2 * d
      if (weighted < gap) gap = weighted
    }
    // Prefer a clear landing just inside the gate, away from the party.
    const score =
      (gap < 14 ? gap : 14) + rand(game) * 3 - (guardian ? distance(candidate, walls[2]) * 0.87 : 0)
    if (score > best) {
      best = score
      p = { x: candidate.x, z: candidate.z }
    }
  }
  return p
}

const dummyPositions = [
  { x: 0, z: -1.6 },
  { x: -3.7, z: -1.1 },
  { x: 3.7, z: -1.1 },
]
export function respawn(game: Game, a: Actor) {
  const pos =
    game.mode === 'training'
      ? dummyPositions[Number(a.id.slice(-1))]
      : game.mode === 'pvp'
        ? safest(game, 8.75)
        : safest(game, 2)
  place(game, a, pos, a.maxHp)
  emit(game, 'spawn', a.id, a, 'ink', { target: a.id, r: a.scale })
}

// Reset movement and casting on the registered fighter, retaining identity,
// equipment and scores. Only a respawn restores all health.
function place(game: Game, a: Actor, pos: Point, hp: number) {
  const { id, name, role, skin, bot, kind, maxHp, kills, deaths, damage, casts } = a
  Object.assign(a, actor({ id, name, role, skin, bot }, pos, kind, maxHp), {
    y: ground(game, pos),
    hp,
    kills,
    deaths,
    damage,
    casts,
    launch: undefined,
    backlashUntil: undefined,
    lock: undefined,
    range: undefined,
    invuln: kind === 'player' ? 1.5 : 0,
  })
}

// Each newcomer is guaranteed a gentle first sighting in the opening pack.
const sightings: Record<number, EnemyKind> = {
  1: 'pouncer',
  2: 'arcwing',
  3: 'sower',
  4: 'brute',
  6: 'wick',
  7: 'binder',
  11: 'shellac',
}
// Rolled in order from one draw. A kind joins the roll on the wave of its
// first sighting, and a full one falls through to the next band.
const roll: readonly { kind: EnemyKind; below: number; from: number; fewer?: number }[] = [
  { kind: 'sower', below: 0.13, from: 3, fewer: 1 },
  { kind: 'arcwing', below: 0.28, from: 2 },
  { kind: 'gunner', below: 0.43, from: 2 },
  { kind: 'brute', below: 0.58, from: 4 },
  { kind: 'wick', below: 0.65, from: 6 },
  { kind: 'binder', below: 0.7, from: 7, fewer: 1 },
  { kind: 'shellac', below: 0.75, from: 11, fewer: 1 },
  { kind: 'grunt', below: 0.8, from: 1 },
  { kind: 'pouncer', below: 1, from: 1 },
]

function spawn(game: Game, openingSlot?: number) {
  const wave = game.wave
  const n = rand(game)
  // Caps keep a random run from filling the court with one pattern, root and stun casters most of all.
  const pack = ecs(game).monsters.filter((a) => a.hp > 0)
  const cap = game.difficulty === 'hard' ? 3 : 2
  const can = (kind: Kind, n: number) => pack.filter((p) => p.kind === kind).length < n
  let kind: EnemyKind = 'grunt'
  if (openingSlot === 0 && game.practiceBoss) kind = 'monolith'
  else if (openingSlot === 0 && isBossWave(wave)) kind = bossFor(game.runSeed, floorOf(wave))
  else if (openingSlot === 0 && waveInFloor(wave) === 1) kind = wave === 1 ? 'grunt' : 'brute'
  else if (openingSlot === 1 && sightings[wave]) kind = sightings[wave]
  else
    for (const r of roll)
      if (wave >= r.from && n < r.below && (r.kind === 'grunt' || can(r.kind, cap - (r.fewer ?? 0)))) {
        kind = r.kind
        break
      }
  const p = game.practiceBoss ? { x: 0, z: -6.5 } : safest(game, 13.8, isBoss(kind))
  spawnFoe(game, kind, p, 0.32 + 0.18 * pack.length)
  game.remaining--
}

// A kind arrives with the health and plating of this wave and team, and
// with any capability its entry carries, such as Monolith's brood. The dev
// lab spawns through here too. It draws nothing from the match generator.
export function spawnFoe(game: Game, kind: EnemyKind, p: Point, cooldown: number) {
  const species = enemies[kind]
  const count = ecs(game).team.length
  const scale = horde[game.difficulty].hp
  const { bossHp, plating } = mods(game)
  const foe = actor(
    { id: 'mob-' + ++game.seq, role: species.role, bot: true, name: species.name, skin: 0 },
    p,
    kind,
    Math.round(enemyHp(kind, game.wave, count) * scale * (isBoss(kind) ? bossHp : 1)),
  )
  if (isBoss(kind)) confine(game, foe)
  foe.y = ground(game, foe)
  foe.armor = foe.maxArmor = Math.round(enemyArmor(kind, game.wave, count) * scale + plating * foe.maxHp)
  foe.cooldown = isBoss(kind) ? 0 : cooldown
  ecs(game).spawnFighter(foe)
  if ('brood' in species) equipBrood(game, foe)
  equipBoss(game, foe)
  emit(game, 'spawn', foe.id, foe, 'ink', { target: foe.id, r: foe.scale })
  return foe
}

// Bounty: one armored elite a wave, on top of the wave's own count. It walks
// in with the opening pack as a kind the team has already met.
const ELITES: readonly EnemyKind[] = ['brute', 'pouncer', 'gunner']
const ELITE = { hp: 1.8, armor: 0.5, scale: 1.25 }
function spawnElite(game: Game) {
  const foe = spawnFoe(game, ELITES[game.wave % ELITES.length], safest(game, 13.8), 1)
  foe.elite = true
  foe.name = 'Bounty ' + foe.name
  foe.scale *= ELITE.scale
  foe.hp = foe.maxHp = Math.round(foe.maxHp * ELITE.hp)
  foe.armor = foe.maxArmor = Math.max(foe.maxArmor ?? 0, Math.round(foe.maxHp * ELITE.armor))
}

// Waves grow along a floor and from floor to floor. A boss brings an escort.
function waveSize(wave: number, players: number, difficulty: Difficulty, pack: number) {
  const f = floorOf(wave)
  const scale = (1 + 0.57 * (players - 1)) * horde[difficulty].pack
  return isBossWave(wave)
    ? 1 + Math.max(2, Math.round((1.5 + 0.42 * f) * scale))
    : Math.round((6 + 2 * waveInFloor(wave) + 2 * (f - 1)) * scale * pack)
}

const seat = (i: number, count: number) => polar((i * PI2) / count, 2)

function waitForParty(game: Game, dt: number, inputs: Record<string, Input>) {
  let standing = 0,
    aboard = 0,
    stepped = false
  for (const a of ecs(game).humans) {
    if (a.hp <= 0) continue
    standing++
    if (!onDeck(a)) continue
    aboard++
    const input = inputs[a.id]
    if (a.dash || (input && (input.mx || input.mz))) stepped = true
  }
  // Someone left standing on the deck since the fight cannot start a floor.
  if (!aboard || (game.timer >= LIFT_WAIT && !stepped)) {
    game.timer = LIFT_WAIT
    return
  }
  game.timer = Math.min(game.timer, aboard === standing ? LIFT_READY : LIFT_WAIT) - dt
  if (game.timer > 0) return
  game.phase = 'ascend'
  game.timer = RIDE
  emit(game, 'impact', '', { x: 0, z: 0 }, 'ink', { heavy: true, r: 2.6, charge: 0.5 })
}

function ride(game: Game, dt: number) {
  const team = ecs(game).team
  game.timer -= dt
  const left = game.timer - (RIDE - BOARDING)
  // Everything here follows from the position and the clock, so a room, a
  // restored snapshot and a replay carry a straggler along the same arc.
  for (let i = 0; i < team.length; i++) {
    const a = team[i]
    if (onDeck(a)) continue
    const to = seat(i, team.length)
    const k = left > 0 ? dt / (left + dt) : 1
    const p = Math.min(1, 1 - left / BOARDING)
    a.x += (to.x - a.x) * k
    a.z += (to.z - a.z) * k
    a.y = Math.max(a.y, 14 * p * (1 - p))
    a.vx = a.vz = a.vy = a.dash = 0
  }
  // The deck mends itself before it docks.
  for (const tile of layout(game).floors) {
    const lost = game.damage[tile.id]
    if (lost && Math.hypot(tile.x, tile.z) < 5) game.damage[tile.id] = Math.max(0, lost - tile.hp * dt)
  }
  if (game.timer <= 0) newWave(game)
}

function newWave(game: Game) {
  game.wave++
  const world = ecs(game)
  const count = world.team.length
  const seed = floorSeed(game.runSeed, floorOf(game.wave))
  if (game.layout !== seed) {
    const riding = game.phase === 'ascend'
    game.layout = seed
    game.damage = {}
    game.paint = []
    game.events = []
    world.clearSpells()
    world.team.forEach((a, i) => {
      // The deck is the same stone on both floors. Whoever rode it up stays
      // where they stand while the rest of the floor is built around them.
      const { x, z, dx, dz } = a
      place(game, a, riding ? { x, z } : seat(i, count), a.hp)
      if (riding) Object.assign(a, { dx, dz })
    })
    if (riding) emit(game, 'impact', '', { x: 0, z: 0 }, 'ink', { heavy: true, r: 3.5, charge: 1 })
  }
  const intro = !game.practiceBoss && (isBossWave(game.wave) || waveInFloor(game.wave) === 1)
  game.phase = intro ? 'intro' : 'playing'
  game.timer = intro ? introSeconds(game.wave) : 0
  const boss = isBossWave(game.wave) || !!game.practiceBoss
  const tier = horde[game.difficulty]
  game.remaining = game.practiceBoss ? 1 : waveSize(game.wave, count, game.difficulty, mods(game).pack)
  emit(game, 'wave', '', { x: 0, z: 0 }, 'ink', { value: game.wave })
  const pack = Math.min(game.remaining, boss ? 2 : game.difficulty === 'easy' ? count + 1 : count + 2)
  for (let i = 0; i < pack; i++) spawn(game, i)
  if (mods(game).bounty && !game.practiceBoss) spawnElite(game)
  game.nextSpawn = game.time + 1.6 * tier.spawn
  return intro
}

function start(
  mode: Mode,
  roster: Player[],
  seed: number,
  difficulty: Difficulty,
  practiceBoss = false,
): Game {
  const game: Game = {
    mode,
    difficulty,
    phase: 'playing',
    time: 0,
    timer: mode === 'pvp' ? PVP_TIME : 0,
    wave: practiceBoss ? 2 : 0,
    practiceBoss,
    winner: null,
    cards: [],
    actors: [],
    swarm: [],
    projectiles: [],
    hazards: [],
    fields: [],
    events: [],
    damage: {},
    paint: [],
    layout: seed >>> 0,
    seed,
    runSeed: seed,
    seq: 0,
    remaining: 0,
    nextSpawn: 0,
  }
  roster.forEach((player, i) => {
    const start = polar((i * PI2) / roster.length, mode === 'pvp' ? 8.5 : mode === 'training' ? 3.1 : 2)
    const p = actor(player, start)
    if (mode === 'pvp') {
      p.invuln = 0.6
      if (p.bot) {
        p.hp = p.maxHp = Math.round(p.maxHp * rivals[difficulty].hp)
        p.cooldown = rivals[difficulty].opening
      }
    }
    ecs(game).spawnFighter(p)
  })
  if (mode === 'training') {
    for (const [i, p] of dummyPositions.entries()) {
      ecs(game).spawnFighter(
        actor({ id: 'dummy-' + i, name: 'Target', role: 'warrior', skin: 0 }, p, 'grunt', 72),
      )
    }
  }
  if (mode === 'horde') newWave(game)
  return game
}

export function createGame(mode: Mode, roster: Player[], seed = 1, difficulty: Difficulty = 'normal') {
  return start(mode, roster, seed, difficulty)
}

export function createBossPractice(player: Player, seed = 1, difficulty: Difficulty = 'normal') {
  return start('horde', [player], seed, difficulty, true)
}

export function reinforcements(game: Game, dt: number) {
  const world = ecs(game)
  if (game.mode === 'horde') {
    const bodies = world.bodies
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]
      if (a.hp <= 0 && a.kind !== 'player') world.destroy(a)
    }
    world.flush()
    if (game.phase === 'break') {
      game.timer -= dt
      if (game.timer <= 0 && newWave(game)) return true
    } else if (game.remaining > 0 && game.time >= game.nextSpawn && world.actors.length < 16) {
      spawn(game)
      game.nextSpawn =
        game.time +
        (isBossWave(game.wave)
          ? 6
          : (Math.max(0.58, 1.45 - 0.11 * game.wave) * horde[game.difficulty].spawn) /
            Math.sqrt(world.team.length))
    }
  }

  const actors = world.actors
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i]
    if (a.hp <= 0 && a.respawn > 0 && (a.respawn -= dt) <= 0) respawn(game, a)
  }
}

const BREAK = { seconds: 3.5, heal: 0.27 }
const FLOOR_HEAL = 0.6
// Without a rest between waves the fallen still get up, at this much health.
const RALLY = 0.5

// The team takes a card for the rest of the run. Maximum health follows at
// once, keeping each fighter's share of it. The lab grants through here too.
export function takeCard(game: Game, card: CardId) {
  if (game.cards.includes(card)) return
  game.cards = [...game.cards, card]
  const { health } = mods(game)
  for (const a of ecs(game).team) {
    const share = a.hp / a.maxHp
    a.maxHp = Math.round(HP[a.role] * health)
    a.hp = share > 0 ? Math.max(1, share * a.maxHp) : 0
  }
  emit(game, 'draft', '', { x: 0, z: 0 }, 'ink', { value: CARD_IDS.indexOf(card) })
}

export function objectives(game: Game, dt: number, inputs: Record<string, Input>) {
  const world = ecs(game)
  const team = world.team
  if (game.mode === 'pvp') {
    game.timer = Math.max(0, game.timer - dt)
    let won = game.timer <= 0
    if (!won) {
      for (let i = 0; i < team.length; i++)
        if (team[i].kills >= PVP_KILLS) {
          won = true
          break
        }
    }
    if (won) {
      game.phase = 'over'
      const rank = (a: Actor, b: Actor) => b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage
      const leaders = team.toSorted(rank)
      game.winner = team.length > 1 && rank(leaders[0], leaders[1]) === 0 ? null : (leaders[0]?.id ?? null)
    }
  }
  if (game.mode === 'horde') {
    let anyAlive = false
    for (let i = 0; i < team.length; i++)
      if (team[i].hp > 0) {
        anyAlive = true
        break
      }
    if (
      game.phase === 'playing' &&
      game.remaining &&
      isBossWave(game.wave) &&
      !world.monsters.some((a) => isBoss(a.kind) && a.hp > 0)
    )
      game.remaining = 0
    if (!anyAlive) game.phase = 'over'
    else if (game.phase === 'draft') {
      const card = vote(game, world.humans, world.rivals, inputs, dt)
      if (!card) return
      takeCard(game, card)
      game.draft = undefined
      game.phase = 'exit'
      game.timer = LIFT_WAIT
    } else if (game.phase === 'exit') {
      waitForParty(game, dt, inputs)
    } else if (game.phase === 'ascend') {
      ride(game, dt)
    } else if (game.phase === 'playing' && game.remaining === 0) {
      // Monsters and roaches hold the wave. A boss's props do not.
      let foeAlive = false
      for (const foes of [world.monsters, world.swarm])
        for (let i = 0; i < foes.length && !foeAlive; i++) foeAlive = foes[i].hp > 0
      if (!foeAlive) {
        // Clearing the top floor, like finishing practice, reads as a win.
        if (game.practiceBoss || game.wave >= RUN_WAVES) {
          game.phase = 'over'
          game.winner = team[0].id
          return
        }
        const cleared = isBossWave(game.wave)
        if (cleared) openDraft(game)
        else {
          game.phase = 'break'
          game.timer = BREAK.seconds
        }
        const { rest } = mods(game)
        world.clearSpells()
        for (let i = 0; i < team.length; i++) {
          const a = team[i]
          if (a.hp <= 0) {
            respawn(game, a)
            if (!cleared && !rest) a.hp = RALLY * a.maxHp
          } else a.hp = Math.min(a.maxHp, a.hp + (cleared ? FLOOR_HEAL : BREAK.heal * rest) * a.maxHp)
          a.mana = MANA.max
          a.burn = 0
          a.fieldHeat = undefined
          if (cleared) {
            a.launch = a.tap = a.dashRequest = undefined
            a.attack = null
            a.charge = a.dash = a.slow = a.root = a.stun = 0
          }
        }
      }
    }
  }
}
