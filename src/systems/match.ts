import { enemies, enemyArmor, enemyHp, horde, isOverprint } from '../enemies.ts'
import {
  PVP_TIME,
  PVP_KILLS,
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
import { ground, hasContactMeta, distance } from '../collision.ts'
import { activeIn, layout } from '../terrain.ts'
import { emit } from '../combat.ts'
import { rivals, rand } from './rules.ts'
import { equipBrood } from './swarm.ts'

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
  const { floors, structMeta, blocks } = layout(game)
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
      if (hasContactMeta(candidate, 1, m)) {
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
    const score = (gap < 14 ? gap : 14) + rand(game) * 3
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
  const species = enemies[kind]
  const hp = enemyHp(kind, wave, count)
  const p = game.practiceBoss ? { x: 0, z: -6.5 } : safest(game, 13.8)
  const foe = actor(
    {
      id: 'mob-' + ++game.seq,
      role: species.role,
      bot: true,
      name: kind === 'boss' && isOverprint(wave) ? enemies.boss.overprint.name : species.name,
      skin: 0,
    },
    p,
    kind,
    Math.round(hp * horde[game.difficulty].hp),
  )
  foe.y = ground(game, p)
  foe.armor = foe.maxArmor = Math.round(enemyArmor(kind, wave, count) * horde[game.difficulty].hp)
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
    const bodies = world.bodies
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]
      if (a.hp <= 0 && a.kind !== 'player') world.destroy(a)
    }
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

  const actors = world.actors
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i]
    if (a.hp <= 0 && a.respawn > 0 && (a.respawn -= dt) <= 0) respawn(game, a)
  }
}

export function objectives(game: Game, dt: number) {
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
    if (!anyAlive) game.phase = 'over'
    else if (game.phase === 'playing' && game.remaining === 0) {
      let foeAlive = false
      const bodies = world.bodies
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i]
        if (a.kind !== 'player' && a.hp > 0) {
          foeAlive = true
          break
        }
      }
      if (!foeAlive) {
        if (game.practiceBoss) {
          game.phase = 'over'
          game.winner = team[0].id
          return
        }
        game.phase = 'break'
        game.timer = 3.5
        world.clearSpells()
        for (let i = 0; i < team.length; i++) {
          const a = team[i]
          if (a.hp <= 0) respawn(game, a)
          else a.hp = Math.min(a.maxHp, a.hp + 0.27 * a.maxHp)
          a.burn = 0
          a.fieldHeat = undefined
        }
      }
    }
  }
}
