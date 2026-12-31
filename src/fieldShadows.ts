import { LinearFilter, RenderTarget } from 'three'
import { Fn, If, uv, vec2, vec3, vec4 } from 'three/tsl'
import { drawTo, readyFor, sheet } from './courtField.ts'
import { look } from './looks.ts'
import type { Renderer } from './passes.ts'
import type { Shade } from './shade.ts'
import { open } from './spellMap.ts'

// What a machine without WebGPU gets, and one that can't keep up. Everything on
// the court is a pillar or a box here, so a shadow has no arms, but it falls in
// the right place and opens out as it goes.
export const fieldShadows = look('fieldShadows', {
  title: 'Shadows thrown by spells from a map of distances, where no ray is traced',
  on: true,
  free: true,
})

// The same patches of floor that the rays start from, one lamp to a channel.
export class FieldShadows {
  private readonly target = new RenderTarget(384, 384, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })
  private readonly quad

  constructor(lamps: Shade, count: number) {
    const spread = vec2(uv().x, uv().y.oneMinus()).sub(0.5).mul(2)
    const falls = Fn(() => {
      const past = vec3(1).toVar()
      for (let i = 0; i < count; i++) {
        const lamp = lamps.element(i).toVar()
        If(lamp.w.greaterThan(0), () => {
          past.element(i).assign(open(lamp.xz.add(spread.mul(lamp.w)), lamp.xyz, 0.16))
        })
      }
      return vec4(past, 1)
    })
    this.quad = sheet(falls())
  }

  render(renderer: Renderer) {
    drawTo(renderer, this.target, this.quad)
    return this.target.texture
  }
  compile(renderer: Renderer) {
    return readyFor(renderer, this.target, this.quad)
  }
}
