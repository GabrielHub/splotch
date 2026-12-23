// Measure how far each boss goes through the court in its entrance and death.
//
//   node tools/clipping.mjs [--bosses=hush,maker] [--seeds=7,11] [--step=0.2] [--gaps]
//
// It prints a line for every moment a part of a boss is more than 10 cm inside
// a gate or cover, or more than 12 cm under the floor, and for any part that
// comes within 1.2 m of the camera. E is the entrance and L the death. Some
// lines are meant: the Monolith holds on to its gate, and the Undertow swims.
// With --gaps it also says how far a big body is off the floor.
import { chromium } from 'playwright'
import { createServer } from 'vite-plus'
import { STAGES } from '../src/systems/stages.ts'
import { PLACES } from '../src/systems/tower.ts'

const val = (n, d) =>
  process.argv
    .slice(2)
    .find((a) => a.startsWith(`--${n}=`))
    ?.split('=')[1] ?? d
const bosses = val('bosses', [...new Set(PLACES.map((place) => STAGES[place].boss))].join()).split(',')
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { headless: false, channel: process.env.BROWSER_CHANNEL }),
  args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
})

async function measure({ boss, step, float }) {
  __lab.pause(true)
  const { layout, activeIn, tileAt } = await import('/src/terrain.ts')
  const { ground } = await import('/src/collision.ts')
  const lines = []
  const look = (name) => {
    const { cast, director } = window.__match
    const game = __lab.game
    if (!director.act) return
    const map = layout(game)
    const solid = map.blocks.filter(
      (o) => o.kind !== 'floor' && (game.damage[o.id] ?? 0) < o.hp && activeIn(game, map.blocks, o),
    )
    for (const [id, { hero }] of cast) {
      if (!director.stars(id) || !hero.root.visible) continue
      hero.root.updateMatrixWorld(true)
      let skin
      hero.root.traverse((o) => (skin ??= o.isSkinnedMesh ? o : undefined))
      if (!skin) continue
      const v = hero.root.position.clone()
      let under = 0,
        lens = 0,
        high = Infinity
      const inside = {}
      for (let i = 0; i < skin.geometry.attributes.position.count; i += 3) {
        skin.getVertexPosition(i, v).applyMatrix4(skin.matrixWorld)
        if (tileAt(game, v)) under = Math.max(under, ground(game, v) - v.y)
        if (hero.root.scale.x > 1.5) high = Math.min(high, v.y - ground(game, v))
        if (v.distanceTo(director.stage.eye) < 1.2) lens++
        for (const o of solid) {
          const c = Math.cos(o.yaw),
            s = Math.sin(o.yaw),
            x = v.x - o.x,
            z = v.z - o.z
          const deep = Math.min(
            o.w / 2 - Math.abs(x * c - z * s),
            o.d / 2 - Math.abs(x * s + z * c),
            o.h - v.y,
            v.y + 0.5,
          )
          if (deep > 0.1) inside[o.kind + o.id] = Math.max(inside[o.kind + o.id] ?? 0, deep)
        }
      }
      const found = Object.entries(inside).map(([k, deep]) => `${k} ${deep.toFixed(1)}`)
      if (under > 0.12) found.unshift(`floor ${under.toFixed(1)}`)
      if (lens) found.push(`lens ${lens}`)
      if (float && high < Infinity && high > 0.12) found.push(`gap ${high.toFixed(1)}`)
      if (found.length) lines.push(`  ${name} ${id}: ${found.join(', ')}`)
    }
  }
  const show = async (left) => {
    __lab.act((g) => {
      g.timer = left(g) + 1 / 60
    })
    await __lab.step(1)
  }
  for (let t = step; t < 5.6; t += step) {
    await show(() => 5.6 - t)
    look('E' + t.toFixed(1))
  }
  await show(() => 0)
  await __lab.step(40)
  __lab.killAll()
  await __lab.step(2)
  for (let t = 0.1; t < (boss === 'maker' ? 5.4 : 3.6); t += step) {
    await show((g) => (g.wave >= 35 ? 5.6 : 3.7) - t)
    look('L' + window.__match.director.stage.t.toFixed(1))
  }
  return lines
}

try {
  await Promise.all(
    bosses.map(async (boss) => {
      for (const seed of val('seeds', '7').split(',')) {
        const page = await browser.newPage({ viewport: { width: 320, height: 180 } })
        page.setDefaultTimeout(180000)
        page.on('pageerror', (e) => console.error(boss, e.stack))
        // Keep hold of the match the page builds.
        await page.route(/\/src\/matchWorld\.ts/, async (route) => {
          const response = await route.fetch()
          const body = (await response.text()).replace(
            /\bintro = 0;/,
            'intro = ((window.__match = this), 0);',
          )
          await route.fulfill({ response, body })
        })
        await page.goto(`${server.resolvedUrls.local[0]}?boss=${boss}&seed=${seed}&god=1`)
        await page.waitForFunction(() => window.__lab?.game?.phase === 'intro' && window.__match)
        const lines = await page.evaluate(measure, {
          boss,
          step: Number(val('step', 0.2)),
          float: process.argv.includes('--gaps'),
        })
        console.log([`${boss}, seed ${seed}: ${lines.length} lines`, ...lines].join('\n'))
        await page.close()
      }
    }),
  )
} finally {
  await browser.close()
  await server.close()
}
