import type { Game, Hazard } from '../model'
import { front, hole, plateOf, RUB, sheltered, WASH } from '../systems/crown'
import { broken } from '../model'
import { layout } from '../terrain'
import { alert, hash, pale, saturate, type EffectDraw } from './draw'

const stroke = (fx: EffectDraw, x: number, z: number, tx: number, tz: number) =>
  fx.line(x, 0.12, z, tx - x, 0, tz - z, 0.17, alert)

// The ground the top floor's hazards cover, and the water in one of them. The
// solid parts are in pageTools.ts.
export function drawPage(fx: EffectDraw, g: Game, h: Hazard) {
  const life = Math.max(0, h.life - fx.age)
  if (h.kind === 'press') {
    const f = 1 - life / h.duration
    for (const cut of plateOf(h)) {
      const { x, z, r } = hole(h, cut)
      const beat = 0.5 + 0.5 * Math.sin(fx.clock * 9)
      fx.magic.circle(x, z, r - 0.16, r + 0.1, pale, saturate(f * 6), 1)
      // Closing rings call everyone in.
      const pull = 1 - ((f * 5) % 1)
      fx.magic.circle(x, z, r * pull * 0.94, r * pull * 0.94 + 0.08, pale, 0.6 * saturate(f * 6), 1)
      if (f > 0.6) fx.magic.stamp('glow', x, 0.12, z, r * 1.5, pale, 0.22 * beat * (f - 0.6) * 2.5)
    }
    return
  }
  const to = front({ ...h, life })
  const wash = h.kind === 'wash'
  const warn = wash
    ? WASH.warn / (WASH.warn + (2 * WASH.from) / WASH.speed)
    : RUB.warn / (RUB.warn + (2 * RUB.from) / RUB.speed)
  const f = saturate((1 - life / h.duration) / warn)
  if (to === -Infinity) {
    // Arrows run the way it will go.
    const lanes = wash ? [-12, -8, -4, 0, 4, 8, 12] : [0]
    const half = wash ? 0.9 : RUB.half * 0.8
    const run = (fx.clock * 7) % 4.2
    for (const lane of lanes)
      for (let s = -15; s < 15; s += 4.2) {
        const d = s + run
        if (wash && d > -15 + f * 34) continue
        const x = h.x + h.dx * d + h.dz * lane,
          z = h.z + h.dz * d - h.dx * lane
        if (wash && sheltered(g, h, { x, z })) continue
        for (const e of [-1, 1])
          stroke(
            fx,
            x + h.dx * half * 0.5,
            z + h.dz * half * 0.5,
            x - h.dx * half * 0.4 + h.dz * e * half,
            z - h.dz * half * 0.4 - h.dx * e * half,
          )
      }
    if (!wash)
      for (const e of [-1, 1])
        stroke(
          fx,
          h.x - h.dx * 15 + h.dz * e * RUB.half,
          h.z - h.dz * 15 - h.dx * e * RUB.half,
          h.x + h.dx * (30 * f - 15) + h.dz * e * RUB.half,
          h.z + h.dz * (30 * f - 15) - h.dx * e * RUB.half,
        )
    else
      for (const b of layout(g).covers) {
        // Somewhere to stand, behind each house that is still up.
        if (b.holds || broken(g, b)) continue
        const back =
          (Math.abs(h.dx) > 0.5
            ? b.w * Math.abs(Math.cos(b.yaw)) + b.d * Math.abs(Math.sin(b.yaw))
            : b.d * Math.abs(Math.cos(b.yaw)) + b.w * Math.abs(Math.sin(b.yaw))) / 2
        fx.magic.circle(b.x + h.dx * (back + 1.1), b.z + h.dz * (back + 1.1), 0.95, 1.12, pale, 0.9 * f, 1)
      }
    return
  }
  if (!wash) {
    // Crumbs fly up behind it.
    for (let i = 0; i < 9; i++) {
      const s = hash(i * 7.1 + Math.floor(fx.clock * 14 + i * 0.4))
      const back = 1 + s * 3.4,
        off = (hash(i * 3.3) * 2 - 1) * RUB.half
      fx.magic.stamp(
        'smoke',
        h.x + h.dx * (to - back) + h.dz * off,
        0.3 + s * 0.9,
        h.z + h.dz * (to - back) - h.dx * off,
        0.5 + s * 0.6,
        '#ffffff',
        0.5,
      )
    }
    return
  }
  // It rises out of nothing, crosses the page and falls in on itself.
  const rise = saturate((to + WASH.from) / 7) * saturate((WASH.from - to) / 5)
  const parts = 5
  for (let i = 0; i < parts; i++) {
    const wide = 38 / parts
    fx.magic.breakers.wave('#2a9fc4', 4.6, (u, crest) => {
      const across = -19 + (i + u) * wide
      const wobble =
        0.5 * Math.sin(across * 0.41 + fx.clock * 1.3) + 0.24 * Math.sin(across * 1.13 - fx.clock * 2.1)
      const ahead = to + wobble
      crest.x = h.dx * ahead + h.dz * across
      crest.z = h.dz * ahead - h.dx * across
      crest.dx = h.dx
      crest.dz = h.dz
      crest.y = -0.12
      // A house splits it. Whoever is behind sees it close again past them.
      const open = sheltered(g, h, { x: crest.x - h.dx * 0.6, z: crest.z - h.dz * 0.6 })
      crest.height = (4.5 + 0.5 * Math.sin(across * 0.7 + fx.clock * 1.7)) * rise * (open ? 0.12 : 1)
      crest.girth = open ? 0.4 : 1
      return rise > 0.04 ? 1 : 0
    })
  }
  for (let i = 0; i < 26; i++) {
    const s = hash(i * 5.7 + Math.floor(fx.clock * 9 + i * 0.37))
    const across = (hash(i * 2.9) * 2 - 1) * 17
    const x = h.dx * (to + 1.6 + s) + h.dz * across,
      z = h.dz * (to + 1.6 + s) - h.dx * across
    if (sheltered(g, h, { x, z })) continue
    fx.magic.stamp('smoke', x, 0.4 + s * 3.4 * rise, z, 0.7 + s, '#f2fbff', 0.5 * rise)
  }
}
