// The top floor. Each of its waves is one of the ways the Maker has of getting
// ink off a page: press it flat, tip it off, wash it off, rub it out. The last
// fight uses all of them, so a boss sends them through the same calls.
//
// They travel as hazards. What each one covers follows from its row alone, so
// clients draw exactly the ground the authority strikes.
import { emit, fracture, hurt } from '../combat.ts'
import { distance, radius } from '../collision.ts'
import { ecs } from '../ecs/world.ts'
import { horde, isBoss } from '../enemies.ts'
import {
  broken,
  RECIPES,
  type Actor,
  type Combatant,
  type Game,
  type Hazard,
  type Point,
  type Spell,
} from '../model.ts'
import { layout } from '../terrain.ts'
import type { BotPlan } from './bosses/kit.ts'
import { rand } from './rules.ts'
import { nearest } from './swarm.ts'
import { might, placeOf } from './tower.ts'
import { falls, ledge, offPage, upright } from './upright.ts'

// The hand behind it all. Nobody by this name is ever on the court, and the
// prefix puts it on the monsters' side.
const HAND = 'mob-page'
export const BLANK = '#ffffff'

export const PRESS = {
  // A plate comes down over the whole page. Only its holes are safe.
  warn: 2.7,
  every: 8.5,
  damage: 44,
  // What it takes off anything of the Maker's own, as a share of full health.
  crush: 0.7,
  // Seconds the plate stays down, for the eye. It strikes once.
  rest: 0.34,
}
export const WASH = {
  warn: 2.3,
  every: 10.5,
  speed: 15,
  // Metres from the middle to where it rises, and the depth of its face.
  from: 21,
  deep: 2.1,
  // Damage a second to whoever is caught in the face of it.
  damage: 22,
  // A house breaks it for this far behind.
  lee: 4.6,
}
export const RUB = {
  warn: 1.7,
  every: 5.2,
  speed: 13,
  from: 18,
  half: 2.6,
  deep: 1.5,
  damage: 25,
}
export const FADE = {
  // Seconds between bites.
  every: 0.5,
  // Share of full health a bite takes from anyone standing on bare paper.
  bite: 0.018,
}
const TUMBLE = { share: 0.24, invuln: 1.1 }

// The holes in each plate, before it is turned. Kept well inside the page.
export const PLATES: readonly (readonly (readonly [x: number, z: number, r: number])[])[] = [
  [
    [5.4, 1.2, 2.3],
    [-4.6, 5, 2.1],
    [-4.2, -5.4, 2.3],
    [4.4, -8, 1.9],
  ],
  [
    [0, 0, 2.2],
    [8.6, 3.4, 2.1],
    [-7.8, 5.6, 2.2],
    [-2.6, -8.6, 2.1],
  ],
  [
    [3.6, 7.4, 2.4],
    [-7.4, -1.4, 2.4],
    [6.4, -5.2, 2.2],
  ],
]
export const plateOf = (h: Pick<Hazard, 'charge'>) =>
  PLATES[Math.min(PLATES.length, Math.max(1, Math.round(h.charge * 10))) - 1]
// A hole in the plate, where it is over the page.
export function hole(h: Pick<Hazard, 'dx' | 'dz'>, [x, z, r]: readonly [number, number, number]) {
  return { x: x * h.dz + z * h.dx, z: z * h.dz - x * h.dx, r }
}
export function spared(h: Pick<Hazard, 'dx' | 'dz' | 'charge'>, p: Point, slack = 0.25) {
  for (const cut of plateOf(h)) {
    const at = hole(h, cut)
    if (Math.hypot(p.x - at.x, p.z - at.z) < at.r + slack) return true
  }
  return false
}

export const isPage = (h: Pick<Hazard, 'kind'>) => h.kind === 'press' || h.kind === 'wash' || h.kind === 'rub'

