import {
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  PlaneGeometry,
  RenderTarget,
  Texture,
  Vector4,
} from 'three'
import {
  dot,
  Fn,
  If,
  int,
  length,
  Loop,
  max,
  min,
  positionGeometry,
  texture,
  uniform,
  uniformArray,
  uv,
  vec2,
  vec4,
} from 'three/tsl'
import { broken, type Game } from './model.ts'
import { compiled, lens, type Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'
import { FIELD } from './sunlight.ts'
import { active, layout } from './terrain.ts'

// Pictures of the court from above that shaders read by place. The same metre
// lies at the same spot in all of them.
export const seenFromAbove = (size: number) =>
  new RenderTarget(size, size, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })
export const onCourt = (p: Shade): Shade => p.div(FIELD).add(0.5)
// Which place of the court a pixel of such a picture is. It is read from the top
// down, so turn it over.
export const place = (): Shade => vec2(uv().x, uv().y.oneMinus()).sub(0.5).mul(FIELD) as unknown as Shade
const plane = new PlaneGeometry(2, 2)
export function sheet(fragmentNode: Shade) {
  const options = {
    fragmentNode: fragmentNode as never,
    vertexNode: vec4(positionGeometry.xy, 0, 1),
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: NoBlending,
  }
  const quad = new Mesh(plane, new Drawn({}, options))
  quad.frustumCulled = false
  return quad
}
export function drawTo(renderer: Renderer, target: RenderTarget, quad: Mesh) {
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.render(quad, lens)
  renderer.setRenderTarget(previous)
}
export function readyFor(renderer: Renderer, target: RenderTarget, quad: Mesh) {
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  const ready = compiled(renderer, quad)
  renderer.setRenderTarget(previous)
  return ready
}

// How far it is from any place to the nearest thing that stands there, and how
// tall that is. Light finds its way past them by this. See spellMap.ts, for the
// shadows of spells, and skyLight.ts, for how much sky a wall takes away.
const BODIES = 64
const list = () => Array.from({ length: BODIES }, () => new Vector4())
const picture = texture(new Texture()) as Shade
// x and y for anything at all, z and w for stone alone.
export const nearest = (p: Shade): Shade => picture.sample(onCourt(p)).level(0)

const standing = (count: Shade, stones: Shade, places: Shade, sizes: Shade) =>
  Fn(([p]: [Shade]) => {
    const near = vec4(9, 0, 9, 0).toVar()
    Loop({ start: int(0), end: count, type: 'int' }, ({ i }: { i: Shade }) => {
      const at = places.element(i).toVar()
      const size = sizes.element(i).toVar()
      const off = p.sub(at.xy).toVar()
      const turned = vec2(dot(off, at.zw), dot(off, vec2(at.w.negate(), at.z)))
      const past = turned.abs().sub(size.xy).toVar()
      const outside = length(max(past, 0))
      const d = outside
        .add(min(max(past.x, past.y), 0))
        .sub(size.z)
        .toVar()
      If(d.lessThan(near.x), () => {
        near.xy.assign(vec2(d, size.w))
      })
      If(i.lessThan(stones).and(d.lessThan(near.z)), () => {
        near.zw.assign(vec2(d, size.w))
      })
    })
    return near
  })

export class CourtField {
  private readonly places = list()
  private readonly sizes = list()
  private readonly count = uniform(0, 'int')
  private readonly stones = uniform(0, 'int')
  private readonly target = seenFromAbove(256)
  private readonly quad = sheet(
    standing(
      this.count as unknown as Shade,
      this.stones as unknown as Shade,
      uniformArray(this.places, 'vec4') as unknown as Shade,
      uniformArray(this.sizes, 'vec4') as unknown as Shade,
    )(place()),
  )

  // A box turned by `yaw`, or with no sides a pillar as thick as `round`.
  private stand(x: number, z: number, yaw: number, w: number, d: number, round: number, tall: number) {
    const n = this.count.value as number
    if (n >= BODIES) return
    this.places[n].set(x, z, Math.cos(yaw), -Math.sin(yaw))
    this.sizes[n].set(w, d, round, tall)
    this.count.value = n + 1
  }

  render(renderer: Renderer, game: Game) {
    this.count.value = 0
    for (const b of layout(game).covers)
      if (active(game, b) && !broken(game, b)) this.stand(b.x, b.z, b.yaw, b.w / 2, b.d / 2, 0, b.h)
    this.stones.value = this.count.value
    for (const a of game.actors)
      if (a.hp > 0 && a.y < 1.2) this.stand(a.x, a.z, 0, 0, 0, 0.36 * a.scale, a.y + 2.1 * a.scale)
    this.draw(renderer)
  }
  private draw(renderer: Renderer) {
    drawTo(renderer, this.target, this.quad)
    picture.value = this.target.texture
  }
  warm(renderer: Renderer) {
    this.draw(renderer)
  }
  compile(renderer: Renderer) {
    return readyFor(renderer, this.target, this.quad)
  }
}
