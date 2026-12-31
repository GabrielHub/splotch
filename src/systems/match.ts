import { allied, assign, crewsOf, goal, rankCrews } from '../crews.ts'
import { DRILL, enemies, enemyArmor, enemyHp, horde, isBoss, type EnemyKind } from '../enemies.ts'
import {
  PVP_TIME,
  vitality,
  type Game,
  type Actor,
  type Kind,
  type Mode,
  type Point,
  type Player,
  type Difficulty,
  broken,
} from '../model.ts'
import { ecs } from '../ecs/world.ts'
import { ground, hasContactMeta, contactMeta, distance, confine, noteSubsidence } from '../collision.ts'
import { activeIn, clampTarget, homeX, homeZ, layout, tileAt } from '../terrain.ts'
import { emit } from '../combat.ts'
import { MANA, rivals, rand } from './rules.ts'
import { equipBrood, strays } from './swarm.ts'
import { openPage } from './crown.ts'
import { HATCHES, perch, upright } from './upright.ts'
import { equipBoss } from './bosses/index.ts'
import { isDropping, rise } from './revive.ts'
import { COIN, lean, LEAN, settleUp, toss } from './coins.ts'
import { layers } from './layers.ts'
import { restock, STOCK } from './props.ts'
import { illuminate, lightUp, trim } from './lamps.ts'
import { STAGES, debut } from './stages.ts'
import { NO_CARD, CARD_IDS, mods, type CardId } from './cards.ts'
import { LEVER, openDraft, REVEAL, vote } from './chests.ts'
import { lasting } from './boons.ts'
import {
  BOARDING,
  bossFall,
  moveSeconds,
  RIDE,
  RUN_WAVES,
  onDeck,
  floorOf,
  placeOf,
  courtSeed,
  introSeconds,
  isBossWave,
  turnsTo,
  waveInFloor,
  type Place,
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
    combo: undefined,
    comboUntil: undefined,
    buffered: undefined,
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
function safest(game: Game, r: number, guardian = false, from?: Actor): Point {
  // Down from the top of the page, onto whatever is under it. A rival comes back
  // as far from the others as the page allows.
  if (from && upright(game)) {
    const foes = ecs(game).team.filter((b) => b.hp > 0 && !allied(game, from, b))
    const room = (p: Point) => Math.min(...foes.map((b) => distance(b, p)))
    return { ...HATCHES.toSorted((p, q) => room(q) - room(p) || Math.abs(p.x) - Math.abs(q.x))[0] }
  }
  if (upright(game)) return { x: (rand(game) - 0.5) * (r > 10 ? 20 : 7), z: r > 10 ? -13 : -6 }
  let p: Point = { x: 0, z: 0 },
    best = -Infinity
  const { floors, structMeta, blocks, walls, pages } = layout(game)
  const damage = game.damage
  const solid = ecs(game).solid
  const start = Math.floor(rand(game) * floors.length)
  for (let i = 0; i < floors.length; i++) {
    const candidate = floors[(start + i) % floors.length]
    const radial = Math.sqrt(candidate.x * candidate.x + candidate.z * candidate.z)
    if (r > 10 ? radial < 10 : Math.abs(radial - r) > 1.25) continue
    if (candidate.gate !== undefined && !activeIn(game, blocks, candidate)) continue
    // Nobody comes back with their heels over a fold.
    if (
      from &&
      pages &&
      Math.min(Math.abs(homeX(candidate) - pages.x), Math.abs(homeZ(candidate) - pages.z)) < 1.5
    )
      continue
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
      if (a.hp <= 0 || (from && a.kind === 'player' && allied(game, from, a as Actor))) continue
      const d = distance(candidate, a)
      const weighted = a.kind === 'player' ? d : 2 * d
      if (weighted < gap) gap = weighted
    }
    // Prefer a clear landing just inside the gate, away from the party.
    const score =
      (gap < 14 ? gap : 14) +
      rand(game) * 3 -
      (guardian && walls[2] ? distance(candidate, walls[2]) * 0.87 : 0)
    if (score > best) {
      best = score
      p = { x: candidate.x, z: candidate.z }
    }
  }
  return p
}

