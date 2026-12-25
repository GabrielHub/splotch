import * as T from 'three'
import { RECIPES, type GameEvent } from './model'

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
  // A weak hit points up and a resisted one points down.
  '^': '02 36 62 65 39 05',
  v: '08 34 68 65 31 05',
  B: '00 40 61 64 55 66 69 5a 0a/22 24 44 42/26 28 48 46',
  D: '00 40 63 67 4a 0a/22 28 38 46 44 32',
  E: '00 60 62 22 24 54 56 26 28 68 6a 0a',
  F: '00 20 24 54 56 26 28 68 6a 0a',
  I: '20 40 4a 2a',
  L: '00 60 62 22 2a 0a',
  M: '00 20 26 34 46 40 60 6a 4a 37 2a 0a',
  N: '00 20 26 40 60 6a 4a 44 2a 0a',
  O: '02 20 40 62 68 4a 2a 08/22 28 48 42',
  P: '00 20 24 54 65 69 5a 0a/26 28 48 46',
  S: '01 10 50 62 65 56 26 28 68 6a 1a 09 05 14 44 42 03',
  T: '20 40 48 68 6a 0a 08 28',
  V: '20 40 6a 4a 33 2a 0a',
  W: '10 20 34 40 50 6a 4a 44 3a 24 2a 0a',
  U: '02 20 40 62 6a 4a 42 22 2a 0a',
  X: '00 20 33 40 60 45 6a 4a 37 2a 0a 25',
  C: '02 10 60 63 43 42 22 28 48 47 67 6a 1a 08',
  R: '00 20 24 34 40 60 54 65 69 5a 0a/26 28 48 46',
  A: '00 20 22 42 40 60 4a 2a/24 37 44',
  K: '00 20 24 40 60 35 6a 4a 26 2a 0a',
}
const glyphKeys = Object.keys(forms)
const glyphGeometries = new Map<string, [T.BufferGeometry, T.BufferGeometry]>()

function buildGeometry(key: string, outline: boolean) {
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

function getGeometries(key: string): [T.BufferGeometry, T.BufferGeometry] {
  let pair = glyphGeometries.get(key)
  if (!pair) {
    pair = [buildGeometry(key, true), buildGeometry(key, false)]
    glyphGeometries.set(key, pair)
  }
  return pair
}

type Pop = {
  x: number
  y: number
  z: number
  age: number
  side: number
  high?: boolean
  // A callout rides this far above its target when the screen has the room.
  lift?: number
  // Whom a number is about, and how much it shows so far.
  who?: string
  value?: number
  label: string
  color: number
  size: number
  life: number
}
const projected = new T.Vector3()
const dummy = new T.Object3D()
const tint = new T.Color()
const outline = new T.MeshBasicMaterial({ transparent: true, color: 0x170c22, depthWrite: false, fog: false })
const front = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false })
const capacity = 160
const TALLY = 0.45

export class Impacts {
  readonly root = new T.Group()
  private glyphs = new Map<string, [T.InstancedMesh, T.InstancedMesh]>()
  private pairs: [T.InstancedMesh, T.InstancedMesh][] = []
  private live: Pop[] = []
  private active = false

  warm() {
    if (this.pairs.length === glyphKeys.length) return
    for (let k = 0; k < glyphKeys.length; k++) {
      const key = glyphKeys[k]
      if (this.glyphs.has(key)) continue
      const [outlineGeo, frontGeo] = getGeometries(key)
      const backMesh = new T.InstancedMesh(outlineGeo, outline, capacity)
      backMesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      backMesh.frustumCulled = false
      backMesh.renderOrder = 18
      backMesh.count = 0
      backMesh.visible = false

      const frontMesh = new T.InstancedMesh(frontGeo, front, capacity)
      frontMesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      frontMesh.frustumCulled = false
      frontMesh.renderOrder = 19
      frontMesh.count = 0
      frontMesh.setColorAt(0, tint)
      frontMesh.instanceColor!.setUsage(T.DynamicDrawUsage)
      frontMesh.visible = false

      this.root.add(backMesh, frontMesh)
      const pair: [T.InstancedMesh, T.InstancedMesh] = [backMesh, frontMesh]
      this.glyphs.set(key, pair)
      this.pairs.push(pair)
    }
  }

