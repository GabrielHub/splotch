import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'
import { DirectionalLight, HemisphereLight, Scene, Color, Fog } from 'three'
import { angles, faults, row, threePoint, toward } from '../src/lab/light.ts'
import { DAYLIGHT, daylight, RIM, StageLight, type Daylight } from '../src/stageLight.ts'

// What the panel copies is pasted into a source file, so it has to read back as it was.
const read = (text: string) => {
  const body = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  return JSON.parse(
    body
      .replace(/(\w+):/g, '"$1":')
      .replaceAll("'", '"')
      .replace(/,(\s*})/g, '$1'),
  ) as Daylight
}

test('a copied row reads back as the light that was on the court', () => {
  for (const [name, light] of Object.entries(DAYLIGHT)) assert.deepEqual(read(row(name, light)), light, name)
  const tuned = threePoint(-1, daylight('High Court'))
  assert.deepEqual(read(row('High Court', tuned)), tuned)
  assert.match(row('Bindery', tuned), /^Bindery: \{/)
})

test('the three-point light stays within what a stage may have, and lights from both sides', () => {
  for (const side of [-1, 1] as const) {
    const light = threePoint(side, daylight('Bindery'))
    assert.deepEqual(faults(light), [])
    assert.ok(Math.sign(light.sun[0]) === side && light.sun[2] > 0, 'the key is on the near side')
    assert.ok(Math.sign(light.rim!.from[0]) === -side && light.rim!.from[2] < 0, 'the rim is across from it')
  }
  assert.equal(faults({ ...daylight('Bindery'), sun: [1, 0.4, 0], key: '#804020' }).length, 2)
  const { round, up } = angles(toward(-120, 60))
  assert.ok(Math.abs(round + 120) < 1 && Math.abs(up - 60) < 1)
})

test('a stage without lights of its own keeps the usual fill and rim', () => {
  const light = new StageLight()
  const scene = Object.assign(new Scene(), { fog: new Fog(0), background: new Color() })
  const [sun, rim, sky] = [new DirectionalLight(), new DirectionalLight(), new HemisphereLight()]
  const shine = (from: Daylight, to: Daylight, k: number) => {
    sky.intensity = 1
    light.set(from, to, k)
    light.shine(scene, sun, sky, rim, new Color())
    return [rim.position.toArray(), rim.intensity, sky.intensity]
  }
  const plain = daylight()
  assert.deepEqual(shine(plain, plain, 0), [[...RIM.from], RIM.strength, 1])
  const tuned = threePoint(1, plain)
  assert.deepEqual(shine(plain, tuned, 1), [[...tuned.rim!.from], tuned.rim!.strength, tuned.fill])
})
