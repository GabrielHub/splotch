import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { test } from 'vite-plus/test'
import { BOSSES, isBoss } from '../src/enemies.ts'
import { bossWave, cull, jump } from '../src/lab/sim.ts'
import type { Game, Player } from '../src/model.ts'
import { createGame, step } from '../src/sim.ts'
import { Director, slowed } from '../src/stagecraft/director.ts'
import { CUES } from '../src/stagecraft/cues.ts'
import { bossFall, ENTRANCE, RUN_WAVES } from '../src/systems/tower.ts'
import { activeIn, layout } from '../src/terrain.ts'
import { setLook } from '../src/looks.ts'
import { NORMAL } from '../src/optics.ts'

const roster: Player[] = [{ id: 'p', name: 'Kit', skin: 0, role: 'mage' }]
const tick = 1 / 60
function arrive(kind: (typeof BOSSES)[number]) {
  const game = createGame('horde', roster, 7)
  jump(game, bossWave(game, kind))
  step(game, {}, tick)
  assert.equal(game.phase, 'intro')
  assert.ok(game.actors.some((a) => a.kind === kind))
  return game
}
const numbers = (o: object): number[] =>
  Object.values(o).flatMap((v) =>
    typeof v === 'number' ? [v] : v && typeof v === 'object' ? numbers(v) : [],
  )
function sound(d: Director, game: Game) {
  const { stage } = d
  assert.ok(
    numbers([stage.body, stage.rig, stage.eye, stage.look, stage.court, stage.dark]).every(Number.isFinite),
  )
  assert.ok(stage.eye.y > 0.5, 'the camera stays above the floor')
  for (const a of game.actors) {
    const placed = d.place(a.id)
    if (placed) assert.ok(numbers(placed.body).every(Number.isFinite), a.kind)
  }
}

for (const kind of BOSSES)
  test(`${kind} makes an entrance that ends where the fight begins, and a death that ends in time`, () => {
    const game = arrive(kind)
    const boss = game.actors.find((a) => isBoss(a.kind))!
    const d = new Director()
    let heard = 0
    while (game.phase === 'intro') {
      d.update(tick, game, false, false)
      sound(d, game)
      heard += d.beats.length
      if (game.timer <= tick * 1.5) {
        // The camera is back over the court, and nothing jumps as the fight starts.
        assert.ok(d.stage.court > 0.98)
        for (const a of game.actors) {
          const at = d.place(a.id)?.body
          if (!at) continue
          assert.ok(at.shown, a.kind)
          assert.ok(Math.hypot(at.x - a.x, at.y - a.y, at.z - a.z) < 0.3, a.kind + ' is out of place')
          assert.ok(Math.abs(at.pitch) + Math.abs(at.roll) < 0.08, a.kind + ' is tilted')
          assert.ok(Math.abs(at.tall - 1) + Math.abs(at.wide - 1) < 0.05, a.kind + ' is stretched')
        }
      }
      step(game, {}, tick)
    }
    assert.equal(heard, CUES[kind].enter.length)

    d.update(tick, game, false, false)
    assert.equal(d.act, undefined)
    // Struck in the middle of a leap.
    if (kind === 'hellbox') boss.y = 6
    cull(game)
    step(game, {}, tick)
    assert.ok(
      !game.actors.some((a) => a.kind !== 'player' && !a.prop && a.hp > 0),
      'its escorts fall with it',
    )
    assert.equal(game.swarm.length, 0)
    let fell = 0
    heard = 0
    while (game.phase === 'playing') {
      if (d.update(tick, game, false, false)) fell++
      if (d.act) sound(d, game)
      if (kind === 'hellbox' && d.stage.t > 0.2 && d.act)
        assert.ok(d.stage.body.y < 0.5, 'it comes down first')
      heard += d.beats.length
      assert.ok(d.holds(boss.id))
      if (game.timer && game.timer < 0.1) {
        // The last one goes straight to the end of the run, so its picture holds.
        if (kind !== 'maker') assert.ok(d.stage.court > 0.95, 'the camera is back before the chests')
        assert.ok(!d.place(boss.id)?.body.shown, 'nothing is left of it')
      }
      step(game, {}, tick)
    }
    assert.equal(fell, 1)
    assert.equal(heard, CUES[kind].leave.length)
    d.update(tick, game, false, false)
    if (kind !== 'maker') assert.ok(!d.cinema)
  })

