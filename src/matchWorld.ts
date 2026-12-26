import * as T from 'three'
import { reagent } from './alchemy'
import { Arena } from './arena'
import { Atmosphere } from './atmosphere'
import { ground, radius } from './collision'
import { SOLID } from './layers'
import { drift, slope as tipped } from './systems/climate'
import { tileAt } from './terrain'
import { pouring } from './combat'
import { ecs } from './ecs/world'
import { Effects } from './effects'
import { isBoss } from './enemies'
import { Coil } from './creatures/undertow'
import { Slime } from './creatures/dollop'
import { Figure } from './figures'
import { Footwork } from './footfalls'
import { Hero } from './hero'
import { Glow } from './glow'
import { CourtField } from './courtField'
import { altitude, MELT, seatColor, Splotches } from './splotch'
import { canRevive, isDropping, isSplotch } from './systems/revive'
import { Director } from './stagecraft/director'
import { RELEASE } from './stagecraft/cues'
import { Holders } from './holders'
import { IN_PERSON } from './systems/bosses/maker'
import { rehearseSpread } from './chapterArt'
import { warmPortraits } from './portraits'
import { puppet as body } from './puppets'
import { Carved } from './carved'
import { CameraKick, ImpactFrames } from './impactFrames'
import { ImpactCamera } from './impactCamera'
import { Impacts } from './impacts'
import { HitHold } from './hitHold'
import { outlined } from './lampLight'
import { PRINTED, REFLECTED } from './layers'
import { onPaving } from './floorCast'
import { warmMagicTextures } from './magic'
import { loaded, RECIPES, type Actor, type Field, type Game, type GameEvent, type Player } from './model'
import { snapshotAge } from './prediction'
import { lunges } from './reach'
import { inView } from './puppetBounds'
import type { Picture } from './picture'
import { lenses, Lens, NORMAL, shutter } from './optics'
import type { Resolution } from './resolution'
import { createGame } from './sim'
import { SwarmArt } from './swarmArt'
import { quieten } from './thrift'
import { Rewards } from './rewards'
import { RINGS, type Draft } from './systems/chests'
import { aside, compiled, shadowsCompiled, toScreen, type Renderer } from './passes'
import { canTrace, rays, type Solid, type SpellShadows } from './rays'
import { clearUp } from './settle'
import { fitLooks, shown } from './looks'
import { detail } from './detail'
import { compilePuddles, mirrorPuddles, puddleMirror } from './puddleMirror'
import { compileFloor, floorDue, traceFloor } from './rayFloor'
import { skyLight } from './skyLight'
import { SoftShadow } from './softShadow'
import { Air, inPuddle, rainfall } from './weather'
import { lean, rideTime, rush } from './ascent'
import { SMOTHER } from './systems/bosses/lampblack'
import { handIndex } from './systems/bosses/maker'
import { bossFall, RIDE } from './systems/tower'
import { falls, upright } from './systems/upright'
import { layout } from './terrain'
import { pageOver } from './pages'
import { veilAround } from './veil'
import type { Body } from './stagecraft/stage'

// Between two parted pages there is nothing to cast a shadow on.
function overGap(game: Game, at: { x: number; z: number }) {
  const { pages } = layout(game)
  return !!pages && !pages.whole && pageOver(pages, at.x, at.z) < 0
}

const vector = new T.Vector3()
const pointer = new T.Vector2()
const screenPoint = { x: 0, y: 0 }
const blobMatrix = new T.Matrix4()
const ray = new T.Raycaster()
const floor = new T.Plane(new T.Vector3(0, 1, 0), 0)
const hex = new T.Color()
const hexCache = new Map<string, number>()
const savedViewport = new T.Vector4()
const savedScissor = new T.Vector4()

function renderTiny(renderer: Renderer, scene: T.Scene, camera: T.Camera) {
  toScreen(renderer)
  renderer.getViewport(savedViewport)
  renderer.getScissor(savedScissor)
  const scissorTest = renderer.getScissorTest()
  renderer.setViewport(0, 0, 16, 16)
  renderer.setScissor(0, 0, 16, 16)
  renderer.setScissorTest(true)
  try {
    renderer.render(scene, camera)
  } finally {
    renderer.setViewport(savedViewport)
    renderer.setScissor(savedScissor)
    renderer.setScissorTest(scissorTest)
  }
}

function colorHex(css: string) {
  let v = hexCache.get(css)
  if (v === undefined) hexCache.set(css, (v = hex.set(css).getHex()))
  return v
}

// A still frame with each class, a struck fighter and every kind of ground field.
// Programs depend on materials and passes, not on the spell, so this covers
// every mix.
function rehearsal(players: Player[]) {
  const game = createGame('pvp', players, 1)
  const [a, b] = game.actors
  for (const actor of game.actors) {
    actor.x *= 0.4
    actor.z *= 0.4
  }
  const kinds: Field['kind'][] = ['water', 'storm', 'fire', 'heal', 'growth', 'steam']
  kinds.forEach((kind, i) =>
    ecs(game).spawnField({
      id: i,
      kind,
      x: -5 + 2 * i,
      z: 1.5,
      r: 1.6,
      life: 3,
      duration: 4,
      color: RECIPES.x.color,
      owner: a.id,
      spell: 'x',
      time: 0,
    }),
  )
  const base = { owner: b.id, y: 1, dx: 0, dz: 1, r: 1.2, color: RECIPES.xy.color, spell: 'xy' as const }
  game.events = [
    { ...base, id: 1, kind: 'cast', x: b.x, z: b.z, heavy: true },
    { ...base, id: 2, kind: 'impact', x: a.x, z: a.z, heavy: true },
    { ...base, id: 3, kind: 'hit', x: a.x, z: a.z, target: a.id, value: 12, shock: true },
    { ...base, id: 4, kind: 'break', x: 0, z: 0 },
  ]
  return game
}

export type MatchHost = {
  renderer: Renderer
  scene: T.Scene
  camera: T.PerspectiveCamera
  sun: T.DirectionalLight
  sky: T.HemisphereLight
  rim: T.DirectionalLight
  emitters: T.PointLight[]
  spellShadows: SpellShadows
  resolution: Resolution
  reducedMotion: MediaQueryList
  shadow: () => { geometry: T.BufferGeometry; material: T.Material }
  software: () => boolean
  shake: () => boolean
  numbers: () => boolean
  resize: () => void
  // Takes over a picture once it is drawn.
  picture: Pick<Picture, 'compile' | 'warm' | 'begin' | 'lean' | 'finish' | 'films'>
  yieldFrame: () => Promise<void>
  yieldPace: (ms: number) => Promise<void>
  // Resolves once no fighter is making an entrance, or a player is waiting.
  calm: () => Promise<void>
  // How far along the loading is, from 0 to 1.
  progress: (amount: number) => void
  runPreMenu: (fn: (renderer: Renderer) => void) => Promise<void>
}

// `armor` is the plating last drawn, so a hit that left it whole reads as a glance.
type Puppet = {
  hero: Hero | Carved
  local: boolean
  feet: Footwork
  dead: number
  hit: number
  armor: number
  hold: HitHold
  // Set while an entrance or a death moves it.
  staged?: boolean
  // Whoever its last swing was at.
  prey?: string
  // Where the match had the body on the last frame.
  x: number
  z: number
}

// Puts a body where a scene wants it, or back on its feet.
function stand(p: Puppet, a: Actor, at?: Body) {
  const { root } = p.hero
  p.staged = !!at
  if (p.hero instanceof Carved) p.hero.stage(!!at)
  if (at) {
    root.position.set(at.x, at.y, at.z)
    root.rotation.set(at.pitch, at.yaw, at.roll, 'YXZ')
  } else root.rotation.x = root.rotation.z = 0
  root.scale.set(a.scale * (at?.wide ?? 1), a.scale * (at?.tall ?? 1), a.scale * (at?.wide ?? 1))
}

