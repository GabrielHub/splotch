import {
  PVP_TIME,
  PVP_KILLS,
  broken,
  vitality,
  type Game,
  type Actor,
  type Kind,
  type Mode,
  type Point,
  type Player,
  type Difficulty,
} from '../model.ts'
import { ecs } from '../ecs/world.ts'
import { ground, contact, distance } from '../collision.ts'
import { active, layout } from '../terrain.ts'
import { emit } from '../combat.ts'
import { horde, rivals, rand } from './rules.ts'
import { equipBrood } from './swarm.ts'

const HP = { mage: 112, ranger: 128, warrior: 180 }
const SCALE = {
  player: 1,
  grunt: 0.85,
  gunner: 0.9,
  brute: 1.28,
  boss: 1.8,
  pouncer: 1,
  arcwing: 0.89,
  sower: 1.06,
}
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
    scale: SCALE[kind],
    ...vitality(hp),
    kills: 0,
    deaths: 0,
    damage: 0,
    casts: 0,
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
function safest(game: Game, r: number): Point {
  let p: Point = { x: 0, z: 0 },
    best = -Infinity
  const { floors, structures } = layout(game)
  const start = Math.floor(rand(game) * floors.length)
  for (let i = 0; i < floors.length; i++) {
    const candidate = floors[(start + i) % floors.length]
    const radial = Math.hypot(candidate.x, candidate.z)
    if (r > 10 ? radial < 10 : Math.abs(radial - r) > 1.25) continue
    if (
      !active(game, candidate) ||
      structures.some((b) => active(game, b) && !broken(game, b) && contact(candidate, 1, b))
    )
      continue
    let gap = 30
    for (const a of ecs(game).solid) {
      if (a.hp <= 0) continue
      const d = distance(candidate, a)
      gap = Math.min(gap, a.kind === 'player' ? d : 2 * d)
    }
    const score = Math.min(gap, 14) + rand(game) * 3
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
function respawn(game: Game, a: Actor) {
  const pos =
    game.mode === 'training'
      ? dummyPositions[Number(a.id.slice(-1))]
      : game.mode === 'pvp'
        ? safest(game, 8.75)
        : safest(game, 2)
  const { id, name, role, skin, bot, kind, maxHp, kills, deaths, damage, casts } = a
  Object.assign(a, actor({ id, name, role, skin, bot }, pos, kind, maxHp), {
    y: ground(game, pos),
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
  emit(game, 'spawn', a.id, a, 'ink', { target: a.id, r: a.scale })
}

function spawn(game: Game, openingSlot?: number) {
  const wave = game.wave
  const count = ecs(game).team.length
  const n = rand(game)
  // Introduce one new attack pattern per wave. Guarantee a first sighting
  // early without letting a random run fill the court with root or stun.
  const pack = ecs(game).monsters.filter((a) => a.hp > 0)
  const cap = game.difficulty === 'hard' ? 3 : 2
  const can = (kind: Kind, n: number) => pack.filter((p) => p.kind === kind).length < n
  let kind: Exclude<Kind, 'player'> = 'grunt'
  if (openingSlot === 0 && wave % 3 === 0) kind = 'boss'
  else if (openingSlot === 0 && wave === 1) kind = 'grunt'
  else if (openingSlot === 1 && wave === 1) kind = 'pouncer'
  else if (openingSlot === 1 && wave === 2) kind = 'arcwing'
  else if (openingSlot === 1 && wave === 3) kind = 'sower'
  else if (wave >= 3 && n < 0.13 && can('sower', cap - 1)) kind = 'sower'
  else if (wave >= 2 && n < 0.28 && can('arcwing', cap)) kind = 'arcwing'
  else if (wave >= 2 && n < 0.43 && can('gunner', cap)) kind = 'gunner'
  else if (wave >= 2 && n < 0.58 && can('brute', cap)) kind = 'brute'
  else if (n > 0.8 && can('pouncer', cap)) kind = 'pouncer'
  const names = {
    grunt: 'Smudge',
    gunner: 'Spit',
    brute: 'Blot',
    pouncer: 'Pouncer',
    arcwing: 'Arcwing',
    sower: 'Sower',
    boss: wave % 6 === 0 ? 'Overprint' : 'Monolith',
  }
  const hp =
    kind === 'boss'
      ? Math.round((300 + wave * 30) * (1 + 0.7 * (count - 1)))
      : Math.round(
          { grunt: 34, brute: 85, gunner: 31, pouncer: 41, arcwing: 26, sower: 49 }[kind] *
            (1 + 0.055 * (wave - 1)),
        )
  const p = game.practiceBoss ? { x: 0, z: -6.5 } : safest(game, 13.8)
  const foe = actor(
    {
      id: 'mob-' + ++game.seq,
      role: kind === 'gunner' || kind === 'arcwing' ? 'ranger' : kind === 'sower' ? 'mage' : 'warrior',
      bot: true,
      name: names[kind],
      skin: 0,
    },
    p,
    kind,
    Math.round(hp * horde[game.difficulty].hp),
  )
  foe.y = ground(game, p)
  foe.cooldown = kind === 'boss' ? 0 : 0.32 + 0.18 * pack.length
  ecs(game).spawnFighter(foe)
  if (kind === 'boss' && wave % 6 === 3) equipBrood(game, foe)
  game.remaining--
  emit(game, 'spawn', foe.id, p, 'ink', { target: foe.id, r: foe.scale })
}

function newWave(game: Game) {
  game.phase = 'playing'
  game.timer = 0
  game.wave++
  const count = ecs(game).team.length
  const boss = game.wave % 3 === 0
  const tier = horde[game.difficulty]
  game.remaining = Math.round(
    (boss ? 4 + game.wave : 5 + game.wave * 1.8) * (1 + 0.57 * (count - 1)) * tier.pack,
  )
  if (game.practiceBoss) game.remaining = 1
  emit(game, 'wave', '', { x: 0, z: 0 }, 'ink', { value: game.wave })
  const pack = Math.min(game.remaining, boss || game.difficulty === 'easy' ? count + 1 : count + 2)
  for (let i = 0; i < pack; i++) spawn(game, i)
  game.nextSpawn = game.time + 1.6 * tier.spawn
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
    for (const a of world.bodies) if (a.kind !== 'player' && a.hp <= 0) world.destroy(a)
    world.flush()
    if (game.phase === 'break') {
      game.timer -= dt
      if (game.timer <= 0) newWave(game)
    } else if (game.remaining > 0 && game.time >= game.nextSpawn && world.actors.length < 16) {
      spawn(game)
      game.nextSpawn =
        game.time +
        (Math.max(0.58, 1.45 - 0.11 * game.wave) * horde[game.difficulty].spawn) /
          Math.sqrt(world.team.length)
    }
  }

  for (const a of world.actors) if (a.hp <= 0 && a.respawn > 0 && (a.respawn -= dt) <= 0) respawn(game, a)
}

export function objectives(game: Game, dt: number) {
  const world = ecs(game)
  const team = world.team
  if (game.mode === 'pvp') {
    game.timer = Math.max(0, game.timer - dt)
    if (game.timer <= 0 || team.some((a) => a.kills >= PVP_KILLS)) {
      game.phase = 'over'
      const rank = (a: Actor, b: Actor) => b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage
      const leaders = team.toSorted(rank)
      game.winner = team.length > 1 && rank(leaders[0], leaders[1]) === 0 ? null : (leaders[0]?.id ?? null)
    }
  }
  if (game.mode === 'horde') {
    if (!team.some((a) => a.hp > 0)) game.phase = 'over'
    else if (
      game.phase === 'playing' &&
      game.remaining === 0 &&
      !world.bodies.some((a) => a.kind !== 'player' && a.hp > 0)
    ) {
      if (game.practiceBoss) {
        game.phase = 'over'
        game.winner = team[0].id
        return
      }
      game.phase = 'break'
      game.timer = 3.5
      world.clearSpells()
      for (const a of team) {
        if (a.hp <= 0) respawn(game, a)
        else a.hp = Math.min(a.maxHp, a.hp + 0.27 * a.maxHp)
        a.burn = 0
        a.fieldHeat = undefined
      }
    }
  }
}
