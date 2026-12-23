// Measure how often a team of three bots clears a Horde run.
//   node tools/horde.mjs [--runs 100] [--difficulty normal] [--seed 1] [--roles mage,ranger,warrior]
// The same seeds always give the same result, so run it before and after a
// change. Bots stand in for people: compare rates, don't read them as a
// player's odds. A dozen runs is too few to tell 30% from 50%.
import { availableParallelism } from 'node:os'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { ecs } from '../src/ecs/world.ts'
import { isBoss } from '../src/enemies.ts'
import { createGame, step } from '../src/sim.ts'
import { FLOOR_WAVES, climb, floorOf } from '../src/systems/tower.ts'

const TIME_LIMIT = 3600

function run(seed, difficulty, roles) {
  const roster = roles.map((role, i) => ({ id: 'p' + (i + 1), name: role, role, skin: i, bot: true }))
  const game = createGame('horde', roster, seed, difficulty)
  const world = ecs(game)
  const waves = []
  let wave
  let down = new Set()
  while (game.phase !== 'over' && game.time < TIME_LIMIT) {
    // Only a human can board the lift. The floor's healing is already done,
    // so end the exit as a finished break and let the real wave start run.
    if (game.phase === 'exit') {
      game.phase = 'break'
      game.timer = 0
    }
    if (game.wave !== wave?.wave) {
      wave = {
        wave: game.wave,
        place: climb(seed)[floorOf(game.wave) - 1],
        boss: false,
        deaths: 0,
        start: game.time,
        seconds: 0,
      }
      waves.push(wave)
      down = new Set()
    }
    step(game, {}, 1 / 60)
    for (const a of world.team) {
      if (a.hp > 0) down.delete(a.id)
      else if (!down.has(a.id)) {
        down.add(a.id)
        wave.deaths++
      }
    }
    // The next wave spawns inside the step that starts it.
    if (!wave.boss && game.wave === wave.wave) wave.boss = world.monsters.some((a) => isBoss(a.kind))
    wave.seconds = game.time - wave.start
  }
  const result = game.phase !== 'over' ? 'stalled' : game.winner ? 'cleared' : 'lost'
  return { seed, result, seconds: game.time, waves }
}

if (!isMainThread) {
  const { seeds, difficulty, roles } = workerData
  for (const seed of seeds) parentPort.postMessage(run(seed, difficulty, roles))
} else {
  const { values } = parseArgs({
    options: {
      runs: { type: 'string', default: '100' },
      difficulty: { type: 'string', default: 'normal' },
      seed: { type: 'string', default: '1' },
      roles: { type: 'string', default: 'mage,ranger,warrior' },
    },
  })
  const seeds = Array.from({ length: Number(values.runs) }, (_, i) => Number(values.seed) + i)
  const count = Math.min(seeds.length, availableParallelism())
  const results = []
  await Promise.all(
    Array.from({ length: count }, (_, i) => {
      const mine = seeds.filter((_, k) => k % count === i)
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { seeds: mine, difficulty: values.difficulty, roles: values.roles.split(',') },
      })
      worker.on('message', (r) => results.push(r))
      return new Promise((done, fail) => {
        worker.on('error', fail)
        worker.on('exit', done)
      })
    }),
  )

  const cleared = results.filter((r) => r.result === 'cleared')
  const minutes = cleared.reduce((sum, r) => sum + r.seconds, 0) / cleared.length / 60
  const stalled = results.filter((r) => r.result === 'stalled').length
  console.log(
    `${values.difficulty}: ${cleared.length} of ${results.length} runs cleared` +
      (cleared.length ? ` in ${minutes.toFixed(1)} minutes on average` : '') +
      (stalled ? `, ${stalled} stalled` : ''),
  )
  for (const { seed, result, waves } of results)
    if (result === 'stalled')
      console.log(`seed ${seed} stalled in ${waves.at(-1).place}, wave ${waves.at(-1).wave}`)
  // Runs climb different stages, so report the floors and the stages apart.
  // A stage that ends many more runs than its floor would is out of line.
  function report(keyOf) {
    const table = {}
    for (const r of results)
      for (const w of r.waves) {
        const key = keyOf(w)
        const row = (table[key] ??= { played: 0, ended: 0, deaths: 0, seconds: 0 })
        row.played++
        row.deaths += w.deaths
        row.seconds += w.seconds
        if (w === r.waves.at(-1) && r.result !== 'cleared') row.ended++
      }
    const rows = Object.entries(table).sort(([a], [b]) => a.localeCompare(b))
    console.table(
      Object.fromEntries(
        rows.map(([key, r]) => [
          key,
          {
            played: r.played,
            'runs ended': r.ended,
            'deaths per wave': +(r.deaths / r.played).toFixed(2),
            seconds: +(r.seconds / r.played).toFixed(1),
          },
        ]),
      ),
    )
  }
  report((w) => 'wave ' + String(w.wave).padStart(2) + (w.boss ? ' boss' : ''))
  report((w) => w.place + (w.boss ? ', boss' : ', waves'))
  // The same stage low and high in the tower.
  report(
    (w) => `${w.place}${w.boss ? ', boss' : ''}, floors ${w.wave <= 3 * FLOOR_WAVES ? '1 to 3' : '4 to 7'}`,
  )
}
