import assert from 'node:assert/strict'
import { Color, Vector3 } from 'three'
import { test } from 'vite-plus/test'
import { gather, LIFT, skyFrom } from '../src/skyLight.ts'
import { daylight, DAYLIGHT } from '../src/stageLight.ts'

const luma = ({ x, y, z }: Vector3) => 0.3 * x + 0.59 * y + 0.11 * z
const under = (stage: string) => {
  const { sun, key, ink, haze } = daylight(stage)
  const [k, i, h] = [key, ink, haze].map((c) => new Color(c))
  const toSun = new Vector3(...sun).normalize()
  gather({ sun: toSun, key: k, ink: i, haze: h, ground: new Color(0.8, 0.75, 0.7) })
  return toSun
}

test('level ground keeps its brightness under every sky, and the side by the sun gets the most', () => {
  for (const [name, { gloom }] of Object.entries(DAYLIGHT)) {
    if (gloom) continue
    const { x, z } = under(name)
    const near = new Vector3(x, 0, z).normalize()
    assert.ok(Math.abs(luma(skyFrom(new Vector3(0, 1, 0))) - LIFT) < 0.01, name)
    assert.ok(luma(skyFrom(near)) > luma(skyFrom(near.clone().negate())), name)
    assert.ok(luma(skyFrom(new Vector3(0, -1, 0))) > 0.15, name)
  }
})
