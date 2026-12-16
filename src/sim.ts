import {
  ARENA_RADIUS,
  ELEMENTS,
  PVP_KILLS,
  PVP_TIME,
  broken,
  idle,
  recipe,
  type Actor,
  type Element,
  type Game,
  type Input,
  type Kind,
  type Mode,
  type Player,
  type Point,
} from './model.ts'
import { cast, emit, fracture, hurt, monsterCast, opposed, projectiles, tickPaint } from './combat.ts'
import { contact, covers, distance, ground, obstacle, radius, wallAt } from './collision.ts'

const HP = { mage: 120, ranger: 106, warrior: 170 }
const SPEED = { mage: 6.8, ranger: 7.5, warrior: 7.1 }
const SCALE = { player: 1, grunt: 0.85, gunner: 0.9, brute: 1.28, boss: 1.8 }
const PI2 = Math.PI * 2
function rand(game: Game) {
  game.seed = (Math.imul(game.seed, 1664525) + 1013904223) >>> 0
  return game.seed / 4294967296
}
function polar(angle: number, r: number): Point {
  return { x: r * Math.sin(angle), z: r * Math.cos(angle) }
}
function actor(player: Player, p: Point, kind: Kind = 'player', hp = HP[player.role]): Actor {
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
    hp,
    maxHp: hp,
    kills: 0,
    deaths: 0,
    damage: 0,
    casts: 0,
    respawn: 0,
    invuln: 0,
    dash: 0,
    dashCd: 0,
    attack: null,
    charge: 0,
    cooldown: 0,
    queue: [],
    cancelled: false,
    windup: 0,
    burn: 0,
    slow: 0,
    root: 0,
    stun: 0,
    burnBy: '',
    lastHit: '',
    lastHitAt: -10,
  }
}
const players = (game: Game) => game.actors.filter((a) => a.kind === 'player')

function safest(game: Game, r: number): Point {
  let p = polar(0, r),
    best = -Infinity
  const start = rand(game) * PI2
  for (let i = 0; i < 14; i++) {
    const candidate = polar(start + (i * PI2) / 14, r)
    let gap = 30
    for (const a of game.actors) {
      if (a.hp <= 0) continue
      const d = distance(candidate, a)
      gap = Math.min(gap, a.kind === 'player' ? d : 2 * d)
    }
    const score = gap + rand(game) * 2
    if (score > best) {
      best = score
      p = candidate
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
    invuln: kind === 'player' ? 1.5 : 0,
  })
  emit(game, 'spawn', a.id, a, 'ink', { target: a.id, r: a.scale })
}

function spawn(game: Game, boss = false) {
  const wave = game.wave
  const count = players(game).length
  const n = rand(game)
  const kind = boss ? 'boss' : wave >= 2 && n < 0.18 ? 'brute' : wave >= 2 && n < 0.47 ? 'gunner' : 'grunt'
  const names = {
    grunt: 'Smudge',
    gunner: 'Spit',
    brute: 'Blot',
    boss: wave % 6 === 0 ? 'Overprint' : 'Monolith',
  }
  const hp =
    kind === 'boss'
      ? Math.round((300 + wave * 30) * (1 + 0.7 * (count - 1)))
      : Math.round({ grunt: 34, brute: 85, gunner: 31 }[kind] * (1 + 0.055 * (wave - 1)))
  const p = safest(game, 13.8)
  const foe = actor(
    {
      id: 'mob-' + ++game.seq,
      role: kind === 'gunner' ? 'ranger' : 'warrior',
      bot: true,
      name: names[kind],
      skin: 0,
    },
    p,
    kind,
    hp,
  )
  foe.y = ground(game, p)
  game.actors.push(foe)
  game.remaining--
  emit(game, 'spawn', foe.id, p, 'ink', { target: foe.id, r: foe.scale })
}

function newWave(game: Game) {
  game.phase = 'playing'
  game.timer = 0
  game.wave++
  const count = players(game).length
  const boss = game.wave % 3 === 0
  game.remaining = Math.round((boss ? 4 + game.wave : 5 + game.wave * 1.8) * (1 + 0.57 * (count - 1)))
  emit(game, 'wave', '', { x: 0, z: 0 }, 'ink', { value: game.wave })
  const pack = Math.min(game.remaining, boss ? count + 1 : count + 2)
  for (let i = 0; i < pack; i++) spawn(game, boss && i === 0)
  game.nextSpawn = game.time + 1.6
}