// How far along its way a wave or an eraser has got. Still waiting is -Infinity.
export function front(h: Pick<Hazard, 'kind' | 'life' | 'duration'>, life = h.life) {
  const { warn, speed, from } = h.kind === 'wash' ? WASH : RUB
  const ran = h.duration - life - h.duration * (warn / (warn + (2 * from) / speed))
  return ran < 0
    ? -Infinity
    : -from + ran * ((2 * from) / (h.duration * (1 - warn / (warn + (2 * from) / speed))))
}

const side = (h: Pick<Hazard, 'x' | 'z' | 'dx' | 'dz'>, p: Point) => (p.x - h.x) * h.dz - (p.z - h.z) * h.dx
const along = (h: Pick<Hazard, 'x' | 'z' | 'dx' | 'dz'>, p: Point) => (p.x - h.x) * h.dx + (p.z - h.z) * h.dz

// Whether something still standing breaks the water for whoever is behind it.
export function sheltered(game: Game, h: Pick<Hazard, 'x' | 'z' | 'dx' | 'dz'>, p: Point) {
  for (const b of layout(game).covers) {
    if (b.holds || broken(game, b)) continue
    const c = Math.abs(Math.cos(b.yaw)),
      s = Math.abs(Math.sin(b.yaw))
    const across = Math.abs(h.dz) * (b.w * c + b.d * s) + Math.abs(h.dx) * (b.w * s + b.d * c)
    const behind = along(h, p) - along(h, b)
    if (behind > 0 && behind < WASH.lee && Math.abs(side(h, p) - side(h, b)) < across / 2 + 0.1) return true
  }
  return false
}

// Difficulty is for the pack. Rivals all meet the same page.
const tier = (game: Game) => (game.mode === 'pvp' ? { windup: 1, damage: 1 } : horde[game.difficulty])
const paced = (game: Game, seconds: number) => seconds * tier(game).windup
const force = (game: Game, base: number) => base * might(game.wave) * tier(game).damage

function send(game: Game, h: Pick<Hazard, 'kind' | 'x' | 'z' | 'dx' | 'dz' | 'r' | 'duration'>, charge = 0) {
  ecs(game).spawnMark({
    ...h,
    id: ++game.seq,
    owner: HAND,
    spell: h.kind === 'wash' ? 'x' : 'ink',
    color: RECIPES[h.kind === 'wash' ? 'x' : 'ink'].color,
    life: h.duration,
    power: 0,
    heavy: true,
    charge,
  })
}
// Call back whatever is on its way.
export function clearPage(game: Game) {
  for (const h of game.hazards) if (isPage(h)) h.life = 0
}
export const busy = (game: Game, kind: Hazard['kind']) => game.hazards.some((h) => h.kind === kind)

export function sendPress(game: Game) {
  const turn = Math.floor(rand(game) * 8) * (Math.PI / 4)
  const plate = 1 + Math.floor(rand(game) * PLATES.length)
  const duration = paced(game, PRESS.warn)
  send(
    game,
    { kind: 'press', x: 0, z: 0, dx: Math.sin(turn), dz: Math.cos(turn), r: 15, duration },
    plate / 10,
  )
}
export function sendWash(game: Game) {
  const turn = Math.floor(rand(game) * 4) * (Math.PI / 2)
  const duration = paced(game, WASH.warn) + (2 * WASH.from) / WASH.speed
  send(game, { kind: 'wash', x: 0, z: 0, dx: Math.sin(turn), dz: Math.cos(turn), r: 16, duration })
}
export function sendRub(game: Game, at: Point) {
  const turn = Math.floor(rand(game) * 4) * (Math.PI / 2)
  const dx = Math.sin(turn),
    dz = Math.cos(turn)
  const duration = paced(game, RUB.warn) + (2 * RUB.from) / RUB.speed
  // Only its row matters. It always starts from the edge of the page.
  const x = Math.abs(dz) > 0.5 ? Math.max(-11, Math.min(11, at.x)) : 0
  const z = Math.abs(dx) > 0.5 ? Math.max(-11, Math.min(11, at.z)) : 0
  send(game, { kind: 'rub', x, z, dx, dz, r: RUB.half, duration })
}

