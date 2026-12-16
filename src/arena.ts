import {
  BackSide,
  BufferGeometry,
  Camera,
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  Sphere,
} from 'three'
import { broken, type Block, type Game } from './model.ts'
import { clamp, contact, covers, floors, ground, wallAt, walls } from './collision.ts'
import { court, fractures, insignia, Pigment } from './pigment.ts'
import { printMaterial } from './printMaterial.ts'
import { audience, breach, bumper, slab, stands } from './stands.ts'

const props = [...covers, ...walls]
const shardLimit = 240
const scratch = new Object3D()
const shardColor = new Color()
const sectionBounds = new Sphere(undefined, 4.46)
const frustum = new Frustum()
const projection = new Matrix4()

type Shard = {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  size: number
  age: number
  spin: number
  angle: number
  color: Color
}

function batch(geo: BufferGeometry, kind: number, list: Block[], material: ReturnType<typeof printMaterial>) {
  const mesh = new InstancedMesh(geo, material, list.length)
  const wear = new InstancedBufferAttribute(new Float32Array(list.length * 4), 4)
  geo.setAttribute('wear', wear)
  geo.setAttribute('kind', new InstancedBufferAttribute(new Float32Array(list.length).fill(kind), 1))
  mesh.castShadow = kind > 0
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  wear.setUsage(DynamicDrawUsage)
  return { mesh, wear, list }
}

export class Arena {
  readonly root = new Group()
  private readonly pigment = new Pigment()
  private readonly time = { value: 0 }
  private readonly print = court()
  private readonly seal = insignia()
  private readonly cracks = fractures()
  private readonly material = printMaterial(this.pigment, this.print, this.seal, this.cracks, this.time)
  private readonly paving = batch(slab(false), 0, floors, this.material)
  private readonly rubble = batch(slab(true), 0, floors, this.material)
  private readonly gaps = batch(breach(), 2, walls, this.material)
  private readonly props = [
    batch(bumper(), 1, covers, this.material),
    ...[0, 1, 2, 3].map((i) =>
      batch(
        stands(i),
        2,
        walls.filter((_, j) => j % 4 === i),
        this.material,
      ),
    ),
  ]
  private readonly fans = this.props.slice(1).map(({ list }, i) => batch(audience(i), 2, list, this.material))
  private readonly batches = [this.paving, this.rubble, this.gaps, ...this.props, ...this.fans]
  private readonly outline = new InstancedMesh(
    bumper(true),
    new MeshBasicMaterial({ color: 0x09070d, side: BackSide }),
    covers.length,
  )
  private readonly chips = new InstancedMesh(
    new IcosahedronGeometry(1),
    new MeshLambertMaterial(),
    shardLimit,
  )
  private readonly shards: Shard[] = []
  private readonly dyes = new Map<Block, Color>()
  private readonly gone = new Set<Block>()
  private readonly collapsing = new Map<Block, number>()
  private damage = new Float32Array(floors.length + props.length)
  private started = false

  constructor() {
    this.chips.castShadow = true
    this.chips.receiveShadow = true
    this.chips.frustumCulled = false
    this.chips.instanceMatrix.setUsage(DynamicDrawUsage)
    this.outline.frustumCulled = false
    this.outline.instanceMatrix = this.props[0].mesh.instanceMatrix
    this.root.add(...this.batches.map((b) => b.mesh), this.outline, this.chips)
    this.reset()
  }

  reset() {
    this.gone.clear()
    this.collapsing.clear()
    this.dyes.clear()
    this.damage.fill(0)
    this.pigment.reset()
    this.shards.length = this.chips.count = 0
    this.time.value = 0
    this.started = false
    this.pave()
    this.scenery()
  }

  paint(x: number, z: number, r: number, color: string | number) {
    const pigment = new Color(color)
    this.pigment.stamp(x, z, r, '#' + pigment.getHexString())
    for (const b of props) {
      if (contact({ x, z }, r, b)) this.dyes.set(b, pigment)
    }
  }