export function createGame(mode: Mode, roster: Player[], seed = 1): Game {
  const game: Game = {
    mode,
    phase: 'playing',
    time: 0,
    timer: mode === 'pvp' ? PVP_TIME : 0,
    wave: 0,
    winner: null,
    actors: [],
    projectiles: [],
    events: [],
    damage: {},
    paint: [],
    seed,
    seq: 0,
    remaining: 0,
    nextSpawn: 0,
  }
  roster.forEach((player, i) => {
    const start = polar((i * PI2) / roster.length, mode === 'pvp' ? 8.5 : mode === 'training' ? 3.1 : 2)
    const p = actor(player, start)
    if (mode === 'pvp') p.invuln = 0.6
    game.actors.push(p)
  })
  if (mode === 'training') {
    for (const [i, p] of dummyPositions.entries()) {
      game.actors.push(actor({ id: 'dummy-' + i, name: 'Target', role: 'warrior', skin: 0 }, p, 'grunt', 72))
    }
  }
  if (mode === 'horde') newWave(game)
  return game
}

function targetFor(game: Game, a: Actor, ax = 0, az = 0) {
  let best = Infinity,
    target: Actor | undefined
  const aim = Math.hypot(ax, az)
  for (const other of game.actors) {
    if (!opposed(game, a.id, other)) continue
    const d = distance(a, other)
    if (d < 0.001) continue
    const dot = aim > 0 ? (ax * (other.x - a.x) + az * (other.z - a.z)) / (d * aim) : 1
    if (dot < (a.role === 'warrior' ? 0.91 : 0.989)) continue
    const coverPenalty = obstacle(game, a, other) ? 9 : 0
    const score = d + coverPenalty + (1 - dot) * 200
    if (score < best) {
      best = score
      target = other
    }
  }
  return target
}

function look(a: Actor, dx: number, dz: number) {
  const d = Math.hypot(dx, dz)
  if (d > 0.001) {
    a.dx = dx / d
    a.dz = dz / d
  }
}
function walk(a: Actor, mx: number, mz: number, speed: number, dt: number) {
  if (a.dash > 0) return
  if (a.stun > 0 || a.root > 0) speed = 0
  if (a.slow > 0) speed *= 0.6
  const factor = speed / Math.max(1, Math.hypot(mx, mz))
  const drag = a.stun > 0 || Math.abs(a.vy) > 1 ? 3 : 11
  const gain = 1 - Math.exp(-drag * dt)
  a.vx += (mx * factor - a.vx) * gain
  a.vz += (mz * factor - a.vz) * gain
}

function control(game: Game, a: Actor, input: Input, dt: number, first: boolean) {
  const { mx, mz, ax, az } = input
  const aim = Math.hypot(ax, az) > 0.12
  const target = targetFor(game, a, aim ? ax : 0, aim ? az : 0)
  a.range = target && a.role === 'mage' ? Math.min(18, distance(a, target)) : undefined
  if (target) look(a, target.x - a.x, target.z - a.z)
  else if (aim) look(a, ax, az)
  else look(a, mx, mz)
  if (first) {
    if (input.clear) {
      a.queue = []
      a.charge = 0
      a.attack = null
      a.cancelled = input.light || input.heavy
    } else {
      for (const button of input.press) {
        if (!ELEMENTS.includes(button)) continue
        if (a.queue.length === 2) a.queue.shift()
        a.queue.push(button)
      }
    }
    if (input.dash && a.dashCd <= 0 && a.stun <= 0 && a.root <= 0) {
      const d = Math.hypot(mx, mz)
      const dx = d > 0.1 ? mx / d : a.dx
      const dz = d > 0.1 ? mz / d : a.dz
      a.dash = 0.145
      a.launch = undefined
      a.dashCd = 1.4
      a.invuln = Math.max(0.2, a.invuln)
      a.vx = dx * 20
      a.vz = dz * 20
      emit(game, 'dash', a.id, a, recipe(a.queue), { dx, dz, r: 1.2 })
    }
  }
  walk(a, mx, mz, SPEED[a.role] * (a.attack ? 0.78 : 1), dt)
  if (!input.light && !input.heavy) a.cancelled = false
  if (a.stun > 0 || a.cancelled) return
  if (!a.attack) a.attack = input.heavy ? 'heavy' : input.light ? 'light' : null
  if (!a.attack) return
  if (input[a.attack]) a.charge = Math.min(1, a.charge + dt / (a.attack === 'heavy' ? 1.05 : 0.66))
  else if (a.cooldown <= 0) cast(game, a, a.attack)
}