test('every beat fits inside its act', () => {
  for (const kind of BOSSES) {
    const fall = slowed(bossFall(kind === 'maker' ? RUN_WAVES : 5))
    for (const { at } of CUES[kind].enter) assert.ok(at < ENTRANCE)
    for (const { at } of CUES[kind].leave) assert.ok(at < fall)
  }
})

test('reduced motion holds one picture of the boss, cuts to the court and stages no death', () => {
  const game = arrive('monolith')
  const d = new Director()
  d.update(tick, game, true, false)
  const { x, y, z } = d.stage.eye
  assert.equal(d.stage.court, 0)
  step(game, {}, 3)
  d.update(tick, game, true, false)
  assert.deepEqual([d.stage.eye.x, d.stage.eye.y, d.stage.eye.z], [x, y, z])
  assert.equal(d.stage.dark + d.stage.bugs.length, 0)
  game.timer = 0.5
  d.update(tick, game, true, false)
  assert.equal(d.stage.court, 1)
  game.timer = 0
  step(game, {}, tick)
  d.update(tick, game, true, false)
  cull(game)
  step(game, {}, tick)
  d.update(tick, game, true, false)
  assert.equal(d.act, undefined)
})

test('a late snapshot never sends an online entrance backwards', () => {
  const game = arrive('hellbox')
  const d = new Director()
  let last = -1
  for (let i = 0; i < 90; i++) {
    // The room speaks up every third frame.
    if (i % 3 === 0) step(game, {}, 3 * tick)
    d.update(tick, game, false, true)
    assert.ok(d.stage.t >= last)
    last = d.stage.t
  }
  assert.ok(Math.abs(last - (ENTRANCE - game.timer)) < 0.06)
})