  update(dt: number, game: Game, camera: Camera) {
    this.time.value += dt
    let repave = false,
      contacts = false
    for (const b of floors) {
      const hpLost = game.damage[b.id] ?? 0
      if (hpLost === this.damage[b.id]) continue
      repave = true
      this.damage[b.id] = hpLost
      if (!broken(game, b)) this.gone.delete(b)
      else if (!this.gone.has(b)) this.breakBlock(b, game)
    }
    for (const b of props) {
      this.damage[b.id] = game.damage[b.id] ?? 0
      if (broken(game, b) === this.gone.has(b)) continue
      contacts = true
      if (broken(game, b)) this.breakBlock(b, game)
      else {
        this.gone.delete(b)
        this.collapsing.delete(b)
      }
    }
    if (repave) this.pave()
    if (contacts) this.pigment.contacts(this.gone)
    this.pigment.flush(dt)
    this.scenery(camera)
    this.debris(Math.min(0.05, dt), game)
    this.started = true
  }

  private pave() {
    for (const batch of [this.paving, this.rubble]) {
      const { mesh, wear } = batch
      let n = 0
      const cracked = batch === this.rubble
      for (const b of floors) {
        if (this.gone.has(b) !== cracked) continue
        scratch.rotation.set(0, ((((b.id * 13) ^ (b.id >> 2)) % 4) * Math.PI) / 2, 0)
        scratch.scale.setScalar(1)
        scratch.position.set(b.x, cracked ? -b.h : 0, b.z)
        scratch.updateMatrix()
        mesh.setMatrixAt(n, scratch.matrix)
        wear.setXYZW(n, -1, -1, -1, cracked ? 0 : this.damage[b.id] / b.hp)
        n++
      }
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = wear.needsUpdate = true
    }
  }

  private scenery(camera?: Camera) {
    if (camera)
      frustum.setFromProjectionMatrix(
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      )
    let gaps = 0
    for (const [index, { mesh, wear, list }] of this.props.entries()) {
      const crowd = this.fans[index - 1]
      let n = 0,
        visible = 0
      for (const b of list) {
        const dye = this.dyes.get(b)
        const wall = b.kind === 'wall'
        if (wall && this.gone.has(b)) {
          scratch.rotation.set(0, b.yaw, 0)
          scratch.position.set(b.x, 0, b.z)
          scratch.scale.setScalar(1)
          scratch.updateMatrix()
          this.gaps.mesh.setMatrixAt(gaps, scratch.matrix)
          this.gaps.wear.setXYZW(gaps++, dye?.r ?? -1, dye?.g ?? -1, dye?.b ?? -1, 0)
        }
        const start = this.collapsing.get(b)
        const falling = start === undefined ? 0 : (this.time.value - start) * 1.44
        if (falling >= 1) {
          this.collapsing.delete(b)
          continue
        }
        if (this.gone.has(b) && start === undefined) continue
        const c = camera?.position
        // Cut down only the foreground ring when looking in from outside.
        const dot = c && c.y > 7 ? (b.x * c.x + b.z * c.z) / 16.5 : 0
        const cut = wall ? clamp((dot - 10.8) / 6, 0, 1) : 0
        const sink = falling * falling
        scratch.position.set(b.x, -sink * 13 - cut * 2.55, b.z)
        scratch.rotation.set(sink * 0.72, b.yaw, Math.sin(b.yaw * 6) * sink * 0.13, 'YXZ')
        scratch.scale.set(1, 1 - cut * 0.22, 1)
        scratch.updateMatrix()
        mesh.setMatrixAt(n, scratch.matrix)
        wear.setXYZW(n, dye?.r ?? -1, dye?.g ?? -1, dye?.b ?? -1, this.damage[b.id] / b.hp)
        // Limit animated spectators to the tiers in view. The tall stone
        // backdrop remains in the shadow pass even from across the court.
        if (crowd) {
          sectionBounds.center.set(0, 5.22, 3.12).applyMatrix4(scratch.matrix)
          if (!camera || frustum.intersectsSphere(sectionBounds)) {
            crowd.mesh.setMatrixAt(visible, scratch.matrix)
            crowd.wear.setXYZW(visible++, dye?.r ?? -1, dye?.g ?? -1, dye?.b ?? -1, 0)
          }
        }
        n++
      }
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = wear.needsUpdate = true
      if (crowd) {
        crowd.mesh.count = visible
        if (visible) crowd.mesh.instanceMatrix.needsUpdate = crowd.wear.needsUpdate = true
      }
    }
    this.outline.count = this.props[0].mesh.count
    this.gaps.mesh.count = gaps
    if (gaps) this.gaps.mesh.instanceMatrix.needsUpdate = this.gaps.wear.needsUpdate = true
  }

