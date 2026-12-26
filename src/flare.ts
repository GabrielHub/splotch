import { dot, exp, float, Fn, If, length, Loop, max, min, smoothstep, vec2, vec3, vec4 } from 'three/tsl'
import { look } from './looks.ts'
import type { Shade } from './shade.ts'

// What a lens does with a light too bright for it. Both read the halo of a
// spell, so only magic can set them off, and both end up in that halo, which
// keeps to a ceiling that leaves every warning readable.
export const streak = look('streak', {
  title: 'Anamorphic flare: a streak across the brightest magic',
  on: false,
  ms: 0.1,
  why: 'A line across the court reads as a beam, and beams hurt',
})
export const ghosts = look('ghosts', {
  title: 'Lens flare: ghosts of a bright spell across the picture',
  on: false,
  ms: 0.1,
  why: 'Spots of color drift over the stone where nothing is happening',
})

const REACH = 14
// `halo` is the tight blur of the magic. Half of a streak is this many steps.
export const flared = (halo: Shade, at: Shade, shape: Shade): Shade =>
  Fn(() => {
    const out = vec3(0).toVar()
    const hot = (p: Shade): Shade => {
      const c = halo.sample(p).level(0).rgb.toVar()
      return c.mul(smoothstep(0.08, 0.4, dot(c, vec3(0.36, 0.5, 0.14))))
    }
    If(streak.value.greaterThan(0), () => {
      Loop({ start: -REACH, end: REACH, type: 'int', condition: '<=' }, ({ i }: { i: Shade }) => {
        const far = float(i).div(REACH).toVar()
        const w = exp(far.mul(far).mul(-3.5))
        const c = hot(at.add(vec2(far.mul(0.2), 0)))
        // The far ends lose their own color and turn blue, as they do on film.
        const blue = vec3(0.35, 0.6, 1).mul(max(c.r, max(c.g, c.b)))
        out.addAssign(c.mul(0.4).add(blue.mul(0.6)).mul(w).mul(streak.strength))
      })
      out.mulAssign(9 / REACH)
    })
    If(ghosts.value.greaterThan(0), () => {
      const to = vec2(0.5).sub(at).toVar()
      const ghost = (reach: number, tint: number[], strength: number) => {
        const p = at.add(to.mul(reach)).toVar()
        const rim = smoothstep(0.1, 0.5, min(min(p.x, p.y), min(p.x.oneMinus(), p.y.oneMinus())).mul(4))
        out.addAssign(
          hot(p)
            .mul(vec3(...tint))
            .mul(rim)
            .mul(ghosts.strength)
            .mul(strength),
        )
      }
      ghost(1.6, [0.5, 0.9, 1], 0.5)
      ghost(2.5, [1, 0.6, 0.8], 0.35)
      ghost(3.4, [0.7, 1, 0.6], 0.3)
      ghost(-0.7, [0.7, 0.6, 1], 0.3)
      // A ring of light all the way round, a fixed distance from its source.
      const r = length(to.mul(shape)).toVar()
      const p = at.add(to.div(max(r, 1e-3)).mul(0.42).div(shape))
      out.addAssign(hot(p).mul(0.25).mul(ghosts.strength))
    })
    return vec4(out, 1)
  })()