// Each tick of a plate, a wave or an eraser. Combat calls this for its hazards.
export function printed(game: Game, h: Hazard, dt: number) {
  const before = h.life
  // Called back before it got here.
  if (!before) return
  h.life = Math.max(0, h.life - dt)
  if (h.kind === 'press') {
    if (h.life === 0) stampDown(game, h)
    return
  }
  const from = front(h, before),
    to = front(h)
  if (to === -Infinity) return
  if (from === -Infinity)
    emit(game, 'sweep', h.owner, { x: h.x + h.dx * -14, z: h.z + h.dz * -14 }, h.spell, {
      dx: h.dx,
      dz: h.dz,
      r: h.r,
      heavy: true,
    })
  if (h.kind === 'wash') breakOver(game, h, Math.max(from, -WASH.from), to, dt)
  else scrub(game, h, Math.max(from, -RUB.from), to)
}

const mine = (a: Combatant) => a.kind !== 'player' && !isBoss(a.kind) && !(a as Actor).prop

function stampDown(game: Game, h: Hazard) {
  emit(game, 'press', h.owner, h, 'ink', { dx: h.dx, dz: h.dz, r: h.r, charge: h.charge, heavy: true })
  for (const a of ecs(game).bodies) {
    if (a.hp <= 0 || spared(h, a)) continue
    if (a.kind === 'player') {
      if (a.dash > 0) continue
      hurt(game, h.owner, a, force(game, PRESS.damage), 'ink', 0, 0)
      a.stun = Math.max(a.stun, 0.35)
    } else if (mine(a)) {
      // It never minded what else was on the page.
      crush(game, a, PRESS.crush)
      a.stun = Math.max(a.stun, 1)
    }
  }
  for (const b of layout(game).covers)
    if (!broken(game, b) && !spared(h, b, -0.4))
      fracture(game, b, h.owner, 'ink', b.holds ? b.hp : 24, h.dx, h.dz)
}

// The Maker's own creatures get no mercy from it. Whoever hit one last gets the credit.
function crush(game: Game, a: Combatant, share: number) {
  const by = a.launch?.owner ?? ((a as Actor).lastHit || undefined)
  const team = ecs(game).team
  const owner = team.find((p) => p.id === by)?.id ?? nearest(team, a)?.id ?? team[0].id
  hurt(game, owner, a, share * a.maxHp, 'ink', 0, 0, { silent: share >= 1 })
}

function breakOver(game: Game, h: Hazard, from: number, to: number, dt: number) {
  for (const a of ecs(game).bodies) {
    if (a.hp <= 0 || isBoss(a.kind) || (a as Actor).prop) continue
    const at = along(h, a)
    if (at > to || at < to - WASH.deep - (to - from) || a.dash > 0 || sheltered(game, h, a)) continue
    const heavy = a.kind !== 'player' && a.scale > 1.4
    // Somebody who has only just come back gets to find their feet.
    if (game.mode === 'pvp' && a.invuln > 0) continue
    // It carries off whatever it meets.
    const pace = WASH.speed * (heavy ? 0.4 : 0.75)
    a.vx += (h.dx * pace - a.vx) * Math.min(1, 14 * dt)
    a.vz += (h.dz * pace - a.vz) * Math.min(1, 14 * dt)
    a.slow = Math.max(a.slow, 1.8)
    a.burn = 0
    if (a.kind === 'player') {
      a.invuln = 0
      hurt(game, h.owner, a, force(game, WASH.damage) * dt, 'x', h.dx, h.dz, { silent: true })
    }
  }
  // Fires go out, and every house loses something.
  for (const f of ecs(game).fields)
    if (f.kind === 'fire' && along(h, f) <= to && along(h, f) > to - WASH.deep) f.life = f.duration = 0
  for (const b of layout(game).covers) {
    const at = along(h, b)
    if (at > from && at <= to && !broken(game, b))
      fracture(game, b, h.owner, 'x', b.holds ? b.hp : 26, h.dx, h.dz)
  }
}

