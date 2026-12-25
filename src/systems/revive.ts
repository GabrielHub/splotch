import {
  ELEMENTS,
  type Actor,
  type Attack,
  type Element,
  type Game,
  type Input,
  type Point,
} from '../model.ts'
import { ecs } from '../ecs/world.ts'
import { distance, ground } from '../collision.ts'
import { clampTarget } from '../terrain.ts'
import { emit, impact } from '../combat.ts'
import { place } from './match.ts'
import { allied } from '../crews.ts'

// A fallen fighter is a splotch of ink. It crawls, and it pulls itself together
// over `wait` seconds, longer with each fall on a floor and `haste` times as
// fast with a teammate within `near`. Once it is whole, anyone standing can
// load its three colors in order and cast to call it back from the sky.
export const REVIVE = {
  wait: [6, 10, 15, 20],
  near: 3.2,
  haste: 2,
  crawl: 2.8,
  // Seconds in the air, and how fast the falling player can steer meanwhile.
  drop: 1.15,
  steer: 7.5,
  // Where a caller with no aim of their own sends it, and the farthest anyone can.
  reach: 5,
  far: 12,
  // Seconds a bot leaves a call to the people standing, twice that once one is loading it.
  turn: 2.5,
  health: 0.4,
  r: 3,
  power: 44,
  // A team that can call each other back takes this much more damage in return.
  harm: 1.3,
  // Somebody climbing alone has nobody to call them back, so they take less.
  alone: 0.65,
  // Versus gives nobody a wave to wait for. A splotch there gathers in `duel`
  // seconds every time, comes back with more, and walks back in by itself after
  // `away`, or `routed` once its whole color is down.
  duel: 4.5,
  duelHealth: 0.6,
  away: 11,
  routed: 3,
}

// Three different colors only ever fizzle as a spell, so every order of three
// is free to mean something else.
const CODES: (readonly Element[])[] = []
for (const a of ELEMENTS)
  for (const b of ELEMENTS) for (const c of ELEMENTS) if (a !== b && b !== c && a !== c) CODES.push([a, b, c])

// A code follows from the seat, the floor and the count of knockouts, so a room
// never sends it. Each seat draws from its own six and two never match.
export function codeOf(game: Game, a: Actor): readonly Element[] {
  const seat = ecs(game).team.findIndex((other) => other.id === a.id)
  const roll = Math.imul((game.layout ^ Math.imul(a.deaths + 1, 0x9e3779b1)) >>> 0, 0x85ebca6b) >>> 13
  return CODES[((Math.max(0, seat) * 6 + (roll % 6)) * 5) % CODES.length]
}

// A splotch keeps its progress in `charge` and its fall in `windup`. A fallen
// fighter casts nothing, and both already travel to every replica.
// In Versus only a fighter with a teammate in their color has someone to call.
export const canRevive = (game: Game, a?: Actor) =>
  game.mode === 'horde'
    ? ecs(game).team.length > 1
    : game.mode === 'pvp' && !!a && ecs(game).team.some((mate) => mate !== a && allied(game, a, mate))
export const isSplotch = (game: Game, a: Actor) =>
  a.kind === 'player' && a.hp <= 0 && !(a.windup > 0) && canRevive(game, a)
export const isDropping = (a: Actor) => a.kind === 'player' && a.hp <= 0 && a.windup > 0
export const isWhole = (a: Actor) => a.charge >= 1

export function helped(game: Game, a: Actor) {
  return ecs(game).team.some(
    (mate) => mate !== a && mate.hp > 0 && allied(game, a, mate) && distance(mate, a) <= REVIVE.near,
  )
}

// The teammate this caster's bar is calling. A color left over from before doesn't spoil it.
export function calling(game: Game, a: Actor): Actor | undefined {
  if (a.queue.length < 3 || !canRevive(game, a)) return
  return ecs(game).team.find(
    (mate) =>
      mate.id !== a.id &&
      allied(game, a, mate) &&
      isSplotch(game, mate) &&
      matched(codeOf(game, mate), a.queue) === 3,
  )
}

// How many colors of a code the end of a bar already spells.
export function matched(code: readonly Element[], queue: readonly Element[]) {
  for (let n = Math.min(code.length, queue.length); n > 0; n--)
    if (code.slice(0, n).every((k, i) => queue[queue.length - n + i] === k)) return n
  return 0
}

// Whether a bot should still leave this call to a person.
export function yielded(game: Game, mate: Actor) {
  const { humans } = ecs(game)
  const code = codeOf(game, mate)
  let turn = 0
  for (const b of humans)
    if (b.hp > 0 && b.id !== mate.id && allied(game, b as Actor, mate))
      turn = Math.max(turn, REVIVE.turn * (matched(code, b.queue) ? 2 : 1))
  return game.time - (mate.ripe ?? game.time) < turn
}

