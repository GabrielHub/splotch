import { Vector4, type IUniform } from 'three'
import { exp, Fn, If, length, Loop, max, smoothstep, uniformArray, vec3 } from 'three/tsl'
import type { GameEvent, Point } from './model.ts'
import type { Shade } from './shade.ts'

// The air a big blow shoves outward. Whatever is loose on the court leans on
// it: flakes and seeds, tufts, scarves and coats. Nothing in the match reads
// it, so a gust can't move a fighter or a spell.
const MOST = 8
const LIFE = 1.7
// Metres a second the front travels.
const FRONT = 24
const reach = (power: number) => 4 + 5 * power

// Where each one started, how old it is, and its strength.
export const gusts: IUniform<Vector4[]> = {
  value: Array.from({ length: MOST }, () => new Vector4(0, 0, LIFE, 0)),
}

export function stillAir() {
  for (const g of gusts.value) g.set(0, 0, LIFE, 0)
}

export function gust(e: GameEvent) {
  if (e.small || e.hazard === 'echo') return
  let power = 0
  if (e.kind === 'impact' && (e.heavy || e.hazard || e.r >= 2.2))
    power = Math.min(1, e.r * (e.heavy || e.hazard ? 0.24 : 0.16))
  // A surge, a cone of fire or a run of vines leaves the hand with a shove.
  if (e.kind === 'wash' && e.heavy) power = 0.45 + 0.4 * (e.charge ?? 0)
  if (!power) return
  // Never cut one short. The flakes it still carries would jump home at once.
  // In a barrage that fills every slot, one more shove goes unnoticed.
  gusts.value.find((g) => !g.w)?.set(e.x, e.z, 0, power)
}

export function blow(dt: number) {
  for (const g of gusts.value) if (g.w && (g.z += dt) >= LIFE) g.w = 0
}

// The push at a point. It arrives with the front, then swings back and settles.
export function draught(x: number, z: number, out: Point) {
  out.x = out.z = 0
  for (const g of gusts.value) {
    if (!g.w) continue
    const dx = x - g.x,
      dz = z - g.y
    const d = Math.hypot(dx, dz)
    const near = 1 - d / reach(g.w)
    const t = g.z - d / FRONT
    if (near <= 0 || t <= 0) continue
    const push = (g.w * near * Math.min(1, t * 20) * Math.exp(-4.5 * t) * Math.cos(9 * t)) / Math.max(0.3, d)
    out.x += dx * push
    out.z += dz * push
  }
  return out
}

// How far the same blows have carried something adrift, in metres. It eases
// home again long after the front has passed, too slowly to look pulled.
const blasts = uniformArray(gusts.value, 'vec4')
export const blown = Fn(([p]: [Shade]) => {
  const at = vec3(0).toVar()
  Loop(MOST, ({ i }: { i: Shade }) => {
    const g = blasts.element(i).toVar()
    const away = p.sub(g.xy).toVar()
    const d = length(away).toVar()
    const near = d.div(g.w.mul(5).add(4)).oneMinus()
    const t = g.z.sub(d.div(FRONT))
    If(g.w.greaterThan(0).and(near.greaterThan(0)).and(t.greaterThan(0)), () => {
      const carry = g.w
        .mul(near)
        .mul(exp(t.mul(-9)).oneMinus())
        .mul(smoothstep(0.25, 1, g.z.div(LIFE)).oneMinus())
      const push = away.mul(6).div(max(d, 0.3))
      at.addAssign(carry.mul(vec3(push.x, 1.5, push.y)))
    })
  })
  return at
}).setLayout({ name: 'blown', type: 'vec3', inputs: [{ name: 'p', type: 'vec2' }] })