function scrub(game: Game, h: Hazard, from: number, to: number) {
  for (const a of ecs(game).bodies) {
    if (a.hp <= 0 || a.dash > 0 || isBoss(a.kind) || (a as Actor).prop) continue
    const at = along(h, a),
      off = side(h, a)
    if (at > to + 0.4 || at < to - RUB.deep || Math.abs(off) > RUB.half + radius(a) * 0.6) continue
    const out = off < 0 ? -1 : 1
    if (a.kind === 'player') {
      if (a.invuln > 0) continue
      hurt(game, h.owner, a, force(game, RUB.damage), 'ink', h.dx, h.dz)
      a.invuln = Math.max(a.invuln, 0.5)
    } else if (!a.launch) crush(game, a, 0.35)
    else continue
    // Off to one side, and along.
    a.vx = h.dz * out * 11 + h.dx * 6
    a.vz = -h.dx * out * 11 + h.dz * 6
    a.launch = { owner: h.owner, spell: 'ink', until: game.time + 0.5 }
  }
  // Bare paper behind it.
  const every = 2.2
  if (Math.floor(from / every) === Math.floor(to / every)) return
  const p = { x: h.x + h.dx * (to - 1), z: h.z + h.dz * (to - 1) }
  wipe(game, p, RUB.half * 1.12)
  for (const f of ecs(game).fields) if (distance(f, p) < RUB.half + 0.4) f.life = f.duration = 0
}

export function wipe(game: Game, p: Point, r: number) {
  game.paint.push({
    x: p.x,
    z: p.z,
    r,
    id: ++game.seq,
    owner: HAND,
    spell: 'ink',
    color: BLANK,
    time: game.time,
  })
  if (game.paint.length > 600) game.paint.shift()
}

// Where the page has ink on it, on a one-metre grid. Each stain is laid once,
// in order, so a white one takes away whatever was under it.
const HALF = 18
const SPAN = HALF * 2 + 1
const sheets = new WeakMap<Game, { layout: number; last: number; cells: Uint8Array }>()
export function sheet(game: Game) {
  let s = sheets.get(game)
  if (!s || s.layout !== game.layout)
    sheets.set(game, (s = { layout: game.layout, last: 0, cells: new Uint8Array(SPAN * SPAN) }))
  let i = game.paint.length
  while (i && game.paint[i - 1].id > s.last) i--
  for (; i < game.paint.length; i++) {
    const p = game.paint[i]
    s.last = p.id
    const bare = p.color === BLANK
    // Close to what the splash covers without its loose drops.
    const r = bare ? p.r : Math.max(0.9, p.r * 0.95)
    for (let x = Math.ceil(p.x - r); x <= p.x + r; x++)
      for (let z = Math.ceil(p.z - r); z <= p.z + r; z++)
        if (Math.abs(x) <= HALF && Math.abs(z) <= HALF && (x - p.x) ** 2 + (z - p.z) ** 2 <= r * r)
          s.cells[(x + HALF) * SPAN + z + HALF] = bare ? 0 : 1
  }
  return s.cells
}
export function inked(game: Game, p: Point) {
  const x = Math.round(p.x),
    z = Math.round(p.z)
  return Math.abs(x) <= HALF && Math.abs(z) <= HALF && !!sheet(game)[(x + HALF) * SPAN + z + HALF]
}
// Whether bare paper is eating at this body now.
export const fading = (game: Game, a: Combatant) => a.hp > 0 && isBare(game) && !inked(game, a)
// The fourth act of the last fight is on the same bare paper.
export const BLANKED = 2
export function isBare(game: Game) {
  const place = placeOf(game)
  if (place === 'Clean Sheet') return game.phase !== 'ascend'
  for (const a of game.actors) if (a.maker && a.hp > 0) return a.maker.act === BLANKED
  return false
}
function fade(game: Game, before: number) {
  if (Math.floor(before / FADE.every) === Math.floor(game.time / FADE.every)) return
  const bite = FADE.bite * horde[game.difficulty].damage
  for (const a of ecs(game).team) {
    if (a.hp <= 0 || a.invuln > 0 || inked(game, a)) continue
    // It wears a fighter down to nearly nothing. Something else has to finish it.
    const power = Math.min(bite * a.maxHp, a.hp - 1)
    if (power > 0) hurt(game, HAND, a, power, 'ink', 0, 0, { silent: true })
  }
  // Your ink is no friend of theirs.
  for (const a of ecs(game).monsters)
    if (mine(a) && a.hp > 0 && inked(game, a)) a.exposed = Math.max(a.exposed ?? 0, FADE.every * 1.6)
}

