// It sinks out of the open water above, filling as it comes. It leaves the way
// it came, with less air in it.
import { LAND } from './cues'
import { jolt, span, type Staging } from './stage'

const AWAY = 2.4

export const bellows: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const sink = span(t, 0.2, LAND)
      body.y += 10 * (1 - sink)
      body.yaw += 1.6 * (1 - sink)
      const full = span(t, 2.4, LAND) * (1 - span(t, LAND + 0.4, 5.5))
      rig.air = 0.25 + 0.75 * full
      rig.land = 0.6 * jolt(t, LAND, 0.5)
      s.film(
        [
          { at: 0, eye: [-3, 2, 12], look: [0, 5, 0], toEye: [-1.5, 2, 10], toLook: [0, 3.6, 0] },
          { at: 2.6, eye: [2, 2, 9], look: [0, 2.6, 0], toEye: [-0.6, 2.2, 10], toLook: [0, 1.8, 0] },
        ],
        [LAND + 0.6, 5.5],
      )
      if (t < 2.6) s.look.y = body.y + 1.4
    },
    paint() {},
  },
  leave: {
    play(s) {
      const { t, body, rig } = s
      const rise = span(t, 0.3, AWAY)
      body.y += 5 * rise * rise
      body.yaw += 9 * rise * rise
      body.wide = body.tall = 1 - 0.6 * rise
      body.shown = t < AWAY
      rig.air = 0.9 * (1 - rise)
      s.film(
        [{ at: 0, eye: [1.6, 2.4, 10], look: [0, 1.8, 0], toEye: [-0.6, 2.4, 14], toLook: [0, 4.6, 0] }],
        [2.5, 3.18],
      )
    },
    paint() {},
  },
}
