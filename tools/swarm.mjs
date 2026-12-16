// Reproduce the full-density fight with ordinary boss casts. Keep the
// target invulnerable so the run reaches the population limit on all hosts.
import assert from 'node:assert/strict'
import { createBossPractice, step } from '../src/sim.ts'
import { idle, SWARM_LIMIT } from '../src/model.ts'
import { encodeState } from '../src/protocol.ts'

const g = createBossPractice({ id: 'p', name: 'Kit', role: 'warrior', skin: 0 }, 5, 'hard')
const me = g.actors[0]
me.invuln = 120
const dt = 1 / 60
while (g.time < 60 && g.swarm.length < SWARM_LIMIT) step(g, {}, dt)
assert.equal(g.swarm.length, SWARM_LIMIT)
const timings = []
let size = 0
const start = process.cpuUsage()
for (let i = 0; i < 300; i++) {
  const t = performance.now()
  step(g, {}, dt)
  if (i % 3 === 0) {
    const packet = encodeState({ type: 'state', data: g, first: false, ack: { p: { seq: 7, held: 1 } } })
    size = Math.max(size, Buffer.byteLength(packet))
  }
  timings.push(performance.now() - t)
}
const cpu = process.cpuUsage(start)
timings.sort((a, b) => a - b)
console.log({
  living: g.swarm.length,
  peakBytes: size,
  medianMs: timings[150],
  p95Ms: timings[285],
  cpuMsPerTick: (cpu.user + cpu.system) / 300000,
})
step(g, { p: { ...idle(), heavy: true, press: ['x', 'b'] } }, 0.7)
const t = performance.now()
step(g, {}, dt)
console.log({
  releaseMs: performance.now() - t,
  cleared: me.swarmKills,
  left: g.swarm.length,
  events: g.events.length,
})
assert.equal(me.swarmKills, SWARM_LIMIT)
assert.equal(g.swarm.length, 0)
