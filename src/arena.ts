import {
  BackSide,
  BufferGeometry,
  Camera,
  Color,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  Vector3,
  type WebGLRenderer,
} from 'three'
import { broken, type Block, type Game, type Paint } from './model.ts'
import { clamp, contact, ground, subsidence } from './collision.ts'
import { court, fractures, insignia, Pigment, noise } from './pigment.ts'
import { printMaterial } from './printMaterial.ts'
import { makeClouds } from './clouds'
import { makeLift } from './lift'
import { floorCards } from './floorCards'
import { floorOf } from './systems/tower'
import { REFLECTED } from './waterMirror'
import { gate, bumper, chapterCover, slab, parapet, tower, flywheel, skerry, orrery } from './stands.ts'

import { active, CARDINAL, key, layout, tileAt, type Layout } from './terrain.ts'
const shardLimit = 240
const scratch = new Object3D()
const shardColor = new Color()
const actorTop = new Vector3(),
  prop = new Vector3()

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

function batch(geo: BufferGeometry, kind: number, limit: number, material: ReturnType<typeof printMaterial>) {
  const mesh = new InstancedMesh(geo, material, limit)
  const wear = new InstancedBufferAttribute(new Float32Array(limit * 4), 4)
  geo.setAttribute('wear', wear)
  geo.setAttribute('kind', new InstancedBufferAttribute(new Float32Array(limit).fill(kind), 1))
  mesh.castShadow = kind > 0 && kind < 3
  mesh.receiveShadow = kind < 4
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  wear.setUsage(DynamicDrawUsage)
  mesh.count = 0
  mesh.visible = false
  return {
    mesh,
    reshape(next: BufferGeometry) {
      next.setAttribute('wear', wear)
      next.setAttribute('kind', mesh.geometry.getAttribute('kind'))
      mesh.geometry.dispose()
      mesh.geometry = next
    },
    put(dye?: Color, damage = 0) {
      scratch.updateMatrix()
      mesh.setMatrixAt(mesh.count, scratch.matrix)
      wear.setXYZW(mesh.count++, dye?.r ?? -1, dye?.g ?? -1, dye?.b ?? -1, damage)
    },
    illuminate(i: number, dye: Color) {
      wear.setXYZW(i, dye.r, dye.g, dye.b, 0)
      wear.needsUpdate = true
    },
    flush() {
      const count = mesh.count
      mesh.visible = count > 0
      if (count === 0) return
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, count * 16)
      mesh.instanceMatrix.needsUpdate = true
      wear.clearUpdateRanges()
      wear.addUpdateRange(0, count * 4)
      wear.needsUpdate = true
    },
  }
}

function drain(game: Game) {
  for (let i = 0; i < game.actors.length; i++) {
    const { hush, hp } = game.actors[i]
    if (hush && hp > 0) return 0.92 * (1 - hush.voices / 4)
  }
  return 0
}