// How far a blow can stop a body. A boss doesn't budge.
const give = ({ hero }: Puppet) => (hero instanceof Hero ? T.MathUtils.clamp(2 - hero.root.scale.x, 0, 1) : 0)
const melee = (game: Game, e: GameEvent) =>
  game.actors.some(
    (a) =>
      a.id === e.owner &&
      a.kind === 'player' &&
      a.role === 'warrior' &&
      (a.x - e.x) ** 2 + (a.z - e.z) ** 2 < 16,
  )

// How hard a hit of this much damage shoves the limbs. A burn only makes them twitch.
const shoveOf = (value: number) => Math.min(value * 0.8, 3.2) + Math.min(8, value * 0.26)

// Whoever a swing is most likely to land on: the nearest body in front of it.
function preyOf(game: Game, e: GameEvent) {
  const owner = game.actors.find((a) => a.id === e.owner)
  if (owner?.role !== 'warrior') return
  const against = (a: Actor) =>
    game.mode === 'pvp'
      ? a.crew === undefined || a.crew !== owner.crew
      : (a.kind === 'player') !== (owner.kind === 'player')
  let nearest = Infinity
  let prey: string | undefined
  for (const a of game.actors) {
    if (a.hp <= 0 || a === owner || !against(a)) continue
    const x = a.x - e.x,
      z = a.z - e.z,
      far = Math.hypot(x, z) - radius(a)
    if (far > e.r + 0.3 || far > nearest || x * e.dx + z * e.dz < 0) continue
    nearest = far
    prey = a.id
  }
  return prey
}

// What the shared camera keeps in view of a boss fight. A body in the air,
// below the floor or off the rim is framed by where it matters on the court.
type Subject = Pick<Actor, 'id' | 'x' | 'y' | 'z' | 'vx' | 'vz'>
function bossFrame(game: Game, boss: Actor): Subject[] {
  const still = { vx: 0, vz: 0, y: 0 }
  if (boss.maker)
    return boss.maker.act === IN_PERSON
      ? [{ ...still, id: boss.id, x: boss.x, z: boss.z }]
      : [{ ...still, id: '', x: 0, z: boss.maker.lean ? -16 : -10.5 }]
  // The whole page, held still so it can be read. Its near edge clears the HUD.
  if (boss.hush)
    return [
      { ...still, id: '', x: -11.8, z: -7.5 },
      { ...still, id: '', x: 11.8, z: 8 },
    ]
  // The beam from end to end. It fills the back of the court.
  if (boss.verdict)
    return [
      { ...still, id: '', x: -8.2, z: -8 },
      { ...still, id: '', x: 8.2, z: -8 },
      { ...still, id: boss.id, x: 0, z: boss.z },
      { ...still, id: '', x: 0, z: 4 },
    ]
  // Everywhere the pages may drag someone, held still.
  if (boss.gutter)
    return [
      { ...still, id: '', x: boss.x - 8, z: boss.z - 7 },
      { ...still, id: '', x: boss.x + 8, z: boss.z + 7 },
    ]
  if (boss.hellbox) return [{ ...still, id: boss.id, x: boss.x, z: boss.z }]
  const parts = game.actors.filter((a) => a.prop?.owner === boss.id && a.hp > 0)
  // The balls matter wherever they roll. The pins stand beside the boss.
  if (boss.kingpin)
    return [boss, ...parts.filter((a) => a.kind === 'inkball')].map((a) => ({
      ...still,
      id: a.id,
      x: a.x,
      z: a.z,
    }))
  // Hold the lamp it is after in view, so the choice to go there is a fair one.
  if (boss.lampblack) {
    const { state, x, z } = boss.lampblack
    return state === SMOTHER ? [boss, { ...still, id: 'lamp', x, z }] : [boss]
  }
  if (!boss.undertow) return [boss, ...parts]
  // The head and the soft end. What lies between follows.
  return [boss, ...parts.slice(-1)].map((a) => ({ ...still, id: a.id, x: a.x, z: a.z }))
}

const axisX = new T.Vector3(1, 0, 0)
// How far the camera rolls when the court is tipped all the way.
const TIP = 0.115
const DEPTH = new T.Vector3(0, 0, 1)
// What the camera keeps in frame between floors: every station, or just the one
// a lone player is standing at. A tall screen shows so little across that it
// comes in sooner.
function stationsInView({ spots, won }: Draft, me: Actor | undefined, aspect: number): Subject[] {
  const all = spots.map((p) => ({ id: '', x: p.x, z: p.z, vx: 0, vz: 0, y: 1.2 }))
  if (won !== undefined) return [all[won]]
  if (!me) return all
  const away = (i: number) => Math.hypot(me.x - spots[i].x, me.z - spots[i].z)
  const near = [0, 1, 2].reduce((a, b) => (away(b) < away(a) ? b : a))
  return away(near) < (aspect < 1 ? 4.2 : RINGS[near] + 0.5) ? [all[near]] : all
}

export class MatchWorld {
  private tip = 0
  private readonly roll = new T.Quaternion()
  private host: MatchHost
  private effects!: Effects
  swarm!: SwarmArt
  arena!: Arena
  private air!: Atmosphere
  private sky!: Air
  private damage!: Impacts
  private impact!: ImpactFrames
  private glow = new Glow()
  private readonly field = new CourtField()
  private readonly soft = new SoftShadow()
  private kick = new CameraKick()
  readonly cut = new ImpactCamera()
  // What a shot is seen through. Nothing while people play.
  private readonly lens = new Lens()
  private take = 0
  private framedKO = false
  private rewards!: Rewards
  // The entrances and deaths of bosses.
  private director = new Director()
  private readonly holders = new Holders()
  // Seconds since the Maker let go, and where it was.
  private freed?: { age: number; x: number; z: number }
  private blobs!: T.InstancedMesh
  readonly cast = new Map<string, Puppet>()
  private view = new T.Frustum()
  private projection = new T.Matrix4()
  private keep: Puppet['hero'][] = []
  private splotches = new Splotches()
  // Where the last boss stood, and how long ago it fell.
  private fallen: Subject[] = []
  private felled = Infinity
  // How steeply the camera looks down, eased between one fighter and a group.
  private pitch = 0.99
  // 1 while the page stands on its edge. Fighters are drawn standing in a frame
  // of their own, which leans back until its up is the top of the page.
  private edged = 0
  private readonly stand = new T.Group()
  private spotlight?: Pick<Actor, 'id' | 'x' | 'y' | 'z' | 'vx' | 'vz'>
  private lingering = 0
  private focus = new T.Vector3()
  // Room ahead of a lone player, towards where they run and aim.
  private lead = new T.Vector2()
  private distance = 22
  private packet = -1
  private drift = 0
  private intensity = 0.72
  private intro = 0
  private inkId = -1
  private layoutSeed?: number
  private riding = false
  private unseen = 0
  private attached = false
  ready = false

  // What an entrance or a death set off this frame.
  get beats() {
    return this.director.beats
  }
  get cinema() {
    return this.director.cinema
  }
  // The same, up to the first moment of the fight.
  get staging() {
    return this.director.cinema || this.director.entering
  }
  get focusX() {
    return this.focus.x
  }

  constructor(host: MatchHost) {
    this.host = host
  }

  async init(players: Player[]) {
    const { host } = this
    // A look that needs WebGPU must not be asked for before we know there is any.
    fitLooks(host.resolution.fullEffects, canTrace(host.renderer))
    // Slice 1a: procedural flow & sigil textures used by Magic/Effects.
    warmMagicTextures()
    await host.yieldFrame()

    // Slice 1b: match effects, spell surfaces 3D noise, ground fields and water mirror.
    this.effects = new Effects(host.emitters, canTrace(host.renderer))
    await host.yieldFrame()

    // Slice 1c: swarm art, floating damage numerals, impact frames, shadow blobs.
    const { geometry, material } = host.shadow()
    this.swarm = new SwarmArt()
    // Drawn and warmed along with the crowd.
    this.splotches.root.visible = false
    this.damage = new Impacts()
    this.impact = new ImpactFrames()
    this.blobs = new T.InstancedMesh(geometry, Object.assign(material.clone(), onPaving), 64)
    // Ground the feet on top of spell surfaces, below warnings and seat marks.
    this.blobs.renderOrder = 6.5
    this.blobs.frustumCulled = false
    this.blobs.count = 0
    this.blobs.visible = false
    this.damage.warm()
    for (const { root } of [this.damage, this.impact]) root.traverse((o) => o.layers.enable(PRINTED))
    await host.yieldFrame()

    // Slice 2: arena geometry, stands and procedural court/crack/mist textures.
    this.arena = new Arena()
    this.rewards = new Rewards()
    this.arena.root.add(this.rewards.root)
    host.progress(0.1)
    await host.yieldFrame()

    // Slice 3: volumetric atmosphere 3D noise.
    this.air = new Atmosphere(this.effects.lighting)
    this.sky = new Air()
    this.arena.root.add(this.air.root, this.sky.mesh)
    await host.yieldFrame()

    if (!host.software()) {
      await this.warm(players).catch((e) => console.warn('Shader warm-up skipped', e))
    }

    this.joinCourt()
    this.ready = true
  }

