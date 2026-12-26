import { Vector4 } from 'three'
import {
  cameraPosition,
  cos,
  float,
  Fn,
  If,
  int,
  length,
  Loop,
  max,
  min,
  sin,
  smoothstep,
  uniform,
  uniformArray,
  vec2,
  vec3,
} from 'three/tsl'
import { look, shown } from './looks.ts'
import type { Shade } from './shade.ts'

// Hot air over a fire bends whatever is seen through it. Copying the picture to
// look through costs 2.5 ms at 4K, and holds the fighters as well. So the stone
// bends its own drawing instead. That is nearly free, and no fighter, warning or
// spell can move with it, because none of them are part of the stone.
export const heatHaze = look('heatHaze', {
  title: 'Air that bends the stone behind a fire',
  on: true,
  ms: 0.05,
})

const LIMIT = 12
// How far a line is thrown, in metres.
const BEND = 0.15

export class Heat {
  // Where each fire is in xy, how wide in z and how hot in w.
  private readonly fires = Array.from({ length: LIMIT }, () => new Vector4())
  private readonly count = uniform(0, 'int')
  private readonly clock = uniform(0)
  private readonly list = uniformArray(this.fires, 'vec4') as Shade

  begin(time: number) {
    this.count.value = 0
    this.clock.value = time
  }
  // For whoever asked for less motion.
  rest() {
    this.count.value = 0
  }
  over(x: number, z: number, r: number, strength: number) {
    const i = this.count.value as number
    if (i >= LIMIT || strength < 0.02 || !shown(heatHaze)) return
    this.fires[i].set(x, z, r, strength)
    this.count.value = i + 1
  }

  // How hot the air is that a point of the court is seen through. Heat changes
  // slowly, so the corners of a stone are enough to ask at.
  readonly above = Fn(([p]: [Shade]) => {
    const hot = float(0).toVar()
    If(this.count.greaterThan(0), () => {
      const eye = cameraPosition.sub(p).toVar()
      const back = eye.xz.div(max(2, eye.y)).toVar()
      Loop({ start: int(0), end: this.count, type: 'int' }, ({ i }: { i: Shade }) => {
        const fire = this.list.element(i).toVar()
        // Low in the flames, and again where the hot air is still rising.
        const near = (height: number, wide: number): Shade =>
          smoothstep(0.5, wide, length(p.xz.add(back.mul(height)).sub(fire.xy)).div(fire.z)).oneMinus()
        hot.addAssign(max(near(0.5, 1.25), near(2.1, 1.35)).mul(fire.w))
      })
    })
    return min(hot, 1)
  })

  // Which way it throws the drawing there. Slow rolls carry quick ones upward.
  readonly thrown = Fn(([p, hot]: [Shade, Shade]) => {
    const push = vec2(0).toVar()
    If(hot.greaterThan(0.01), () => {
      const t = this.clock
      const roll = vec2(
        sin(
          p.z
            .mul(2.3)
            .add(t.mul(3.1))
            .add(sin(p.x.mul(1.7).sub(t))),
        ),
        cos(p.x.mul(2.1).add(p.z.mul(1.1)).add(t.mul(2.3))),
      ).toVar()
      const quick = vec2(
        sin(p.z.mul(6.1).add(t.mul(8.3)).add(roll.y.mul(1.6))),
        cos(p.z.mul(4.7).sub(p.x.mul(3.9)).add(t.mul(7.1)).add(roll.x)),
      )
      push.assign(roll.mul(0.6).add(quick.mul(0.4)).mul(hot).mul(BEND).mul(heatHaze.strength))
    })
    return vec3(push.x, 0, push.y)
  })
}
// The stone asks it and the effects feed it.
export const heat = new Heat()