export class Arena {
  readonly root = new Group()
  private readonly pigment = new Pigment()
  get contactMap() {
    return this.pigment.occlusion.map
  }
  get elevation() {
    return this.pigment.depth
  }
  private readonly time = { value: 0 }
  // How much of its color the place has lost to Hush, 0 to 1.
  private readonly drained = { value: 0 }
  private readonly court = court()
  readonly print = this.court.map
  private readonly lift = makeLift()
  private floor = 0
  private enamel?: Color
  private readonly seal = insignia()
  private readonly cracks = fractures()
  private readonly material = printMaterial(
    this.pigment,
    this.court,
    this.seal,
    this.cracks,
    this.time,
    this.drained,
  )
  private readonly paving = batch(slab(false), 0, 512, this.material)
  private readonly rubble = batch(slab(true), 0, 512, this.material)
  private readonly props = batch(bumper(), 1, 8, this.material)
  private readonly locks = batch(gate(), 2, 4, this.material)
  private readonly edges = batch(parapet(), 3, 512, this.material)
  private readonly spires = batch(tower(), 4, 16, this.material)
  private readonly wheels = batch(flywheel(), 4, 16, this.material)
  private readonly gears = batch(orrery(), 4, 8, this.material)
  private readonly clouds = makeClouds()
  private readonly rocks = batch(skerry(), 4, 128, this.material)
  private readonly batches = [
    this.paving,
    this.rubble,
    this.props,
    this.locks,
    this.edges,
    this.spires,
    this.wheels,
    this.rocks,
    this.gears,
  ]
  private readonly outline = new InstancedMesh(
    bumper(true),
    new MeshBasicMaterial({ color: 0x09070d, side: BackSide }),
    8,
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
  private readonly cutaway = new Map<Block, number>()
  private readonly splashes: { x: number; z: number; r: number; dye: Color }[] = []
  private damage = new Float32Array(512)
  private map?: Layout
  private started = false
  private sceneryDirty = true

  constructor() {
    for (const mesh of [this.chips, this.props.mesh, this.locks.mesh, this.outline])
      mesh.layers.enable(REFLECTED)
    this.chips.castShadow = true
    this.chips.receiveShadow = true
    this.chips.frustumCulled = false
    this.chips.instanceMatrix.setUsage(DynamicDrawUsage)
    // Create the colour buffer now, so the first shard does not need a new program.
    this.chips.setColorAt(0, new Color())
    this.chips.instanceColor!.setUsage(DynamicDrawUsage)
    this.outline.frustumCulled = false
    this.outline.instanceMatrix = this.props.mesh.instanceMatrix
    this.root.add(
      this.clouds.mesh,
      ...this.batches.map((b) => b.mesh),
      this.outline,
      this.chips,
      this.lift.group,
    )
    this.reset()
  }

  reset() {
    this.gone.clear()
    this.collapsing.clear()
    this.cutaway.clear()
    this.dyes.clear()
    this.splashes.length = 0
    this.damage.fill(0)
    this.pigment.reset()
    this.shards.length = this.chips.count = this.outline.count = 0
    this.chips.visible = this.outline.visible = false
    this.time.value = 0
    this.map = undefined
    this.started = false
    this.sceneryDirty = true
    for (const batch of this.batches) {
      batch.mesh.count = 0
      batch.mesh.visible = false
    }
  }

  upload(renderer: WebGLRenderer) {
    this.pigment.upload(renderer)
  }

  ebb(dt: number) {
    this.pigment.ebb(dt)
  }
  prepareRehearsal() {
    scratch.position.set(0, 0.2, 0)
    scratch.rotation.set(0, 0, 0)
    scratch.scale.setScalar(0.1)
    scratch.updateMatrix()
    this.chips.setMatrixAt(0, scratch.matrix)
    this.chips.setColorAt(0, shardColor.setHex(0xffffff))
    this.chips.instanceMatrix.needsUpdate = true
    this.chips.instanceColor!.needsUpdate = true
    this.chips.count = 1
    this.chips.visible = true
  }
  paint(p: Paint) {
    this.pigment.stamp(p)
    this.splashes.push({ x: p.x, z: p.z, r: p.death ? p.r * 1.25 : p.r, dye: new Color(p.color) })
  }

  update(dt: number, game: Game, camera: Camera, calm = false) {
    const map = layout(game)
    if (this.map && map !== this.map) this.reset()
    if (!this.map) {
      this.map = map
      const floor = game.mode === 'horde' && !game.practiceBoss ? floorOf(game.wave) : 0
      if (floor !== this.floor && Math.max(floor, this.floor) >= 2) this.props.reshape(chapterCover(floor))
      this.floor = floor
      this.court.stamp(this.floor)
      this.enamel = this.floor ? new Color(floorCards[this.floor - 1].color) : undefined
      this.clouds.tint(this.enamel)
      this.skyline(game)
    }
    this.lift.update(game, map.lift, dt, calm)
    for (let i = 0; i < this.splashes.length; i++) {
      const hit = this.splashes[i]
      for (let j = 0; j < map.structures.length; j++) {
        const b = map.structures[j]
        if (!this.gone.has(b) && active(game, b) && contact(hit, hit.r, b)) {
          this.dyes.set(b, hit.dye)
          this.sceneryDirty = true
        }
      }
    }
    this.splashes.length = 0
    this.time.value += dt
    this.drained.value += (drain(game) - this.drained.value) * (1 - Math.exp(-2.4 * dt))
    this.clouds.time.value = this.time.value
    let repave = !this.started || this.collapsing.size > 0,
      contacts = !this.started
    for (let i = 0; i < map.blocks.length; i++) {
      const b = map.blocks[i]
      const lost = game.damage[b.id] ?? 0
      if (lost === this.damage[b.id]) continue
      this.damage[b.id] = lost
      if (b.kind === 'floor') {
        repave = true
        this.pigment.height(b, subsidence(game, b))
      } else {
        this.sceneryDirty = true
      }
      if (broken(game, b) === this.gone.has(b)) continue
      if (b.kind !== 'floor') {
        contacts = true
        this.sceneryDirty = true
      }
      if (b.kind === 'wall') repave = true
      if (broken(game, b)) this.breakBlock(b, game)
      else {
        this.gone.delete(b)
        this.collapsing.delete(b)
      }
    }
    if (repave) this.pave(map)
    if (contacts) this.pigment.contacts(map.structures, this.gone)
    this.pigment.flush(dt)
    this.scenery(game, camera, dt)
    this.debris(Math.min(0.05, dt), game)
    this.started = true
  }

  private height(b: Block) {
    if (b.gate === undefined) return 0
    const lock = this.map!.blocks[b.gate]
    const other = b.link === undefined ? undefined : this.map!.blocks[b.link]
    if (!this.gone.has(lock) || (other && !this.gone.has(other))) return other ? -32 : -4.8
    const start = Math.max(this.collapsing.get(lock) ?? -1, other ? (this.collapsing.get(other) ?? -1) : -1)
    if (start < 0) return 0
    const t = clamp((this.time.value - start) * 2.3, 0, 1)
    return -(other ? 17 : 4.8) * (1 - t) ** 3 + 0.21 * Math.sin(t * Math.PI)
  }

  // Inlaid lanes, petals, crossbars and a ring around the press. Keep the
  // centre pale so fresh spells read against the stone.
  private inlay(b: Block) {
    if (!this.floor) return
    const x = Math.abs(b.x),
      z = Math.abs(b.z)
    const stripe =
      this.floor === 1
        ? x === 2 && z >= 6
        : this.floor === 2
          ? z === 4 && x >= 4
          : this.floor === 3
            ? x + z === 10
            : this.floor === 4
              ? z === 6 || z === 12
              : Math.abs(Math.hypot(x, z) - 8) < 1
    return stripe ? this.enamel : undefined
  }

  private pave(map: Layout) {
    this.paving.mesh.count = this.rubble.mesh.count = this.edges.mesh.count = 0
    for (const b of map.floors) {
      const y = this.height(b)
      if (y < -24) continue
      const cracked = this.gone.has(b)
      scratch.position.set(b.x, y, b.z)
      scratch.rotation.set(0, ((((b.id * 13) ^ (b.id >> 2)) % 4) * Math.PI) / 2, 0)
      scratch.scale.setScalar(1)
      const dye = b.gate === undefined ? this.inlay(b) : this.dyes.get(map.blocks[b.link ?? b.gate])
      const batch = cracked ? this.rubble : this.paving
      batch.put(dye, cracked ? 0.42 : this.damage[b.id] / b.hp)
      for (const [nx, nz] of CARDINAL) {
        const other = map.tiles.get(key(b.x + 2 * nx, b.z + 2 * nz))
        if (other && this.height(other) >= y - 0.1) continue
        scratch.position.set(b.x + nx, y, b.z + nz)
        scratch.rotation.set(0, Math.atan2(nx, nz), 0)
        this.edges.put(dye)
      }
    }
    this.paving.flush()
    this.rubble.flush()
    this.edges.flush()
  }

  private scenery(game: Game, camera: Camera, dt: number) {
    const structures = this.map!.structures
    let dirty = this.sceneryDirty || this.collapsing.size > 0
    const blend = 1 - Math.exp(-dt * 21)
    for (let i = 0; i < structures.length; i++) {
      const b = structures[i]
      const start = this.collapsing.get(b)
      if (start !== undefined) {
        dirty = true
        if ((this.time.value - start) * 2.1 >= 1) {
          this.collapsing.delete(b)
          continue
        }
      } else if (this.gone.has(b)) continue
      // Cut only props occluding live actors, leaving their footing visible.
      const r = Math.hypot(b.w, b.d) * 0.5
      let occludes = false
      let projected = false
      const halfSpan = Math.abs(Math.cos(b.yaw)) * b.w * 0.5 + b.d * 0.5 + 0.65
      const halfHeight = b.h * 0.65 + 0.64
      for (let j = 0; j < game.actors.length; j++) {
        const a = game.actors[j]
        if (a.hp <= 0 || Math.abs(b.x - a.x) > r + 2 || Math.abs(b.z - a.z) > r + 4) continue
        if (!projected) {
          prop.set(b.x, this.height(b) + b.h * 0.5, b.z).applyMatrix4(camera.matrixWorldInverse)
          projected = true
        }
        actorTop.set(a.x, a.y + a.scale, a.z).applyMatrix4(camera.matrixWorldInverse)
        if (prop.z < actorTop.z || Math.abs(actorTop.x - prop.x) > halfSpan) continue
        if (Math.abs(actorTop.y - prop.y) < halfHeight) {
          occludes = true
          break
        }
      }
      const cut = this.cutaway.get(b) ?? 0
      const target = occludes ? 0.87 : 0
      let fade = cut + (target - cut) * blend
      if (Math.abs(fade - target) < 1e-4) fade = target
      if (fade !== cut) {
        this.cutaway.set(b, fade)
        dirty = true
      }
    }
    if (!dirty) return
    this.sceneryDirty = false
    this.props.mesh.count = this.locks.mesh.count = 0
    for (let i = 0; i < structures.length; i++) {
      const b = structures[i]
      const start = this.collapsing.get(b)
      if (this.gone.has(b) && start === undefined) continue
      const wall = b.kind === 'wall'
      const t = start === undefined ? 0 : (this.time.value - start) * 2.1
      const base = this.height(b)
      const fade = this.cutaway.get(b) ?? 0
      scratch.position.set(b.x, base - t * t * 8, b.z)
      scratch.rotation.set(t * 0.56, b.yaw, t * 0.08, 'YXZ')
      scratch.scale.set(
        b.w / (wall ? 6 : 3.5),
        ((1 - fade) * b.h) / (wall ? 3.5 : 2.45),
        b.d / (wall ? 1 : 1.5),
      )
      const targetBatch = wall ? this.locks : this.props
      targetBatch.put(this.dyes.get(b) ?? this.enamel, this.damage[b.id] / b.hp)
    }
    this.props.flush()
    this.locks.flush()
    this.outline.count = this.props.mesh.count
    this.outline.visible = this.floor < 2 && this.outline.count > 0
  }

  private skyline(game: Game) {
    const random = noise(game.layout * 0.618)
    for (let i = 0; i < 14; i++) {
      const a = (i + 0.12 + random() * 0.24) * Math.PI * 0.2,
        far = i >= 4
      const x = far ? Math.sin(a) * (35 + random() * 9) : (i % 2 ? 1 : -1) * (21 + random() * 3)
      const z = far ? Math.cos(a) * (35 + random() * 9) : (i < 2 ? -1 : 1) * (22 + random() * 3)
      const h = (z > 0 ? -7 : far ? 1 : -1) + random() * 7
      const s = far ? 1.1 + random() * 1.2 : 1.12
      const yaw = Math.atan2(x, z)
      scratch.position.set(x, h, z)
      scratch.scale.setScalar(s)
      scratch.rotation.set(0, yaw, 0)
      this.spires.put(this.enamel)
      scratch.position.set(x - Math.sin(yaw) * 2.4 * s, h - 0.5 * s, z - Math.cos(yaw) * 2.4 * s)
      this.wheels.put()
    }
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI * 0.25 + 0.18
      const r = i % 2 ? 24 : 28
      const size = i % 2 ? 1.46 : 0.94
      scratch.position.set(r * Math.sin(a), -8 - random() * 7, r * Math.cos(a))
      scratch.rotation.set(0.15 * random(), 0, 0.17 * random())
      scratch.scale.setScalar(size)
      this.gears.put(this.enamel)
    }
    this.gears.flush()
    for (let i = 0; i < 96; i++) {
      const a = i * 2.4,
        radius = 14 + random() * 28,
        s = 0.15 + random() ** 2 * 2
      scratch.position.set(Math.sin(a) * radius, -7 - random() * 13, Math.cos(a) * radius)
      scratch.rotation.set(0.35 * random(), random() * 6, 0.45 * random())
      scratch.scale.set(s, s * (2 + random() * 3), s)
      this.rocks.put()
    }
    this.spires.flush()
    this.wheels.flush()
    this.rocks.flush()
  }