  private breakBlock(b: Block, game: Game) {
    this.gone.add(b)
    if (!this.started) return
    if (b.kind === 'wall') this.collapsing.set(b, this.time.value)
    const hit = game.events.find((e) => e.kind === 'break' && e.block === b.id)
    const color = new Color(hit?.color ?? this.dyes.get(b) ?? 0x686868)
    const count = b.kind === 'wall' ? 46 : b.kind === 'cover' ? 28 : 11
    const scale = b.kind === 'wall' ? 0.49 : b.kind === 'cover' ? 0.34 : 0.19
    const c = Math.cos(b.yaw),
      s = Math.sin(b.yaw)
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * b.w,
        z = (Math.random() - 0.5) * b.d
      const dx = x * c + z * s,
        dz = z * c - x * s
      const speed = 1.2 + Math.random() * 2.8
      const size = scale * (0.36 + Math.random() * 0.91)
      this.shards.push({
        x: b.x + dx,
        z: b.z + dz,
        y: Math.random() * b.h + size,
        vx: dx * speed + (hit?.dx ?? 0) * 2.2,
        vy: 2 + Math.random() * 5,
        vz: dz * speed + (hit?.dz ?? 0) * 2.2,
        size,
        age: 0,
        angle: Math.random() * 6.28,
        spin: (Math.random() - 0.5) * 27,
        color: i % 3 === 0 ? color : shardColor.setScalar(0.025 + Math.random() * 0.46).clone(),
      })
    }
    if (this.shards.length > shardLimit) this.shards.splice(0, this.shards.length - shardLimit)
  }

  private debris(dt: number, game: Game) {
    let n = 0
    for (const s of this.shards) {
      s.age += dt
      if (s.age > 3 || s.y < -6) continue
      s.vy -= 19 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.z += s.vz * dt
      const size = s.size * Math.min(1, (3 - s.age) * 1.6)
      const floor = ground(game, s) + size * 0.51
      if (s.y < floor && s.vy < 0 && s.x * s.x + s.z * s.z < 16.3 ** 2) {
        s.y = floor
        s.vy *= -0.34
        s.vx *= 0.68
        s.vz *= 0.68
        s.spin *= 0.75
      }
      if (Math.abs(s.vx) + Math.abs(s.vz) > 0.09) {
        for (const b of covers) {
          if (s.y > b.h || this.gone.has(b)) continue
          const n = contact(s, size * 0.69, b)
          if (n) this.rebound(s, n.x, n.z, n.depth)
        }
        const d = Math.hypot(s.x, s.z)
        if (d > 16 - size && d < 17 && s.y < 3.6 && !this.gone.has(wallAt(s))) {
          this.rebound(s, -s.x / d, -s.z / d, d - 16 + size)
        }
      }
      const angle = (s.angle += s.spin * dt)
      scratch.position.set(s.x, s.y, s.z)
      scratch.rotation.set(angle, angle * 0.7, angle * 0.41, 'XYZ')
      scratch.scale.set(size * 1.43, size * 0.64, size * 0.93)
      scratch.updateMatrix()
      this.chips.setMatrixAt(n, scratch.matrix)
      this.chips.setColorAt(n, s.color)
      this.shards[n++] = s
    }
    this.shards.length = this.chips.count = n
    if (n > 0) {
      this.chips.instanceMatrix.needsUpdate = true
      this.chips.instanceColor!.needsUpdate = true
    }
  }

  private rebound(s: Shard, nx: number, nz: number, depth: number) {
    s.x += nx * depth
    s.z += nz * depth
    const impulse = 1.53 * Math.min(0, s.vx * nx + s.vz * nz)
    s.vx -= impulse * nx
    s.vz -= impulse * nz
    s.spin *= 0.79
  }

  dispose() {
    for (const { mesh } of this.batches) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
    this.chips.geometry.dispose()
    this.chips.material.dispose()
    this.chips.dispose()
    this.outline.geometry.dispose()
    this.outline.material.dispose()
    this.outline.dispose()
    this.material.dispose()
    this.print.dispose()
    this.seal.dispose()
    this.cracks.dispose()
    this.pigment.field.map.dispose()
    this.pigment.occlusion.map.dispose()
    this.root.clear()
  }
}
