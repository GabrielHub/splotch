import {
  BackSide,
  Camera,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  Quaternion,
  type Scene,
  Vector3,
} from 'three'
import type { Renderer } from './passes'
import { broken, RECIPES, type Block, type Game, type Paint } from './model.ts'
import { clamp, contact, ground, subsidence } from './collision.ts'
import { court, DRY, EBBED, fractures, insignia, Pigment } from './pigment.ts'
import { printMaterial } from './printMaterial.ts'
import { makeClouds } from './clouds'
import { Cloudscape } from './cloudscape.ts'
import { COVER, worldColor } from './worldColor.ts'
import { makeLift } from './lift'
import { cardOf, floorCards } from './floorCards'
import {
  climb,
  courtSeed,
  floorOf,
  FLOOR_WAVES,
  placeAfter,
  placeFor,
  placeOf,
  PLACES,
  RIDE,
  TURN,
  turnsTo,
  type Place,
} from './systems/tower'
import { bulk } from './bulk'
import { crest, layPaving } from './floorCast'
import { VOTE } from './systems/chests'
import { REFLECTED } from './waterMirror'
import { SOLID } from './layers.ts'
import { gate, bumper, slab, parapet } from './stands.ts'
import { shown } from './looks.ts'
import { pieces, Rubble } from './rubble.ts'
import { brazier, chapterCover, COVER_UNIT, tipped, vessel } from './stageProps.ts'
import { pace } from './systems/casks.ts'
import { VESSEL } from './systems/courts.ts'
import { contents, FALL, falling as topples } from './systems/props.ts'
import { DAWN, daylight, StageLight } from './stageLight.ts'
import { fuel } from './systems/lamps.ts'
import { batch, Surroundings } from './surroundings'
import { PageTools } from './pageTools'
import {
  CLIMB,
  LAID,
  SHAFT,
  TURNED,
  climbed,
  ease,
  falling,
  flipped,
  laying,
  rideTime,
  sunk,
  turnTime,
} from './ascent'

import { isBare } from './systems/crown.ts'
import { colored, IN_PERSON } from './systems/bosses/maker.ts'
import { Street } from './street.ts'
import { Town } from './town.ts'
import { wearTrim } from './trims.ts'
import { upright } from './systems/upright.ts'
import { active, CARDINAL, homeX, homeZ, key, layout, tileAt, type Layout } from './terrain.ts'
import { turnPages } from './floorPages.ts'
import { pageAt, shaking } from './pages.ts'
const shardLimit = 240
// The most cover that stands on any court at once.
const MOST = 12
const scratch = new Object3D()
const shardColor = new Color()
// A prop is always the color of what it holds.
const holding = {
  water: new Color(RECIPES.x.color),
  fire: new Color(RECIPES.b.color),
  spark: new Color(RECIPES.y.color),
  growth: new Color(RECIPES.a.color),
}
const FLAME = new Color('#ffb347')
const COLD = new Color('#17131f')
// Seconds a prop takes to come up through the floor.
const STAND = 0.55
// Inlaid lanes, petals, crossbars and a ring around the press, by a stone's
// distance from the middle each way. Keep the centre pale so fresh spells read
// against the stone.
const INLAYS: Record<Place, (x: number, z: number) => boolean> = {
  Floodgate: (x, z) => x === 2 && z >= 6,
  Spillway: (x, z) => z === 4 && x >= 4,
  Glasshouse: (x, z) => x + z === 10,
  // Kerbs either side of a street, and the lane that crosses it.
  'Drowned Quarter': (x, z) => (x === 4 && z >= 4) || (z === 4 && x >= 6),
  'Skittle Alley': (x, z) => x === 4 && z <= 12,
  // The stitching holes down each fold.
  Bindery: (x, z) => (x <= 2 && z % 4 === 0 && z > 2) || (z <= 2 && x % 4 === 0 && x > 2),
  'Type Foundry': (_, z) => z === 6 || z === 12,
  // Five lines across the court, ruled for music.
  'Choir Loft': (x, z) => z % 4 === 0 && z <= 8 && x >= 4,
  // A paved walk round the bench.
  'High Court': (x, z) => Math.max(x, z) === 8,
  // Drops let fall in rows.
  'Color Kitchen': (x, z) => x % 4 === 2 && z % 4 === 2,
  'Crown Press': (x, z) => Math.abs(Math.hypot(x, z) - 8) < 1,
  'Loose Leaf': () => false,
  'High Water': (x, z) => (x + z) % 12 === 0 && x > 0,
  'Clean Sheet': () => false,
  'Final Proof': (x, z) => x === 14 || z === 14,
  // Columns, ruled for figures.
  'Counting House': (x) => x === 4 || x === 10,
  'Lamp House': (x, z) => x === 6 || z === 6,
}
const scatter = (x: number, z: number) => Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1
const PAPER = new Color(0x939393)
const inks = new Map(PLACES.map((place) => [place, new Color(floorCards[place].color)]))
// Brighter than any ink, so that the clouds are lit and not only colored.
const MORNING = new Color(2.6, 1.5, 0.95)
const inkOf = (place?: Place) => (place && inks.get(place)) ?? PAPER
const up = new Vector3(0, 1, 0),
  axle = new Vector3(),
  lie = new Quaternion()