  // `glance` is a hit that plating turned. The event alone can't tell.
  // `immune` is one that does nothing to what it hit.
  event(e: GameEvent, self: string, glance = false, immune = false) {
    if (immune) {
      if (this.live.some((p) => p.who === e.target && p.age < 0.7)) return
      if (this.live.length >= 32) this.live.shift()
      this.live.push({
        x: e.x,
        y: e.y,
        z: e.z,
        age: 0,
        side: 0,
        who: e.target,
        label: 'IMMUNE',
        color: 0x9b93b4,
        size: 0.62,
        life: 0.9,
      })
      return
    }
    if (e.kind === 'crack') {
      if (this.live.length >= 32) this.live.shift()
      this.live.push({
        x: e.x,
        y: e.y,
        z: e.z,
        // Clear of the head and its tag.
        lift: e.r * 1.6,
        age: 0,
        side: 0,
        label: 'CRACK',
        color: 0xffec40,
        size: 1.5,
        life: 1.1,
      })
      return
    }
    // Name a reaction as it goes off, once for a whole cluster of them.
    if (e.kind === 'reaction') {
      const label = RECIPES[e.spell].name.toUpperCase()
      if (this.live.some((p) => p.label === label && p.age < 0.5 && Math.hypot(e.x - p.x, e.z - p.z) < 5))
        return
      if (this.live.length >= 32) this.live.shift()
      this.live.push({
        x: e.x,
        y: Math.max(1, e.y),
        z: e.z,
        lift: 1.5,
        age: 0,
        side: 0,
        label,
        color: parseInt(e.color.slice(1), 16),
        size: 0.95,
        life: 1.05,
      })
      return
    }
    if ((e.kind !== 'hit' && e.kind !== 'heal') || !e.value || e.value < 0.5) return
    const heal = e.kind === 'heal'
    // Quick hits on one body add up in a single number instead of a pile.
    const who = [e.target, e.kind, e.weak, e.resist, e.friendly].join()
    const running = this.live.findIndex((p) => p.who === who && p.age < TALLY)
    const [last] = running < 0 ? [] : this.live.splice(running, 1)
    const value = e.value + (last?.value ?? 0)
    const heavy = value >= 30,
      dull = !e.weak && (e.resist || glance)
    const label =
      (heal ? '+' : e.weak ? '^' : e.resist ? 'v' : '') + Math.round(value) + (e.friendly ? '!' : '')
    const color = heal
      ? 0x7cffb4
      : e.friendly
        ? 0xff5878
        : e.target === self
          ? 0xff8962
          : dull
            ? // Resisted is dim. Turned by plating is the plate's own steel.
              e.resist
              ? 0x9b93b4
              : 0xb9c6ee
            : heavy || e.weak
              ? 0xffec40
              : 0xfffbec
    let previous: Pop | undefined
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]
      if (p.age < 0.33 && Math.hypot(e.x - p.x, e.z - p.z) < 1.3) {
        previous = p
        break
      }
    }
    // Throw the number against the impulse so the fighter and its tag
    // travel away from the digits. Alternate sides on successive hits.
    const side = last ? last.side : previous ? -previous.side : e.dx > 0 ? -1 : 1
    if (this.live.length >= 32) this.live.shift()
    this.live.push({
      x: e.x,
      y: e.y,
      z: e.z,
      // A running total only ticks over. It does not pop in again.
      age: last ? 0.06 : 0,
      side,
      who,
      value,
      label,
      color,
      size: dull
        ? e.resist
          ? 0.84
          : 0.7
        : e.weak
          ? heavy
            ? 1.5
            : 1.28
          : heavy
            ? 1.16
            : value < 8
              ? 0.77
              : 0.97,
      life: 0.83,
    })
  }
  clear() {
    this.live.length = 0
    this.active = false
    for (let i = 0; i < this.pairs.length; i++) {
      const [backMesh, frontMesh] = this.pairs[i]
      backMesh.count = frontMesh.count = 0
      backMesh.visible = frontMesh.visible = false
    }
  }
  private put(key: string, color: number) {
    if (this.pairs.length === 0) this.warm()
    const pair = this.glyphs.get(key)
    if (!pair) return
    const [backMesh, frontMesh] = pair
    const index = backMesh.count
    if (index >= capacity) return
    dummy.updateMatrix()
    frontMesh.setColorAt(index, tint.setHex(color))
    backMesh.setMatrixAt(index, dummy.matrix)
    frontMesh.setMatrixAt(index, dummy.matrix)
    backMesh.count = frontMesh.count = index + 1
  }
  update(dt: number, camera: T.Camera, distance: number, visibility = 1) {
    if (this.live.length === 0 && !this.active) return
    for (let i = 0; i < this.pairs.length; i++) {
      const [backMesh, frontMesh] = this.pairs[i]
      backMesh.count = frontMesh.count = 0
    }
    let alive = 0
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]
      p.age += dt
      const t = p.age / p.life
      if (t >= 1) continue
      this.live[alive++] = p
      if (!visibility) continue
      const burst = Math.min(1, t * 10)
      const scale = (0.46 + 0.54 * burst + 0.54 * Math.sin(Math.PI * burst)) * Math.min(1, (1 - t) * 4) ** 2
      const zoom = Math.max(1, distance / 22)
      const unit = 0.055 * zoom * p.size * visibility
      const w = unit * scale
      const length = (p.label.length - 1) * 0.5
      // Choose the trajectory once. Near the edge let the pop fall
      // toward the camera so it stays in view without snapping to the HUD.
      if (p.high === undefined) {
        const lift = p.lift ?? 0
        projected.set(p.x, p.y + lift, p.z).project(camera)
        if (Math.abs(projected.x) > 0.74) p.side = -Math.sign(projected.x)
        p.high = projected.y > (lift ? 0.5 : 0.66)
        // Under the top of the screen a callout goes beside its target instead.
        if (!p.high) p.y += lift
        else if (!p.side) p.side = projected.x > 0 ? -1 : 1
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
        const sw = w * (1 - t / 0.38)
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
          dummy.scale.setScalar(sw)
          this.put('*', p.color)
        }
      }
    }
    this.live.length = alive
    let anyVisible = false
    for (let i = 0; i < this.pairs.length; i++) {
      const [backMesh, frontMesh] = this.pairs[i]
      const count = backMesh.count
      const show = count > 0
      backMesh.visible = frontMesh.visible = show
      if (!show) continue
      anyVisible = true
      const matLen = count * 16
      backMesh.instanceMatrix.clearUpdateRanges()
      backMesh.instanceMatrix.addUpdateRange(0, matLen)
      backMesh.instanceMatrix.needsUpdate = true
      frontMesh.instanceMatrix.clearUpdateRanges()
      frontMesh.instanceMatrix.addUpdateRange(0, matLen)
      frontMesh.instanceMatrix.needsUpdate = true
      const ic = frontMesh.instanceColor!
      ic.clearUpdateRanges()
      ic.addUpdateRange(0, count * 3)
      ic.needsUpdate = true
    }
    this.active = anyVisible
  }
}
