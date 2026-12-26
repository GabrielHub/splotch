import {
  CanvasTarget,
  DepthTexture,
  ExternalTexture,
  HalfFloatType,
  QuadMesh,
  Mesh,
  type DirectionalLight,
  type Object3D,
  type PerspectiveCamera,
  RedFormat,
  RenderTarget,
  Texture,
  UnsignedByteType,
  Vector2,
} from 'three/webgpu'
import {
  clamp,
  dot,
  Fn,
  If,
  positionGeometry,
  screenCoordinate,
  screenSize,
  texture,
  texture3D,
  uniform,
  vec4,
} from 'three/tsl'
import {
  adaptation,
  adapted,
  COLOR,
  developed,
  grade,
  grain,
  grained,
  LIGHT,
  localExposure,
  METER,
  metered,
  whiteBalance,
} from './develop.ts'
import { NEAR, shutIn } from './creases.ts'
import { enlarged, sharpened, type Dots } from './enlarge.ts'
import { Cinema } from './cinema.ts'
import { gradeTable } from './grades.ts'
import { look, shown } from './looks.ts'
import { CINE, type Lens, shutter } from './optics.ts'
import { aside, compiled, lens, room, type Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'
import { Temporal, temporal } from './temporal.ts'
import { Vectors } from './vectors.ts'

// The fight is drawn straight to the canvas. When a look has something to do to
// the whole picture, the picture is held back first and finished here.

// The amount is how far it sharpens the lines afterwards, from 0 to 1. The cost
// is for filling a 4K display, the most it is ever asked for.
export const upscale = look('upscale', {
  title: 'A lowered resolution drawn large again with FSR 1',
  on: true,
  gpu: true,
  free: true,
  ms: 1.2,
  amount: 0.85,
})
export const sharpen = look('sharpen', {
  title: 'Sharper lines at any resolution',
  on: false,
  gpu: true,
  ms: 0.4,
  amount: 0.5,
  why: 'At its own size the picture is sharp already, and this mostly roughens the hatching',
})
export const lensBend = look('lensBend', {
  title: 'Lens distortion, with its colored rim',
  on: false,
  gpu: true,
  ms: 0.5,
  amount: 0.5,
  why: 'Names and health bars are laid over the picture, and would come loose from their fighters',
})
export const smooth = look('smooth', {
  title: 'Smoother edges, on top of the four samples each dot has: 1 FXAA, 2 SMAA',
  on: false,
  gpu: true,
  ms: 1.1,
  amount: 2,
  why: 'The four samples leave little to smooth. FXAA softens the pen lines, and SMAA changes next to nothing',
})
const PRINT = [sharpen, grain, lensBend, smooth]

// The parts of WebGPU this file touches.
type Card = {
  createTexture(what: { size: number[]; format: string; usage: number; sampleCount?: number }): {
    destroy(): void
  }
}
type Backend = {
  isWebGPUBackend?: boolean
  device: Card
  parameters: { outputType?: number }
  get(thing: object): { texture: object }
}
const backend = (renderer: Renderer) => renderer.backend as unknown as Backend
// Copy from, read in a shader and draw to.
const USES = 1 | 4 | 16

// Hand a depth that Three made for itself to a shader, under a name it can read.
function readable(renderer: Renderer, store: object, width: number, height: number) {
  const deep = new DepthTexture(width, height)
  Object.assign(deep, { isExternalTexture: true, sourceTexture: store })
  // Three has to know that it has four samples before it writes the shader.
  backend(renderer).get(deep).texture = store
  return deep
}

// A canvas nobody sees. Three draws to it just as it does to the real one, so
// every shader made ready for the fight serves here too. Drawing to a render
// target instead would have each of them built a second time.
class Sheet {
  width = 1
  height = 1
  // Whether it holds light brighter than paper.
  readonly light: boolean
  readonly target: CanvasTarget
  face = new ExternalTexture()
  private deep?: DepthTexture
  private store?: { destroy(): void }

  constructor(light: boolean) {
    this.light = light
    this.target = new CanvasTarget(this as unknown as HTMLCanvasElement)
  }
  // What Three asks of a canvas. It asks again after every change of size.
  getContext() {
    return this
  }
  configure({ device, format }: { device: Card; format: string }) {
    const { width, height } = this
    this.store?.destroy()
    this.store = device.createTexture({ size: [width, height], format, usage: USES })
    this.face.dispose()
    this.face = new ExternalTexture(this.store)
    Object.assign(this.face, { image: { width, height } })
  }
  getCurrentTexture() {
    return this.store
  }
  // How far away everything in it is, once it has been drawn.
  depth(renderer: Renderer) {
    if (this.deep) return this.deep
    const { width, height, target } = this
    return (this.deep = readable(renderer, backend(renderer).get(target.depthTexture).texture, width, height))
  }
  dispose() {
    this.target.dispose()
    this.face.dispose()
    this.deep?.dispose()
    this.store?.destroy()
  }
}

const target = (options: object = {}) =>
  new RenderTarget(1, 1, { depthBuffer: false, type: UnsignedByteType, generateMipmaps: false, ...options })
const gauge = (w: number, h: number) => {
  const t = target({ type: HalfFloatType, format: RedFormat })
  t.setSize(w, h)
  return t
}

const blank = new Texture({ width: 1, height: 1 })

let turned = (draw: () => void) => draw()
// Draw something to the canvas that the page shows, whatever the fight draws to.
export function onPage<R>(draw: () => R) {
  let made!: R
  turned(() => (made = draw()))
  return made
}

const vertexNode = vec4(positionGeometry.xy, 0, 1)
// Three draws a mesh of this kind once to a dot, not four times.
const quad = (fragmentNode: Shade) =>
  new QuadMesh(new Drawn({}, { vertexNode, fragmentNode, depthTest: false, depthWrite: false }))

export class Picture {
  private readonly renderer: Renderer
  private readonly page: CanvasTarget
  private sheet?: Sheet
  // What the picture was held back for when the canvas was last sized.
  private plan = ''
  private smaller = false
  // Whether what is drawn now lands on the sheet, and the lens it is seen through.
  private held = false
  private shot?: Lens
  // Whether nothing has been drawn since the page changed its shape.
  private resized = true
  private seen = 0

  // What a step reads, and its size in dots.
  private readonly from = texture(blank)
  private readonly size = uniform(new Vector2())

  private readonly meter = gauge(...METER)
  private readonly eyes = [gauge(1, 1), gauge(1, 1)]
  private readonly eye = texture(this.eyes[0].texture)
  private readonly share = uniform(1)
  private readonly grades = gradeTable()
  private readonly crisp = uniform(0)
  private readonly beat = uniform(0)
  // One for each step that has another after it.
  private readonly between = {
    developed: target(),
    large: target(),
    inked: target(),
    smoothed: target(),
    shot: target(),
    other: target(),
  }
  private readonly vectors = new Vectors()
  private readonly cinema: Cinema
  private readonly temporal: Temporal
  private readonly near: ReturnType<typeof shutIn>
  // The last step, for a page that more is drawn on. A quad leaves out the four
  // samples of the canvas, and whatever came next would find an old page in them.
  private readonly under: Mesh
  private readonly steps: Record<'ink' | 'measure' | 'adapt' | 'develop' | 'enlarge' | 'print', QuadMesh>

  constructor(renderer: Renderer) {
    turned = (draw) => this.onPage(draw)
    this.renderer = renderer
    this.page = renderer.getCanvasTarget()
    const { from, size } = this
    const share = screenCoordinate.xy.div(screenSize)
    // One dot of the picture, by its column and row. Past the edge it repeats.
    const dots: Dots = (at) => from.sample(clamp(at.add(0.5), 0.5, size.sub(0.5)).div(size)).level(0).rgb
    const meter = texture(this.meter.texture)
    this.near = shutIn(new DepthTexture(1, 1), from, size)
    this.cinema = new Cinema(quad, from, size, new DepthTexture(1, 1), this.vectors)
    this.temporal = new Temporal(quad, from, size, new DepthTexture(1, 1), this.vectors)
    this.steps = {
      ink: quad(vec4(this.near.inked(screenCoordinate.xy.sub(0.5)), 1)),
      measure: quad(metered(from, share, screenSize.reciprocal())),
      adapt: quad(adapted(meter, this.eye, this.share)),
      develop: quad(developed(from, meter, this.eye, texture3D(this.grades.table), share)),
      enlarge: quad(
        vec4(
          enlarged(dots, (at) => from.sample(at.div(size)).level(0).rgb, share.mul(size)),
          1,
        ),
      ),
      print: quad(this.printed(dots)),
    }
    this.under = new Mesh(this.steps.print.geometry, this.steps.print.material)
    this.under.frustumCulled = false
  }

  // The last step, onto the page itself.
  private printed(dots: Dots): Shade {
    return Fn(() => {
      const at = screenCoordinate.xy.sub(0.5).toVar()
      const color = vec4(0, 0, 0, 1).toVar()
      const read = (at: Shade): Shade =>
        Fn(() => {
          const c = dots(at).toVar()
          If(this.crisp.greaterThan(0), () => {
            c.assign(sharpened(dots, at, this.crisp))
          })
          return c
        })()
      If(lensBend.value.greaterThan(0), () => {
        // Square to the middle and closer together at the rim. The corners stay
        // where they are, so there is nothing to see past the edge.
        const out = at.div(screenSize).sub(0.5).toVar()
        const bend = lensBend.strength.mul(0.12)
        const warp = (k: number): Shade => {
          const b = bend.mul(k)
          return out
            .mul(dot(out, out).mul(b).add(1).div(b.mul(0.5).add(1)))
            .add(0.5)
            .mul(screenSize)
        }
        color.rgb.assign(vec4(read(warp(0.94)).r, read(warp(1)).g, read(warp(1.06)).b, 1).rgb)
      }).Else(() => {
        color.rgb.assign(read(at))
      })
      If(grain.value.greaterThan(0), () => {
        color.rgb.assign(grained(color.rgb, at, this.beat))
      })
      return color
    })()
  }

  private get able() {
    return !!backend(this.renderer).isWebGPUBackend
  }
  // What the picture has to be held back for, if anything.
  private wish(fight: boolean) {
    if (!fight || !this.able) return ''
    const large = this.smaller && shown(upscale)
    const light = LIGHT.some(shown)
    if (!large && !light && !shown(temporal) && ![...NEAR, ...COLOR, ...PRINT].some(shown)) return ''
    return (light ? 'light' : 'plain') + (large ? ' large' : '')
  }
  // Whether a look has been switched since the canvas was sized.
  get stale() {
    return this.wish(true) !== this.plan
  }

  // Size the canvas, and the picture where it is held back. Ratios are dots to a
  // CSS pixel: what this computer can draw, and what the display can show.
  fit(width: number, height: number, ratio: number, most: number, fight: boolean) {
    const { renderer } = this
    this.smaller = ratio < most * 0.97
    const plan = (this.plan = this.wish(fight))
    const size = (target: CanvasTarget, ratio: number) => {
      renderer.setCanvasTarget(target)
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
    }
    this.hold(false)
    // Past twice the size it was drawn at, there is no more to be found in it.
    size(this.page, plan.endsWith('large') ? Math.min(most, ratio * 2) : ratio)
    const light = plan.startsWith('light')
    this.sheet?.dispose()
    this.sheet = plan ? new Sheet(light) : undefined
    if (this.sheet) size(this.sheet.target, ratio)
    // Give back the room they took.
    else {
      for (const t of Object.values(this.between)) t.setSize(1, 1)
      this.cinema.rest()
      this.temporal.rest()
      this.vectors.target.setSize(1, 1)
    }
    this.held = !!plan
    this.shot = undefined
    this.resized = true
    this.open()
  }

  // Whether a shot would show this look here.
  films(...looks: (typeof CINE)[number][]) {
    return this.able && (looks.length ? looks : CINE).some(shown)
  }

  // Say how the next frame is looked at. One with a lens is held back for it, on
  // a sheet that is made the first time and then kept for the next shot.
  begin(shot?: Lens) {
    this.shot = shot && this.able && CINE.some(shown) ? shot : undefined
    const held = !!this.plan || !!this.shot
    if (held === this.held) return
    this.held = held
    const { renderer, page } = this
    if (!held) {
      renderer.setCanvasTarget(page)
      return
    }
    if (!this.sheet) {
      this.sheet = new Sheet(false)
      const { width, height } = page.domElement
      renderer.setCanvasTarget(this.sheet.target)
      renderer.setPixelRatio(1)
      renderer.setSize(width, height, false)
    }
    this.open()
  }

  // The steps that can be called for in the middle of a fight: those a slow
  // computer needs, and those of a shot.
  private get sudden() {
    if (!this.able) return []
    const { steps, between, cinema, under } = this
    const all: (readonly [Mesh, RenderTarget | null])[] = []
    if (shown(upscale)) all.push([steps.enlarge, between.large], [steps.print, null])
    if (this.films()) all.push(...cinema.sudden(between.shot), [under, null])
    if (shown(temporal)) all.push([this.temporal.resolve, this.temporal.past[0]])
    return all
  }
  // Make them ready first, and draw them once when the canvas is free. `moving`
  // is one of everything that could leave a trail.
  async compile(camera: PerspectiveCamera, moving: Iterable<Object3D>) {
    const { renderer, cinema, sudden } = this
    if (!sudden.length) return
    // The depth of a canvas has as many samples as the canvas.
    const { device } = backend(renderer)
    const size = { size: [16, 16], format: 'depth24plus-stencil8', sampleCount: renderer.samples || 1 }
    const depth = readable(renderer, device.createTexture({ ...size, usage: USES }), 16, 16)
    cinema.see(depth)
    this.temporal.see(depth)
    const ready = sudden.map(([sheet, to]) => {
      renderer.setRenderTarget(to)
      return compiled(renderer, sheet)
    })
    if (this.films()) ready.push(this.vectors.compile(renderer, camera, moving))
    renderer.setRenderTarget(null)
    await Promise.all(ready)
  }
  warm(camera: PerspectiveCamera, moving: Iterable<Object3D>) {
    if (this.films()) this.vectors.draw(this.renderer, camera, 16, 16, moving, true)
    for (const [sheet, to] of this.sudden) this.step(sheet, blank, to)
  }

  // From here on whatever is drawn to the canvas lands on the sheet.
  private open() {
    const { sheet, renderer } = this
    if (!sheet || !this.held) return
    renderer.setCanvasTarget(sheet.target)
    this.hold(sheet.light)
  }
  // Tell Three how much light the canvas can hold, whichever canvas that is.
  private hold(light: boolean) {
    room.light = light
    backend(this.renderer).parameters.outputType = light ? HalfFloatType : undefined
  }
  private onPage(draw: () => void) {
    const { renderer } = this
    renderer.setCanvasTarget(this.page)
    this.hold(false)
    try {
      draw()
    } finally {
      this.open()
    }
  }

  // Take one step, onto a target or the page, and hand on what it made.
  private step(sheet: Mesh, from: Texture, to: RenderTarget | null) {
    const { renderer } = this
    const { width, height } = from.image as { width: number; height: number }
    this.from.value = from
    this.size.value.set(width, height)
    renderer.setRenderTarget(to)
    renderer.render(sheet, lens)
    renderer.setRenderTarget(null)
    return to?.texture ?? from
  }

  // How bright the picture is, and the eyes that get used to it.
  private measure(from: Texture) {
    const { eyes, steps } = this
    const now = performance.now()
    const passed = (now - this.seen) / 1000
    this.seen = now
    this.step(steps.measure, from, this.meter)
    // Nothing to go by when the eyes have only just opened.
    this.share.value = passed > 1 ? 1 : 1 - Math.exp(-1.6 * passed)
    this.eye.value = eyes[0].texture
    this.step(steps.adapt, from, eyes[1])
    eyes.reverse()
    this.eye.value = eyes[0].texture
  }

  // Nobody downloads these until they are asked for.
  private readonly smoothers: Partial<Record<1 | 2, QuadMesh | 'coming'>> = {}
  private smoothed(from: Texture, sheet: Sheet) {
    const kind = (smooth.amount ?? 2) < 1.5 ? 1 : 2
    const ready = this.smoothers[kind]
    if (!ready) {
      this.smoothers[kind] = 'coming'
      const made = (node: unknown) => (this.smoothers[kind] = quad(node as Shade))
      if (kind === 1)
        void import('three/addons/tsl/display/FXAANode.js').then((m) => made(m.fxaa(this.from as never)))
      else void import('three/addons/tsl/display/SMAANode.js').then((m) => made(m.smaa(this.from as never)))
    }
    if (!ready || ready === 'coming') return from
    // SMAA takes the size of its own steps from the canvas.
    this.renderer.setCanvasTarget(sheet.target)
    const out = this.step(ready, from, this.sized('smoothed', sheet))
    this.renderer.setCanvasTarget(this.page)
    return out
  }

  private filmed(from: Texture, sheet: Sheet, shot: Lens, camera: PerspectiveCamera) {
    // Two targets that take turns, so that no step reads what it writes.
    let first = false
    const by = {
      step: (sheet: QuadMesh, from: Texture, to: RenderTarget) => this.step(sheet, from, to),
      out: () => {
        first = !first
        return this.sized(first ? 'shot' : 'other', sheet)
      },
    }
    return this.cinema.take(by, from, sheet.depth(this.renderer), camera, shot)
  }

  private sized(name: keyof typeof this.between, { width, height }: { width: number; height: number }) {
    const to = this.between[name]
    to.setSize(width, height)
    return to
  }

  // Draw the frame that comes next a part of a dot aside. The step that is handed
  // back puts the camera straight again.
  lean(camera: PerspectiveCamera) {
    const { sheet, held } = this
    if (!sheet || !held || !shown(temporal)) return () => {}
    return this.temporal.lean(camera, sheet.width, sheet.height)
  }

  // Finish the picture and put it on the page.
  // `over` draws what a lens doesn't touch.
  finish(
    camera: PerspectiveCamera,
    sun: DirectionalLight,
    moving: Iterable<Object3D> = [],
    over?: () => void,
  ) {
    const { sheet, steps, near, plan, shot } = this
    if (!sheet || !this.held) return
    this.onPage(() => {
      let last: Texture = sheet.face
      if ([adaptation, localExposure].some(shown)) this.measure(last)
      // Every step after this one works on finished colors.
      if ([...LIGHT, ...COLOR].some(shown)) {
        this.grades.set(
          shown(grade) ? (grade.amount ?? 1) : 0,
          shown(whiteBalance) ? (whiteBalance.amount ?? 6.5) * 1000 : 6500,
        )
        last = this.step(steps.develop, last, this.sized('developed', sheet))
      }
      if (NEAR.some(shown)) {
        near.uniforms.depth.value = sheet.depth(this.renderer)
        near.set(camera, sun, sheet.height)
        last = this.step(steps.ink, last, this.sized('inked', sheet))
      }
      if (shown(smooth)) last = this.smoothed(last, sheet)
      const steady = shown(temporal)
      if (steady || (shot && shown(shutter))) {
        const [w, h] = [sheet.width, sheet.height].map((n) => (steady ? n : Math.ceil(n / 2)))
        // A picture of another shape has not moved from the last one.
        this.vectors.draw(this.renderer, camera, w, h, moving, shot?.cut || this.resized)
        this.resized = false
      }
      if (shot) last = this.filmed(last, sheet, shot, camera)
      const large = plan.endsWith('large')
      const { width, height } = this.page.domElement
      if (steady) {
        if (shot?.cut) this.temporal.forget()
        const step = (sheet: QuadMesh, from: Texture, to: RenderTarget) => this.step(sheet, from, to)
        last = this.temporal.gather(step, last, sheet.depth(this.renderer), width, height)
      } else if (large) last = this.step(steps.enlarge, last, this.sized('large', { width, height }))
      const strength = (l: typeof sharpen) => Number(shown(l)) * (l.amount ?? 1)
      this.crisp.value = Math.max(strength(sharpen), large ? strength(upscale) : 0)
      this.beat.value = Math.floor(performance.now() / 83) % 97
      this.step(shot && over ? this.under : steps.print, last, null)
      if (shot && over) {
        const { renderer } = this
        const clear = renderer.autoClear
        renderer.autoClear = false
        aside(renderer, true, over)
        renderer.autoClear = clear
      }
    })
  }
}
