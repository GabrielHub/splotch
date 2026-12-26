// Measure how rounds of Versus go on each stage, with bots in every seat.
//   node tools/versus.mjs [--rounds 60] [--difficulty normal] [--seed 1] [--roles mage,ranger,warrior] [--stage Bindery]
// The plain court is the first row, so compare a stage with that. The same seeds
// always give the same result. Bots stand in for people and know little about a
// stage: look for one that is far out of line, not for a perfect tie. Class wins
// swing by ten points or more below a few hundred rounds.
import { availableParallelism } from 'node:os'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { goal } from '../src/crews.ts'
import { createGame, standoff, step } from '../src/sim.ts'
import { nameOfStage, VENUES } from '../src/systems/venues.ts'
import { layout } from '../src/terrain.ts'

function round(seed, difficulty, roles, venue) {
  const roster = roles.map((role, i) => ({ id: 'p' + i, name: role, role, skin: i, crew: i, bot: true }))
  const game = standoff(createGame('pvp', roster, seed, difficulty, venue))
  const tally = { falls: 0, coins: 0, props: 0, cover: 0, reactions: 0 }
  const { blocks } = layout(game)
  const held = (e) => blocks[e.block].holds || blocks[e.block].blank
  while (game.phase !== 'over') {
    step(game, {}, 1 / 60)
    for (const e of game.events) {
      if (e.kind === 'plunge' || e.kind === 'tumble') tally.falls++
      else if (e.kind === 'coin') tally.coins++
      else if (e.kind === 'reaction') tally.reactions++
      else if (e.kind === 'break' && blocks[e.block]?.kind === 'cover') tally[held(e) ? 'props' : 'cover']++
    }
  }
  return {
    ...tally,
    stage: nameOfStage(venue),
    seconds: game.time,
    knockouts: game.actors.reduce((n, a) => n + a.kills, 0),
    casts: game.actors.reduce((n, a) => n + a.casts, 0),
    end: game.actors.some((a) => a.kills >= goal(game)) ? 'goal' : game.winner ? 'time' : 'draw',
    winner: game.actors.find((a) => a.id === game.winner)?.role,
  }
}

if (!isMainThread) {
  const { jobs, difficulty, roles } = workerData
  for (const [seed, stage] of jobs) parentPort.postMessage(round(seed, difficulty, roles, stage))
} else {
  const { values } = parseArgs({
    options: {
      rounds: { type: 'string', default: '60' },
      difficulty: { type: 'string', default: 'normal' },
      seed: { type: 'string', default: '1' },
      roles: { type: 'string', default: 'mage,ranger,warrior' },
      stage: { type: 'string' },
    },
  })
  if (values.stage && !VENUES.includes(values.stage)) throw new Error('Stages: ' + VENUES.join(', '))
  const roles = values.roles.split(',')
  const stages = [undefined, ...(values.stage ? [values.stage] : VENUES)]
  const jobs = stages.flatMap((stage) =>
    // Spread out, so no two rounds open on neighbouring layouts.
    Array.from({ length: Number(values.rounds) }, (_, i) => [(Number(values.seed) + i) * 7919, stage]),
  )
  const count = Math.min(jobs.length, availableParallelism())
  const results = []
  await Promise.all(
    Array.from({ length: count }, (_, i) => {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { jobs: jobs.filter((_, k) => k % count === i), difficulty: values.difficulty, roles },
      })
      worker.on('message', (r) => results.push(r))
      return new Promise((done, fail) => {
        worker.on('error', fail)
        worker.on('exit', done)
      })
    }),
  )
  const kinds = [...new Set(roles)]
  const table = {}
  for (const stage of stages) {
    const rounds = results.filter((r) => r.stage === nameOfStage(stage))
    const mean = (key, digits = 1) =>
      +(rounds.reduce((n, r) => n + r[key], 0) / rounds.length).toFixed(digits)
    const share = (test) => Math.round((100 * rounds.filter(test).length) / rounds.length) + '%'
    table[nameOfStage(stage)] = {
      seconds: mean('seconds'),
      'knockouts/min': +(
        (60 * rounds.reduce((n, r) => n + r.knockouts, 0)) /
        rounds.reduce((n, r) => n + r.seconds, 0)
      ).toFixed(1),
      casts: mean('casts'),
      reactions: mean('reactions'),
      props: mean('props'),
      cover: mean('cover'),
      falls: mean('falls'),
      coins: mean('coins'),
      'to the goal': share((r) => r.end === 'goal'),
      ...Object.fromEntries(kinds.map((role) => [role + ' wins', share((r) => r.winner === role)])),
    }
  }
  console.log(`${values.difficulty}, ${roles.length} bots, ${values.rounds} rounds a stage`)
  console.table(table)
}
