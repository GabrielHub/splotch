import {
  CanvasTarget,
  ExternalTexture,
  HalfFloatType,
  QuadMesh,
  RenderTarget,
  Texture,
  UnsignedByteType,
  Vector2,
} from 'three/webgpu'
import { clamp, Fn, If, screenCoordinate, screenSize, texture, uniform, vec4 } from 'three/tsl'
import { enlarged, sharpened, type Dots } from './enlarge.ts'
import { look, shown } from './looks.ts'
import type { Renderer } from './passes.ts'
import { Drawn, type Shade } from './shade.ts'

// The fight is drawn straight to the canvas. When a look has something to do to
// the whole picture, the picture is held back first and finished here.

// The amount is how far it sharpens the lines afterwards, from 0 to 1.
export const upscale = look('upscale', {
  title: 'A lowered resolution drawn large again with FSR 1',
  on: true,
  gpu: true,
  free: true,
  amount: 0.85,
})
export const sharpen = look('sharpen', {
  title: 'Sharper lines at any resolution',
  on: false,
  gpu: true,
  amount: 0.5,
})

// The parts of WebGPU this file touches.
type Card = {
  createTexture(what: { size: number[]; format: string; usage: number }): { destroy(): void }
}
type Backend = { isWebGPUBackend?: boolean; parameters: { outputType?: number } }
const backend = (renderer: Renderer) => renderer.backend as unknown as Backend
// Copy from, read in a shader and draw to.
const USES = 1 | 4 | 16

// A canvas nobody sees. Three draws to it just as it does to the real one, so
// every shader made ready for the fight serves here too. Drawing to a render
// target instead would have each of them built a second time.
class Sheet {
  width = 1
  height = 1
  readonly light: boolean
  readonly target: CanvasTarget
  face = new ExternalTexture()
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
  dispose() {
    this.target.dispose()
    this.face.dispose()
    this.store?.destroy()
  }
}

const plain = () =>
  new RenderTarget(1, 1, { depthBuffer: false, type: UnsignedByteType, generateMipmaps: false })
// One dot of a sheet, by its column and row. Past the edge it repeats the edge.
const dots =
  (from: Shade, size: Shade): Dots =>
  (at) =>
    from.sample(clamp(at.add(0.5), 0.5, size.sub(0.5)).div(size)).level(0).rgb

let turned = (draw: () => void) => draw()
// Draw something to the canvas that the page shows, whatever the fight draws to.
export function onPage<R>(draw: () => R) {
  let made!: R
  turned(() => (made = draw()))
  return made
}

export class Picture {
  private readonly renderer: Renderer
  private readonly page: CanvasTarget
  private sheet?: Sheet
  // What the picture was held back for when the canvas was last sized.
  private plan = ''
  private smaller = false
  private readonly large = plain()
  private readonly size = new Vector2()
  private readonly from = texture(new Texture())
  private readonly fromSize = uniform(new Vector2())
  private readonly last = texture(new Texture())
  private readonly crisp = uniform(0)
  private readonly enlarge: QuadMesh
  private readonly print: QuadMesh

  constructor(renderer: Renderer) {
    turned = (draw) => this.onPage(draw)
    this.renderer = renderer
    this.page = renderer.getCanvasTarget()
    const share = screenCoordinate.xy.div(screenSize)
    const smooth: Dots = (at) => this.from.sample(at.div(this.fromSize)).level(0).rgb
    this.enlarge = new QuadMesh(
      this.pass(vec4(enlarged(dots(this.from, this.fromSize), smooth, share.mul(this.fromSize)), 1)),
    )
    const read = dots(this.last, screenSize)
    this.print = new QuadMesh(
      this.pass(
        Fn(() => {
          const at = screenCoordinate.xy.sub(0.5).toVar()
          const color = vec4(read(at), 1).toVar()
          If(this.crisp.greaterThan(0), () => {
            color.rgb.assign(sharpened(read, at, this.crisp))
          })
          return color
        })(),
      ),
    )
  }

  private pass(fragmentNode: Shade) {
    return new Drawn({}, { fragmentNode, depthTest: false, depthWrite: false })
  }

  // What is to be done to the picture: nothing, something, or something that
  // needs light brighter than paper.
  private wish(fight: boolean) {
    if (!fight || !backend(this.renderer).isWebGPUBackend) return ''
    if (this.smaller && shown(upscale)) return 'large'
    return shown(sharpen) ? 'plain' : ''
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
    this.plan = this.wish(fight)
    const size = (target: CanvasTarget, ratio: number) => {
      renderer.setCanvasTarget(target)
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
    }
    backend(renderer).parameters.outputType = undefined
    size(this.page, this.plan === 'large' ? most : ratio)
    if (!this.plan) {
      this.sheet?.dispose()
      this.sheet = undefined
      return
    }
    const light = this.plan === 'light'
    if (this.sheet?.light !== light) {
      this.sheet?.dispose()
      this.sheet = new Sheet(light)
    }
    size(this.sheet.target, ratio)
    this.open()
  }

  // From here on whatever is drawn to the canvas lands on the sheet.
  private open() {
    const { sheet, renderer } = this
    if (!sheet) return
    renderer.setCanvasTarget(sheet.target)
    backend(renderer).parameters.outputType = sheet.light ? HalfFloatType : undefined
  }
  private onPage(draw: () => void) {
    const { renderer } = this
    renderer.setCanvasTarget(this.page)
    backend(renderer).parameters.outputType = undefined
    try {
      draw()
    } finally {
      this.open()
    }
  }

  // Finish the picture and put it on the page.
  finish() {
    const { sheet, renderer } = this
    if (!sheet) return
    this.onPage(() => {
      renderer.getDrawingBufferSize(this.size)
      this.from.value = sheet.face
      this.fromSize.value.set(sheet.width, sheet.height)
      let last: Texture = sheet.face
      if (sheet.width !== this.size.x || sheet.height !== this.size.y) {
        this.large.setSize(this.size.x, this.size.y)
        renderer.setRenderTarget(this.large)
        this.enlarge.render(renderer)
        renderer.setRenderTarget(null)
        last = this.large.texture
      }
      this.last.value = last
      const strength = (l: typeof sharpen) => Number(shown(l)) * (l.amount ?? 1)
      this.crisp.value = Math.max(strength(sharpen), this.plan === 'large' ? strength(upscale) : 0)
      this.print.render(renderer)
    })
  }
}