// How high a cask's axle rides.
const LYING = VESSEL.w / 2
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

const aloft = (place?: Place) => place === 'High Court'

function drain(game: Game) {
  for (let i = 0; i < game.actors.length; i++) {
    const { hush, hp } = game.actors[i]
    if (hush && hp > 0) return 0.92 * (1 - hush.voices / 4)
  }
  return 0
}

export class Arena {
  readonly root = new Group()
  // Turn the world outside the court, so the court seems to tip inside it.
  lean(roll: number) {
    this.around.root.rotation.z = this.clouds.heaven.rotation.z = roll
  }
  private readonly pigment = new Pigment()
  get contactMap() {
    return this.pigment.occlusion.map
  }
  get groundTone() {
    return this.world.tones.value[0]
  }
  get elevation() {
    return this.pigment.depth
  }
  private readonly time = { value: 0 }
  get now() {
    return this.time.value
  }
  // How much of its color the place has lost to Hush, 0 to 1.
  private readonly drained = { value: 0 }
  private readonly court = court()
  readonly print = this.court.map
  private readonly lift = makeLift(this.pigment.depth)
  private place?: Place
  private enamel?: Color
  // What a crate or a gate looks like once a fight has reached it.
  private readonly restored = new Color(COVER)
  private readonly world = worldColor()
  private readonly seal = insignia()
  private readonly cracks = fractures()
  private printed(kind?: number) {
    const { pigment, court, world, seal, cracks, time, drained } = this
    return printMaterial(pigment, court, world, seal, cracks, time, drained, kind)
  }
  readonly material = this.printed()
  // The two that cover most of the screen have a smaller shader of their own.
  private readonly stone = this.printed(0)
  private readonly beyond = this.printed(4)
  private readonly paving = batch(slab(false), 0, 512, this.stone)
  private readonly rubble = batch(slab(true), 0, 512, this.stone)
  private readonly props = batch(bumper(), 1, MOST, this.material)
  private readonly vessels = batch(vessel(), 2.75, 20, this.material)
  private readonly lamps = batch(brazier(), 2.75, 8, this.material)
  private readonly locks = batch(gate(), 2, 4, this.material)
  private readonly edges = batch(parapet(), 3, 512, this.material)
  private readonly around = new Surroundings(this.beyond, this.time)
  private readonly wreck = new Rubble(this.material)
  readonly tools = new PageTools(this.material)
  // Whatever stands on the court and could come between a spell and the stone.
  solids() {
    const standing = [this.props, this.vessels, this.lamps, this.locks].map(({ mesh }) => mesh)
    return standing.filter((mesh) => mesh.visible && mesh.count > 0)
  }
  private readonly town = new Town(this.material)
  private readonly street = new Street(this.stone)
  private ride?: number
  // Where the page turn has got to, while one is turning. See ascent.ts.
  private leaf?: number
  // The layout seed of the court that has been laid out ahead.
  private ready?: number
  private readonly clouds = makeClouds()
  readonly heaps = new Cloudscape()
  private billows = false
  readonly light = new StageLight()
  private readonly sky = new Color()
  // How far morning has come, once the Maker has let go of the town.
  private dawn = 0
  private readonly batches = [
    this.paving,
    this.rubble,
    this.props,
    this.vessels,
    this.lamps,
    this.locks,
    this.edges,
    ...this.street.batches,
  ]
  private readonly outline = new InstancedMesh(
    bumper(true),
    new MeshBasicMaterial({ color: 0x09070d, side: BackSide }),
    MOST,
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
  private readonly toppling = new Map<Block, { start: number; side: number }>()
  private readonly standing = new Map<Block, number>()
  // Casks on the move, where each is drawn and how far it has turned.
  private readonly rolling = new Map<
    number,
    { x: number; z: number; turn: number; seen: number; color: Color }
  >()
  private readonly cutaway = new Map<Block, number>()
  // The color of whatever an empty prop was last filled with.
  private readonly filled = new Map<Block, Color | undefined>()
  private readonly splashes: { x: number; z: number; r: number }[] = []
  private damage = new Float32Array(512)
  private map?: Layout
  private started = false
  private sceneryDirty = true
  private shifting = false
  // Whether the pages of a loose floor moved this frame.
  private turning = false
  private posed = ''
  private rattle = 0

  constructor() {
    for (const mesh of [
      this.chips,
      this.props.mesh,
      this.vessels.mesh,
      this.lamps.mesh,
      this.locks.mesh,
      this.outline,
    ])
      mesh.layers.enable(REFLECTED)
    for (const { mesh } of this.batches) mesh.layers.enable(SOLID)
    for (const { mesh } of [this.paving, this.rubble, this.edges]) layPaving(mesh, mesh.material)
    this.wreck.learn('cover', bumper(), 13, 1)
    this.wreck.learn('vessel', vessel(), 6, 2.75)
    this.wreck.learn('gate', gate(), 16, 2)
    bulk.cutaway = this.cutaway
    this.chips.castShadow = true
    this.chips.receiveShadow = true
    this.chips.frustumCulled = false
    // Create the colour buffer now, so the first shard does not need a new program.
    this.chips.setColorAt(0, new Color())
    this.outline.frustumCulled = false
    this.outline.instanceMatrix = this.props.mesh.instanceMatrix
    this.root.add(
      this.clouds.mesh,
      this.clouds.heaven,
      this.around.root,
      this.tools.root,
      this.town.root,
      this.heaps.root,
      ...this.batches.map((b) => b.mesh),
      this.outline,
      this.chips,
      this.wreck.root,
      this.lift.group,
    )
    this.reset()
  }

  reset() {
    this.gone.clear()
    this.collapsing.clear()
    this.toppling.clear()
    this.standing.clear()
    this.rolling.clear()
    this.cutaway.clear()
    this.filled.clear()
    this.dyes.clear()
    this.ride = this.leaf = undefined
    this.tools.reset()
    this.splashes.length = 0
    this.damage.fill(0)
    this.pigment.reset()
    this.shards.length = this.chips.count = this.outline.count = 0
    this.wreck.reset()
    this.chips.visible = this.outline.visible = false
    this.time.value = 0
    this.map = undefined
    this.light.lamps.reset()
    this.started = false
    this.sceneryDirty = true
    for (const batch of this.batches) {
      batch.mesh.count = 0
      batch.mesh.visible = false
    }
  }

  // Get the clouds ready while the team is still on its way to them. Rivals may
  // go there on any round after this one.
  foresee(game: Game, renderer: Renderer, scene: Scene, camera: Camera) {
    if (game.mode === 'horde' ? climb(game.runSeed).some(aloft) : !!game.venue)
      this.heaps.prepare(renderer, scene, camera)
  }

  upload(renderer: Renderer) {
    this.court.upload(renderer)
    this.pigment.upload(renderer)
    this.around.sea.update(renderer, this.now)
    if (this.clouds.heaven.visible) this.clouds.air.bake(renderer)
  }

  compile(renderer: Renderer) {
    return [this.pigment.compile(renderer), this.light.compile(renderer), this.clouds.air.compile(renderer)]
  }

  // Draws, so wait for compile() first.
  warm(renderer: Renderer) {
    this.pigment.warm(renderer)
    this.light.warm(renderer)
    this.around.sea.warm(renderer)
    this.clouds.air.bake(renderer)
  }

  prepareRehearsal() {
    this.tools.rehearse()
    this.wreck.rehearse()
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
  // `age` is how long ago the splash landed.
  paint(p: Paint, age = 0) {
    this.pigment.stamp(p, age > DRY)
    // Paint is told where it lies on the closed floor.
    const pages = this.map?.pages
    const k = pages ? pageAt(pages, p.x, p.z) * 2 : 0
    this.splashes.push({
      x: p.x + (pages?.off[k] ?? 0),
      z: p.z + (pages?.off[k + 1] ?? 0),
      r: p.death ? p.r * 1.25 : p.r,
    })
  }

  // Say how high every stone stands. What sinks after that is sent as it happens.
  level(game: Game, map = layout(game)) {
    crest.value = map.crest
    for (const b of map.floors) this.pigment.height(b, subsidence(game, b))
  }

  // The Maker lets go, `age` seconds ago and at this point, and the whole town comes back.
  release(age: number | undefined, x = 0, z = 0) {
    const reach = (t: number) => 11 * t + 7 * t * t
    this.world.flood.value.set(x, z, age === undefined ? 0 : reach(age))
    this.town.update(age, reach)
    this.dawn = ease((age ?? 0) / 2.6)
  }

  update(dt: number, game: Game, camera: Camera, calm = false, age = 0) {
    const map = layout(game)
    if (this.map && map !== this.map) this.reset()
    if (!this.map) {
      this.map = map
      this.level(game, map)
      const place = placeOf(game)
      if (place !== this.place) {
        const cover = chapterCover(place)
        this.wreck.learn('cover', cover, 13, 1)
        this.props.reshape(cover)
        if (place) {
          const prop = vessel(place)
          this.wreck.learn('vessel', prop, 6, 2.75)
          this.vessels.reshape(prop)
        }
      }
      this.place = place
      this.street.lay(map, place, game.layout)
      this.court.stamp(this.place)
      const card = cardOf(this.place)
      this.enamel = card && new Color(card.color)
      this.restored.set(this.enamel ?? COVER)
      this.world.set(this.place)
      wearTrim(this.place)
      this.world.bare.value = this.place === 'Clean Sheet' ? 27 : 0
    }
    // The ride and the turn of a page show both floors, so the sun moves on.
    const between =
      rideTime(game) !== undefined || (game.mode === 'horde' && game.phase === 'intro' && turnsTo(game.wave))
    this.light.tell(game, dt, calm || (!this.started && !between))
    this.shift(game, calm)
    // Bare paper spreads from the middle, and color comes back the same way.
    const maker = game.actors.find((a) => a.maker)?.maker
    const bare = isBare(game) ? 27 : maker?.act === IN_PERSON ? 23 - 5.75 * colored(maker) : 0
    this.world.bare.value += Math.max(-30 * dt, Math.min(30 * dt, bare - this.world.bare.value))
    this.turn(game, calm)
    // The drawing of the clouds is laid flat, so its up is the world's -Z.
    this.clouds.sunward.copy(this.light.toSun).multiplyScalar(1.6)
    this.clouds.sunward.y *= -1
    this.lift.update(game, dt, calm)
    this.tools.update(dt, game, age, this.enamel, this.leaf)
    for (let i = 0; i < this.splashes.length; i++) {
      const hit = this.splashes[i]
      for (let j = 0; j < map.structures.length; j++) {
        const b = map.structures[j]
        if (
          !b.holds &&
          !b.blank &&
          !b.lamp &&
          !this.gone.has(b) &&
          active(game, b) &&
          contact(hit, hit.r, b)
        ) {
          this.dyes.set(b, this.restored)
          this.sceneryDirty = true
        }
      }
    }
    this.splashes.length = 0
    this.time.value += dt
    this.drained.value += (drain(game) - this.drained.value) * (1 - Math.exp(-2.4 * dt))
    this.clouds.time.value = this.time.value
    this.clouds.heaven.visible = this.clouds.dusk.value > 0
    // A round keeps the sky it opened under. Clouds that arrive late wait for the next.
    if (game.mode !== 'pvp' || game.phase === 'intro' || !this.started) this.billows = this.heaps.ready
    this.heaps.root.visible = this.clouds.heaven.visible && this.billows
    this.clouds.mesh.visible = !this.heaps.root.visible
    let repave =
        !this.started || this.collapsing.size > 0 || this.shifting || this.turning || this.street.stale,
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
        // A blank prop jumps as it takes an element.
        if (b.blank && this.started && lost > 0 && lost < b.hp) this.standing.set(b, this.time.value)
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
        if (this.started && (b.holds || b.blank || b.layer)) this.standing.set(b, this.time.value)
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

  // Metres between a piece of the court and its place while the tower moves.
  // The deck never leaves the lift.
  offset(x: number, z: number) {
    if (this.leaf !== undefined) {
      const over = this.flip(x, z)
      return -16 * over * over
    }
    const t = this.ride
    if (t === undefined) return 0
    const r = Math.sqrt(x * x + z * z)
    if (r < 5) return 0
    const jitter = scatter(x, z)
    return t < RIDE ? falling(t, r, jitter) - climbed(t) : laying(t, r, jitter)
  }

  // How far over a stone of the page is while it turns. See ascent.ts.
  private flip(x: number, z: number) {
    const t = this.leaf
    return t === undefined || x * x + z * z < 25 ? 0 : flipped(t, x, scatter(x, z))
  }

  // The page turns over where it lies. Its stones stand up in a line that runs
  // across it, and lie down again as the next one.
  private turnOver(game: Game, t: number) {
    this.shifting = this.sceneryDirty = true
    this.leaf = t < TURN + TURNED ? t : undefined
    this.ride = undefined
    const leaving = t < TURN
    const k = ease(t / (TURN * 1.3))
    const from = leaving ? this.place : placeFor(game, game.wave - 1)
    const to = leaving ? placeAfter(game) : this.place
    this.pigment.tide.value = leaving ? EBBED * ease((t - 0.5) / (TURN - 0.8)) : 0
    this.around.build(this.place, game.layout)
    this.around.carry(-sunk(t))
    this.around.climb(undefined, inkOf(from), inkOf(to))
    this.clouds.tint(this.sky.copy(inkOf(from)).lerp(inkOf(to), k))
    this.light.set(daylight(from), daylight(to), k)
  }

  private shift(game: Game, calm: boolean) {
    const turning = calm ? undefined : turnTime(game)
    if (turning !== undefined) return this.turnOver(game, turning)
    if (this.leaf !== undefined) this.shifting = this.sceneryDirty = true
    const t = rideTime(game)
    const moving = !calm && t !== undefined
    // Repave for one more frame after the last stone lands.
    this.shifting = moving || this.ride !== undefined || this.leaf !== undefined
    this.leaf = undefined
    this.sceneryDirty ||= this.shifting
    this.ride = moving && t < RIDE + LAID ? t : undefined
    // The deck gives its color back before the next floor's page arrives.
    this.pigment.tide.value = moving && t < RIDE ? EBBED * ease((t - 0.8) / (RIDE - 1.3)) : 0
    const from = inkOf(this.place)
    if (!moving) {
      this.around.build(this.place, game.layout)
      this.around.carry(0)
      this.around.climb(undefined, from, from)
      this.clouds.tint(
        this.dawn ? this.sky.copy(from).lerp(MORNING, this.dawn) : this.place ? from : undefined,
      )
      this.clouds.dusk.value = aloft(this.place) ? 1 : 0
      const here = daylight(this.place)
      this.light.set(here, this.dawn ? DAWN : here, this.dawn)
      this.prepare(game)
      return
    }
    const leaving = t < RIDE
    const height = climbed(t)
    const floor = floorOf(game.wave)
    const below = leaving ? this.place : placeFor(game, (floor - 1) * FLOOR_WAVES)
    const next = leaving ? placeAfter(game) : this.place
    const low = inkOf(below)
    const high = inkOf(next)
    // Trade the skylines while the walls of the shaft hide both.
    const above = height > (SHAFT.from + SHAFT.to) / 2
    if (leaving && above) this.around.build(next, courtSeed(game.runSeed, floor * FLOOR_WAVES + 1))
    else this.around.build(this.place, game.layout)
    this.around.carry(above ? CLIMB - height : -height)
    this.around.climb(height, low, high)
    this.clouds.tint(this.sky.copy(low).lerp(high, height / CLIMB))
    this.clouds.dusk.value = aloft(above ? next : below) ? 1 : 0
    this.light.set(daylight(below), daylight(next), height / CLIMB)
  }

  // While the team picks a chest, lay out the next court and raise what stands
  // around it. The ride then finds both ready.
  private prepare(game: Game) {
    if (game.phase !== 'draft') return
    const seed = courtSeed(game.runSeed, game.wave + 1)
    // The clock only runs once somebody has walked up to a station. By then the
    // chests have landed. One part a frame.
    if (game.draft!.won === undefined && game.timer >= VOTE.patience) return
    if (this.ready === seed) return this.around.prepare(placeAfter(game), seed)
    this.ready = seed
    layout({ ...game, wave: game.wave + 1, layout: seed })
  }

  private turn(game: Game, calm: boolean) {
    const pages = this.map!.pages
    turnPages(pages)
    if (!pages) {
      this.turning = false
      return
    }
    const rattle = calm || !game.shift ? 0 : shaking(game.shift)
    const posed = pages.off.join()
    this.turning = posed !== this.posed || rattle > 0 || this.rattle > 0
    this.posed = posed
    this.rattle = rattle
    this.sceneryDirty ||= this.turning
  }

  private height(b: Block) {
    if (b.gate === undefined) {
      if (!this.rattle) return 0
      // Each page jumps on its own.
      const k = pageAt(this.map!.pages!, homeX(b), homeZ(b))
      const t = this.time.value
      return -0.075 * this.rattle * (0.5 + 0.5 * Math.sin(t * (31 + 5 * k) + k * 2) * Math.sin(t * 13 + k))
    }
    const lock = this.map!.blocks[b.gate]
    const other = b.link === undefined ? undefined : this.map!.blocks[b.link]
    if (!this.gone.has(lock) || (other && !this.gone.has(other))) return other ? -32 : -4.8
    const start = Math.max(this.collapsing.get(lock) ?? -1, other ? (this.collapsing.get(other) ?? -1) : -1)
    if (start < 0) return 0
    const t = clamp((this.time.value - start) * 2.3, 0, 1)
    return -(other ? 17 : 4.8) * (1 - t) ** 3 + 0.21 * Math.sin(t * Math.PI)
  }

  private inlay(b: Block) {
    if (this.place && INLAYS[this.place](Math.abs(homeX(b)), Math.abs(homeZ(b)))) return this.enamel
  }

  private pave(map: Layout) {
    const { pages } = map
    this.paving.mesh.count = this.rubble.mesh.count = this.edges.mesh.count = 0
    const sky = aloft(this.place)
    for (const b of map.floors) {
      const over = this.flip(b.x, b.z)
      // Standing on its edge, a stone clears its neighbours.
      const shift = over ? 1.3 * Math.sin(Math.abs(over) * Math.PI) : this.offset(b.x, b.z)
      const y = this.height(b) + shift
      this.pigment.stand(b, Math.abs(y) < 0.5)
      if (y < -24) continue
      const cracked = this.gone.has(b)
      scratch.position.set(b.x, y, b.z)
      scratch.rotation.set(0, ((((b.id * 13) ^ (b.id >> 2)) % 4) * Math.PI) / 2, 0)
      if (over) scratch.quaternion.premultiply(lie.setFromAxisAngle(axle.set(0, 0, 1), (over * Math.PI) / 2))
      scratch.scale.setScalar(1)
      const dye = b.gate === undefined ? this.inlay(b) : this.dyes.get(map.blocks[b.link ?? b.gate])
      const batch = cracked ? this.rubble : this.paving
      batch.put(scratch, dye, cracked ? 0.42 : this.damage[b.id] / b.hp)
      // A stone in flight shows its own legs only once it is nearly home.
      if (shift < -1.5 || over) continue
      for (const [nx, nz] of CARDINAL) {
        // The court in the sky has cloud where the others have a parapet.
        if (sky && b.gate === undefined) continue
        const other = map.tiles.get(key(homeX(b) + 2 * nx, homeZ(b) + 2 * nz))
        const torn =
          other &&
          pages &&
          !pages.whole &&
          pageAt(pages, homeX(b), homeZ(b)) !== pageAt(pages, homeX(other), homeZ(other))
        if (other && !torn && this.height(other) + this.offset(other.x, other.z) >= y - 0.1) continue
        scratch.position.set(b.x + nx, y, b.z + nz)
        scratch.rotation.set(0, Math.atan2(nx, nz), 0)
        this.edges.put(scratch, dye)
      }
    }
    this.street.put((b) => {
      const y = this.height(b) + this.offset(b.x, b.z)
      return this.gone.has(b) || this.flip(b.x, b.z) || y < -24 ? undefined : y
    })
    this.paving.flush()
    this.rubble.flush()
    this.edges.flush()
    if (sky) this.heaps.outline((x, z) => map.tiles.has(key(x, z)))
  }

  private scenery(game: Game, camera: Camera, dt: number) {
    const structures = this.map!.structures
    let dirty =
      this.sceneryDirty ||
      this.collapsing.size > 0 ||
      this.toppling.size > 0 ||
      this.standing.size > 0 ||
      this.rolling.size > 0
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
      } else if (this.gone.has(b)) {
        const fall = this.toppling.get(b)
        if (fall && this.time.value - fall.start >= FALL) {
          this.toppling.delete(b)
          this.crumble(b, this.dyes.get(b) ?? this.enamel, fall.side)
        }
        continue
      }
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
    dirty ||= game.hazards.some((h) => h.kind === 'cask')
    if (!dirty) return
    this.sceneryDirty = false
    this.props.mesh.count = this.vessels.mesh.count = this.lamps.mesh.count = this.locks.mesh.count = 0
    for (let i = 0; i < structures.length; i++) {
      const b = structures[i]
      const start = this.collapsing.get(b)
      const fall = this.toppling.get(b)
      const wall = b.kind === 'wall'
      if (this.gone.has(b) && ((start === undefined && !fall) || (wall && shown(pieces)))) continue
      const t = start === undefined ? 0 : (this.time.value - start) * 2.1
      const rise = b.rise ?? 0
      const base = this.height(b) + this.offset(b.x, b.z) + rise
      if (base < -29) continue
      // Cover cut away to show a pack gets its height back as it falls, so it
      // never hides who it is about to land on.
      const left = fall ? Math.max(0, 1 - (this.time.value - fall.start) / FALL) : 1
      const fade = (this.cutaway.get(b) ?? 0) * left
      scratch.position.set(b.x, base - t * t * 8, b.z)
      scratch.rotation.set(t * 0.56, b.yaw, t * 0.08, 'YXZ')
      if (b.lamp) {
        scratch.scale.set(1, 1 - fade * 0.6, 1)
        this.lamps.put(scratch, fuel(game, b) ? FLAME : COLD)
        continue
      }
      // It springs up past its height and settles.
      const u = (this.time.value - (this.standing.get(b) ?? -STAND)) / STAND
      if (u >= 1) this.standing.delete(b)
      const grown = u >= 1 ? 1 : Math.max(0.02, 1 - (1 - u) ** 2 * Math.cos(u * 7))
      if (b.holds || b.blank) {
        const held = contents(game, b)
        if (b.blank) this.filled.set(b, held && holding[held])
        scratch.scale.set(1, (1 - fade * 0.6) * grown, 1)
        this.vessels.put(scratch, held && holding[held], b.blank ? 0 : this.damage[b.id] / b.hp)
        continue
      }
      if (fall) this.lay(b, base, fall.side, (this.time.value - fall.start) / FALL)
      this.size(b, grown * (1 - fade))
      const targetBatch = wall ? this.locks : this.props
      // More than its strength means put away whole. See systems/layers.ts.
      const hurt = this.damage[b.id] / b.hp
      targetBatch.put(scratch, this.dyes.get(b) ?? this.enamel, hurt > 1 ? 0 : hurt)
    }
    this.casks(game, dt)
    this.props.flush()
    this.vessels.flush()
    this.lamps.flush()
    this.locks.flush()
    this.outline.count = this.props.mesh.count
    this.outline.visible = !this.place && this.outline.count > 0
  }

  // Stretch a model to the block it stands for.
  private size(b: Pick<Block, 'w' | 'd' | 'h' | 'kind' | 'rise'>, tall = 1) {
    const wall = b.kind === 'wall'
    scratch.scale.set(
      b.w / (wall ? 6 : COVER_UNIT.w),
      (tall * (b.h - (b.rise ?? 0))) / (wall ? 3.5 : COVER_UNIT.h),
      b.d / (wall ? 1 : COVER_UNIT.d),
    )
  }
  // Put cover part of the way through its fall.
  private lay(b: Block, base: number, side: number, u: number) {
    const at = tipped(b, side, u)
    scratch.position.set(at.x, base + at.y, at.z)
    scratch.rotation.set(at.turn, b.yaw, 0, 'YXZ')
  }

  // A cask lies on its side and turns by the ground it covers. Online its
  // place arrives a few times a second, so it is carried on in between.
  private casks(game: Game, dt: number) {
    const frame = this.time.value
    for (const h of game.hazards) {
      if (h.kind !== 'cask' || h.life <= 0) continue
      let at = this.rolling.get(h.id)
      if (!at) this.rolling.set(h.id, (at = { x: h.x, z: h.z, turn: 0, seen: 0, color: new Color(h.color) }))
      const v = pace(h) * dt
      const pull = 1 - Math.exp(-14 * dt)
      at.x += h.dx * v
      at.z += h.dz * v
      at.x += (h.x - at.x) * pull
      at.z += (h.z - at.z) * pull
      at.turn += v / LYING
      at.seen = frame
      // Its axle lies across the way it is going.
      axle.set(h.dz, 0, -h.dx)
      scratch.quaternion.setFromAxisAngle(axle, at.turn).multiply(lie.setFromUnitVectors(up, axle))
      scratch.position.copy(axle).multiplyScalar(-VESSEL.h / 2)
      scratch.position.x += at.x
      scratch.position.z += at.z
      scratch.position.y = ground(game, at) + LYING
      scratch.scale.setScalar(1)
      this.vessels.put(scratch, at.color)
    }
    for (const [id, at] of this.rolling) {
      if (at.seen === frame) continue
      this.rolling.delete(id)
      this.crumble({ ...VESSEL, x: at.x, z: at.z, yaw: 0, kind: 'cover' }, at.color)
    }
  }

  private breakBlock(b: Block, game: Game) {
    this.gone.add(b)
    this.standing.delete(b)
    if (!this.started) return
    const hit = game.events.find((e) => e.kind === 'break' && e.block === b.id)
    // A piece that is put away goes down the way a gate does, and leaves nothing.
    const packed = b.layer && game.damage[b.id] > b.hp
    if (b.kind === 'wall' || packed) this.collapsing.set(b, this.time.value)
    if (packed) return
    const color =
      (b.holds ? holding[b.holds] : this.filled.get(b)) ??
      new Color(hit?.color ?? this.dyes.get(b) ?? 0x686868)
    if (b.kind === 'wall') {
      this.dyes.set(b, this.restored)
      const walls = this.map!.walls
      const side = walls.indexOf(b)
      this.around.gear(side * 2, this.restored)
      for (const corner of [side, (side + 3) % 4]) {
        // Power the spindle between these districts once both are open.
        if (this.gone.has(walls[corner]) && this.gone.has(walls[(corner + 1) % 4])) {
          this.around.gear(2 * corner + 1, this.restored)
          this.around.spire([3, 1, 0, 2][corner], this.restored)
        }
      }
    }
    // It rolled away whole.
    if (b.rolls && !hit) return
    if (b.falls) {
      const { side } = topples(b, hit?.dx ?? 0, hit?.dz ?? 0)
      this.toppling.set(b, { start: this.time.value, side })
      return
    }
    this.crumble(b, color, 0, hit)
  }

  // Shards fly from where the block stood, or from along the ground where it
  // came down.
  private crumble(
    b: Pick<Block, 'x' | 'z' | 'w' | 'd' | 'h' | 'yaw' | 'kind' | 'holds' | 'blank' | 'rise'>,
    color?: Color,
    fell = 0,
    hit?: { dx: number; dz: number },
  ) {
    // A floor stone has no model of its own to come apart.
    const whole = shown(pieces) && b.kind !== 'floor'
    if (whole) {
      const vessel = b.holds || b.blank || b.w === VESSEL.w
      scratch.position.set(b.x, b.rise ?? 0, b.z)
      scratch.rotation.set(0, b.yaw, 0, 'YXZ')
      if (fell) this.lay(b as Block, b.rise ?? 0, fell, 1)
      // Cut away to show who is behind it, it falls from as low as it stood.
      // One that fell over got its height back on the way down.
      const tall = fell ? 1 : 1 - (this.cutaway.get(b as Block) ?? 0) * (vessel ? 0.6 : 1)
      if (vessel) scratch.scale.set(1, tall, 1)
      else this.size(b, tall)
      this.wreck.burst(
        vessel ? 'vessel' : b.kind === 'wall' ? 'gate' : 'cover',
        scratch,
        vessel ? color : (this.dyes.get(b as Block) ?? this.enamel),
        hit,
      )
    }
    // Grit goes with it. There is less of it when the piece itself is there to see.
    const count = Math.ceil((b.kind === 'wall' ? 46 : b.kind === 'cover' ? 28 : 11) * (whole ? 0.4 : 1))
    const scale = b.kind === 'wall' ? 0.39 : b.kind === 'cover' ? 0.32 : 0.19
    const c = Math.cos(b.yaw),
      s = Math.sin(b.yaw)
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * b.w,
        z = fell ? fell * (b.d / 2 + Math.random() * b.h) : (Math.random() - 0.5) * b.d
      const dx = x * c + z * s,
        dz = z * c - x * s
      const speed = 1.2 + Math.random() * 2.8
      const size = scale * (0.36 + Math.random() * 0.91)
      this.shards.push({
        x: b.x + dx,
        z: b.z + dz,
        y: Math.random() * (fell ? b.d : b.h) + size,
        vx: dx * speed * (fell ? 0.5 : 1) + (hit?.dx ?? 0) * 2.2,
        vy: 2 + Math.random() * 5,
        vz: dz * speed * (fell ? 0.5 : 1) + (hit?.dz ?? 0) * 2.2,
        size,
        age: 0,
        angle: Math.random() * 6.28,
        spin: (Math.random() - 0.5) * 27,
        color: i % 3 === 0 && color ? color : shardColor.setScalar(0.025 + Math.random() * 0.46).clone(),
      })
    }
    if (this.shards.length > shardLimit) this.shards.splice(0, this.shards.length - shardLimit)
  }

  private debris(dt: number, game: Game) {
    this.wreck.prepare()
    if (this.wreck.busy) {
      const standing = this.map!.structures.filter((b) => !this.gone.has(b) && active(game, b))
      this.wreck.update(dt, game, standing, upright(game))
    }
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
      if (s.age > 3 || s.y < -6 || s.z > 24) continue
      // With the page on its edge, down is its foot and it all just falls.
      const edge = upright(game)
      if (edge) s.vz += 26 * dt
      else s.vy -= 19 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.z += s.vz * dt
      const size = s.size * Math.min(1, (3 - s.age) * 1.6)
      const floor = ground(game, s) + size * 0.51
      if (!edge && s.y < floor && s.vy < 0 && tileAt(game, s)) {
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
    this.around.dispose()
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
    this.wreck.dispose()
    this.tools.dispose()
    this.town.dispose()
    for (const m of [this.material, this.stone, this.beyond]) m.dispose()
    this.court.dispose()
    this.seal.dispose()
    this.cracks.dispose()
    this.pigment.dispose()
    this.clouds.dispose()
    this.heaps.dispose()
    this.root.clear()
  }
}