// Take every ledge on this page away, or print them all again.
export function fold(game: Game, away: boolean) {
  for (const b of layout(game).covers) game.damage[b.id] = away ? b.hp : 0
}

// Open the page. Runs as its court is laid.
export function openPage(game: Game) {
  // Something to stand on, or a team of three would start by dying.
  if (placeOf(game) === 'Clean Sheet') splash(game, { x: 0, z: 0 }, 3.4)
  // The last page is open ground until it is stood on its edge.
  if (placeOf(game) === 'Final Proof') fold(game, true)
}
export function splash(game: Game, p: Point, r: number, dye?: Spell) {
  const spells = ['x', 'b', 'y', 'a'] as const
  const spell = dye ?? spells[Math.floor(rand(game) * 4)]
  const { x, z } = p
  game.paint.push({
    x,
    z,
    r,
    id: ++game.seq,
    owner: 'page',
    spell,
    color: RECIPES[spell].color,
    time: game.time,
  })
}

// Whoever has left the page. It kills what the Maker made, and tosses a fighter back.
function tumble(game: Game) {
  for (const a of ecs(game).bodies) {
    if (a.hp <= 0 || !falls(a) || !offPage(a)) continue
    if (a.kind !== 'player') {
      crush(game, a, 9)
      continue
    }
    emit(game, 'tumble', a.id, { x: Math.max(-15, Math.min(15, a.x)), z: Math.min(14, a.z) }, 'ink', {
      target: a.id,
      r: 1.4,
    })
    a.invuln = 0
    hurt(game, HAND, a, TUMBLE.share * a.maxHp * Math.min(1.2, tier(game).damage), 'ink', 0, -1)
    a.x = Math.max(-6, Math.min(6, a.x * 0.4))
    // Not back over the hole they may have come through.
    if (game.mode === 'pvp' && Math.abs(a.x) < 3) a.x = a.x < 0 ? -3 : 3
    a.z = -5
    a.vx = a.vz = a.dash = 0
    a.launch = undefined
    a.invuln = TUMBLE.invuln
  }
}

// A torn ledge is printed again after a while, once nobody is in its way.
const MENDS = 7
function reprint(game: Game, before: number) {
  // Rivals are harder on a page than a party is.
  const every = game.mode === 'pvp' ? MENDS / 2 : MENDS
  if (Math.floor(before / every) === Math.floor(game.time / every)) return
  const bodies = ecs(game).bodies
  for (const b of layout(game).covers) {
    // Props look after themselves. See restock.
    if (b.holds || !broken(game, b)) continue
    if (
      bodies.some((a) => a.hp > 0 && Math.abs(a.x - b.x) < b.w / 2 + 1 && Math.abs(a.z - b.z) < b.d / 2 + 1)
    )
      continue
    game.damage[b.id] = 0
    return
  }
}

const due = (game: Game, before: number, every: number) => {
  const step = paced(game, every)
  return Math.floor(before / step) !== Math.floor(game.time / step)
}

export function crown(game: Game, _dt: number, before: number) {
  if (game.phase !== 'playing') return
  const place = placeOf(game)
  if (upright(game)) tumble(game)
  // Rivals on High Water need somewhere to hide for as long as the waves come.
  if (upright(game) || (game.mode === 'pvp' && place === 'High Water')) reprint(game, before)
  if (isBare(game)) fade(game, before)
  // Nothing more is sent at a page that is already won.
  if (game.mode === 'horde' && !game.remaining && !ecs(game).monsters.some((a) => a.hp > 0)) return
  if (place === 'Crown Press') {
    if (due(game, before, PRESS.every)) sendPress(game)
  } else if (place === 'High Water') {
    if (due(game, before, WASH.every)) sendWash(game)
  } else if (place === 'Clean Sheet' && due(game, before, RUB.every)) {
    const team = ecs(game).team.filter((a) => a.hp > 0)
    if (team.length) sendRub(game, team[Math.floor(rand(game) * team.length)])
  }
}

