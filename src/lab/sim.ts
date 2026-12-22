// Lab actions on an authoritative local match. Each one goes through the
// match's own paths: the wave start, the spawner's stats, the damage path and
// the end-of-run checks. Call them between sim steps. Nothing here runs in
// normal play, and nothing here is bundled into production.
import { BOSSES, bossFor, enemies, isBoss, type BossKind, type EnemyKind } from '../enemies.ts'
import { ecs } from '../ecs/world.ts'
import { emit, hurt } from '../combat.ts'
import { clampTarget } from '../terrain.ts'
import { GIMMICKS, type Actor, type Combatant, type Game, type Point, type Spell } from '../model.ts'
import { respawn, spawnFoe } from '../systems/match.ts'
import { MANA } from '../systems/rules.ts'
import { KILN } from '../systems/bosses/kiln.ts'
import { FLOORS, FLOOR_WAVES, RUN_WAVES, floorOf, waveInFloor } from '../systems/tower.ts'

// Fighters only. A boss's props stand beside a live owner, and its own
// module raises them.
export const isProp = (kind: string) => Object.hasOwn(enemies, kind) && 'prop' in enemies[kind as EnemyKind]
export const KINDS = (Object.keys(enemies) as EnemyKind[]).filter((k) => !isProp(k))
export const isKind = (kind: string): kind is EnemyKind => Object.hasOwn(enemies, kind) && !isProp(kind)

function horde(game: Game) {
  if (game.mode !== 'horde' || game.practiceBoss) throw new Error('Only in a Horde run')
}

// Leave the current wave as a break that is already over, so the next tick
// starts `wave` through the same call a break makes. The boss, the first
// sightings, the pack size and the health scaling are the real ones.
export function jump(game: Game, wave: number) {
  horde(game)
  wave = Math.min(RUN_WAVES, Math.max(1, Math.round(wave)))
  const w = ecs(game)
  for (const a of w.monsters) w.destroy(a)
  for (const a of w.props) w.destroy(a)
  for (const r of w.swarm) w.destroy(r)
  w.flush()
  w.clearSpells()
  game.wave = wave - 1
  game.remaining = 0
  game.phase = 'break'
  game.draft = undefined
  game.timer = 0
  return wave
}

export const floorWave = (floor: number) =>
  (Math.min(FLOORS, Math.max(1, Math.round(floor))) - 1) * FLOOR_WAVES + 1
export const bossWaveOf = (wave: number) => floorOf(Math.max(1, wave)) * FLOOR_WAVES

// The boss wave a kind guards in this run: on the floor of `near` if given,
// otherwise the lowest floor it guards. When this run's seed never puts the
// kind there, the run seed moves to the nearest one that does. Bosses are
// dealt from the run seed alone, so this spends nothing from the generator.
export function bossWave(game: Game, kind: BossKind, near?: number) {
  const floors = near ? [floorOf(near)] : Array.from({ length: FLOORS }, (_, i) => i + 1)
  for (let k = 0; k < 1 << 16; k++) {
    const seed = (game.runSeed + k) >>> 0
    const floor = floors.find((f) => bossFor(seed, f) === kind)
    if (floor) {
      game.runSeed = seed
      return floor * FLOOR_WAVES
    }
  }
  throw new Error('No run puts ' + kind + ' on floor ' + floors.join(', '))
}

export function asBoss(kind: string): BossKind {
  if (!isBoss(kind)) throw new Error('Not a boss: ' + kind + ' (bosses: ' + BOSSES.join(', ') + ')')
  return kind
}

export type Where = 'player' | 'center'
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

// Monsters from the table, with the spawner's own stats for this wave. They
// do not count toward the wave, which still ends only when they are gone.
export function spawn(game: Game, kind: EnemyKind, count = 1, where: Where = 'player') {
  const w = ecs(game)
  const anchor = where === 'player' ? (w.fighter('p1') ?? { x: 0, z: 0 }) : { x: 0, z: 0 }
  const spawned: Actor[] = []
  for (let i = 0; i < count; i++) {
    const r = (where === 'player' ? 4 : 1.2) + 0.9 * Math.sqrt(i)
    const p: Point = clampTarget(game, {
      x: anchor.x + r * Math.sin(i * GOLDEN + 0.6),
      z: anchor.z + r * Math.cos(i * GOLDEN + 0.6),
    })
    spawned.push(spawnFoe(game, kind, p, 0.6))
  }
  return spawned
}

// A blow large enough to fell anything, sent through the normal damage path
// so affinity, armor, kill credit, death events and on-death blasts all run.
// Fire is the default because it is what sets a Wick off.
export function fell(game: Game, owner: string, target: Combatant, spell: Spell = 'b') {
  const from = ecs(game).body(owner) ?? target
  const dx = target.x - from.x,
    dz = target.z - from.z
  const d = Math.hypot(dx, dz) || 1
  hurt(game, owner, target, 1e7, spell, dx / d, dz / d)
  return target.hp <= 0
}