// This spot, or the nearest stone to it with nothing standing on it.
function openGround(game: Game, p: Point): Point {
  const { floors, structMeta, blocks } = layout(game)
  // Props are set down afterwards, around whoever is standing there.
  const open = (at: Point) =>
    !structMeta.some((m) => {
      const b = m.block
      return !b.holds && !b.blank && !broken(game, b) && hasContactMeta(at, 0.6, m)
    })
  if (tileAt(game, p) && open(p)) return { x: p.x, z: p.z }
  let best: Point = { x: 0, z: 0 },
    gap = Infinity
  for (const at of floors) {
    const d = distance(at, p)
    if (d >= gap || !activeIn(game, blocks, at) || !open(at)) continue
    gap = d
    best = { x: at.x, z: at.z }
  }
  return best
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
        ? safest(game, 8.75, false, a)
        : safest(game, 2)
  place(game, a, pos, a.maxHp)
  emit(game, 'spawn', a.id, a, 'ink', { target: a.id, r: a.scale })
}

// Reset movement and casting on the registered fighter, retaining identity,
// equipment and scores. Only a respawn restores all health.
export function place(game: Game, a: Actor, pos: Point, hp: number) {
  const { id, name, role, skin, bot, kind, maxHp, kills, deaths, damage, casts } = a
  Object.assign(a, actor({ id, name, role, skin, bot }, pos, kind, maxHp), {
    y: ground(game, pos),
    scale: kind === 'player' ? mods(game).giant : a.scale,
    hp,
    kills,
    deaths,
    damage,
    casts,
    again: undefined,
    launch: undefined,
    backlashUntil: undefined,
    lock: undefined,
    range: undefined,
    invuln: kind === 'player' ? 1.5 : 0,
    // Getting knocked out is no way to fill a purse.
    ...(game.mode === 'pvp' && lean(game) && { mana: LEAN.start }),
  })
}

// Swarm practice stands outside the tower, with Monolith's own crowd.
const stageOf = (game: Game) => STAGES[placeOf(game) ?? 'Floodgate']

function spawn(game: Game, openingSlot?: number) {
  const wave = game.wave
  const n = rand(game)
  // Caps keep a random run from filling the court with one pattern, root and stun casters most of all.
  const pack = ecs(game).monsters.filter((a) => a.hp > 0)
  const cap = game.difficulty === 'hard' ? 3 : 2
  const can = (kind: Kind, n: number) => pack.filter((p) => p.kind === kind).length < n
  const stage = stageOf(game)
  const at = waveInFloor(wave)
  let kind: EnemyKind = stage.lead
  if (openingSlot === 0 && game.practiceBoss) kind = 'monolith'
  else if (openingSlot === 0 && isBossWave(wave)) kind = stage.boss
  else if (openingSlot === 0 && at === 1) kind = stage.lead
  else if (openingSlot === 1 && !isBossWave(wave) && debut(stage, at)) kind = debut(stage, at)!
  else {
    // The plainest resident has no cap, so a full court always has a next arrival.
    const [plain] = stage.residents
    let total = 0
    for (const r of stage.residents) if (at >= r.from) total += r.weight
    let pick = n * total
    kind = plain.kind
    for (const r of stage.residents) {
      if (at < r.from) continue
      pick -= r.weight
      if (pick < 0) {
        if (r === plain || can(r.kind, cap - (r.fewer ?? 0))) kind = r.kind
        break
      }
    }
  }
  const p = game.practiceBoss ? { x: 0, z: -6.5 } : safest(game, 13.8, isBoss(kind))
  spawnFoe(game, kind, p, 0.32 + 0.18 * pack.length)
  game.remaining--
}

