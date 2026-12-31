import { Color, Texture, Vector4, type PointLight } from 'three'
import {
  Break,
  dot,
  float,
  Fn,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  pow,
  renderGroup,
  smoothstep,
  sqrt,
  texture,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { drawTo, nearest, onCourt, place, readyFor, seenFromAbove, sheet } from './courtField.ts'
import { look, shown } from './looks.ts'
import type { Renderer } from './passes.ts'
import type { Shade } from './shade.ts'

// The scene has three lamps for spells, and a brighter spell takes the dimmest.
// Whatever a lamp doesn't give is drawn here instead: one picture of the light
// on the court, seen from above. The stone reads it once however many spells
// there are, so a crowd of them costs the same as a few.
export const spellMap = look('spellMap', {
  title: 'Every spell lights the court, and long ones all the way along',
  on: true,
  // Within the noise of tools/cost.mjs, as are the others below 1.
  ms: 0.3,
})

const MOST = 32
// As far as the lamps reach, and as they fall off. See stageScene.ts.
const REACH = 10
const DECAY = 1.62
// A long light is as bright as one of these for each stretch of it.
const STRETCH = 2.6
// What the shadow of something can't come from: the glove that holds the light.
const GRIP = 0.55
const STEPS = 12

// What everything on the court reads. `spellLevel` is 0 while there is no light.
const map = texture(new Texture()) as Shade
export const spellLevel = uniform(0).setGroup(renderGroup)
// The light that lands on level stone.
export const spelled = (p: Shade): Shade => map.sample(onCourt(p)).level(0).rgb
export const spellsLit = spellLevel.greaterThan(0) as unknown as Shade
// What a body catches of it. It is lit most on the side where the court is
// brighter, which is where the spell must be.
export const spellFill = Fn(([p, normal]: [Shade, Shade]) => {
  const out = vec3(0).toVar()
  If(spellLevel.greaterThan(0), () => {
    const here = spelled(p.xz).toVar()
    const glow = (x: number, z: number) => dot(spelled(p.xz.add(vec2(x, z))), vec3(0.4))
    const lean = vec2(glow(0.9, 0).sub(glow(-0.9, 0)), glow(0, 0.9).sub(glow(0, -0.9)))
    const toward = normalize(vec3(lean.x, dot(here, vec3(0.16)).add(0.02), lean.y))
    out.assign(here.mul(dot(normal, toward).mul(0.62).add(0.38).max(0)).div(Math.PI))
  })
  return out
})

const list = () => Array.from({ length: MOST }, () => new Vector4())

// Walk from the stone to the light along the distances above. A shadow is sharp
// at the foot of what throws it and opens out behind it.
export const open = Fn(([p, light, wide]: [Shade, Shade, Shade]) => {
  const way = light.xz.sub(p).toVar()
  const far = length(way).toVar()
  const ray = way.div(max(far, 0.001)).toVar()
  const along = float(0.1).toVar()
  const clear = float(1).toVar()
  Loop(STEPS, () => {
    If(along.greaterThan(far.sub(GRIP)).or(clear.lessThan(0.02)), () => {
      Break()
    })
    const met = nearest(p.add(ray.mul(along))).toVar()
    const share = along.div(far).toVar()
    If(light.y.mul(share).lessThan(met.y), () => {
      const seen = met.x
        .div(max(wide.mul(share), 0.03))
        .mul(0.5)
        .add(0.5)
      clear.assign(min(clear, seen.clamp(0, 1)))
    })
    along.addAssign(max(met.x, 0.16))
  })
  return clear.mul(clear).mul(clear.mul(-2).add(3))
})

// How bright a stage lamp is from the middle of its beam to the edge, as a maker
// of lamps would measure it: a hot middle, a dip, the ring its lens throws, and
// then nothing.
const LENS = [1, 0.97, 0.9, 0.8, 0.74, 0.78, 0.96, 0.9, 0]
const lens = uniformArray(LENS, 'float') as unknown as Shade
const beam = Fn(([out]: [Shade]) => {
  const at = out
    .mul(LENS.length - 1)
    .min(LENS.length - 1.001)
    .toVar()
  const i = int(at)
  // The last step falls to dark at once, which is the hard edge of the pool.
  const between = i.equal(LENS.length - 2).select(smoothstep(0.75, 1, at.fract()), at.fract())
  return mix(lens.element(i), lens.element(i.add(1)), between)
})

// All of a light that lands on one point of level stone.
function landing(count: Shade, starts: Shade, ends: Shade, hues: Shade) {
  return Fn(([at]: [Shade]) => {
    const sum = vec3(0).toVar()
    const p = vec3(at.x, 0, at.y).toVar()
    Loop({ start: int(0), end: count, type: 'int' }, ({ i }: { i: Shade }) => {
      const a = starts.element(i).toVar()
      const b = ends.element(i).toVar()
      const way = b.xyz.sub(a.xyz).toVar()
      const long = length(way).toVar()
      const share = dot(p.sub(a.xyz), way)
        .div(max(long.mul(long), 0.001))
        .toVar()
      const closest = a.xyz.add(way.mul(share.clamp(0, 1))).toVar()
      const d = length(p.sub(closest)).toVar()
      If(b.w.lessThan(0), () => {
        // A lamp that points somewhere. Its pool is as wide as was asked for,
        // and as bright as a spell burning just over the middle of it.
        const off = length(p.sub(a.xyz.add(way.mul(share))))
        const out = off.div(max(share, 0.05)).div(b.w.negate()).toVar()
        If(share.greaterThan(0).and(out.lessThan(1)), () => {
          const light = a.w
            .mul(0.2)
            .mul(beam(out))
            .div(max(share.mul(share), 0.2))
          sum.addAssign(
            hues
              .element(i)
              .mul(light)
              .mul(open(at, a.xyz, 0.3)),
          )
        })
      }).ElseIf(d.lessThan(REACH), () => {
        const light = float(0).toVar()
        If(long.lessThan(0.2), () => {
          light.assign(a.w.mul(closest.y).div(max(d.mul(pow(d, DECAY)), 0.01)))
        }).Else(() => {
          // The light of a whole line, worked out exactly: what the stone gets
          // from each part of it, added up from one end to the other.
          const foot = a.xyz.add(way.mul(share)).toVar()
          const off = max(length(p.sub(foot)), 0.3).toVar()
          const rise = way.y.div(long)
          const upTo = (l: Shade) => {
            const r = sqrt(off.mul(off).add(l.mul(l)))
            return foot.y.mul(l).div(off.mul(off).mul(r)).sub(rise.div(r))
          }
          const whole = upTo(share.oneMinus().mul(long)).sub(upTo(share.mul(long).negate()))
          light.assign(
            a.w
              .div(STRETCH)
              .mul(max(whole, 0))
              .mul(pow(off, 2 - DECAY)),
          )
        })
        const edge = pow(d.div(REACH), 4).oneMinus()
        light.mulAssign(edge.mul(edge))
        If(light.greaterThan(0.01), () => {
          sum.addAssign(
            hues
              .element(i)
              .mul(light)
              .mul(open(at, closest, b.w)),
          )
        })
      })
    })
    return vec4(sum, 1)
  })
}

type Shed = { from: Vector4; to: Vector4; color: Color; long: boolean }

export class SpellMap {
  // Every light that asked of late. `w` of an end is how bright, then how wide.
  readonly all: Shed[] = []
  private readonly starts = list()
  private readonly ends = list()
  private readonly hues = Array.from({ length: MOST }, () => new Color())
  private readonly count = uniform(0, 'int')
  private readonly target = seenFromAbove(512)
  private readonly quad = sheet(
    landing(
      this.count as unknown as Shade,
      uniformArray(this.starts, 'vec4') as unknown as Shade,
      uniformArray(this.ends, 'vec4') as unknown as Shade,
      uniformArray(this.hues, 'color') as unknown as Shade,
    )(place()),
  )

  // A spell that lights one place asks with one point, and a long one with two.
  // Whoever asked for the same light a moment ago goes on with it.
  shed(
    [ax, ay, az]: readonly [number, number, number],
    [bx, by, bz]: readonly [number, number, number],
    color: Color,
    power: number,
    wide = 0.22,
  ) {
    if (!shown(spellMap) || power < 0.05) return
    const long = Math.hypot(bx - ax, by - ay, bz - az) > 0.2
    const same = (o: Shed) =>
      o.long === long &&
      (o.from.x - ax) ** 2 + (o.from.y - ay) ** 2 + (o.from.z - az) ** 2 < 1.75 &&
      (o.to.x - bx) ** 2 + (o.to.y - by) ** 2 + (o.to.z - bz) ** 2 < 1.75
    let at = this.all.find(same)
    if (!at && this.all.length < MOST)
      this.all.push((at = { from: new Vector4(0, 0, 0, 0), to: new Vector4(), color: new Color(), long }))
    at ??= this.all.reduce((a, b) => (b.from.w < a.from.w ? b : a))
    if (at.from.w > power) return
    at.long = long
    at.from.set(ax, ay, az, power)
    at.to.set(bx, by, bz, wide)
    at.color.copy(color)
  }

  // A lamp somewhere above that lights a round pool of the court.
  aim(
    from: readonly [number, number, number],
    at: readonly [number, number, number],
    round: number,
    color: Color,
    power: number,
  ) {
    this.shed(from, at, color, power, -round)
  }

  // Once a frame, as the lamps do. See EffectDraw.dim.
  dim(decay: number) {
    let kept = 0
    for (const l of this.all) if ((l.from.w *= decay) > 0.05) this.all[kept++] = l
    this.all.length = kept
  }

  // Take what the three lamps already give off each light. Returns how many
  // lights still have something left to draw.
  share(lamps: readonly PointLight[]) {
    let n = 0
    if (shown(spellMap))
      for (const { from, to, color, long } of this.all) {
        let left = from.w
        if (!long)
          for (const { position: p, intensity } of lamps)
            if ((p.x - from.x) ** 2 + (p.y - from.y) ** 2 + (p.z - from.z) ** 2 < 1.75)
              left = Math.min(left, from.w - intensity)
        if (left < 0.05) continue
        this.starts[n].copy(from).setW(left)
        this.ends[n].copy(to)
        this.hues[n++].copy(color)
      }
    this.count.value = n
    spellLevel.value = Number(n > 0)
    return n
  }
  // How bright the map draws each of them.
  get drawn() {
    return this.starts.slice(0, this.count.value as number).map(({ w }) => w)
  }
  render(renderer: Renderer, lamps: readonly PointLight[]) {
    if (this.share(lamps)) this.draw(renderer)
  }
  private draw(renderer: Renderer) {
    drawTo(renderer, this.target, this.quad)
    map.value = this.target.texture
  }
  warm(renderer: Renderer) {
    this.draw(renderer)
  }
  compile(renderer: Renderer) {
    return readyFor(renderer, this.target, this.quad)
  }

  reset() {
    this.all.length = 0
    this.count.value = spellLevel.value = 0
  }
}
