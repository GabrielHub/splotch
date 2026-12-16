import * as T from 'three'
import { REACH } from './footprint.ts'
import type { Field } from './model'

// Only solid foreground objects and their lights. Excluding the paving,
// particles and HUD also keeps the mirror from sampling its own target.
export const REFLECTED = 1
export const SURFACE_HEIGHT = 0.105

export class WaterMirror {
  readonly uniforms = {
    reflection: { value: null as T.Texture | null },
    reflectedView: { value: new T.Matrix4() },
    paving: { value: null as T.Texture | null },
  }
  private target = new T.WebGLRenderTarget(1, 1)
  private camera = new T.PerspectiveCamera()
  private frustum = new T.Frustum()
  private pool = new T.Sphere()

  render(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    fields: readonly Field[],
    paving: T.Texture,
    high: boolean,
  ) {
    const u = this.uniforms
    u.paving.value = paving
    u.reflection.value = null
    if (!high || !fields.length) return
    const matrix = u.reflectedView.value
    this.frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    const visible = fields.some((p) => {
      if (p.life <= 0 || (p.kind !== 'water' && p.kind !== 'storm')) return false
      this.pool.center.set(p.x, 0, p.z)
      this.pool.radius = p.r * REACH.max
      return this.frustum.intersectsSphere(this.pool)
    })
    if (!visible) return
    const mirror = this.aim(renderer, camera)
    const background = scene.background
    const shadows = renderer.shadowMap.autoUpdate
    const previous = renderer.getRenderTarget()
    try {
      scene.background = null
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(this.target)
      renderer.render(scene, mirror)
      u.reflection.value = this.target.texture
    } finally {
      renderer.setRenderTarget(previous)
      renderer.shadowMap.autoUpdate = shadows
      scene.background = background
    }
  }

  // A single reduced-resolution reflection for all pools on the court.
  // The game camera only pitches. Mirror it about the undeformed court.
  private aim(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
    const mirror = this.camera
    mirror.projectionMatrix.copy(camera.projectionMatrix)
    mirror.position.copy(camera.position)
    mirror.position.y = 2 * SURFACE_HEIGHT - camera.position.y
    mirror.rotation.x = -camera.rotation.x
    mirror.layers.set(REFLECTED)
    mirror.updateMatrixWorld()
    this.uniforms.reflectedView.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse)
    const { width, height } = renderer.domElement
    this.target.setSize(Math.ceil(width / 3), Math.ceil(height / 3))
    return mirror
  }

  // The target is linear, so reflected objects need programs of their own.
  // Compile them before the first pool of water appears.
  compile(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
    const mirror = this.aim(renderer, camera)
    const reflected: T.Object3D[] = []
    scene.traverse((o) => {
      if ((o as T.Mesh).isMesh && o.layers.test(mirror.layers)) reflected.push(o)
    })
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    try {
      return Promise.all(reflected.map((o) => renderer.compileAsync(o, mirror, scene)))
    } finally {
      renderer.setRenderTarget(previous)
    }
  }
}