// A guardian is broad. Stand it clear of the gates, so no part of it starts
// inside one. Cover in its way is crushed when it lands. Penny needs its safes
// standing, so it keeps clear of those too.
const BROAD = 3.8
function clear(game: Game, foe: Actor) {
  const { structMeta, blocks } = layout(game)
  const gates = structMeta.filter(
    (m) =>
      (m.block.kind === 'wall' || (foe.kind === 'piggy' && m.block.kind === 'cover')) &&
      !broken(game, m.block) &&
      activeIn(game, blocks, m.block),
  )
  for (let i = 0; i < 12; i++) {
    let held = false
    for (const m of gates) {
      const hit = contactMeta(foe, foe.kind === 'monolith' ? 4.7 : BROAD, m)
      if (!hit) continue
      held ||= hit.depth > 0.05
      foe.x += hit.x * hit.depth
      foe.z += hit.z * hit.depth
    }
    confine(game, foe)
    if (!held) return
    // Between a gate and the edge there is no room, so come further in.
    const d = Math.hypot(foe.x, foe.z) || 1
    foe.x -= (foe.x / d) * 0.6
    foe.z -= (foe.z / d) * 0.6
  }
}

// A kind arrives with the health and plating of this wave and team, and
// with any capability its entry carries, such as Monolith's brood. The dev
// lab spawns through here too. It draws nothing from the match generator.
export function spawnFoe(game: Game, kind: EnemyKind, p: Point, cooldown: number) {
  const species = enemies[kind]
  const count = ecs(game).team.length
  const scale = horde[game.difficulty].hp * (game.practiceBoss ? DRILL : 1)
  // A Misprint is a bad copy of somebody on the team.
  const team = ecs(game).team
  const twin = 'mimic' in species ? team[(game.seq + 1) % team.length] : undefined
  const look = twin && {
    role: twin.role,
    skin: twin.skin,
    face: twin.face,
    avatar: twin.avatar,
    gear: twin.gear,
    accessory: twin.accessory,
    weapon: twin.weapon,
    tint: twin.tint,
    finish: twin.finish,
    charm: twin.charm,
  }
  const { plating } = mods(game)
  const foe = actor(
    { id: 'mob-' + ++game.seq, role: species.role, skin: 0, ...look, bot: true, name: species.name },
    p,
    kind,
    Math.round(enemyHp(kind, game.wave, count) * scale),
  )
  if (isBoss(kind)) {
    confine(game, foe)
    clear(game, foe)
  }
  foe.y = ground(game, foe)
  foe.armor = foe.maxArmor = Math.round(enemyArmor(kind, game.wave, count) * scale + plating * foe.maxHp)
  foe.cooldown = isBoss(kind) ? 0 : cooldown
  ecs(game).spawnFighter(foe)
  if ('brood' in species) equipBrood(game, foe)
  equipBoss(game, foe)
  emit(game, 'spawn', foe.id, foe, 'ink', { target: foe.id, r: foe.scale })
  return foe
}

// A Drip finished plainly splashes into Smudges before the wave is counted.
// A reaction boils it away whole.
export function spills(game: Game) {
  const monsters = ecs(game).monsters
  for (let i = monsters.length - 1; i >= 0; i--) {
    const a = monsters[i]
    if (a.hp > 0 || a.boiled) continue
    const species = enemies[a.kind as EnemyKind]
    if (!('splits' in species)) continue
    a.boiled = true
    const { count, hp } = species.splits
    for (let j = 0; j < count; j++) {
      const side = (j - (count - 1) / 2) * 1.3
      const p = clampTarget(game, { x: a.x + a.dz * side, z: a.z - a.dx * side })
      const bead = spawnFoe(game, 'grunt', p, 0.7)
      bead.hp = bead.maxHp = Math.max(1, Math.round(bead.maxHp * hp))
    }
  }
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
function waveSize(wave: number, players: number, difficulty: Difficulty) {
  const f = floorOf(wave)
  const scale = (1 + 0.57 * (players - 1)) * horde[difficulty].pack
  return isBossWave(wave)
    ? 1 + Math.max(2, Math.round((1.5 + 0.42 * f) * scale))
    : Math.round((8 + 2 * waveInFloor(wave) + 1.5 * (f - 1)) * scale)
}

const seat = (i: number, count: number) => polar((i * PI2) / count, 2)

function ride(game: Game, dt: number) {
  const team = ecs(game).team
  game.timer -= dt
  const left = game.timer - (moveSeconds(game.wave) - BOARDING)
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
    if (!lost || Math.hypot(tile.x, tile.z) >= 5) continue
    game.damage[tile.id] = Math.max(0, lost - tile.hp * dt)
    noteSubsidence(game, tile)
  }
  if (game.timer <= 0) newWave(game)
}

