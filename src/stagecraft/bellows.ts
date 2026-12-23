// It sinks out of the open water above, small, and fills as it comes.
import { LAND } from './cues'
import { crash } from './debris'
import { jolt, span, type Staging } from './stage'

export const bellows: Staging = {
  enter: {
    play(s) {
      const { t, body, rig } = s
      const down = span(t, 0.4, LAND)
      body.y += 9 * (1 - down)
      body.yaw += 3 * (1 - down)
      body.tall = body.wide = 0.6 + 0.4 * down - 0.1 * jolt(t, LAND, 0.4)
      rig.puff = 0.25 + 0.75 * down
      s.film(
        [
          { at: 0, eye: [3, 1.8, 13], look: [0, 6, 0], toEye: [1.5, 1.6, 11], toLook: [0, 4, 0] },
          { at: 2.6, eye: [-2.4, 1.6, 10], look: [0, 4, 0], toEye: [-1.2, 2, 9.4], toLook: [0, 2.4, 0] },
        ],
        [LAND + 0.72, 5.5],
      )
    },
  },
  leave: {
    play(s) {
      const { t, body, rig } = s
      const gone = span(t, 0.5, 2)
      body.y += 5 * gone
      body.roll = 9 * gone
      body.tall = body.wide = 1 - gone
      body.shown = t < 2
      rig.puff = 1 - gone
      s.film(
        [{ at: 0, eye: [3.4, 2.4, 10], look: [0, 2.2, 0], toEye: [2.4, 2.2, 10], toLook: [0, 4, 0] }],
        [2.5, 3.18],
      )
    },
    paint(s, fx, g) {
      crash(fx, g, s.body.x, s.body.z, s.t - 2, 3, '#ff9cc0')
    },
  },
}
