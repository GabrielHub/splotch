import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Vector3, type SkinnedMesh } from 'three'
import { beforeAll, test } from 'vite-plus/test'
import { cast, Doorman } from '../src/emotes/casting.ts'
import { CHANGED, ENTRANCES, LOSSES, WINS } from '../src/emotes/moves.ts'
import { CHANNELS, blank, duration, landed, sample, type Channel } from '../src/emotes/pose.ts'
import { equipmentTips, palm } from '../src/fighterArt.ts'
import { Hero, loadHero } from '../src/hero.ts'
import { KIT, WEAPONS } from '../src/wardrobe.ts'

const dances = [...WINS, ...LOSSES]
const entrances = Object.values(ENTRANCES).flat()
const all = [...dances, ...entrances, CHANGED]

beforeAll(async () => {
  const glb = await readFile(new URL('../public/fighter.glb', import.meta.url))
  await loadHero(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer)
})

test('keys run forward and fill whole channels', () => {
  for (const move of all) {
    let last = -1
    for (const [at, change] of move.keys) {
      assert.ok(at > last, `${move.name} goes back at ${at}`)
      last = at
      for (const [name, values] of Object.entries(change))
        assert.equal(values.length, CHANNELS[name as Channel].length, `${move.name} ${name} at ${at}`)
    }
    for (const { at } of move.hits ?? []) assert.ok(at > 0 && at <= last, move.name)
  }
})

test('a dance repeats without a jump and an entrance ends where a fighter stands', () => {
  const TAU = Math.PI * 2
  const names = Object.keys(CHANNELS) as Channel[]
  for (const move of dances) {
    const end = duration(move)
    const before = sample(move, end - 1e-4, blank()),
      after = sample(move, end, blank())
    for (const name of names)
      before[name].forEach((v, i) => {
        // A finished turn may start again from zero.
        const gap =
          name === 'turn' ? Math.abs(Math.sin((v - after[name][i]) / 2)) : Math.abs(v - after[name][i])
        assert.ok(gap < 0.02, `${move.name} jumps in ${name}[${i}] by ${gap}`)
      })
  }
  for (const move of [...entrances, CHANGED]) {
    const { travel, turn, hip, toss, stand, whirl } = sample(move, duration(move), blank())
    for (const v of [...travel, ...hip, ...toss, ...stand]) assert.ok(Math.abs(v) < 1e-6, move.name)
    for (const v of turn) assert.ok(Math.abs(Math.sin(v / 2)) < 1e-6 && Math.abs(v) <= TAU + 1e-6, move.name)
    assert.ok(Number.isInteger(whirl[0]), move.name)
  }
})

test('nothing pops from one instant to the next', () => {
  const names = Object.keys(CHANNELS) as Channel[]
  const was = blank(),
    now = blank()
  const pops: string[] = []
  for (const move of all) {
    sample(move, 0, was)
    for (let t = 2e-4; t < duration(move) - 2e-4; t += 2e-4) {
      sample(move, t, now)
      for (const name of names)
        now[name].forEach((v, i) => {
          const gap = Math.abs(v - was[name][i])
          if (gap > (name === 'turn' ? 0.03 : 0.015))
            pops.push(`${move.name} ${name}[${i}] by ${gap.toFixed(3)} at ${t.toFixed(3)}`)
          was[name][i] = v
        })
    }
  }
  assert.deepEqual(pops, [])
})

test('every landing sounds once each time round, however long the frame', () => {
  const [move] = WINS
  const end = duration(move)
  for (const step of [0.016, 0.31]) {
    const beats: number[] = []
    for (let t = 0; t < end * 3; t += step) for (const { at } of landed(move, t, t + step)) beats.push(at)
    for (const { at } of move.hits!) {
      const times = beats.filter((b) => b === at).length
      assert.ok(at < move.loop! ? times === 1 : times >= 2, `${at} landed ${times} times`)
    }
  }
})