  private joinCourt() {
    if (this.attached) return
    this.attached = true
    this.arena.root.visible = false
    this.effects.root.visible = false
    this.swarm.root.visible = false
    this.splotches.root.visible = false
    this.impact.root.visible = false
    this.blobs.count = 0
    this.blobs.visible = false
    this.host.scene.add(
      this.arena.root,
      this.holders.root,
      this.blobs,
      this.stand,
      this.effects.root,
      this.glow.root,
      this.swarm.root,
      this.splotches.root,
      this.impact.root,
      this.damage.root,
    )
  }

  private async warm(players: Player[]) {
    const { host } = this
    const { renderer } = host

    // Rehearse in the scene the fight is drawn in, with its own lights and fog.
    // Every group that joinCourt adds and that holds new materials belongs here
    // too, or its shaders are made in front of the player.
    const { scene: warmScene, sun: warmSun, sky: warmSky } = host
    warmScene.add(
      this.arena.root,
      this.stand,
      this.blobs,
      this.effects.root,
      this.glow.root,
      this.swarm.root,
      this.splotches.root,
      this.impact.root,
      this.damage.root,
    )

    const w = Math.max(1, innerWidth)
    const h = Math.max(1, innerHeight)
    const warmCam = new T.PerspectiveCamera(w / h < 1.15 ? 54 : 43, w / h, 0.1, 235)
    const game = rehearsal(players)
    const self = game.actors[0].id
    let monster: Hero | undefined
    let hand: Figure | undefined

    try {
      this.arena.root.add(this.air.root)
      this.air.root.visible = true
      this.arena.reset()
      this.arena.root.visible = true
      this.effects.root.visible = true
      this.swarm.root.visible = true
      this.splotches.root.visible = true
      this.damage.clear()
      this.impact.clear()
      this.inkId = -1
      this.focus.set(0, 0.4, 0)
      this.intro = 0
      this.intensity = 0.72

      // Slice 4a: stage fighters and arena layout.
      this.stageFrame(0, game, self, false, false, warmScene, warmCam, warmSun, warmSky)
      await host.yieldFrame()

      // Slice 4b: add monster, shock/damage events, and activate every remaining mesh variant.
      monster = new Hero({ role: 'fighter', skin: 0, kind: 'grunt' })
      monster.standOut()
      monster.root.position.set(0, 0, -2)
      // The Maker's hands thin out in front of a fighter, which nothing else does.
      hand = new Figure('tidehand')
      hand.standOut()
      monster.root.add(hand.root)
      monster.root.traverse((part) => part.layers.enable(REFLECTED))
      warmScene.add(monster.root)
      this.events(game.events, game, self)
      this.stageFrame(1 / 60, game, self, false, false, warmScene, warmCam, warmSun, warmSky)
      this.arena.prepareRehearsal()
      this.effects.prepareRehearsal()
      this.splotches.prepareRehearsal()
      this.swarm.prepareRehearsal()
      this.impact.root.visible = true
      await host.yieldFrame()

      // Slice 5: make every shader of the rehearsal ready. Three spreads the
      // work over frames itself, so the menu keeps moving meanwhile.
      host.progress(0.18)
      warmScene.updateMatrixWorld()
      // Shaders are most of the wait, so they fill most of the bar.
      toScreen(renderer)
      const scene = compiled(renderer, warmScene, warmCam, null, (share) => host.progress(0.2 + 0.62 * share))
      const passes = [
        this.effects.mirror.compileSliced(renderer, warmScene, warmCam, () => host.yieldFrame(), 2),
        this.glow.compile(renderer, warmScene, warmCam, this.effects.bright),
        this.effects.compile(renderer),
        host.spellShadows.compile(renderer),
        compileFloor(renderer),
        compilePuddles(renderer, inPuddle),
        warmPortraits(renderer),
        host.picture.compile(warmCam, this.moving()),
        this.effects.spells.compile(renderer),
        this.field.compile(renderer),
        ...this.arena.compile(renderer),
      ]
      void host.calm().then(rehearseSpread)
      await Promise.all([scene, ...passes])
      await shadowsCompiled(renderer, warmScene)
      host.progress(0.92)
      this.arena.warm(renderer)
      this.field.warm(renderer)
      this.effects.spells.warm(renderer)
      await host.yieldPace(0)

      // Slice 6 (pre-menu 16x16 draws): spread first-draw GPU pipeline creation
      // across small slices (~4-6 shaders per frame) so no single menu frame stalls
      // while the driver lowers DXBC/SPIR-V to GPU machine code.
      const effectChildren = [...this.effects.root.children]
      const setEffects = (start: number, end: number) => {
        for (let i = 0; i < effectChildren.length; i++) {
          effectChildren[i].visible = i >= start && i < end
        }
      }
      const noShadowDraw = (r: Renderer, fn: () => void) => aside(r, true, fn)

      // 6a1: Arena meshes only (printMaterial, outline, chips, clouds).
      await host.runPreMenu((r) => {
        this.air.root.visible = false
        this.effects.root.visible = false
        this.swarm.root.visible = false
        this.splotches.root.visible = false
        this.damage.root.visible = false
        this.impact.root.visible = false
        for (const p of this.cast.values()) p.hero.root.visible = false
        if (monster) monster.root.visible = false
        noShadowDraw(r, () => renderTiny(r, warmScene, warmCam))
      })
      await host.yieldPace(40)

      // 6a2: Rehearsal heroes + monster (fog body, cloth, shockPrint, outlines, throughCover).
      await host.runPreMenu((r) => {
        this.arena.root.visible = false
        this.blobs.visible = false
        for (const p of this.cast.values()) p.hero.root.visible = true
        if (monster) monster.root.visible = true
        noShadowDraw(r, () => renderTiny(r, warmScene, warmCam))
      })
      await host.yieldPace(40)

      // 6a3: Shadow depth pass.
      await host.runPreMenu((r) => {
        this.arena.root.visible = true
        renderTiny(r, warmScene, warmCam)
        if (canTrace(r)) this.soft.render(r, warmSun)
      })
      await host.yieldPace(40)

      // 6b: WaterMirror reflection pass (linear target reflected materials).
      await host.runPreMenu((r) => {
        noShadowDraw(r, () => {
          this.effects.warm(r, game)
          this.air.render(r, warmCam)
          this.effects.mirror.render(r, warmScene, warmCam, game.fields, this.arena.print, true)
        })
      })
      await host.yieldPace(40)

      // 6c: Atmosphere + SwarmArt + Impacts + ImpactFrames.
      await host.runPreMenu((r) => {
        this.arena.root.visible = false
        this.blobs.visible = false
        for (const p of this.cast.values()) p.hero.root.visible = false
        if (monster) monster.root.visible = false
        this.air.root.visible = true
        warmScene.add(this.air.root)
        this.swarm.root.visible = true
        this.splotches.root.visible = true
        this.damage.root.visible = true
        this.impact.root.visible = true
        noShadowDraw(r, () => renderTiny(r, warmScene, warmCam))
        this.arena.root.add(this.air.root)
      })
      await host.yieldPace(45)

      // 6d: First half of Effects / Magic / SpellSurfaces children.
      const halfEffects = Math.ceil(effectChildren.length / 2)
      await host.runPreMenu((r) => {
        this.swarm.root.visible = false
        this.splotches.root.visible = false
        this.damage.root.visible = false
        this.impact.root.visible = false
        this.effects.root.visible = true
        setEffects(0, halfEffects)
        noShadowDraw(r, () => renderTiny(r, warmScene, warmCam))
      })
      await host.yieldPace(45)

      // 6e: Second half of Effects / Magic / SpellSurfaces children (water surface, decals, ribbons, volumes).
      await host.runPreMenu((r) => {
        setEffects(halfEffects, effectChildren.length)
        noShadowDraw(r, () => renderTiny(r, warmScene, warmCam))
        host.picture.warm(warmCam, this.moving())
        setEffects(0, effectChildren.length)
      })

      // Keep the rehearsal fighters alive off-scene so Three never evicts their
      // compiled programs when all match fighters are disposed between rounds.
      for (const p of this.cast.values()) this.keep.push(p.hero)
      if (monster) this.keep.push(monster)
      for (const hero of this.keep) hero.root.removeFromParent()
      this.cast.clear()
    } finally {
      for (const p of this.cast.values()) p.hero.dispose()
      this.cast.clear()
      if (monster && !this.keep.includes(monster)) {
        hand?.dispose()
        monster.dispose()
      }
      this.arena.root.add(this.air.root)
      this.air.root.visible = true
      this.arena.reset()
      this.effects.reset()
      this.swarm.reset()
      this.splotches.reset()
      this.damage.clear()
      this.impact.clear()
      this.blobs.count = 0
      this.blobs.visible = false
    }
  }