// Rivals face each other until the round is called. Nobody gets a free shot.
// A stage with a trick to it leaves time to look around.
export const STANDOFF = 1.5
export const ARRIVAL = 2.8
export function standoff(game: Game) {
  game.phase = 'intro'
  game.timer = game.venue ? ARRIVAL : STANDOFF
  return game
}

function newWave(game: Game) {
  game.wave++
  const world = ecs(game)
  const count = world.team.length
  const seed = courtSeed(game.runSeed, game.wave)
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
      a.falls = 0
      if (riding) Object.assign(a, { dx, dz })
    })
    if (riding) emit(game, 'impact', '', { x: 0, z: 0 }, 'ink', { heavy: true, r: 3.5, charge: 1 })
    openPage(game)
  }
  // The Counting House takes your purse at the door, and its boss takes it again.
  if (lean(game) && (isBossWave(game.wave) || waveInFloor(game.wave) === 1))
    for (const a of world.team) a.mana = LEAN.start
  // Before the pack arrives, so nobody lands on one.
  layers(game)
  restock(game)
  trim(game)
  const intro =
    !game.practiceBoss && (isBossWave(game.wave) || waveInFloor(game.wave) === 1 || turnsTo(game.wave))
  game.phase = intro ? 'intro' : 'playing'
  game.timer = intro ? introSeconds(game.wave) : 0
  const boss = isBossWave(game.wave) || !!game.practiceBoss
  const tier = horde[game.difficulty]
  game.remaining = game.practiceBoss ? 1 : waveSize(game.wave, count, game.difficulty)
  emit(game, 'wave', '', { x: 0, z: 0 }, 'ink', { value: game.wave })
  const pack = Math.min(game.remaining, boss ? 2 : game.difficulty === 'easy' ? count + 1 : count + 2)
  for (let i = 0; i < pack; i++) spawn(game, i)
  const loose = stageOf(game).strays
  if (loose && !boss && waveInFloor(game.wave) >= loose.from)
    strays(game, Math.round(loose.count * tier.pack))
  if (mods(game).bounty && !game.practiceBoss) spawnElite(game)
  game.nextSpawn = game.time + 1.6 * tier.spawn
  return intro
}

