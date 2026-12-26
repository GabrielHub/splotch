import {
  FramebufferTexture,
  LinearFilter,
  OrthographicCamera,
  type Camera,
  type DirectionalLight,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import { finished } from './shade.ts'

export type Renderer = WebGPURenderer
// Looks straight at a sheet that fills the picture.
export const lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

// Whether the picture has room for light brighter than paper. See picture.ts.
export const room = { light: false }
// Somewhere to copy the picture to, of its size and with as much room. Hand in
// the last one, which is used again while it still fits.
export function spare(old: FramebufferTexture | undefined, width: number, height: number) {
  if (old && old.image.width === width && old.image.height === height && old.userData.light === room.light)
    return old
  old?.dispose()
  const copy = new FramebufferTexture(width, height)
  copy.minFilter = copy.magFilter = LinearFilter
  copy.userData.light = room.light
  return copy
}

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

// Three keeps one record of what it is compiling, so two at once would trip
// over each other. Each waits for the one before it.
let line: Promise<unknown> = Promise.resolve()
let ahead = false
// While shaders are made ready nothing is being drawn, though Three still tells
// every object that it is about to be. There is no picture to copy then.
export const rehearsing = () => ahead

// Show everything for a moment, so that what is hidden or out of the picture is
// made ready too. Not the lights: a shader is built for how many there are.
function reveal(object: Object3D) {
  const changed: [Object3D, boolean, boolean][] = []
  object.traverse((o) => {
    if ((o as { isLight?: boolean }).isLight || (o.visible && !o.frustumCulled)) return
    changed.push([o, o.visible, o.frustumCulled])
    o.visible = true
    o.frustumCulled = false
  })
  return () => {
    for (const [o, visible, culled] of changed) {
      o.visible = visible
      o.frustumCulled = culled
    }
  }
}

// Between frames a compile leaves the renderer pointed at its own target. Every
// picture for the player starts here.
export const toScreen = (renderer: Renderer) => renderer.setRenderTarget(null)

// Make the shaders of an object ready for the target and the layers that are
// set now, however long it waits for its turn.
export function compiled(
  renderer: Renderer,
  object: Object3D,
  camera: Camera = lens,
  scene: Scene | null = null,
  progress?: (share: number) => void,
) {
  const target = renderer.getRenderTarget()
  const layers = camera.layers.mask
  const turn = line.then(() => {
    const before = renderer.getRenderTarget()
    const seen = camera.layers.mask
    const hide = reveal(object)
    // Three takes every target to have the depth and stencil of the canvas, and
    // a shader made ready for the wrong ones is made again when it is first used.
    const { depth, stencil } = renderer
    if (target) Object.assign(renderer, { depth: target.depthBuffer, stencil: target.stencilBuffer })
    renderer.setRenderTarget(target)
    camera.layers.mask = layers
    ahead = true
    try {
      const report = progress && (({ loaded, total }: ProgressEvent) => progress(total ? loaded / total : 1))
      return renderer.compileAsync(object, camera, scene as Scene, report as never)
    } finally {
      ahead = false
      hide()
      Object.assign(renderer, { depth, stencil })
      camera.layers.mask = seen
      renderer.setRenderTarget(before)
    }
  })
  line = turn.catch(() => {}).then(() => toScreen(renderer))
  return turn
}