  // Nobody is drawn with more triangles than their size on the screen can show.
  private thin() {
    const { camera, renderer } = this.host
    const metre = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360))
    for (const { hero } of this.cast.values())
      if (hero instanceof Hero && hero.root.visible)
        hero.seen(
          shown(detail)
            ? (metre * hero.root.scale.x) / camera.position.distanceTo(hero.root.position)
            : undefined,
        )
  }

  // Follow rays only while a spell is bright enough to throw a shadow.
  private trace(dt: number, high: boolean, game: Game) {
    const { camera, renderer, spellShadows } = this.host
    fitLooks(high, canTrace(renderer))
    this.soft.render(renderer, this.host.sun)
    if (shown(skyLight) || this.effects.spells.all.length || spellShadows.simple)
      this.field.render(renderer, game)
    this.effects.spells.render(renderer, this.host.emitters)
    if (!canTrace(renderer)) return spellShadows.trace(renderer)
    const solids: Solid[] = this.arena.solids().map((mesh) => ({ mesh }))
    for (const { hero } of this.cast.values()) if (hero.root.visible) solids.push(hero.solid)
    rays.study(solids)
    const puddles = shown(puddleMirror) && rainfall() > 0
    const shade = floorDue(dt)
    if (spellShadows.needed || shade || puddles) rays.update(solids)
    spellShadows.trace(renderer)
    if (shade) traceFloor(renderer)
    if (puddles) mirrorPuddles(renderer, camera, inPuddle)
  }

  begin() {
    rays.tidy()
    clearUp()
    this.director.reset()
    this.holders.clear()
    this.freed = undefined
    this.felled = Infinity
    this.layoutSeed = undefined
    this.joinCourt()
    this.kick.clear()
    this.cut.clear()
    this.framedKO = false
    this.spotlight = undefined
    this.arena.reset()
    this.damage.clear()
    this.impact.clear()
    this.effects.reset()
    this.swarm.reset()
    this.splotches.reset()
    this.arena.root.visible = true
    this.effects.root.visible = true
    this.swarm.root.visible = true
    this.holders.root.visible = true
    this.splotches.root.visible = true
    this.blobs.count = 0
    this.blobs.visible = false
    this.inkId = -1
    this.packet = -1
    this.drift = 0
    this.focus.set(0, 0.4, 0)
    this.lead.set(0, 0)
    this.intro = 0
    this.intensity = 0.72
  }

  hide() {
    if (!this.attached) return
    this.arena.light.leave()
    this.arena.root.visible = false
    this.effects.root.visible = false
    this.glow.root.visible = false
    this.swarm.root.visible = false
    this.holders.root.visible = false
    this.splotches.root.visible = false
    this.blobs.count = 0
    this.blobs.visible = false
    for (const pair of this.cast.values()) pair.hero.dispose()
    this.cast.clear()
    this.effects.reset()
    this.swarm.reset()
    this.splotches.reset()
    this.impact.clear()
    this.damage.clear()
  }

  linger({ x, y, z }: Actor) {
    // A winning KO has already been framed, both locally and in a room.
    if (this.framedKO || this.host.reducedMotion.matches || !this.host.shake()) return
    this.spotlight = { id: '', x, y, z, vx: 0, vz: 0 }
    this.lingering = 0
  }

  aim(game: Game, x: number, y: number) {
    ray.setFromCamera(
      pointer.set((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight),
      this.cut.aim ?? this.host.camera,
    )
    // An ink ball or a pan stands well above the floor behind it. Aim at it.
    for (const a of game.actors) {
      if (a.kind !== 'inkball' && a.kind !== 'pan') continue
      const r = radius(a)
      if (ray.ray.distanceSqToPoint(vector.set(a.x, a.y + r, a.z)) < r * r) return vector
    }
    floor.constant = 0
    // Refine the ground intersection as the pointer passes over depressions.
    for (let i = 0; i < 4; i++) {
      if (!ray.ray.intersectPlane(floor, vector)) return null
      const depth = -ground(game, vector)
      if (Math.abs(depth - floor.constant) < 0.01) break
      floor.constant = depth
    }
    return vector
  }

  // Where the frame puts a body that the match has at `at`. Lying back, its feet
  // go on the ledge below it and it stands clear of the page.
  private stood(on: boolean, a: Actor, at: T.Vector3) {
    if (!on) return at
    // The Maker looks over the page. Its feet are wherever that puts them.
    if (a.maker) {
      at.z += 1.35 * a.scale * this.edged
      return this.stand.worldToLocal(at)
    }
    at.y += 0.85 * this.edged
    if (falls(a)) at.z += radius(a) * this.edged
    return this.stand.worldToLocal(at)
  }

  // The middle of a body as it is drawn, for a swing to aim at.
  private struck(id: string) {
    const root = this.cast.get(id)?.hero.root
    if (!root) return
    const { x, y, z } = root.position
    const size = root.scale.x
    return { x, y: y + Math.min(1.5, 0.9 * size), z, r: 0.53 * size }
  }

  tag(a: Actor) {
    const model = this.cast.get(a.id)?.hero.root
    if (model && this.edged > 0 && model.parent === this.stand) {
      const at = this.stand.localToWorld(vector.copy(model.position))
      return this.screen(at.x, at.y, at.z - a.scale * 2.2 * this.edged)
    }
    const p = model?.position
    return this.screen(p?.x ?? a.x, (p?.y ?? a.y) + a.scale * 2.48, p?.z ?? a.z)
  }

  // Where a name goes while signs hang over everyone's head.
  foot(a: Actor) {
    const p = this.cast.get(a.id)?.hero.root.position
    return this.screen(p?.x ?? a.x, p?.y ?? a.y, (p?.z ?? a.z) + 0.6 * a.scale)
  }

  // Whether a box of the screen, in pixels, lies over the writing on a sign.
  signed(left: number, top: number, right: number, bottom: number) {
    const x = (n: number) => (2 * n) / innerWidth - 1,
      y = (n: number) => 1 - (2 * n) / innerHeight
    return this.rewards.covers(this.host.camera, x(left), y(bottom), x(right), y(top))
  }

  screen(x: number, y: number, z: number) {
    vector.set(x, y, z).project(this.host.camera)
    screenPoint.x = innerWidth * (0.5 + 0.5 * vector.x)
    screenPoint.y = innerHeight * (0.5 - 0.5 * vector.y)
    return screenPoint
  }

  private changeFloor(game: Game) {
    if (this.layoutSeed !== undefined && this.layoutSeed !== game.layout) {
      if (this.riding && game.phase === 'intro') {
        // The party rode up on the same stone. Keep them, their cloth and the
        // camera, and let the arena notice its new map.
        rays.tidy()
        this.effects.reset()
        this.swarm.reset()
        this.splotches.reset()
        this.impact.clear()
        this.inkId = -1
      } else {
        this.hide()
        this.begin()
      }
    }
    this.layoutSeed = game.layout
    this.riding = game.phase === 'ascend'
  }

  events(events: GameEvent[], game: Game, self: string) {
    this.changeFloor(game)
    this.impact.events(events)
    const showNumbers = this.host.numbers()
    const calm = this.host.reducedMotion.matches || !this.host.shake()
    for (const e of events) {
      this.effects.event(e, game.actors, this.host.reducedMotion.matches)
      this.arena.tools.event(e)
      if (e.small) continue
      const puppet = this.cast.get(e.target ?? e.owner)
      this.kick.event(e, !!puppet?.local, this.host.camera)
      // A slime hit with its own color. Nothing about it moves.
      const shrugged = e.kind === 'hit' && !!e.resist && !e.value && puppet?.hero instanceof Slime
      if (showNumbers) {
        const plate = e.kind === 'hit' && puppet && puppet.armor > 0 ? puppet.armor : 0
        const held = plate > 0 && (game.actors.find((a) => a.id === e.target)?.armor ?? 0) >= plate
        this.damage.event(e, self, held, shrugged)
      }
      if (!puppet || shrugged) continue
      if (e.kind === 'cast' || e.kind === 'rake' || e.kind === 'stamp' || e.kind === 'fury')
        puppet.hero.attack(!!e.heavy)
      if (e.kind === 'cast') puppet.prey = shown(lunges) ? preyOf(game, e) : undefined
      if (e.kind === 'crack') puppet.hit = 1
      if (e.kind === 'hit') {
        puppet.hit = 1
        if (e.shock) puppet.hero.shock()
        if (!calm) puppet.hero.buffet(e.dx, e.dz, shoveOf(e.value ?? 0))
        if (e.target === self) this.impact.jar(e)
        // The local fighter answers the controls at once, so only its pose waits.
        if (!calm) puppet.hold.hit(e.value ?? 0, e.dx, e.dz, puppet.local ? 0 : give(puppet))
        // A blade that bites stops with what it struck.
        const striker = this.cast.get(e.owner)
        if (!calm && striker && striker !== puppet && !e.hazard && melee(game, e))
          striker.hold.hit((e.value ?? 0) * 0.6, e.dx, e.dz, 0)
      }
      if (e.kind === 'death' && puppet.dead === 0) {
        puppet.dead = 0.001
        if (!calm) puppet.hold.hit(0, e.dx, e.dz, 0, true)
        if (reagent(e.spell) === 'fire') puppet.hero.scorch()
        // A boss and its parts have a death of their own.
        if (!this.host.reducedMotion.matches && this.director.stars(e.target ?? '')) {
          puppet.dead = 0
          continue
        }
        const victim = game.actors.find((a) => a.id === e.target)
        // A prop does not tumble. It goes with its ink burst.
        if (victim?.prop) puppet.dead = 2.45
        else
          puppet.hero.fall(
            e.dx * (5 + (e.value ?? 0) * 0.27),
            e.dz * (5 + (e.value ?? 0) * 0.27),
            5.4 + Math.min(3, (e.value ?? 0) * 0.1),
            (x, z) => ground(game, { x, z }),
          )
      }
    }
  }

  private stageFrame(
    dt: number,
    game: Game,
    self: string,
    online: boolean,
    couch: boolean,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    sun: T.DirectionalLight,
    sky: T.HemisphereLight,
  ) {
    const high = this.host.resolution.fullEffects
    // The lens and contact print get their own clock. Keep the court, cloth,
    // water, ragdolls and remote extrapolation on the paused fight clock.
    const elapsed = dt
    if (game.hitStop) dt = 0
    if (camera.zoom !== 1) {
      camera.zoom = 1
      camera.updateProjectionMatrix()
    }
    const moving = !game.hitStop && (online || game.time !== this.packet)
    const shown = game.time === this.packet ? this.drift : 0
    this.drift =
      online && !game.hitStop && game.phase !== 'over'
        ? snapshotAge(this.drift, dt, game.time - this.packet)
        : 0
    this.packet = game.time
    // A snapshot holds its own copy of every pool. Carry them on until the next.
    if (this.drift > shown) drift(game, this.drift - shown)
    const players = game.actors.filter((a) => a.kind === 'player' && !a.bot)
    const live = players.filter((a) => a.hp > 0)
    const boss = game.actors.find((a) => isBoss(a.kind) && a.hp > 0)
    const calm = this.host.reducedMotion.matches
    const { director } = this
    director.stage.back = T.MathUtils.clamp(1.15 / camera.aspect, 1, 2)
    director.stage.aspect = camera.aspect
    director.stage.fov = camera.fov
    if (director.update(dt, game, calm, online)) this.impact.finish(director.stage.boss)
    const stage = director.act && director.stage
    const last = boss?.maker || (stage && director.leaving && stage.boss.maker)
    this.holders.update(dt, game, last ? last.act : undefined, !!last || !!this.freed, this.freed?.age)
    if (boss) this.freed = undefined
    else if (this.freed) this.freed.age += dt
    else if (last && stage && stage.t > RELEASE) this.freed = { age: 0, x: stage.boss.x, z: stage.boss.z }
    this.arena.release(this.freed?.age, this.freed?.x, this.freed?.z)
    const shared = couch && players.length > 1
    // The camera stays with a boss while it goes down.
    if (boss) {
      this.fallen = bossFrame(game, boss).map((a) => ({ ...a }))
      this.felled = 0
    } else this.felled += dt
    const falling = !boss && game.phase === 'playing' && this.felled < bossFall(game.wave)
    const { draft } = game
    const exit = game.phase === 'ascend'
    const ride = rideTime(game)
    const tilt = ride === undefined || calm ? 0 : lean(ride)
    const edge = upright(game)
    this.edged = calm || !this.intro ? Number(edge) : T.MathUtils.damp(this.edged, Number(edge), 2.6, dt)
    if (Math.abs(this.edged - Number(edge)) < 0.002) this.edged = Number(edge)
    this.stand.quaternion.setFromAxisAngle(axisX, (-Math.PI / 2) * this.edged)
    const group =
      !this.spotlight && (edge || !!game.tutorial || shared || !!boss || falling || exit || !!draft)
    const me = players.find((a) => a.id === self)
    // Keep a knocked-out player's position in frame during short Versus
    // respawns. Otherwise each KO zooms straight to the survivor and back.
    const party = game.tutorial
      ? game.actors
      : shared
        ? game.mode === 'pvp' || !live.length || canRevive(game)
          ? players
          : live
        : [me && (me.hp || game.mode === 'pvp' || canRevive(game, me)) ? me : (live[0] ?? me!)]
    // Keep the boss and its destructible targets in view together.
    const subjects = this.spotlight
      ? [this.spotlight]
      : boss
        ? [...party, ...this.fallen]
        : falling
          ? [...party, ...this.fallen]
          : exit
            ? [...party, { x: 0, z: 0, id: '', vx: 0, vz: 0, y: 1.8 }]
            : draft
              ? [...party, ...stationsInView(draft, shared ? undefined : me, camera.aspect)]
              : party
    // Step up to a chest and the view comes in close enough to read its sign.
    const leaning = !!draft && !boss && !falling && !shared && subjects.length === party.length + 1
    let left = Infinity,
      right = -Infinity,
      back = Infinity,
      front = -Infinity
    for (const a of subjects) {
      const drift = a.id === self ? 0 : this.drift
      const x = a.x + drift * a.vx,
        z = a.z + drift * a.vz
      left = Math.min(left, x)
      right = Math.max(right, x)
      back = Math.min(back, z)
      front = Math.max(front, z)
    }
    // Frame the living team with extra room on the near side for the HUD.
    const midX = (left + right) * 0.5,
      midZ = (front + back) * 0.5
    const depth = group ? 0.85 + (front - back) * 0.068 : this.spotlight ? -1.9 : -0.48
    const focus = vector.set(midX * (group ? 1 : 0.91), 0.46, midZ * (group ? 1 : 0.92) + depth)
    // Stay on the page when somebody goes over its edge.
    if (edge)
      focus.set(
        // Rivals need the whole page, whichever side of it they are on.
        game.mode === 'pvp' ? T.MathUtils.clamp(midX * 0.35, -3, 3) : T.MathUtils.clamp(midX * 0.6, -5, 5),
        0.46,
        boss ? 1.4 : T.MathUtils.clamp(3.4 + (midZ - 3) * 0.3, 1.6, 4.4),
      )
    const lead = group || this.spotlight || calm || !me?.hp ? undefined : me
    const eager = lead ? 0.7 + 1.1 * Math.min(1, lead.charge) : 0
    const steady = 1 - Math.exp(-dt * 2.4)
    this.lead.x += ((lead ? lead.vx * 0.13 + lead.dx * eager : 0) - this.lead.x) * steady
    this.lead.y += ((lead ? lead.vz * 0.11 + lead.dz * eager * 0.8 : 0) - this.lead.y) * steady
    focus.x += this.lead.x * (edge ? 0.4 : 1)
    focus.z += this.lead.y * (edge ? 0 : 1)
    this.focus.lerp(focus, this.intro > 0 ? 1 - Math.exp(-dt * (group ? 5.6 : 8.5)) : 1)
    const slope = Math.tan((camera.fov * Math.PI) / 360)
    // Look across the shaft while it goes by, and down again as the court lands.
    // Verdict is as tall as its court is deep, so stand lower to see its face.
    const level = boss?.verdict ? 0.86 : group ? 1.04 : 0.99
    this.pitch = this.intro > 0 ? T.MathUtils.damp(this.pitch, level, 3, dt) : level
    const angle = T.MathUtils.lerp(T.MathUtils.lerp(this.pitch, 0.5, tilt), 1.47, this.edged),
      c = Math.cos(angle),
      s = Math.sin(angle)
    let target = this.spotlight
      ? 13.5
      : Math.max(leaning ? 13.5 : 20.2, (leaning ? 3.9 : 5.95) / (slope * camera.aspect))
    target = T.MathUtils.lerp(target, Math.max(boss ? 30 : 27, 9 / (slope * camera.aspect)), this.edged)
    if (group && !(edge && (boss || party.length < 2)))
      for (const a of subjects) {
        // Whoever goes over the edge in Versus leaves the picture. The page stays put.
        const held = edge && game.mode === 'pvp'
        // Project head and feet independently. The near plane consumes more room.
        const z = (held ? T.MathUtils.clamp(a.z, -6, 9) : a.z) - this.focus.z,
          x = Math.abs((held ? T.MathUtils.clamp(a.x, -11, 11) : a.x) - this.focus.x)
        for (const h of [a.y - 0.6, a.y + (a.id === boss?.id ? 6.6 : 3.15)]) {
          const offset = c * z + s * (h - this.focus.y)
          const v = s * z - c * (h - this.focus.y)
          target = Math.max(
            target,
            offset +
              Math.max(
                (x + (a.id === boss?.id ? 4.8 : 1.8)) / (0.92 * slope * camera.aspect),
                (Math.abs(v) + 1.25) / ((v > 0 ? 0.64 : 0.75) * slope),
              ),
          )
        }
      }
    if (tilt) {
      target = T.MathUtils.lerp(target, Math.max(18.5, 7 / (slope * camera.aspect)), tilt)
      this.focus.lerp(vector.set(0, 1.9, 0), tilt)
    }
    const k = tilt || target > this.distance ? 8.4 : 2.15
    this.distance =
      this.intro > 0
        ? Math.max(this.distance + (target - this.distance) * (1 - Math.exp(-dt * k)), target * 0.7)
        : target
    this.intro += dt
    const dist = this.distance + (calm ? 0 : Math.exp(-this.intro * 3) * 4)
    if (this.spotlight) {
      this.lingering += dt
      dt *= Math.min(1, 0.2 + Math.max(0, this.lingering - 0.5) * 1.3)
    }
    const shake = !calm && this.host.shake()
    camera.position.set(this.focus.x, this.focus.y + dist * s, this.focus.z + dist * c)
    if (stage && stage.court < 1) {
      const { eye, look, court } = stage
      camera.position.lerpVectors(eye, vector.copy(camera.position), court)
      camera.lookAt(vector.lerpVectors(look, this.focus, court))
      if (!calm) camera.rotateZ(stage.roll * (1 - court))
      if (shake) {
        const force = stage.shake * 0.24,
          t = this.intro * 41
        camera.position.x += force * Math.sin(t)
        camera.position.y += force * Math.sin(t * 1.31 + 1)
        camera.rotateZ(force * 0.07 * Math.sin(t * 0.83 + 2))
      }
    } else camera.lookAt(this.focus)
    // A page on its edge gets a close-up only in Versus, where a knockout is the point.
    if (shake && !stage && !this.spotlight && (!this.edged || game.mode === 'pvp'))
      this.cut.apply(game, camera, elapsed, online, shared, this.edged > 0)
    else this.cut.clear()
    if (game.phase === 'playing') this.framedKO = this.cut.hit?.kind === 'ko'
    const burst = game.hitStop ? this.cut.burst : dt
    // The court hangs from the scales. The camera leans with it, and the world
    // outside is leaned back, so what moves on the screen is the floor.
    this.tip += ((calm || stage ? 0 : tipped(game)) - this.tip) * (1 - Math.exp(-dt * 5))
    if (Math.abs(this.tip) > 1e-3) {
      const roll = this.tip * TIP
      camera.position.applyAxisAngle(DEPTH, roll)
      camera.quaternion.premultiply(this.roll.setFromAxisAngle(DEPTH, roll))
      const aim = this.cut.aim
      if (aim) {
        aim.position.applyAxisAngle(DEPTH, roll)
        aim.quaternion.premultiply(this.roll)
        aim.updateMatrixWorld()
      }
      this.arena.lean(roll)
    } else this.arena.lean(0)
    if (shake && ride !== undefined) {
      const rattle = 0.035 * rush(ride)
      camera.position.x += rattle * Math.sin(ride * 61)
      camera.position.y += rattle * Math.sin(ride * 47 + 1)
    }
    if (shake && !game.hitStop) this.kick.apply(camera, dt, group)
    else this.kick.clear()
    this.film(camera, elapsed, stage || undefined, calm)
    camera.updateMatrixWorld()
    if (boss?.maker || stage?.boss.maker) veilAround(stage ? [] : live, camera, this.host.renderer)
    const fog = scene.fog as T.Fog
    // A long lens stands further back, and the haze goes back with it.
    const further = stage ? stage.further * (1 - stage.court) : 0
    fog.near = dist + 8 + (front - back) * 0.35 + further
    fog.far = fog.near + 32
    const dim = game.hazards.some(
      (h) => (h.kind !== 'work' && h.kind !== 'cask' && h.kind !== 'coin') || h.spell === 'yyyy',
    )
      ? 0.42
      : game.actors.some((a) => a.kind === 'player' && a.hp > 0 && a.charge > 0.48)
        ? 0.57
        : 0.72
    // Reduced motion trades the ride for a fade through the dark.
    const dark = calm && ride !== undefined ? 1 - Math.min(1, Math.abs(ride - RIDE) / 0.8) : 0
    this.intensity += (dim - this.intensity) * (1 - Math.exp(-dt * 6))
    const shade = (1 - dark) * (1 - (stage?.dark ?? 0))
    sun.intensity = this.intensity * 2.1 * shade
    sky.intensity = this.intensity * 1.4 * shade
    // Anything already on the court when this player arrives has dried.
    const joining = this.inkId < 0
    for (const p of game.paint) {
      if (p.id <= this.inkId) continue
      this.arena.paint(p, joining ? Infinity : game.time - p.time)
      this.inkId = p.id
    }
    if (joining) this.inkId = Math.max(0, this.inkId)
    this.sky.update(dt, game, this.focus, high, calm)
    this.arena.update(dt, game, camera, this.host.reducedMotion.matches, this.drift)
    this.arena.light.shine(scene, sun, sky, this.host.rim, this.arena.groundTone)
    this.rewards.update(game, dt, camera, calm, shared ? undefined : self, (x, z) => this.arena.offset(x, z))
    this.swarm.update(game, this.drift, stage?.bugs)
    let blobCount = 0
    for (const a of game.actors) {
      let p = this.cast.get(a.id)
      if (!p) {
        const local = a.id === self || (couch && a.kind === 'player')
        p = {
          hero: body(a),
          local,
          feet: new Footwork(),
          dead: 0,
          hit: 0,
          armor: 0,
          hold: new HitHold(),
          x: a.x,
          z: a.z,
        }
        p.hero.root.traverse((part) => {
          part.layers.enable(REFLECTED)
          part.layers.enable(SOLID)
        })
        this.cast.set(a.id, p)
        if (local && p.hero instanceof Hero) p.hero.trackThroughCover()
        // A big boss must not swallow a teammate.
        else if (a.kind === 'player' && game.mode === 'horde' && p.hero instanceof Hero)
          p.hero.trackThroughCover(true)
        else if (a.kind !== 'player') p.hero.standOut()
        if (a.kind === 'player' && game.mode === 'pvp' && p.hero instanceof Hero && (couch || !local))
          p.hero.standOut(seatColor(game, a.id), local)
        quieten(p.hero.root)
        p.hero.root.scale.setScalar(a.scale)
        p.hero.root.position.set(a.x, a.y, a.z)
        p.hero.root.rotation.y = Math.atan2(a.dx, a.dz)
        if (falls(a) || a.kind === 'arcwing' || a.maker) this.stand.add(p.hero.root)
        else scene.add(p.hero.root)
      }
      // Called back, they are on their feet all the way down.
      const up = a.hp > 0 || isDropping(a)
      if (up && p.dead > 0) {
        p.hero.reset()
        p.feet = new Footwork()
        p.hero.root.position.set(a.x, a.y + altitude(a), a.z)
        p.hero.root.scale.setScalar(a.scale)
        p.dead = 0
      }
      if (!up && p.dead === 0 && !(director.holds(a.id) && !calm)) {
        if (!a.prop) p.hero.fall(a.vx, a.vz, 5.8, (x, z) => ground(game, { x, z }))
        p.dead = a.prop ? 2.45 : 0.001
      }
      p.armor = a.armor ?? 0
      const model = p.hero.root
      // Giant takes hold of everyone at once, and they swell into it.
      if (a.kind === 'player' && Math.abs(model.scale.x - a.scale) > 0.001)
        model.scale.setScalar(calm ? a.scale : T.MathUtils.damp(model.scale.x, a.scale, 2.6, dt))
      if (p.dead === 0 && up) {
        p.hold.restore(model.position)
        const drift = a.id === self ? 0 : this.drift
        const stood = this.edged > 0 && model.parent === this.stand
        model.position.lerp(
          this.stood(
            stood,
            a,
            vector.set(a.x + a.vx * drift, a.y + a.vy * drift + altitude(a), a.z + a.vz * drift),
          ),
          online && !game.hitStop ? 1 - Math.exp(-dt * 39) : 1,
        )
        // From the front a fighter faces along the ledge, turned a little our way.
        const heading = stood
          ? Math.atan2(a.dx + 0.001, T.MathUtils.lerp(a.dz, 0.4, this.edged))
          : Math.atan2(a.dx, a.dz)
        const delta = heading - model.rotation.y
        model.rotation.y +=
          Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * (a.attack ? 22 : 14)))
        const placed = director.place(a.id)
        if (placed) stand(p, a, placed.body)
        else if (p.staged) stand(p, a)
        if (p.staged && !placed!.body.shown) continue
        // Creatures come up on the stone they stand on.
        const shift = a.kind === 'player' || placed ? 0 : this.arena.offset(a.x, a.z)
        if (shift) {
          model.position.copy(this.stood(stood, a, vector.set(a.x, a.y + shift, a.z)))
          if (shift < -1) continue
        }
        if (!stood && blobCount < this.blobs.instanceMatrix.count && !overGap(game, model.position)) {
          const floor = ground(game, model.position)
          const gap = Math.max(0, model.position.y - floor)
          const contact = a.scale / (1 + gap * 0.52)
          blobMatrix
            .makeScale(2.15 * contact, 1, 1.63 * contact)
            .setPosition(model.position.x, 0.046 + floor, model.position.z)
          this.blobs.setMatrixAt(blobCount++, blobMatrix)
        }
      }
    }
    this.blobs.count = blobCount
    this.blobs.visible = blobCount > 0
    if (blobCount) {
      this.blobs.instanceMatrix.clearUpdateRanges()
      this.blobs.instanceMatrix.addUpdateRange(0, blobCount * 16)
      this.blobs.instanceMatrix.needsUpdate = true
    }
    // Knees give as the lift jolts free and again as it docks.
    const jolt =
      ride === undefined
        ? 0
        : Math.max(Math.exp(-((ride - 0.75) ** 2) * 9), Math.exp(-((ride - RIDE - 0.12) ** 2) * 30)) * 0.8
    const contacts = this.effects.contacts
    contacts.length = 0
    const actors = this.effects.indexActors(game)
    for (const [id, p] of this.cast) {
      const a = actors.get(id)
      // A serpent's body goes down with its head.
      if (!a && !p.dead && !boss && this.felled < 0.2 && p.hero instanceof Coil) {
        p.hero.fall()
        p.dead = 0.001
      }
      const held = !calm && !p.dead && director.holds(id)
      const last = held ? director.place(id) : undefined
      if (last) stand(p, last.actor, last.body)
      if (!a && !p.dead && !last) {
        p.hero.dispose()
        this.cast.delete(id)
        continue
      }
      // Catch the first lift of a knockout in the same frame as the sparks.
      const launched = p.dead > 0 && this.cut.hit?.target === id
      const poseTime = launched ? burst : dt
      if (p.dead) {
        p.dead += poseTime
        if (p.dead > 2.45 && !a) {
          p.hero.dispose()
          this.cast.delete(id)
          continue
        }
      }
      let gone = 2.45
      if (a && isSplotch(game, a)) {
        // The body melts into its own splotch.
        gone = MELT.end
        const left = 1 - Math.min(1, Math.max(0, (p.dead - MELT.start) / (gone - MELT.start)))
        p.hero.root.scale.set(a.scale, a.scale * Math.max(0.02, left), a.scale)
      }
      const placed = last ?? director.place(id)
      p.hero.root.visible =
        p.dead < gone && p.hero.root.position.y > -24 && (placed ? placed.body.shown : !held)
      // Its escorts have gone down with it, and this is not about them.
      if (director.leaving && director.cinema && p.dead && !placed) p.hero.root.visible = false
      // Nobody stands with their back against the lens.
      if (director.cinema && a && a !== boss) {
        const { x, z } = p.hero.root.position
        if (
          Math.hypot(x - camera.position.x, z - camera.position.z) <
          director.stage.nearest - (a.kind === 'player' ? 0 : 1.8) + 1.6 * radius(a)
        )
          p.hero.root.visible = false
      }
      p.hit = Math.max(0, p.hit - (game.hitStop ? elapsed : dt) * 6)
      const compression = p.feet.compression(dt)
      const pace = p.hold.update(game.hitStop ? elapsed : dt, a ? a.x - p.x : 0, a ? a.z - p.z : 0)
      if (a) {
        p.x = a.x
        p.z = a.z
        if (!p.dead && !p.staged) p.hold.place(p.hero.root.position)
      }
      const owner = placed ? stage?.boss : a?.prop && actors.get(a.prop.owner)
      if (owner && p.hero instanceof Carved && p.hero.limb) {
        const whole = this.cast.get(owner.id)?.hero
        if (whole instanceof Carved) p.hero.join(whole)
      }
      if (a && a.kind !== 'player' && handIndex(a.kind) < 0) p.hero.trace(outlined(a.x, a.z))
      const foot = p.hero.animate(
        launched ? burst : dt * pace,
        a
          ? {
              speed: Math.hypot(a.vx, a.vz),
              vx: a.vx,
              vz: a.vz,
              ground: (x, z) => (this.edged > 0 ? p.hero.root.position.y : ground(game, { x, z })),
              // An opened foe shivers and flickers for as long as it stays open.
              hit:
                a.exposed && !p.dead && !calm
                  ? Math.max(p.hit, 0.07 + 0.07 * Math.sin(this.intro * 15))
                  : p.hit,
              heat: p.dead ? 0 : Math.max(Math.min(1, a.burn * 3), (a.fieldHeat ?? 0) * 0.68),
              slow: p.dead ? 0 : a.slow,
              fields: game.fields,
              charge: a.charge,
              pouring: a.kind === 'player' && pouring(a),
              tint: colorHex(RECIPES[loaded(a)].color),
              dash: Math.min(1, a.dash * 7),
              compression: calm ? 0 : Math.max(compression, jolt),
              gauge: a.prop?.fill,
              time: game.time + this.drift,
              prey: p.prey ? this.struck(p.prey) : undefined,
            }
          : {},
        placed?.actor ?? a,
        placed && stage?.rig,
        owner,
      )
      if (placed?.body.shown && placed.body.sunk < 1 && p.hero instanceof Carved)
        p.hero.root.position.y +=
          p.hero.depth((x, z) => {
            vector.set(x, 0, z)
            return tileAt(game, vector) ? ground(game, vector) : undefined
          }) *
          (1 - placed.body.sunk) *
          (1 - director.stage.court)
      if (a && moving && !p.dead && !this.spotlight) {
        const contact = p.feet.contact(a, foot?.getWorldPosition(vector))
        if (contact) contacts.push(contact)
      }
    }
    const offset = (x: number, z: number) => this.arena.offset(x, z)
    this.splotches.update(
      dt,
      game,
      (id) => this.cast.get(id)?.dead ?? 0,
      (id) => (id === self ? 0 : this.drift),
      calm,
    )
    this.effects.update(
      burst,
      game,
      camera,
      self,
      this.drift,
      couch,
      this.arena.elevation,
      offset,
      high,
      (fx) => director.paint(fx, game, calm),
      this.cut.hit?.kind === 'smash' ? 0 : this.cut.strength,
    )
    this.arena.light.lamps.update(game, dt, this.intro, this.effects.glows, calm)
    this.air.update(dt, game, this.arena.contactMap, high, this.arena.heaps.root.visible)
    if (this.host.numbers()) this.damage.update(burst, camera, dist, this.cut.hud)
    else this.damage.clear()
    // A shutter that knows what moves has no need of the print's own.
    const blurs = this.take !== 0 && this.host.picture.films(shutter)
    this.impact.update(elapsed, camera, shake, this.cut, !this.host.resolution.busy && !blurs)
    return high
  }

  private show({ renderer, scene, camera, sun, picture }: MatchHost) {
    // A print that copies the picture has to be part of it.
    const over =
      this.take && !this.impact.copies && picture.films() ? [this.impact.root, this.damage.root] : []
    const seen = over.map((o) => o.visible)
    for (const o of over) o.visible = false
    const straight = picture.lean(camera)
    renderer.render(scene, camera)
    straight()
    over.forEach((o, i) => (o.visible = seen[i]))
    picture.finish(camera, sun, this.moving(), () => {
      if (!over.length) return
      const { background } = scene
      const layers = camera.layers.mask
      // A background would be painted over the shot.
      scene.background = null
      camera.layers.set(PRINTED)
      renderer.render(scene, camera)
      camera.layers.mask = layers
      scene.background = background
    })
  }

  // Put the lens of the shot on the camera, if this is one.
  private film(camera: T.PerspectiveCamera, dt: number, stage: Director['stage'] | undefined, calm: boolean) {
    const { lens, cut } = this
    const before = this.take
    lens.open = this.take = 0
    if (!shown(lenses)) return
    const away = (at: T.Vector3) => camera.worldToLocal(at).z * -1
    camera.updateMatrixWorld()
    if (stage && stage.court < 1) {
      this.take = stage.shot + 1
      const deep = 1.5 + 0.8 * stage.boss.scale
      lens.set(stage.glass, away(vector.copy(stage.focus)), deep, 1 - stage.court)
      camera.zoom = T.MathUtils.lerp(lens.glass.mm / NORMAL, 1, stage.court)
      // The way back to the fight stays sharp.
      lens.glass.shutter *= (1 - stage.court) ** 2
    } else if (cut.strength > 0 && cut.hit && cut.hit.kind !== 'smash') {
      this.take = -1
      lens.set(cut.glass, away(vector.copy(cut.focus)), cut.deep, cut.strength)
      camera.zoom = cut.long
    }
    lens.passed = calm ? 0 : dt
    lens.cut = this.take !== before
    if (camera.zoom !== 1) camera.updateProjectionMatrix()
  }
  // Whatever leaves a trail behind it in a shot.
  private *moving() {
    for (const { hero } of this.cast.values()) yield hero.root
    yield this.effects.root
    // Cover, gates and debris. Rain and paper throw no shadow, nor do they count.
    for (const o of this.arena.root.children) if (o instanceof T.InstancedMesh && o.castShadow) yield o
  }

  // While a title spread is `hidden` over the court, draw just the first frames,
  // which send the new wave's models to the graphics card.
  draw(dt: number, game: Game, self: string, online: boolean, couch = false, hidden = false) {
    const { host } = this
    this.changeFloor(game)
    this.unseen = hidden ? this.unseen + 1 : 0
    const skip = this.unseen > 4
    // Frames that draw nothing say nothing about the graphics card's pace.
    if (!skip && host.resolution.measure(dt)) host.resize()
    const high = this.stageFrame(dt, game, self, online, couch, host.scene, host.camera, host.sun, host.sky)
    if (game.hitStop) dt = 0
    host.picture.begin(this.take && !skip ? this.lens : undefined)
    toScreen(host.renderer)
    this.arena.upload(host.renderer)
    this.arena.foresee(game, host.renderer, host.scene, host.camera)
    if (skip) return this.effects.contacts
    this.arena.light.render(host.renderer, dt, host.reducedMotion.matches)
    host.scene.updateMatrixWorld()
    const autoUpdate = host.scene.matrixWorldAutoUpdate
    host.scene.matrixWorldAutoUpdate = false
    this.thin()
    this.trace(dt, high, game)
    try {
      this.effects.flow(host.renderer, dt, game, host.reducedMotion.matches)
      this.air.render(host.renderer, host.camera)
      this.effects.mirror.render(
        host.renderer,
        host.scene,
        host.camera,
        game.fields,
        this.arena.print,
        high,
        [...this.cast.values()],
      )
      // Reflections can show actors behind the camera edge. Only trim the
      // main pass now, leaving a margin for shadows cast onto the court.
      // stageFrame restores visibility and keeps off-screen poses current.
      this.view.setFromProjectionMatrix(
        this.projection.multiplyMatrices(host.camera.projectionMatrix, host.camera.matrixWorldInverse),
        host.camera.coordinateSystem,
      )
      for (const p of this.cast.values()) {
        const root = p.hero.root
        const shadowReach = 0.65 * (Math.max(0, root.position.y) + 2.5 * root.scale.x)
        if (root.visible && !inView(this.view, p, shadowReach)) root.visible = false
      }
      this.arena.heaps.render(host.renderer, host.scene, host.camera, this.arena.now, high)
      this.glow.render(host.renderer, host.scene, host.camera, this.effects.emitters, high)
      this.show(host)
    } finally {
      host.scene.matrixWorldAutoUpdate = autoUpdate
    }
    return this.effects.contacts
  }
}