function start(
  mode: Mode,
  roster: Player[],
  seed: number,
  difficulty: Difficulty,
  { practiceBoss = false, venue }: { practiceBoss?: boolean; venue?: Place } = {},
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
    ...(mode === 'pvp' && venue && { venue }),
    seq: 0,
    remaining: 0,
    nextSpawn: 0,
  }
  // Teammates start side by side.
  const crews = mode === 'pvp' ? assign(roster) : undefined
  const line = roster.map((_, i) => i)
  if (crews && new Set(crews).size < roster.length) line.sort((a, b) => crews[a] - crews[b] || a - b)
  roster.forEach((player, i) => {
    const start = polar(
      (line.indexOf(i) * PI2) / roster.length,
      mode === 'pvp' ? 8.5 : mode === 'training' ? 3.1 : 2,
    )
    const p = actor(player, start)
    if (crews) {
      p.crew = crews[i]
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
  else if (game.venue) settleIn(game)
  return game
}

// How far round the ring of starting places somebody was put.
const turnOf = (p: Point) => (Math.atan2(p.x, p.z) + PI2) % PI2
// Rivals meet on a stage that has just been swept: its props stand, its lamps
// burn, and nobody starts inside a wall or beside something that goes off.
function settleIn(game: Game) {
  const { team } = ecs(game)
  const edge = upright(game)
  // Around the court they stand by color, and `line` keeps that order on the page.
  const line = [...team].sort((a, b) => turnOf(a) - turnOf(b))
  for (const a of team) {
    const p = edge ? perch(line.indexOf(a), team.length) : openGround(game, a)
    const d = Math.hypot(p.x, p.z) || 1
    Object.assign(a, { y: ground(game, p) }, p, { dx: -p.x / d, dz: -p.z / d })
    if (lean(game)) a.mana = LEAN.start
  }
  layers(game)
  restock(game, STOCK, 2)
  lightUp(game)
  // Something to race for, as far from one as from another.
  if (lean(game))
    for (let i = 0; i < COIN.ante; i++)
      toss(game, { x: 0, z: 0 }, (i * PI2) / COIN.ante + rand(game), i ? 1.6 : 0.2)
}

export function createGame(
  mode: Mode,
  roster: Player[],
  seed = 1,
  difficulty: Difficulty = 'normal',
  venue?: Place,
) {
  return start(mode, roster, seed, difficulty, { venue })
}

export function createBossPractice(player: Player, seed = 1, difficulty: Difficulty = 'normal') {
  return start('horde', [player], seed, difficulty, { practiceBoss: true })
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
    if (a.hp <= 0 && a.respawn > 0 && !isDropping(a) && (a.respawn -= dt) <= 0) respawn(game, a)
  }
}

// The top floor has no quiet at all, so its pages give back more.
const BREAK = { seconds: 3.5, heal: 0.27, page: 0.4 }
const FLOOR_HEAL = 0.6
// Without a rest between waves the fallen still get up, at this much health.
const RALLY = 0.5

// The team takes a card for the rest of the run. Its size follows at once. The
// lab grants through here too.
export function takeCard(game: Game, card: CardId, at: Point = { x: 0, z: 0 }) {
  if (game.cards.includes(card)) return
  game.cards = [...game.cards, card]
  const { giant } = mods(game)
  for (const a of ecs(game).team) a.scale = giant
  emit(game, 'draft', '', at, 'ink', { value: CARD_IDS.indexOf(card) })
}

// The quiet after a boss: a vote, the chest that won it, then the climb.
function choose(game: Game, dt: number) {
  const { humans, rivals } = ecs(game)
  const draft = game.draft!
  if (draft.won === undefined) {
    const won = vote(game, humans, rivals, dt)
    if (won === undefined) return
    draft.won = won
    game.timer = REVEAL[won]
    if (won === LEVER) emit(game, 'draft', '', draft.spots[won], 'ink', { value: NO_CARD })
    else takeCard(game, draft.offer[won], draft.spots[won])
    return
  }
  game.timer -= dt
  if (game.timer > 0) return
  game.draft = undefined
  game.phase = 'ascend'
  game.timer = RIDE
  emit(game, 'impact', '', { x: 0, z: 0 }, 'ink', { heavy: true, r: 2.6, charge: 0.5 })
}

// Whatever came with a boss goes when it does, so its fall is the end of the
// fight. Nobody is credited for these.
function rout(game: Game) {
  const world = ecs(game)
  for (const foes of [world.monsters, world.swarm])
    for (let i = 0; i < foes.length; i++) {
      const a = foes[i]
      if (a.hp <= 0) continue
      a.hp = 0
      if (a.kind === 'roach') world.destroy(a)
      else emit(game, 'death', a.id, a, 'ink', { target: a.id, y: a.y, r: a.scale * 2 })
    }
  world.flush()
}

export function objectives(game: Game, dt: number) {
  const world = ecs(game)
  const team = world.team
  if (game.mode === 'pvp') {
    game.timer = Math.max(0, game.timer - dt)
    let won = game.timer <= 0
    if (!won) {
      const enough = goal(game)
      won = crewsOf(game).some((c) => c.kills >= enough)
    }
    if (won && !game.hitStop) {
      game.phase = 'over'
      const rank = (a: Actor, b: Actor) => b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage
      const [lead, next] = crewsOf(game).sort(rankCrews)
      game.winner = !lead || (next && rankCrews(lead, next) === 0) ? null : lead.members.toSorted(rank)[0].id
    }
  }
  if (game.mode === 'horde') {
    let anyAlive = false
    for (let i = 0; i < team.length; i++)
      if (team[i].hp > 0 || isDropping(team[i])) {
        anyAlive = true
        break
      }
    if (
      game.phase === 'playing' &&
      (game.practiceBoss || isBossWave(game.wave)) &&
      !game.timer &&
      !world.monsters.some((a) => isBoss(a.kind) && a.hp > 0)
    ) {
      game.remaining = 0
      rout(game)
    }
    if (!anyAlive) game.phase = 'over'
    else if (game.phase === 'draft') {
      choose(game, dt)
    } else if (game.phase === 'ascend') {
      ride(game, dt)
    } else if (game.phase === 'playing' && game.remaining === 0) {
      // Monsters and roaches hold the wave. A boss's props do not.
      let foeAlive = false
      for (const foes of [world.monsters, world.swarm])
        for (let i = 0; i < foes.length && !foeAlive; i++) foeAlive = foes[i].hp > 0
      if (!foeAlive) {
        // Nobody is asked anything until the boss has finished falling.
        if (isBossWave(game.wave) || game.practiceBoss) {
          if (!game.timer) {
            game.timer = bossFall(game.wave)
            illuminate(game)
            world.clearSpells()
            // The run is safe from here. A lingering burn can't take it back.
            for (const a of team) {
              a.burn = 0
              a.fieldHeat = undefined
              a.invuln = Math.max(a.invuln, game.timer)
            }
            return
          }
          game.timer = Math.max(0, game.timer - dt)
          if (game.timer) return
        }
        // Clearing the top floor, like finishing practice, reads as a win.
        if (game.practiceBoss || game.wave >= RUN_WAVES) {
          game.phase = 'over'
          game.winner = team[0].id
          return
        }
        const cleared = isBossWave(game.wave)
        if (cleared) openDraft(game)
        else if (turnsTo(game.wave + 1)) {
          // No rest at the top. The page is already coming up.
          game.phase = 'ascend'
          game.timer = moveSeconds(game.wave)
        } else {
          game.phase = 'break'
          game.timer = BREAK.seconds
        }
        const { rest } = mods(game)
        settleUp(game)
        world.clearSpells(cleared ? undefined : (f) => lasting(game, f))
        const poor = lean(game) && !cleared
        for (let i = 0; i < team.length; i++) {
          const a = team[i]
          const purse = a.hp > 0 ? Math.max(a.mana, LEAN.start) : LEAN.start
          if (a.hp <= 0) rise(game, a, !cleared && !rest ? RALLY : 1)
          else
            a.hp = Math.min(
              a.maxHp,
              a.hp +
                (cleared ? FLOOR_HEAL : (turnsTo(game.wave + 1) ? BREAK.page : BREAK.heal) * rest) * a.maxHp,
            )
          a.mana = poor ? purse : MANA.max
          a.burn = 0
          a.fieldHeat = undefined
          if (cleared || game.phase === 'ascend') {
            a.launch = a.tap = a.dashRequest = undefined
            a.attack = null
            a.charge = a.dash = a.slow = a.root = a.stun = 0
          }
        }
      }
    }
  }
}