function bot(game: Game, a: Actor, dt: number) {
  const target = targetFor(game, a)
  if (!target) return walk(a, 0, 0, 0, dt)
  const d = distance(a, target)
  const melee = a.role === 'warrior'
  const forward = melee ? (d > 2 ? 1 : 0) : d > 10 ? 1 : d < 6 ? -0.65 : 0
  const side = melee ? 0 : Math.sin(game.time * 1.45 + a.deaths + 2 * a.skin) * 0.8
  const t = idle()
  const nx = (target.x - a.x) / Math.max(0.01, d),
    nz = (target.z - a.z) / Math.max(0.01, d)
  t.mx = (nx * forward - nz * side) * 0.8
  t.mz = (nz * forward + nx * side) * 0.8
  if (!a.attack && a.cooldown <= 0 && (melee ? d < 3.7 || !!obstacle(game, a, target) : d < 15)) {
    t.press = [ELEMENTS[Math.floor(rand(game) * 4)]]
    if (rand(game) < 0.65) t.press.push(ELEMENTS[Math.floor(rand(game) * 4)])
    t.heavy = rand(game) < 0.5
    t.light = !t.heavy
  } else if (a.attack) {
    t[a.attack] = a.charge < (a.attack === 'heavy' ? 0.54 : 0.32)
  }
  if (melee && d > 4 && d < 6 && a.dashCd <= 0) t.dash = true
  control(game, a, t, dt, true)
}

function monster(game: Game, a: Actor, dt: number) {
  if (game.mode === 'training' || a.stun > 0) return walk(a, 0, 0, 0, dt)
  const target = targetFor(game, a)
  if (!target) return
  const d = distance(a, target)
  const boss = a.kind === 'boss',
    gun = a.kind === 'gunner',
    brute = a.kind === 'brute'
  const duration = boss ? 1 : brute ? 0.79 : gun ? 0.6 : 0.46
  if (a.windup > 0) {
    walk(a, 0, 0, 0, dt)
    a.windup = Math.max(0, a.windup - dt)
    a.charge = 1 - a.windup / duration
    if (a.windup === 0) monsterCast(game, a)
    return
  }
  look(a, target.x - a.x, target.z - a.z)
  const block = obstacle(game, a, target)
  const range = boss ? 4 : brute ? 2.65 : gun ? 12 : 1.65
  const blocked = block && contact(a, range, block)
  if ((d <= range || blocked || (boss && a.casts % 2 === 0)) && a.cooldown <= 0) {
    a.windup = duration
    a.attack = brute || (boss && a.casts % 2 === 1) ? 'heavy' : 'light'
    const palette: Element[] = game.wave % 6 === 0 ? ['y', 'x', 'a', 'b'] : ['b', 'a', 'x', 'y']
    if (boss && game.wave % 6 === 0 && a.attack === 'heavy') a.queue = ['y', 'a']
    else a.queue = boss ? [palette[a.casts % 4]] : gun ? ['b'] : []
    return
  }
  const forward = gun && d < 6 ? -0.55 : d > range * 0.68 ? 1 : 0
  const side = gun ? Math.sin(game.time * 1.8) * 0.48 : 0
  const speed = (boss ? 3.75 : brute ? 2.4 : gun ? 3.2 : 3.05) * Math.min(1.5, 1 + 0.024 * (game.wave - 1))
  walk(a, a.dx * forward - a.dz * side, a.dz * forward + a.dx * side, speed, dt)
}