// Whether this will strike `p` within `soon` seconds, for whoever can dash.
export function fallsOn(game: Game, h: Hazard, p: Point, soon: number) {
  if (h.kind === 'press') return h.life < soon && !spared(h, p)
  const at = along(h, p),
    to = front(h, h.life - soon)
  if (to === -Infinity || at > to || at < to - 6) return false
  return h.kind === 'wash' ? !sheltered(game, h, p) : Math.abs(side(h, p)) < RUB.half + 0.6
}

const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
function go(x: number, z: number, dash = false) {
  spot.x = x
  spot.z = z
  plan.move = spot
  plan.dash = dash
  return plan
}
// What a team bot does about the page. It comes before whatever else it is doing.
export function pagePlan(game: Game, a: Actor): BotPlan | undefined {
  if (game.phase !== 'playing') return
  for (const h of game.hazards) {
    if (h.kind === 'press') {
      if (spared(h, a, -0.7)) return go(a.x, a.z)
      let best = Infinity
      for (const cut of plateOf(h)) {
        const at = hole(h, cut)
        const d = distance(a, at)
        if (d >= best) continue
        best = d
        go(at.x, at.z, d > h.life * 6 + 1)
      }
      return plan
    }
    if (h.kind === 'wash') {
      if (along(h, a) < front(h) - WASH.deep) continue
      if (sheltered(game, h, a)) return go(a.x, a.z)
      // Too late for a house. A dash into its face comes out behind it.
      if (fallsOn(game, h, a, 0.1)) return go(a.x - h.dx * 5, a.z - h.dz * 5, true)
      let best = Infinity
      for (const b of layout(game).covers) {
        if (broken(game, b) || b.holds) continue
        const back = (b.w + b.d) / 4 + 1
        const x = b.x + h.dx * back,
          z = b.z + h.dz * back
        const d = Math.hypot(x - a.x, z - a.z)
        if (d >= best) continue
        best = d
        go(x, z)
      }
      if (best < Infinity) return plan
    }
    if (h.kind === 'rub' && along(h, a) > front(h) - 1 && Math.abs(side(h, a)) < RUB.half + 1) {
      const out = side(h, a) < 0 ? -1 : 1
      return go(a.x + h.dz * out * 4, a.z - h.dx * out * 4, fallsOn(game, h, a, 0.3))
    }
  }
  if (upright(game)) {
    // Falling with nothing below: make for the nearest ledge that is.
    if (a.vz > 1 && !ledge(game, a)) {
      let best = Infinity
      for (const b of layout(game).covers) {
        if (broken(game, b) || b.z < a.z) continue
        const gap = Math.max(0, Math.abs(a.x - b.x) - b.w / 2)
        if (gap >= best) continue
        best = gap
        go(b.x, a.z > 8 ? b.z - 6 : a.z, a.z > 6 && gap > 0.5)
      }
      if (best > 0 && best < Infinity) return plan
    }
    if (Math.abs(a.x) > 12) return go(0, a.z)
    return
  }
  // An open Maker is worth a few steps over bare paper, and so is a hand to get out from under.
  const urgent = (b: Actor) => b.maker?.lean || (b.prop && b.y > 0.5 && distance(a, b) < 5)
  if (isBare(game) && !inked(game, a) && !game.actors.some(urgent)) {
    let best = 9
    const cells = sheet(game)
    for (let x = -14; x <= 14; x++)
      for (let z = -14; z <= 14; z++) {
        if (!cells[(x + HALF) * SPAN + z + HALF]) continue
        const d = Math.hypot(x - a.x, z - a.z)
        if (d >= best) continue
        best = d
        go(x, z)
      }
    if (best < 9) return plan
  }
}
