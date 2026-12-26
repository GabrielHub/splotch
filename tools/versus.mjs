// Measure what each stage does to a round of Versus between bots.
//   node tools/versus.mjs [--rounds 60] [--difficulty normal] [--seed 1]
//     [--roles mage,ranger,warrior,mage] [--crews 0,1,2,3] [--stages Bindery,Spillway]
// The same seeds always give the same result, so run it before and after a
// change. The plain court comes first, to compare the stages with. Bots stand
// in for people: read how far a stage is from the others, not how fast bots are.
import { availableParallelism } from 'node:os'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { crewsOf, victor } from '../src/crews.ts'
import { ecs } from '../src/ecs/world.ts'
import { createGame, standoff, step } from '../src/sim.ts'
import { isAnswer } from '../src/systems/climate.ts'
import { MANA } from '../src/systems/rules.ts'
import { VENUES } from '../src/systems/venues.ts'
import { layout } from '../src/terrain.ts'

const PLAIN = 'Plain court'
const DT = 1 / 60
// Longer than the clock and every pause a round can hold.
const TIME_LIMIT = 600
const SOURCES = [
  'spell',
  'ground',
  'prop',
  'cask',
  'rack',
  'echo',
  'sky',
  'slam',
  'fall',
  'page',
  'own',
  'mate',
]

// What did each hit. Hits come before the impact that dealt them, and only the
// impact says what it was. One that nothing claims is a quiet blow of a big mix
// still at work, or else a body meeting a wall or another body.
function sort(game, coming, claim) {
  const spilled = []
  let open = [],
    dropped,
    pressed = false
  const { blocks } = layout(game)
  for (const e of game.events) {
    if (e.kind === 'hit') {
      if (e.friendly) claim(e, e.owner === e.target ? 'own' : 'mate')
      else if (dropped === e.target) claim(e, 'fall')
      else if (pressed) claim(e, 'page')
      else open.push(e)
      dropped = undefined
      continue
    }
    if (e.kind === 'death') continue
    pressed = e.kind === 'press'
    if (e.kind === 'plunge' || e.kind === 'tumble') dropped = e.target
    // A prop names its block. A cask has already left its place.
    if (e.kind === 'break' && (e.block === undefined || blocks[e.block].holds || blocks[e.block].blank))
      spilled.push({ x: e.x, z: e.z, as: e.block === undefined ? 'cask' : 'prop' })
    if (e.kind !== 'impact' && e.kind !== 'wash') continue
    const from = e.kind === 'impact' && spilled.find((s) => s.x === e.x && s.z === e.z)
    const as = from
      ? from.as
      : e.hazard === 'echo'
        ? 'echo'
        : coming.some((h) => isAnswer(h) && h.x === e.x && h.z === e.z)
          ? 'sky'
          : e.hazard === 'quake' && e.spell === 'ink'
            ? 'rack'
            : 'spell'
    open = open.filter((hit) => hit.owner !== e.owner || hit.spell !== e.spell || claim(hit, as))
  }
  for (const hit of open)
    claim(hit, coming.some((h) => h.kind === 'work' && h.owner === hit.owner) ? 'spell' : 'slam')
}

function play(stage, seed, difficulty, seats) {
  // Everyone takes every corner in turn, so no role is dealt the better start.
  const roster = seats.map((_, i) => {
    const { role, crew } = seats[(i + seed) % seats.length]
    return { id: 'p' + (i + 1), name: role, role, crew, skin: i, bot: true }
  })
  const game = standoff(createGame('pvp', roster, seed, difficulty, stage === PLAIN ? undefined : stage))
  const { team } = ecs(game)
  const row = { stage, seconds: 0, casts: 0, falls: 0, props: 0, living: 0, dry: 0, still: 0 }
  const harm = Object.fromEntries(SOURCES.map((s) => [s, 0]))
  const felled = Object.fromEntries(SOURCES.map((s) => [s, 0]))
  const was = new Map(team.map((a) => [a.id, { hp: a.hp, x: a.x, z: a.z }]))
  let ticks = 0
  while (game.phase !== 'over' && ticks < TIME_LIMIT / DT) {
    const coming = [...game.hazards]
    step(game, {}, DT)
    ticks++
    const taken = new Map(),
      last = new Map()
    sort(game, coming, (hit, as) => {
      harm[as] += hit.value
      taken.set(hit.target, (taken.get(hit.target) ?? 0) + hit.value)
      last.set(hit.target, as)
    })
    for (const e of game.events) {
      if (e.kind === 'heal') taken.set(e.target, (taken.get(e.target) ?? 0) - e.value)
      if (e.kind === 'plunge' || e.kind === 'tumble') row.falls++
      if (e.kind === 'break' && layout(game).vessels.some((b) => b.id === e.block)) row.props++
    }
    for (const a of team) {
      const before = was.get(a.id)
      if (before.hp > 0) {
        // Burns and floors hurt without an event of their own.
        const quiet = before.hp - a.hp - (taken.get(a.id) ?? 0)
        if (quiet > 0) harm.ground += quiet
        if (a.hp <= 0) felled[last.get(a.id) ?? 'ground']++
      }
      before.hp = a.hp
      if (a.hp <= 0 || game.hitStop || game.phase === 'intro') continue
      row.living++
      if (a.mana < MANA.light) row.dry++
      if (ticks % 60) continue
      if (Math.hypot(a.x - before.x, a.z - before.z) < 0.5) row.still += 60
      Object.assign(before, { x: a.x, z: a.z })
    }
  }
  const crews = crewsOf(game).sort((a, b) => b.kills - a.kills)
  return {
    ...row,
    harm,
    felled,
    seconds: ticks * DT,
    kos: crews.reduce((sum, c) => sum + c.kills, 0),
    casts: team.reduce((sum, a) => sum + a.casts, 0),
    end: game.phase !== 'over' ? 'stalled' : !game.winner ? 'draw' : game.timer > 0 ? 'goal' : 'time',
    // Settled on falls or damage because knockouts were level.
    level: crews.length > 1 && crews[0].kills === crews[1].kills,
    crews: crews.length,
    roles: team.map((a) => [a.role, victor(game, a.id)]),
  }
}