export type Cull = 'all' | 'minions' | 'roaches'
// Credited to player 1. `minions` spares bosses, `roaches` only the swarm.
// Props are left to their boss: they go when it falls and stay while it lives.
export function cull(game: Game, which: Cull = 'all', owner = 'p1', spell: Spell = 'b') {
  const w = ecs(game)
  const targets: Combatant[] = []
  if (which !== 'roaches') {
    for (const a of w.monsters) if (a.hp > 0 && (which === 'all' || !isBoss(a.kind))) targets.push(a)
    if (which === 'all') for (const a of w.dummies) if (a.hp > 0) targets.push(a)
  }
  for (const r of w.swarm) if (r.hp > 0) targets.push(r)
  let felled = 0
  for (const t of targets) if (t.hp > 0 && fell(game, owner, t, spell)) felled++
  return felled
}

// Win the run: the last wave with nothing left to send, then everything on
// the court falls to player 1. The next tick's objectives call it a clear.
export function clear(game: Game) {
  if (game.mode !== 'horde') throw new Error('Only in Horde')
  if (!game.practiceBoss) game.wave = Math.max(game.wave, RUN_WAVES)
  game.remaining = 0
  game.phase = 'playing'
  game.draft = undefined
  return cull(game, 'all')
}

// Lose the run: the team falls to a monster. The next tick calls it a wipe.
export function wipe(game: Game) {
  if (game.mode !== 'horde') throw new Error('Only in Horde')
  if (game.phase === 'intro') game.phase = 'playing'
  const w = ecs(game)
  let killer = 'mob-0'
  for (const a of w.monsters)
    if (a.hp > 0) {
      killer = a.id
      break
    }
  for (const a of w.team) {
    a.invuln = 0
    fell(game, killer, a, 'ink')
  }
}

// Players and Horde allies shrug everything off while the flag is renewed
// before each step. Uses the same window a respawn grants.
export function shield(game: Game) {
  const w = ecs(game)
  const guarded = game.mode === 'horde' ? w.team : w.humans
  for (const a of guarded) if (a.hp > 0 && a.invuln < 1) a.invuln = 1
}

// Revive the fallen, top up health and mana and reset cast and dash timers.
export function mend(game: Game) {
  const w = ecs(game)
  const guarded = game.mode === 'horde' ? w.team : w.humans
  for (const a of guarded) {
    if (a.hp <= 0) respawn(game, a)
    else if (a.hp < a.maxHp) {
      emit(game, 'heal', a.id, a, 'a', { target: a.id, value: a.maxHp - a.hp, y: a.y + 1 })
      a.hp = a.maxHp
    }
    a.burn = 0
    a.mana = MANA.max
    a.cooldown = 0
    a.dashCd = 0
  }
}

// Expire every shot, delayed strike and ground field, as a break does.
export function sweep(game: Game) {
  ecs(game).clearSpells()
}

export function readout(game: Game) {
  const w = ecs(game)
  const kinds: Record<string, number> = {}
  for (const a of w.actors) if (a.hp > 0) kinds[a.kind] = (kinds[a.kind] ?? 0) + 1
  return {
    mode: game.mode,
    difficulty: game.difficulty,
    phase: game.phase,
    time: Math.round(game.time * 1000) / 1000,
    wave: game.wave,
    floor: game.mode === 'horde' ? floorOf(game.wave) : 0,
    waveInFloor: game.mode === 'horde' ? waveInFloor(game.wave) : 0,
    remaining: game.remaining,
    // The generator's state, which moves with every draw.
    rng: game.seed,
    runSeed: game.runSeed,
    winner: game.winner,
    cards: [...game.cards],
    offer: game.draft ? [...game.draft.offer] : [],
    kinds,
    roaches: w.swarm.length,
    props: w.props.length,
    fields: w.fields.length,
    shots: w.shots.length,
    bosses: gimmicks(game),
  }
}

// Each live boss's gimmick state, timers in seconds left.
const round = (n: number) => Math.round(n * 100) / 100
function gimmicks(game: Game) {
  const w = ecs(game)
  const out: Record<string, string | number | boolean>[] = []
  for (const kind of GIMMICKS)
    for (const a of w.gimmicks[kind]) {
      if (a.hp <= 0) continue
      const s: Record<string, string | number | boolean> = { kind, id: a.id }
      if (a.kiln)
        Object.assign(s, {
          heat: round(a.kiln.heat),
          whiteHot: a.kiln.heat >= KILN.white,
          firing: round(a.kiln.firing),
          shock: round(a.kiln.shock),
        })
      if (a.dynamo)
        Object.assign(s, {
          pylons: a.dynamo.pylons,
          overload: round(a.dynamo.overload),
          beam: round(a.dynamo.beam),
        })
      if (a.thicket)
        Object.assign(s, { pods: a.thicket.pods, plant: round(Math.max(0, a.thicket.next - game.time)) })
      out.push(s)
    }
  return out
}