test('every weapon survives every move and comes back to the hand', { timeout: 60000 }, () => {
  for (const [role, rack] of Object.entries(WEAPONS))
    for (let weapon = 0; weapon < KIT.weapon; weapon++) {
      const hero = new Hero({ role, skin: 0, weapon })
      const rig = (hero.root.children[0] as SkinnedMesh).skeleton
      const grip = palm.handR.clone().divideScalar(375)
      const at = (bone: string) => {
        hero.root.updateMatrixWorld(true)
        return rig.getBoneByName(bone)!.localToWorld(grip.clone())
      }
      for (const move of all) {
        hero.perform(move, true)
        for (let t = 0; t < duration(move) + 0.2; t += 1 / 15) hero.animate(1 / 15, { menu: true, tempo: 1 })
        for (const bone of rig.bones)
          assert.ok(
            [...bone.position.toArray(), ...bone.quaternion.toArray()].every(Number.isFinite),
            `${move.name} breaks ${bone.name}`,
          )
        const planted = move.loop !== undefined && at('prop').distanceTo(at('fistR')) > 0.2
        if (rack[weapon].name === 'Gloves') assert.ok(!planted)
        // Whatever stands on the floor stays above it, within its own point.
        const tip = equipmentTips.get(rack[weapon].name)
        if (planted && tip) {
          const low = rig.getBoneByName('prop')!.localToWorld(tip.clone())
          assert.ok(
            low.y > -0.45 && low.distanceTo(new Vector3(0, low.y, 0)) < 2,
            `${move.name} ${rack[weapon].name}`,
          )
        }
        hero.perform(undefined)
        hero.animate(0, { menu: true })
        assert.ok(at('prop').distanceTo(at('handR')) < 1e-5, `${move.name} keeps the ${rack[weapon].name}`)
        assert.ok(hero.offset.length() < 1e-6)
      }
      hero.dispose()
    }
})

test('a planted weapon stays put while its owner spins or falls', () => {
  const hero = new Hero({ role: 'warrior', skin: 0, weapon: 0 })
  const prop = (hero.root.children[0] as SkinnedMesh).skeleton.getBoneByName('prop')!
  const grip = palm.handR.clone().divideScalar(375)
  for (const move of dances) {
    hero.perform(move, true)
    let was: Vector3 | undefined
    for (let t = 0; t < duration(move); t += 1 / 30) {
      hero.animate(1 / 30, { menu: true, tempo: 1 })
      if (sample(move, t + 1 / 30, blank()).stand[0] < 1 || t < 1.2) continue
      hero.root.updateMatrixWorld(true)
      const at = prop.localToWorld(grip.clone())
      if (was) assert.ok(at.distanceTo(was) < 1e-4, `${move.name} drags it at ${t}`)
      was = at
    }
    hero.perform(undefined)
  }
  hero.dispose()
})

test('a winning team dances as one and a losing one does not', () => {
  const won = cast(['win', 'win', 'win'])
  assert.equal(new Set(won).size, 1)
  assert.ok(WINS.includes(won[0]!))
  for (let i = 0; i < 20; i++) {
    const mixed = cast(['win', 'lose', 'lose', 'lose', undefined])
    assert.equal(new Set(mixed.slice(1, 4)).size, 3)
    assert.equal(mixed[4], undefined)
    const lost = cast(['lose', 'lose', 'lose', 'lose'])
    assert.equal(new Set(lost).size, 4)
    assert.ok(!lost[2]!.low && !lost[3]!.low && lost[0]!.low !== 2)
    const beaten = cast(['win', 'lose', 'lose', 'lose'], false)
    assert.equal(new Set(beaten).size, 4)
    assert.ok(!beaten[3]!.low && beaten[1]!.low !== 2)
  }
})

test('each class alternates its entrances and always has one for a narrow lane', () => {
  const door = new Doorman()
  for (const role of Object.keys(WEAPONS)) {
    assert.notEqual(door.next(role), door.next(role))
    assert.ok(door.next(role, true).above)
  }
})