if (!isMainThread) {
  const { jobs, difficulty, seats } = workerData
  for (const [stage, seed] of jobs) parentPort.postMessage(play(stage, seed, difficulty, seats))
} else {
  const { values } = parseArgs({
    options: {
      rounds: { type: 'string', default: '60' },
      difficulty: { type: 'string', default: 'normal' },
      seed: { type: 'string', default: '1' },
      roles: { type: 'string', default: 'mage,ranger,warrior,mage' },
      crews: { type: 'string', default: '0,1,2,3' },
      stages: { type: 'string' },
    },
  })
  const crews = values.crews.split(',').map(Number)
  const seats = values.roles.split(',').map((role, i) => ({ role, crew: crews[i] ?? i }))
  const stages = [PLAIN, ...(values.stages?.split(',') ?? VENUES)]
  const unknown = stages.find((s) => s !== PLAIN && !VENUES.includes(s))
  if (unknown) throw new Error(`No stage called ${unknown}. Try one of: ${VENUES.join(', ')}`)
  const jobs = stages.flatMap((stage) =>
    Array.from({ length: Number(values.rounds) }, (_, i) => [stage, Number(values.seed) + i]),
  )
  const count = Math.min(jobs.length, availableParallelism())
  const results = []
  await Promise.all(
    Array.from({ length: count }, (_, i) => {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { jobs: jobs.filter((_, k) => k % count === i), difficulty: values.difficulty, seats },
      })
      worker.on('message', (r) => results.push(r))
      return new Promise((done, fail) => {
        worker.on('error', fail)
        worker.on('exit', done)
      })
    }),
  )

  const sum = (list, of) => list.reduce((n, r) => n + of(r), 0)
  const share = (n, all) => +((100 * n) / (all || 1)).toFixed(1)
  const table = (row) =>
    console.table(Object.fromEntries(stages.map((s) => [s, row(results.filter((r) => r.stage === s))])))
  console.log(
    `${values.difficulty}, ${seats.map((s) => s.role + ' ' + s.crew).join(', ')}, ${values.rounds} rounds each`,
  )
  table((list) => {
    const minutes = sum(list, (r) => r.seconds) / 60
    const living = sum(list, (r) => r.living)
    const ends = (end) => list.filter((r) => r.end === end).length
    return {
      seconds: +((60 * minutes) / list.length).toFixed(1),
      'KOs a minute': +(sum(list, (r) => r.kos) / minutes).toFixed(1),
      goal: ends('goal'),
      time: ends('time'),
      level: list.filter((r) => r.end === 'time' && r.level).length,
      draw: ends('draw'),
      ...(ends('stalled') && { stalled: ends('stalled') }),
      'falls a round': +(sum(list, (r) => r.falls) / list.length).toFixed(1),
      'props a minute': +(sum(list, (r) => r.props) / minutes).toFixed(1),
      'casts a minute': Math.round(sum(list, (r) => r.casts) / minutes),
      'dry %': share(
        sum(list, (r) => r.dry),
        living,
      ),
      'still %': share(
        sum(list, (r) => r.still),
        living,
      ),
    }
  })
  // The share of all harm each thing did, and in brackets of all knockouts.
  const seen = SOURCES.filter((s) => results.some((r) => r.harm[s] > 0))
  table((list) => {
    const all = sum(list, (r) => sum(SOURCES, (s) => r.harm[s])),
      kos = sum(list, (r) => sum(SOURCES, (s) => r.felled[s]))
    return Object.fromEntries(
      seen.map((s) => [
        s + ' %',
        `${share(
          sum(list, (r) => r.harm[s]),
          all,
        )} (${Math.round(
          share(
            sum(list, (r) => r.felled[s]),
            kos,
          ),
        )})`,
      ]),
    )
  })
  // How often each role is on the winning side. `fair` is an even share.
  table((list) => {
    const row = {}
    for (const role of new Set(seats.map((s) => s.role))) {
      const mine = list.flatMap((r) => r.roles.filter(([k]) => k === role))
      row[role + ' wins %'] = Math.round(share(mine.filter(([, won]) => won).length, mine.length))
    }
    return { ...row, 'fair %': Math.round(100 / new Set(seats.map((s) => s.crew)).size) }
  })
}