test('the boss is in the picture on every layout, wide and tall', () => {
  // The moments an act turns on.
  const moments: Partial<Record<(typeof BOSSES)[number], number[]>> = {
    monolith: [2, 2.4, 3.3, 3.8],
    undertow: [2.6, 2.9, 3.2],
    kingpin: [3.9],
    hellbox: [2.4, 3.4],
    maker: [3.6],
    hush: [3.6],
    bellows: [2.9, 3.8],
  }
  const lost: string[] = []
  for (const kind of BOSSES)
    for (let seed = 1; seed <= 24; seed++)
      for (const aspect of [16 / 9, 0.5]) {
        const team = Array.from({ length: 1 + (seed % 4) }, (_, i) => ({ ...roster[0], id: 'p' + i }))
        const game = createGame('horde', team, seed)
        jump(game, bossWave(game, kind))
        step(game, {}, tick)
        const camera = new PerspectiveCamera(aspect < 1.15 ? 54 : 43, aspect, 0.1, 200)
        const look = (d: Director, name: string) => {
          const { stage } = d
          camera.position.copy(stage.eye)
          camera.lookAt(stage.look)
          camera.updateMatrixWorld()
          // The chest, which hangs below the feet once a boss is on its back.
          const { x, y, z, roll } = stage.body
          const chest = (kind === 'hush' ? 4.2 : 2.6) * Math.cos(roll)
          const p = new Vector3(x, y + chest, z).project(camera)
          if (Math.abs(p.x) > 0.85 || Math.abs(p.y) > 0.9 || p.z > 1)
            lost.push(
              `${kind} ${name} seed ${seed} ${aspect.toFixed(1)}: ${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
            )
        }
        const d = new Director()
        d.stage.back = Math.min(2, Math.max(1, 1.15 / aspect))
        for (const t of [...(moments[kind] ?? []), 4.4, 4.8]) {
          game.timer = ENTRANCE - t
          d.update(tick, game, false, false)
          look(d, 'enters ' + t)
        }
        game.timer = 0
        game.phase = 'playing'
        d.update(tick, game, false, false)
        cull(game)
        step(game, {}, tick)
        for (const t of [1, 1.6]) {
          game.timer = bossFall(game.wave) - t - 0.4
          d.update(tick, game, false, false)
          if (d.stage.body.shown) look(d, 'falls ' + t)
        }
      }
  assert.deepEqual(lost, [])
})

test('a longer lens never puts a wall in front of a boss, and a tall screen has none', () => {
  const shots = (kind: (typeof BOSSES)[number], seed: number, aspect: number) => {
    const game = createGame('horde', roster, seed)
    jump(game, bossWave(game, kind))
    step(game, {}, tick)
    const d = new Director()
    const fov = aspect < 1.15 ? 54 : 43
    Object.assign(d.stage, { back: Math.min(2, Math.max(1, 1.15 / aspect)), aspect, fov })
    const walls = layout(game).blocks.filter(
      (b) => b.kind === 'wall' && activeIn(game, layout(game).blocks, b),
    )
    return [0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8, 3.2, 3.6, 4, 4.4].map((t) => {
      game.timer = ENTRANCE - t
      d.update(tick, game, false, false)
      const { stage } = d
      const camera = new PerspectiveCamera(fov, aspect, 0.1, 200)
      const mm = stage.glass.mm ?? NORMAL
      camera.zoom = mm / NORMAL
      camera.updateProjectionMatrix()
      camera.position.copy(stage.eye)
      camera.lookAt(stage.look)
      camera.updateMatrixWorld()
      const near = stage.eye.distanceTo(stage.look) * 0.5
      const blocked = walls.some(({ x, z, w, h, yaw }) =>
        [-0.5, -0.25, 0, 0.25, 0.5].some((side) => {
          const p = new Vector3(x + side * w * Math.cos(yaw), h, z - side * w * Math.sin(yaw))
          if (p.distanceTo(stage.eye) > near) return false
          p.project(camera)
          return Math.abs(p.x) < 0.8 && p.z < 1 && p.y > -0.8
        }),
      )
      return { t, mm, blocked }
    })
  }
  const worse: string[] = []
  let longer = 0
  for (const kind of BOSSES)
    for (let seed = 1; seed <= 8; seed++) {
      setLook('lenses', { on: false })
      const plain = shots(kind, seed, 16 / 9)
      setLook('lenses', { on: true })
      shots(kind, seed, 16 / 9).forEach(({ t, mm, blocked }, i) => {
        if (mm > NORMAL) longer++
        if (blocked && !plain[i].blocked) worse.push(`${kind}, seed ${seed} at ${t}`)
      })
      for (const { mm } of shots(kind, seed, 0.46)) assert.ok(mm <= NORMAL, kind)
    }
  assert.deepEqual(worse, [])
  // Most of them do get one.
  assert.ok(longer > 11 * 8 * BOSSES.length * 0.5, `${longer}`)
})

test('the camera goes through a move of two shots without a jump', () => {
  const jumps = (kind: (typeof BOSSES)[number], seed: number) => {
    const game = arrive(kind)
    const d = new Director()
    Object.assign(d.stage, { aspect: 16 / 9 })
    game.timer = 0
    game.phase = 'playing'
    d.update(tick, game, false, false)
    for (const a of game.actors) if (a.kind === 'player') Object.assign(a, { x: seed - 3, z: 4 - seed })
    cull(game)
    step(game, {}, tick)
    let last: { shot: number; eye: Vector3; mm: number } | undefined
    const found: { moved: number; mm: number }[] = []
    for (let t = 0.02; t < 2.4; t += tick) {
      game.timer = bossFall(game.wave) - t
      d.update(tick, game, false, false)
      const { stage } = d
      const now = { shot: stage.shot, eye: stage.eye.clone(), mm: stage.glass.mm ?? NORMAL }
      if (last && last.shot !== now.shot)
        found.push({ moved: now.eye.distanceTo(last.eye), mm: Math.abs(now.mm - last.mm) })
      last = now
    }
    return found
  }
  for (const kind of ['monolith', 'hush', 'undertow'] as const)
    for (let seed = 0; seed < 8; seed++) {
      setLook('lenses', { on: false })
      const plain = jumps(kind, seed)
      setLook('lenses', { on: true })
      jumps(kind, seed).forEach(({ moved, mm }, i) => {
        // Some of them are cuts, with or without a lens.
        if (plain[i].moved > 0.8) return
        assert.ok(moved < 1.2 && mm < 1, `${kind} ${seed}: ${moved.toFixed(1)} m, ${mm.toFixed(0)} mm`)
      })
    }
})
