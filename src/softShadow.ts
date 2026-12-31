import { Matrix4, Texture, Vector2, Vector3, type DirectionalLight, type Mesh } from 'three'
import {
  dot,
  float,
  Fn,
  If,
  int,
  ivec2,
  Loop,
  max,
  renderGroup,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { drawTo, onCourt, place, seenFromAbove, sheet } from './courtField.ts'
import { look, shown } from './looks.ts'
import type { Renderer } from './passes.ts'
import type { Shade } from './shade.ts'

// A shadow is sharp where it leaves the foot of something and wide where it
// falls from high up, since the sun is a disc and not a point. How wide is found
// out for the floor from above, once in a while of space, and not again for each
// pixel of the screen. It needs to read depths from the shadow map one by one,
// which the fallback can't.
export const softShadow = look('softShadow', {
  title: 'Shadows from high up fall softer than those at the feet',
  on: true,
  ms: 0.4,
  gpu: true,
})
// Metres of soft edge for each metre the light has fallen past something.
const DISC = 0.13
// Look this far to either side for what might be in the way.
const LOOK = 0.62
const LOOKS = 5

const picture = texture(new Texture()) as Shade
const level = uniform(0).setGroup(renderGroup)
// The court lies at a slant to the light. Looking to one side of a spot must
// allow for that, or the floor would seem to stand in its own way. In shares of
// the depth of the map, for each metre along it.
const tilt = uniform(new Vector2()).setGroup(renderGroup)
const up = new Vector3()
// Half the width of the edge of a shadow that falls on this place, in metres.
export const softAt = Fn(([p]: [Shade]) => {
  const wide = float(0).toVar()
  If(level.greaterThan(0), () => {
    wide.assign(picture.sample(onCourt(p)).level(0).r.mul(softShadow.strength))
  })
  return wide
})

export class SoftShadow {
  private readonly toMap = uniform(new Matrix4())
  private readonly deep = uniform(99)
  private readonly wide = uniform(50)
  private readonly side = uniform(2048)
  private readonly target = seenFromAbove(256)
  private quad?: Mesh

  // The shader is made for the very shadow map it reads, which Three only has
  // once it has drawn one.
  private searching(map: Texture) {
    const depth = texture(map) as Shade
    const at = place()
    const search = Fn(() => {
      const seen = this.toMap.mul(vec4(vec3(at.x, 0.02, at.y), 1)).xyz.toVar()
      const middle = vec2(seen.x, seen.y.oneMinus()).toVar()
      const step = (2 * LOOK) / (LOOKS - 1)
      const sum = vec2(0).toVar()
      const span = { start: int(0), end: int(LOOKS), type: 'int' } as const
      Loop(span, span, ({ i, j }: { i: Shade; j: Shade }) => {
        const off = vec2(i.toFloat(), j.toFloat())
          .sub((LOOKS - 1) / 2)
          .mul(step)
          .toVar()
        const spot = ivec2(middle.add(off.div(this.wide)).mul(this.side)).toVar()
        const gap = seen.z.add(dot(off, tilt)).sub(depth.load(spot).r).mul(this.deep).toVar()
        If(gap.greaterThan(0.35).and(gap.lessThan(30)), () => {
          sum.addAssign(vec2(gap, 1))
        })
      })
      return vec4(sum.x.div(max(sum.y, 1)).mul(DISC).min(LOOK), 0, 0, 1)
    })
    return sheet(search())
  }

  // The shadow map of the last frame says how wide the edges of this one are.
  render(renderer: Renderer, sun: DirectionalLight) {
    const { map, matrix, camera, mapSize } = sun.shadow
    level.value = Number(shown(softShadow) && !!map?.depthTexture)
    if (!level.value) return
    this.toMap.value.copy(matrix)
    this.deep.value = camera.far - camera.near
    up.set(0, 1, 0).transformDirection(camera.matrixWorldInverse)
    tilt.value.set(up.x, -up.y).divideScalar(up.z * this.deep.value)
    this.wide.value = camera.right - camera.left
    this.side.value = mapSize.x
    this.quad ??= this.searching(map!.depthTexture!)
    drawTo(renderer, this.target, this.quad)
    picture.value = this.target.texture
  }
}

// The share of the light that gets past, over an edge `wide` metres to a side.
// `look` asks the shadow map about one spot, so far to the side and so deep.
export const spreadOver = (look: (off: Shade, deeper: Shade) => Shade, wide: Shade) =>
  Fn(() => {
    const sum = vec2(0).toVar()
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const weight = (3 - Math.abs(i)) * (3 - Math.abs(j))
        const off = vec2(i, j).mul(wide.mul(0.42)).toVar()
        sum.addAssign(vec2(look(off, dot(off, tilt)).mul(weight), weight))
      }
    return sum.x.div(sum.y)
  })()
