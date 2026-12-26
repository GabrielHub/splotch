// Whatever flies off a blow, moved by the graphics card. The game only says
// what happened and where. A shader throws the pieces, carries them through the
// air, stops them on the stone and turns their pages, so thousands cost no more
// than a handful. Without WebGPU the game throws a few of its own instead.
import * as T from 'three'
import {
  cameraProjectionMatrix,
  cameraViewMatrix,
  cos,
  Discard,
  exp,
  float,
  floor,
  Fn,
  hash,
  If,
  instancedArray,
  instanceIndex,
  int,
  length,
  Loop,
  max,
  mix,
  positionGeometry,
  select,
  sin,
  smoothstep,
  texture,
  uint,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { ComputeNode } from 'three/webgpu'
import { crest, floorOn } from '../floorCast.ts'
import { floorPages } from '../floorPages.ts'
import { gusts } from '../gusts.ts'
import { GLOWING } from '../layers.ts'
import { look, shown } from '../looks.ts'
import type { Renderer } from '../passes.ts'
import { Drawn, finished, type Shade } from '../shade.ts'
import { BOOKS, flipbook, FRAMES, type Book } from './flipbook.ts'
import { edition, STUFFS, THROWS, type Throw } from './throws.ts'

export const motes = look('motes', {
  title: 'Sparks, embers and splashes moved by the graphics card',
  on: true,
  gpu: true,
  ms: 0,
})

const COUNT = 6144
// Handfuls that can leave in one frame. A few more wait for the next.
const HANDFULS = 14,
  WAITING = 40
// Numbers to a handful and to a stuff, four at a time.
const H = 4,
  S = 3
const SKY = 0xffffff

type Handful = {
  at: T.Vector3
  out: number
  up: number
  dx: number
  dz: number
  book: number
  count: number
  color: T.Color
}

const tint = new T.Color()

// How the pieces of one kind behave, as the shader reads it.
function tuned(book: Book): T.Vector4[] {
  const { gravity, drag, bounce, curl, size, stretch, life, pages, lit } = STUFFS[book]
  return [
    new T.Vector4(gravity, drag, bounce, curl),
    new T.Vector4(size, stretch, life, pages),
    new T.Vector4(lit, 0, 0, 0),
  ]
}

export class Motes {
  readonly mesh: T.Mesh
  private readonly waiting: Handful[] = []
  private readonly handfuls = Array.from({ length: HANDFULS * H }, () => new T.Vector4())
  private readonly table = BOOKS.flatMap(tuned)
  private readonly uniforms = {
    elevation: texture(new T.Texture()) as Shade,
    dt: uniform(0) as Shade,
    clock: uniform(0) as Shade,
    thrown: uniform(0, 'int') as Shade,
    // 1 to end whatever is still flying, such as pieces from the match before.
    swept: uniform(1) as Shade,
    ...floorPages,
  }
  private readonly move: ComputeNode
  private edition = 0
  // The slot the next piece takes. The oldest make room for it.
  private next = 0
  private step = 0
  // Seconds until the last one is gone.
  private left = 0

  constructor() {
    // Where it is and how old, how fast and how long it lasts, its color and
    // its kind, and then its size, its own number and when it came to rest.
    const place = instancedArray(COUNT, 'vec4'),
      speed = instancedArray(COUNT, 'vec4'),
      dye = instancedArray(COUNT, 'vec4'),
      self = instancedArray(COUNT, 'vec4')
    const { uniforms } = this
    const thrown = uniformArray(this.handfuls, 'vec4') as Shade
    const stuff = uniformArray(this.table, 'vec4') as Shade
    const blasts = uniformArray(gusts.value, 'vec4') as Shade
    const { floorAt, paved } = floorOn(uniforms.elevation)

    this.move = Fn(() => {
      const p = place.element(instanceIndex).toVar(),
        v = speed.element(instanceIndex).toVar(),
        me = self.element(instanceIndex).toVar()
      If(uniforms.swept.greaterThan(0), () => {
        v.w.assign(0)
      })
      Loop({ start: int(0), end: uniforms.thrown, type: 'int' }, ({ i }: { i: Shade }) => {
        const [from, way, kind, ink] = [0, 1, 2, 3].map((k) => thrown.element(i.mul(H).add(k)))
        // Its place in the handful, counting on round the end of the list.
        const slot = instanceIndex.add(COUNT).sub(uint(from.w)).mod(COUNT).toVar()
        If(slot.lessThan(uint(way.w)), () => {
          const pick = (n: number) => hash(slot.mul(8).add(n).add(uint(kind.w)))
          const turn = pick(0)
            .mul(Math.PI * 2)
            .toVar()
          const pace = pick(1).mul(0.85).add(0.15).mul(way.x).toVar()
          const rise = pick(2).toVar()
          v.assign(
            vec4(
              sin(turn)
                .mul(pace)
                .add(way.y.mul(pick(3).mul(0.7).add(0.5))),
              rise.mul(rise).mul(0.7).add(0.3).mul(kind.x).mul(pick(4).mul(0.7).add(0.3)),
              cos(turn)
                .mul(pace)
                .add(way.z.mul(pick(3).mul(0.7).add(0.5))),
              stuff.element(int(kind.y).mul(S).add(1)).z.mul(pick(5).mul(0.8).add(0.45)),
            ),
          )
          p.assign(vec4(from.xyz.add(vec3(0, pick(6).mul(0.45), 0)), 0))
          dye.element(instanceIndex).assign(vec4(ink.rgb, kind.y))
          me.assign(vec4(pick(7).mul(0.75).add(0.6), pick(8), 0, 0))
        })
      })
      If(p.w.lessThan(v.w), () => {
        const { dt } = uniforms
        const own = int(dye.element(instanceIndex).w).mul(S).toVar()
        const air = stuff.element(own).toVar()
        p.w.addAssign(dt)
        If(me.z.equal(0), () => {
          v.y.subAssign(air.x.mul(dt))
          // Eddies, a little different for each piece.
          const q = p.xyz.mul(1.3).add(uniforms.clock.mul(0.7)).add(me.y.mul(9)).toVar()
          const eddy = vec3(
            sin(q.y.mul(1.7)).add(cos(q.z.mul(2.3))),
            sin(q.z.mul(1.9)).add(cos(q.x.mul(1.4))),
            sin(q.x.mul(2.1)).add(cos(q.y.mul(1.2))),
          )
          v.xyz.addAssign(eddy.mul(air.w).mul(dt))
          // A blast nearby sweeps up what is light enough to care.
          Loop(gusts.value.length, ({ i }: { i: Shade }) => {
            const g = blasts.element(i).toVar()
            const away = p.xz.sub(g.xy).toVar()
            const far = max(0.4, length(away)).toVar()
            const push = g.w
              .mul(max(0, far.div(g.w.mul(5).add(4)).oneMinus()))
              .mul(exp(g.z.mul(-7)))
              .mul(air.y)
              .mul(16)
            v.xz.addAssign(away.div(far).mul(push).mul(dt))
          })
          v.xyz.mulAssign(exp(air.y.negate().mul(dt)))
          p.xyz.addAssign(v.xyz.mul(dt))
          // Ask for the floor only where the highest stone could be.
          If(p.y.lessThan(crest.add(0.05)).and(v.y.lessThan(0)), () => {
            const under = floorAt(p.xz).add(0.03).toVar()
            If(
              p.y
                .lessThan(under)
                .and(p.y.greaterThan(under.sub(crest.add(0.6))))
                .and(paved(p.xz)),
              () => {
                p.y.assign(under)
                // One that doesn't bounce lies down where it lands.
                If(air.z.mul(v.y.negate()).lessThan(0.5), () => {
                  me.z.assign(max(p.w, 1e-3))
                  v.xyz.assign(vec3(0))
                  // It has a moment to be seen there, and no more.
                  v.w.assign(max(v.w, p.w.add(0.16)).min(p.w.add(0.42)))
                }).Else(() => {
                  v.y.mulAssign(air.z.negate())
                  v.xz.mulAssign(0.62)
                })
              },
            )
          })
        })
      })
      place.element(instanceIndex).assign(p)
      speed.element(instanceIndex).assign(v)
      self.element(instanceIndex).assign(me)
    })().compute(COUNT) as unknown as ComputeNode

    const [p, v, ink, me] = [place, speed, dye, self].map((list: Shade) => list.toAttribute() as Shade)
    const corner = positionGeometry.xy
    const kind = int(ink.w)
    const book = stuff.element(kind.mul(S).add(1))
    const alive = p.w.lessThan(v.w)
    const down = me.z.greaterThan(0)
    const vertexNode = Fn(() => {
      const size = book.x
        .mul(me.x)
        .mul(smoothstep(0, 0.22, v.w.sub(p.w).div(v.w)))
        .toVar()
      const at = cameraViewMatrix.mul(vec4(p.xyz, 1)).toVar()
      const going = cameraViewMatrix.mul(vec4(v.xyz, 0)).xy.toVar()
      const pace = length(going).toVar()
      // What draws out points the way it flies. The rest keep a lean of their own.
      const lean = me.y.mul(Math.PI * 2)
      const along = select(
        book.y.greaterThan(0).and(pace.greaterThan(0.2)),
        going.div(max(pace, 0.001)),
        vec2(sin(lean), cos(lean)),
      ).toVar()
      const reach = along
        .mul(corner.y.mul(size).mul(pace.mul(book.y).add(1)))
        .add(vec2(along.y, along.x.negate()).mul(corner.x.mul(size)))
      const upright = at.add(vec4(reach, 0, 0))
      const lying = cameraViewMatrix.mul(vec4(p.xyz.add(vec3(corner.x, 0, corner.y).mul(size.mul(1.5))), 1))
      const seen = cameraProjectionMatrix.mul(select(down.and(book.y.greaterThan(0)), lying, upright))
      // One that is gone is drawn nowhere.
      return select(alive, seen, vec4(0, 0, 2, 1))
    })()

    // The page it is open at. A book of eight either loops while it flies or is
    // read through once. What lands on the stone turns to its last four.
    const page = Fn(() => {
      const looped = floor(p.w.mul(book.w).add(me.y.mul(FRAMES)))
      const read = floor(p.w.div(max(v.w, 0.01)).mul(FRAMES))
      const ends = kind.equal(BOOKS.indexOf('drop')).or(kind.equal(BOOKS.indexOf('blot')))
      const flying = select(book.w.greaterThan(0), looped.mod(select(ends, float(4), float(FRAMES))), read)
      const rest = v.w.sub(me.z)
      const landed = floor(p.w.sub(me.z).div(max(rest, 0.01)).mul(4)).clamp(0, 3)
      return select(down.and(ends), landed.add(4), flying.clamp(0, FRAMES - 1))
    })()
    const pages = texture(flipbook()) as Shade
    const st = varying(
      vec2(page, float(kind))
        .add(vec2(corner.x.mul(0.5).add(0.5), corner.y.mul(-0.5).add(0.5)).mul(0.96).add(0.02))
        .div(vec2(FRAMES, BOOKS.length)),
    )
    const color = varying(ink.rgb)
    const lit = varying(stuff.element(kind.mul(S).add(2)).x)
    this.mesh = new T.Mesh(
      new T.InstancedBufferGeometry(),
      new Drawn(uniforms, {
        vertexNode,
        fragmentNode: Fn(() => {
          const print = pages.sample(st).toVar()
          Discard(print.a.lessThan(0.08))
          print.rgb.divAssign(print.a)
          const drawn = mix(vec3(0.035, 0.02, 0.05), color, print.r).toVar()
          drawn.assign(mix(drawn, vec3(1, 0.99, 0.93), print.g))
          // Only magic blooms. Stone and ink stay dark in the picture of the light.
          return vec4(drawn.mul(mix(lit, 1, finished)), print.a)
        })(),
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    )
    const plane = new T.PlaneGeometry(2, 2)
    const geometry = this.mesh.geometry as T.InstancedBufferGeometry
    geometry.index = plane.index
    geometry.setAttribute('position', plane.attributes.position)
    geometry.instanceCount = COUNT
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 9.8
    this.mesh.layers.enable(GLOWING)
    this.mesh.visible = false
  }

  // Whether more is waiting than two frames can throw.
  get crowded() {
    return this.waiting.length > HANDFULS * 2
  }
  // A handful of one stuff. `way` is the direction of the blow.
  toss(
    book: Book,
    { out, up, along }: Pick<Throw, 'out' | 'up' | 'along'>,
    count: number,
    at: { x: number; y: number; z: number },
    way: { dx: number; dz: number },
    color: T.ColorRepresentation = SKY,
  ) {
    const n = Math.round(count * motes.strength.value)
    if (n < 1) return
    if (this.waiting.length >= WAITING) this.waiting.shift()
    // Shaders here mix display colors.
    tint.set(color).convertLinearToSRGB()
    this.waiting.push({
      at: new T.Vector3(at.x, at.y, at.z),
      out,
      up,
      dx: way.dx * along,
      dz: way.dz * along,
      book: BOOKS.indexOf(book),
      count: Math.min(n, COUNT >> 2),
      color: tint.clone(),
    })
  }

  // Once a frame of the fight, with the time that passed in it.
  update(dt: number, elevation: T.Texture) {
    this.uniforms.elevation.value = elevation
    // Time that passed while nothing flew is not owed to the next piece.
    this.step = this.mesh.visible ? this.step + dt : dt
    this.left = Math.max(0, this.left - dt)
    if (!shown(motes)) this.waiting.length = 0
    this.mesh.visible = shown(motes) && (this.left > 0 || this.waiting.length > 0)
    // Nothing moves them while they aren't drawn, so end whatever was in the air.
    if (!this.mesh.visible) this.uniforms.swept.value = 1
  }

  // Before the picture is drawn.
  run(renderer: Renderer) {
    if (!this.mesh.visible) return
    const { uniforms, handfuls, table } = this
    if (this.edition !== edition.value) {
      this.edition = edition.value
      BOOKS.flatMap(tuned).forEach((row, i) => table[i].copy(row))
    }
    const now = this.waiting.splice(0, HANDFULS)
    now.forEach((h, i) => {
      handfuls[i * H].set(h.at.x, h.at.y, h.at.z, this.next)
      handfuls[i * H + 1].set(h.out, h.dx, h.dz, h.count)
      handfuls[i * H + 2].set(h.up, h.book, 0, Math.floor(Math.random() * 1e6))
      handfuls[i * H + 3].set(h.color.r, h.color.g, h.color.b, 0)
      this.next = (this.next + h.count) % COUNT
      this.left = Math.max(this.left, STUFFS[BOOKS[h.book]].life * 1.3 + 0.45)
    })
    uniforms.thrown.value = now.length
    uniforms.dt.value = Math.min(0.05, this.step)
    uniforms.clock.value += uniforms.dt.value
    this.step = 0
    renderer.compute(this.move)
    uniforms.swept.value = 0
  }

  // Run it once, so the first blow of a match needs no new program.
  warm(renderer: Renderer) {
    this.toss('spark', THROWS.hit, 4, { x: 0, y: -40, z: 0 }, { dx: 0, dz: 0 })
    this.mesh.visible = true
    this.run(renderer)
  }
  reset() {
    this.waiting.length = 0
    this.left = this.step = 0
    this.uniforms.swept.value = 1
    this.mesh.visible = false
  }
}