export function landing(game: Game, a: Actor): Point {
  const reach = Math.min(REVIVE.far, a.range ?? REVIVE.reach)
  return clampTarget(game, { x: a.x + a.dx * reach, z: a.z + a.dz * reach })
}

// Called too early, the colors stay loaded for another go and nothing is spent.
export function call(game: Game, a: Actor, mate: Actor, attack: Attack, cost: number) {
  const ready = isWhole(mate)
  const at = ready ? landing(game, a) : a
  a.attack = null
  a.charge = 0
  a.cooldown = ready ? 0.45 : 0.25
  emit(game, 'recall', a.id, at, 'ink', {
    target: mate.id,
    dx: a.dx,
    dz: a.dz,
    y: a.y + 1,
    r: REVIVE.r,
    heavy: attack === 'heavy',
    small: !ready,
  })
  if (!ready) return
  a.mana -= cost
  a.combo = a.comboUntil = undefined
  a.queue = []
  a.casts++
  a.aimHold = 0.2
  mate.x = at.x
  mate.z = at.z
  mate.y = ground(game, at)
  mate.vx = mate.vz = 0
  mate.windup = REVIVE.drop
}

// Slide a splotch, or steer a fall. It passes under cover and stops at the edge.
export function crawl(game: Game, a: Actor, mx: number, mz: number, dt: number) {
  const size = Math.max(1, Math.hypot(mx, mz))
  const speed = (a.windup > 0 ? REVIVE.steer : REVIVE.crawl) / size
  const gain = 1 - Math.exp(-(a.windup > 0 ? 9 : 6) * dt)
  a.vx += (mx * speed - a.vx) * gain
  a.vz += (mz * speed - a.vz) * gain
  if (Math.abs(a.vx) + Math.abs(a.vz) < 0.02) a.vx = a.vz = 0
  const to = clampTarget(game, { x: a.x + a.vx * dt, z: a.z + a.vz * dt })
  a.x = to.x
  a.z = to.z
  a.y = ground(game, to)
  a.vy = 0
}

const nearest = (from: Point, list: readonly Actor[]) => {
  let best: Actor | undefined
  for (const a of list) if (a.hp > 0 && (!best || distance(from, a) < distance(from, best))) best = a
  return best
}

// Everyone who fell gets up where they lie.
export function rise(game: Game, a: Actor, share: number, called = false) {
  const { dx, dz } = a
  place(game, a, { x: a.x, z: a.z }, share * a.maxHp)
  a.dx = dx
  a.dz = dz
  emit(game, 'spawn', a.id, a, 'ink', { target: a.id, r: a.scale, ...(called && { heavy: true }) })
}

export function revivals(game: Game, inputs: Record<string, Input>, dt: number) {
  if ((game.phase !== 'playing' && game.phase !== 'break') || game.mode === 'training') return
  const { team, monsters } = ecs(game)
  const duel = game.mode === 'pvp'
  for (const a of team) {
    if (a.hp > 0 || !canRevive(game, a)) continue
    const mates = duel ? team.filter((mate) => allied(game, a, mate)) : team
    if (duel && !mates.some((mate) => mate.hp > 0 || isDropping(mate)))
      a.respawn = Math.min(a.respawn, REVIVE.routed)
    let mx = inputs[a.id]?.mx ?? 0,
      mz = inputs[a.id]?.mz ?? 0
    if (a.bot) {
      const to = nearest(
        a,
        !(a.windup > 0) ? mates : duel ? team.filter((b) => !allied(game, a, b)) : monsters,
      )
      const d = to ? distance(a, to) : 0
      mx = to && d > 1 ? (to.x - a.x) / d : 0
      mz = to && d > 1 ? (to.z - a.z) / d : 0
    }
    crawl(game, a, mx, mz, dt)
    if (!(a.windup > 0)) {
      const wait = duel ? REVIVE.duel : REVIVE.wait[Math.min(REVIVE.wait.length, a.falls ?? 1) - 1]
      a.charge = Math.min(1, a.charge + (dt / wait) * (helped(game, a) ? REVIVE.haste : 1))
      a.ripe = isWhole(a) ? (a.ripe ?? game.time) : undefined
      continue
    }
    a.windup -= dt
    if (a.windup > 0) continue
    rise(game, a, duel ? REVIVE.duelHealth : REVIVE.health, true)
    impact(
      game,
      a,
      {
        owner: a.id,
        spell: 'ink',
        power: REVIVE.power,
        heavy: true,
        charge: 0.6,
        dx: a.dx,
        dz: a.dz,
        spare: true,
      },
      REVIVE.r,
    )
  }
}
