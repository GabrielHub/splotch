import * as T from 'three'
import { dFdx, dFdy, dot, Fn, pow } from 'three/tsl'
import type { Shade } from './shade.ts'
import { CRATER } from './collision.ts'
import { REACH } from './footprint.ts'
import type { Field } from './model'
import { inView, type PuppetBounds } from './puppetBounds.ts'

import { REFLECTED } from './layers.ts'
export { REFLECTED }
export const SURFACE_HEIGHT = 0.105

// A sun glint narrower than a pixel flashes as the normal turns. Spread
// its energy over the pixel's angular footprint on both pools and spray.
export const glintPeak = Fn(([slope, alignment, power]: [Shade, Shade, Shade]) => {
  const dx = dFdx(slope).toVar()
  const dy = dFdy(slope).toVar()
  const spread = power
    .mul(dot(dx, dx).add(dot(dy, dy)))
    .div(6)
    .add(1)
    .reciprocal()
    .toVar()
  return spread.mul(pow(alignment, power.mul(spread)))
})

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
  private corner = new T.Vector4()
  private crop = new T.Matrix4()
  private hidden: T.Group[] = []

  render(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    fields: readonly Field[],
    paving: T.Texture,
    high: boolean,
    cast?: Iterable<PuppetBounds>,
  ) {
    const u = this.uniforms
    u.paving.value = paving
    u.reflection.value = null
    if (!fields.length || !high) return
    const matrix = u.reflectedView.value
    this.frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    let mirror: T.PerspectiveCamera | undefined
    // Project visible pools through the mirror view so clear + render only
    // cover pixels that water shaders can actually sample (with ripple pad).
    let minU = 1,
      maxU = 0,
      minV = 1,
      maxV = 0,
      full = false
    const y0 = SURFACE_HEIGHT - CRATER,
      y1 = SURFACE_HEIGHT + 0.05
    outer: for (const p of fields) {
      if (p.life <= 0 || (p.kind !== 'water' && p.kind !== 'storm')) continue
      const r = p.r * REACH.max
      this.pool.center.set(p.x, SURFACE_HEIGHT - CRATER / 2, p.z)
      this.pool.radius = Math.sqrt(r * r + (CRATER / 2) ** 2)
      if (!this.frustum.intersectsSphere(this.pool)) continue
      mirror ??= this.aim(renderer, camera)
      for (let ix = -1; ix <= 1; ix += 2) {
        const cx = p.x + ix * r
        for (let iz = -1; iz <= 1; iz += 2) {
          const cz = p.z + iz * r
          for (let iy = 0; iy < 2; iy++) {
            this.corner.set(cx, iy ? y1 : y0, cz, 1).applyMatrix4(matrix)
            if (this.corner.w <= 0.001) {
              full = true
              break outer
            }
            const invW = 0.5 / this.corner.w
            const uCoord = this.corner.x * invW + 0.5
            const vCoord = this.corner.y * invW + 0.5
            if (uCoord < minU) minU = uCoord
            if (uCoord > maxU) maxU = uCoord
            if (vCoord < minV) minV = vCoord
            if (vCoord > maxV) maxV = vCoord
          }
        }
      }
    }
    if (!mirror) return
    let sx = 0,
      sy = 0,
      sw = this.target.width,
      sh = this.target.height
    if (!full) {
      const w = this.target.width,
        h = this.target.height
      sx = Math.max(0, Math.floor((minU - 0.07) * w) - 2)
      sy = Math.max(0, Math.floor((minV - 0.09) * h) - 2)
      const ex = Math.min(w, Math.ceil((maxU + 0.07) * w) + 2)
      const ey = Math.min(h, Math.ceil((maxV + 0.09) * h) + 2)
      sw = ex - sx
      sh = ey - sy
      if (sw <= 0 || sh <= 0) return
    }
    const background = scene.background
    const shadows = renderer.shadowMap.autoUpdate
    const previous = renderer.getRenderTarget()
    this.target.scissor.set(sx, sy, sw, sh)
    this.target.scissorTest = !full
    try {
      // A scissor saves fragments only. Cull whole puppets outside this
      // same rectangle before submitting their skinned bodies and cloth.
      if (cast) {
        const { width, height } = this.target
        this.crop
          .makeScale(width / sw, height / sh, 1)
          .setPosition((width - 2 * sx - sw) / sw, (height - 2 * sy - sh) / sh, 0)
          .multiply(matrix)
        this.frustum.setFromProjectionMatrix(this.crop)
        for (const puppet of cast) {
          const root = puppet.hero.root
          if (!root.visible || inView(this.frustum, puppet)) continue
          root.visible = false
          this.hidden.push(root)
        }
      }
      scene.background = null
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(this.target)
      renderer.render(scene, mirror)
      u.reflection.value = this.target.texture
    } finally {
      for (const root of this.hidden) root.visible = true
      this.hidden.length = 0
      renderer.shadowMap.autoUpdate = shadows
      scene.background = background
      renderer.setRenderTarget(previous)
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
    this.target.setSize(Math.ceil(width / 4), Math.ceil(height / 4))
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

  async compileSliced(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    yieldFrame: () => Promise<void>,
    batchSize = 3,
  ) {
    const mirror = this.aim(renderer, camera)
    const reflected: T.Object3D[] = []
    const seen = new Set<string>()
    scene.traverse((o) => {
      const m = o as T.Mesh
      if (!m.isMesh || !o.layers.test(mirror.layers)) return
      const key =
        [m.material]
          .flat()
          .map((mat) => mat.id)
          .join(',') +
        '|' +
        Number(!!(o as T.InstancedMesh).isInstancedMesh) +
        '|' +
        Number(!!(o as T.SkinnedMesh).isSkinnedMesh) +
        '|' +
        Number(!!(o as T.InstancedMesh).instanceColor)
      if (seen.has(key)) return
      seen.add(key)
      reflected.push(o)
    })
    const pending: Promise<unknown>[] = []
    for (let i = 0; i < reflected.length; i += batchSize) {
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(this.target)
      try {
        for (let j = i; j < Math.min(i + batchSize, reflected.length); j++) {
          pending.push(renderer.compileAsync(reflected[j], mirror, scene))
        }
      } finally {
        renderer.setRenderTarget(previous)
      }
      if (i + batchSize < reflected.length) await yieldFrame()
    }
    await Promise.all(pending)
  }
}