  private breakBlock(b: Block, game: Game) {
    this.gone.add(b)
    if (!this.started) return
    if (b.kind === 'wall') this.collapsing.set(b, this.time.value)
    const hit = game.events.find((e) => e.kind === 'break' && e.block === b.id)
    const color = new Color(hit?.color ?? this.dyes.get(b) ?? 0x686868)
    if (b.kind === 'wall') {
      this.dyes.set(b, color)
      const walls = this.map!.walls
      const side = walls.indexOf(b)
      this.gears.illuminate(side * 2, color)
      for (const corner of [side, (side + 3) % 4]) {
        // Power the spindle between these districts once both are open.
        if (this.gone.has(walls[corner]) && this.gone.has(walls[(corner + 1) % 4])) {
          this.gears.illuminate(2 * corner + 1, color)
          this.spires.illuminate([3, 1, 0, 2][corner], color)
        }
      }
    }
    const count = b.kind === 'wall' ? 46 : b.kind === 'cover' ? 28 : 11
    const scale = b.kind === 'wall' ? 0.39 : b.kind === 'cover' ? 0.32 : 0.19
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
    if (this.shards.length === 0) {
      if (this.chips.visible) {
        this.chips.count = 0
        this.chips.visible = false
      }
      return
    }
    let n = 0
    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i]
      s.age += dt
      if (s.age > 3 || s.y < -6) continue
      s.vy -= 19 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.z += s.vz * dt
      const size = s.size * Math.min(1, (3 - s.age) * 1.6)
      const floor = ground(game, s) + size * 0.51
      if (s.y < floor && s.vy < 0 && tileAt(game, s)) {
        s.y = floor
        s.vy *= -0.34
        s.vx *= 0.68
        s.vz *= 0.68
        s.spin *= 0.75
      }
      if (Math.abs(s.vx) + Math.abs(s.vz) > 0.09) {
        const structures = this.map!.structures
        for (let j = 0; j < structures.length; j++) {
          const b = structures[j]
          if (s.y > b.h || this.gone.has(b) || !active(game, b)) continue
          const hit = contact(s, size * 0.69, b)
          if (hit) this.rebound(s, hit.x, hit.z, hit.depth)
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
    this.chips.visible = n > 0
    if (n > 0) {
      this.chips.instanceMatrix.clearUpdateRanges()
      this.chips.instanceMatrix.addUpdateRange(0, n * 16)
      this.chips.instanceMatrix.needsUpdate = true
      const ic = this.chips.instanceColor!
      ic.clearUpdateRanges()
      ic.addUpdateRange(0, n * 3)
      ic.needsUpdate = true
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
    this.lift.dispose()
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
    this.pigment.depth.dispose()
    this.clouds.dispose()
    this.root.clear()
  }
}
