import { LinearFilter, StorageTexture } from 'three/webgpu'
import { clamp, texture, textureStore, uvec2, vec2 } from 'three/tsl'
import type { NodeBuilder } from 'three/webgpu'
import type { Shade } from './shade.ts'

// One sheet for everything rays find out about the floor. A shader may read no
// more than sixteen pictures on every machine, and the stone reads most of those.
const WIDE = 832
const TALL = 360
const sheet = new StorageTexture(WIDE, TALL)
sheet.minFilter = sheet.magFilter = LinearFilter
sheet.generateMipmaps = false
const picture = texture(sheet) as Shade

// Part of the sheet, with its left, its top and its size.
export class Corner {
  readonly wide: number
  readonly tall: number
  private readonly from: readonly [number, number]
  constructor(left: number, top: number, wide: number, tall: number) {
    this.from = [left, top]
    this.wide = wide
    this.tall = tall
  }
  write(at: Shade, value: Shade) {
    textureStore(sheet, at.add(uvec2(...this.from)), value)
  }
  // `uv` runs from 0 to 1 over this part. It stops half a dot short of the rest.
  read(uv: Shade): Shade {
    const size = vec2(this.wide, this.tall)
    const half = vec2(0.5 / this.wide, 0.5 / this.tall)
    const at = clamp(uv, half, half.oneMinus())
      .mul(size)
      .add(vec2(...this.from))
    return picture.sample(at.div(vec2(WIDE, TALL))).level(0)
  }
}
export const mirrorCorner = new Corner(0, 0, 640, 360)
export const shadeCorner = new Corner(640, 0, 192, 192)

// Only WebGPU can fill what rays and compute shaders fill, so the fallback
// leaves it out of the stone altogether.
export const computes = (builder: NodeBuilder) =>
  !!(builder.renderer as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend
