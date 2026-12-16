import * as T from 'three'
import type { GameEvent } from './model'

// Cut-paper numerals, drawn in local mesh units. Subsequent contours are holes.
const forms: Record<string, string> = {
  '0': '02 00 50 62 69 5a 1a 08/23 27 38 48 43 32 22',
  '1': '20 50 5a 3a 07 06 26',
  '2': '00 60 62 22 66 69 5a 1a 08 07 27 28 48 46 02',
  '3': '01 10 50 62 64 55 66 69 5a 0a 08 48 46 26 24 44 42 22 23 03',
  '4': '40 60 6a 4a 45 25 3a 1a 03 43',
  '5': '01 10 50 62 65 56 26 28 68 6a 0a 04 44 42 22 23 03',
  '6': '02 10 50 62 65 56 26 28 68 6a 2a 08/22 24 44 42',
  '7': '10 30 69 6a 0a 08 48',
  '8': '01 10 50 61 64 55 66 69 5a 1a 09 06 15 04/22 24 44 42/26 28 48 46',
  '9': '00 40 62 69 5a 1a 08 05 14 44 42 02/26 28 48 46',
  '+': '04 24 22 42 44 64 66 46 48 28 26 06',
  '!': '20 40 42 22/14 54 6a 0a',
  '*': '00 53 48',
}
function geometry(key: string, outline: boolean) {
  const contours = forms[key]
    .split('/')
    .map((part) => part.split(' ').map((p) => new T.Vector2(parseInt(p[0], 16) - 3, parseInt(p[1], 16) - 5)))
  const shape = new T.Shape(contours[0])
  if (key !== '!') shape.holes = contours.slice(1).map((c) => new T.Path(c))
  const g = new T.ExtrudeGeometry(key === '!' ? [shape, new T.Shape(contours[1])] : shape, {
    depth: outline ? 0.95 : 0.52,
    bevelSegments: 1,
    bevelSize: outline ? 0.72 : 0.055,
    bevelThickness: outline ? 0.28 : 0.08,
  })
  g.applyMatrix4(new T.Matrix4().makeShear(0, 0, 0.17, 0, 0, 0))
  return g.translate(0, outline ? -0.48 : 0, outline ? -1.28 : 0)
}
type Pop = {
  x: number
  y: number
  z: number
  age: number
  side: number
  high?: boolean
  label: string
  color: number
  size: number
}
const projected = new T.Vector3()
const dummy = new T.Object3D()
const tint = new T.Color()
const outline = new T.MeshBasicMaterial({ transparent: true, color: 0x170c22, depthWrite: false, fog: false })
const front = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false })
export class Impacts {
  readonly root = new T.Group()
  private glyphs = new Map<string, T.InstancedMesh[]>()
  private live: Pop[] = []
  event(e: GameEvent, self: string) {
    if ((e.kind !== 'hit' && e.kind !== 'heal') || !e.value || e.value < 0.5) return
    const heal = e.kind === 'heal',
      heavy = e.value >= 30
    const label = (heal ? '+' : '') + Math.round(e.value) + (e.friendly ? '!' : '')
    const color = heal
      ? 0x7cffb4
      : e.friendly
        ? 0xff5878
        : e.target === self
          ? 0xff8962
          : heavy
            ? 0xffec40
            : 0xfffbec
    const previous = this.live.findLast((p) => p.age < 0.33 && Math.hypot(e.x - p.x, e.z - p.z) < 1.3)
    // Throw the number against the impulse so the fighter and its tag
    // travel away from the digits. Alternate sides on successive hits.
    const side = previous ? -previous.side : e.dx > 0 ? -1 : 1
    if (this.live.length >= 32) this.live.shift()
    this.live.push({
      x: e.x,
      y: e.y,
      z: e.z,
      age: 0,
      side,
      label,
      color,
      size: heavy ? 1.16 : e.value < 8 ? 0.77 : 0.97,
    })
  }
  clear() {
    this.live.length = 0
    for (const pair of this.glyphs.values()) for (const mesh of pair) mesh.count = 0
  }
  private put(key: string, color: number) {
    let pair = this.glyphs.get(key)
    if (!pair) {
      pair = [outline, front].map((mat, i) => {
        const m = new T.InstancedMesh(geometry(key, !i), mat, 160)
        m.instanceMatrix.setUsage(T.DynamicDrawUsage)
        m.frustumCulled = false
        m.renderOrder = 18 + i
        m.count = 0
        this.root.add(m)
        return m
      })
      this.glyphs.set(key, pair)
    }
    dummy.updateMatrix()
    pair[1].setColorAt(pair[1].count, tint.setHex(color))
    for (const m of pair) m.setMatrixAt(m.count++, dummy.matrix)
  }
  update(dt: number, camera: T.Camera, distance: number) {
    for (const pair of this.glyphs.values()) for (const m of pair) m.count = 0
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]
      p.age += dt
      const t = p.age / 0.83
      if (t >= 1) {
        this.live.splice(i, 1)
        continue
      }
      const burst = Math.min(1, t * 10)
      const scale = (0.46 + 0.54 * burst + 0.54 * Math.sin(Math.PI * burst)) * Math.min(1, (1 - t) * 4) ** 2
      const zoom = Math.max(1, distance / 22)
      const unit = 0.055 * zoom * p.size
      const w = unit * scale
      const length = (p.label.length - 1) * 0.5
      // Choose the trajectory once. Near the edge let the pop fall
      // toward the camera so it stays in view without snapping to the HUD.
      if (p.high === undefined) {
        projected.set(p.x, p.y, p.z).project(camera)
        if (Math.abs(projected.x) > 0.74) p.side = -Math.sign(projected.x)
        p.high = projected.y > 0.66
      }
      const x = p.x + p.side * zoom * (0.82 + length * 0.49 + t * 0.78)
      const y = p.y + 1.09 + 4 * t - 3.22 * t * t,
        z = p.z + (p.high ? 1.2 + t * 1.5 : -0.32 - t * 0.94)
      for (let j = 0; j < p.label.length; j++) {
        const u = j - length
        dummy.position.set(x + u * 7.3 * w, y + u * 0.74 * w, z - u * 0.9 * w)
        dummy.quaternion.copy(camera.quaternion)
        dummy.rotateZ(0.14 - p.side * 0.22 * (1 - burst))
        dummy.scale.setScalar(w)
        this.put(p.label[j], p.color)
      }
      if (t < 0.38) {
        for (let j = 0; j < 4; j++) {
          const dx = j % 2 ? -1 : 1
          const rise = j < 2 ? 1 : -1
          dummy.position.set(
            x + dx * unit * (6 + 7 * length + t * 22),
            y + rise * unit * (3 + 14 * t),
            z - rise * unit * (3 + 14 * t),
          )
          dummy.quaternion.copy(camera.quaternion)
          dummy.rotateZ((dx < 0 ? Math.PI : 0) + rise * dx * 0.56 - 0.86)
          dummy.scale.setScalar(w * (1 - t / 0.38))
          this.put('*', p.color)
        }
      }
    }
    for (const pair of this.glyphs.values())
      for (const m of pair)
        if (m.count) {
          m.instanceMatrix.needsUpdate = true
          if (m.instanceColor) m.instanceColor.needsUpdate = true
        }
  }
}