function collide(
  game: Game,
  a: Actor,
  block: (typeof covers)[number],
  nx: number,
  nz: number,
  depth: number,
) {
  const impulse = -(a.vx * nx + a.vz * nz)
  if (a.launch && a.dash <= 0 && impulse > 7.6) {
    const { owner, spell } = a.launch
    fracture(game, block, owner, spell, impulse * 3, -nx, -nz)
    hurt(game, owner, a, (impulse - 7) * 1.3, spell, -nx, -nz)
    if (broken(game, block)) return
  }
  a.x += nx * depth
  a.z += nz * depth
  if (impulse > 0) {
    const rebound = impulse > 8 && a.dash <= 0 ? 1.38 : 1
    a.vx += nx * impulse * rebound
    a.vz += nz * impulse * rebound
  }
}
function physics(game: Game, a: Actor, dt: number) {
  const r = radius(a)
  if (a.launch && game.time >= a.launch.until) a.launch = undefined
  a.x += a.vx * dt
  a.z += a.vz * dt
  a.vy -= 26 * dt
  a.y += a.vy * dt
  for (const b of covers) {
    if (broken(game, b) || a.y >= b.h) continue
    const n = contact(a, r, b)
    if (n) collide(game, a, b, n.x, n.z, n.depth)
  }
  const d = Math.hypot(a.x, a.z)
  if (d > ARENA_RADIUS - r) {
    const b = wallAt(a)
    const nx = -a.x / d,
      nz = -a.z / d
    // The lip catches ordinary movement, even at an open breach. An enemy
    // launch can still send a fighter out of the arena for a ring-out.
    if (!broken(game, b) || !a.launch || a.dash > 0) {
      collide(game, a, b, nx, nz, d + r - ARENA_RADIUS)
    } else if (d > ARENA_RADIUS + 0.38) {
      hurt(game, a.launch.owner, a, a.hp, a.launch.spell, -nx, -nz)
    }
  }
  const floor = ground(game, a)
  if (a.y < floor) {
    a.y = floor
    a.vy = 0
  }
}
function separate(actors: Actor[]) {
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i]
    if (a.hp <= 0 || a.dash > 0) continue
    for (let j = i + 1; j < actors.length; j++) {
      const b = actors[j]
      if (b.hp <= 0 || b.dash > 0 || Math.abs(a.y - b.y) > 1.6) continue
      const d = distance(a, b)
      const gap = radius(a) + radius(b) - d
      if (gap <= 0) continue
      const nx = d > 0 ? (a.x - b.x) / d : 1,
        nz = d > 0 ? (a.z - b.z) / d : 0
      const share = b.scale / (a.scale + b.scale)
      a.x += nx * gap * share
      a.z += nz * gap * share
      b.x -= nx * gap * (1 - share)
      b.z -= nz * gap * (1 - share)
    }
  }
}

const countdowns = ['cooldown', 'invuln', 'dashCd', 'dash', 'root', 'stun', 'slow', 'burn'] as const
function tick(game: Game, inputs: Record<string, Input>, dt: number, first: boolean) {
  game.time += dt
  if (game.mode === 'horde') {
    game.actors = game.actors.filter((a) => a.kind === 'player' || a.hp > 0)
    if (game.phase === 'break') {
      game.timer -= dt
      if (game.timer <= 0) newWave(game)
    } else if (game.remaining > 0 && game.time >= game.nextSpawn && game.actors.length < 16) {
      spawn(game)
      game.nextSpawn = game.time + Math.max(0.58, 1.45 - 0.11 * game.wave) / Math.sqrt(players(game).length)
    }
  }
  for (const a of game.actors) {
    if (a.hp <= 0) {
      if (a.respawn > 0 && (a.respawn -= dt) <= 0) respawn(game, a)
      continue
    }
    tickPaint(game, a, dt)
    if (a.hp <= 0) continue
    const dashing = a.dash > 0
    for (const k of countdowns) a[k] = Math.max(0, a[k] - dt)
    if (dashing && a.dash === 0) {
      a.vx *= 0.28
      a.vz *= 0.28
    }
    if (a.kind !== 'player') monster(game, a, dt)
    else if (a.bot) bot(game, a, dt)
    else control(game, a, inputs[a.id] ?? idle(), dt, first)
  }
  separate(game.actors)
  for (const a of game.actors) if (a.hp > 0) physics(game, a, dt)
  projectiles(game, dt)
  const team = players(game)
  if (game.mode === 'pvp') {
    game.timer = Math.max(0, game.timer - dt)
    if (game.timer <= 0 || team.some((a) => a.kills >= PVP_KILLS)) {
      game.phase = 'over'
      const rank = (a: Actor, b: Actor) => b.kills - a.kills || a.deaths - b.deaths || b.damage - a.damage
      team.sort(rank)
      game.winner = team.length > 1 && rank(team[0], team[1]) === 0 ? null : (team[0]?.id ?? null)
    }
  }
  if (game.mode === 'horde') {
    if (!team.some((a) => a.hp > 0)) game.phase = 'over'
    else if (
      game.phase === 'playing' &&
      game.remaining === 0 &&
      !game.actors.some((a) => a.kind !== 'player' && a.hp > 0)
    ) {
      game.phase = 'break'
      game.timer = 3.5
      game.projectiles = []
      for (const a of team) {
        if (a.hp <= 0) respawn(game, a)
        else a.hp = Math.min(a.maxHp, a.hp + 0.27 * a.maxHp)
        a.burn = 0
      }
    }
  }
}

// Server and local play use identical integration. Preserve all events across
// substeps, but consume discrete presses just once per input sample.
export function step(game: Game, inputs: Record<string, Input>, dt: number) {
  game.events = []
  if (!Number.isFinite(dt) || dt <= 0) return
  const n = Math.ceil(dt * 60)
  for (let i = 0; i < n && game.phase !== 'over'; i++) tick(game, inputs, dt / n, i === 0)
}
