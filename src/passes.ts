import { OrthographicCamera, type DirectionalLight, type Object3D, type WebGPURenderer } from 'three/webgpu'
import { finished } from './shade.ts'

export type Renderer = WebGPURenderer
// Looks straight at a sheet that fills the picture.
export const lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

let sun: DirectionalLight | undefined
// The one light that throws shadows. Only the main pass redraws its map.
export const castFrom = (light: DirectionalLight) => void (sun = light)

// Draw something for another pass to read: no new shadows, and either light or
// finished color. Puts the target and both settings back afterwards.
export function aside(renderer: Renderer, eye: boolean, draw: () => void) {
  const target = renderer.getRenderTarget()
  const shadow = sun?.shadow
  const auto = shadow?.autoUpdate
  const before = finished.value
  if (shadow) shadow.autoUpdate = false
  finished.value = Number(eye)
  try {
    draw()
  } finally {
    if (shadow) shadow.autoUpdate = auto!
    finished.value = before
    renderer.setRenderTarget(target)
  }
}

export const compiled = (renderer: Renderer, object: Object3D) => renderer.compileAsync(object, lens)
