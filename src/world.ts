import {
  CanvasTexture,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  LinearSRGBColorSpace,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  ShadowNodeMaterial,
  Vector3,
  WebGPURenderer,
  type BufferGeometry,
  type Material,
  type NodeBuilder,
} from 'three/webgpu'
import { fract, length, smoothstep, vec4 } from 'three/tsl'
import { Closet, facing } from './closet/scene'
import { Lineup, type Spot } from './closet/lineup'
import type { Look, Part } from './closet/parts'
import { cast as castMoves, Doorman, handover } from './emotes/casting'
import { CHANGED } from './emotes/moves'
import { Splatter } from './emotes/splat'
import { offstage, Wings } from './emotes/wings'
import type { Hit, Move } from './emotes/pose'
import type { Room } from './emotes/performer'
import { Hero, loadHeroRoster, type Mood } from './hero'
import { SKINS } from './wardrobe'
import { lit } from './layers'
import type { MatchWorld } from './matchWorld'
import type { Actor, Game, GameEvent, Player } from './model'
import { frameOutlines } from './outline'
import { castFrom, compiled, toScreen, type Renderer } from './passes'
import { shadowEdge } from './printMaterial'
import { penWeight, Resolution } from './resolution'
import { display, onScreen, SCREEN, type Shade } from './shade'
import { useStock } from './stock'

function makeShadow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [r, a] of [
    [0, 0.7],
    [0.32, 0.48],
    [0.62, 0.2],
    [1, 0],
  ])
    gradient.addColorStop(r, 'rgba(19,10,21,' + a + ')')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  return {
    geometry: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    material: new MeshBasicMaterial({
      map: new CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
    }),
  }
}

// The menu is a printed page. Screen the fighter's shadow in dots that grow
// with its depth, over a light wash that keeps the feet on the ground.
class PageShadow extends ShadowNodeMaterial {
  override setupOutput(builder: NodeBuilder, out: Shade) {
    const dark = out.a
    const grid = SCREEN.mul(onScreen).div(penWeight.mul(8))
    const dots = smoothstep(-0.09, 0.09, length(fract(grid).sub(0.5)).sub(dark.mul(0.47))).oneMinus()
    const cover = dark.mul(0.1).add(dots.mul(0.42).mul(smoothstep(0.02, 0.2, dark)))
    return super.setupOutput(builder, vec4(display(out.rgb), cover) as never)
  }
}

const inks = (skin: number) => {
  const { primary, secondary } = SKINS[skin] ?? SKINS[0]
  return [primary, secondary]
}
// The parts of either backend that say what it runs on and when it is done.
type Graphics = {
  device?: { adapterInfo?: { isFallbackAdapter?: boolean }; queue: { onSubmittedWorkDone(): Promise<void> } }
  gl?: WebGL2RenderingContext
}
export type Standee = { player: Player; mood?: Mood }
// The front fighter leads. Everyone else lines up over their shoulders.
// The way a fighter stands on the start screen.
const HOME = -0.23
const marks = [
  [0, 0, -0.2],
  [-1.34, -2.2, 0.3],
  [0.86, -2.3, -0.42],
  [-0.96, -4, 0.1],
]
// Two leave room for the wider scoreboard, and for the boots of a loser who sits.
const duel = [
  [0.3, 0, -0.2],
  [-0.98, -2.2, 0.3],
]
// A team shares the front, with the other two filling the gaps. Winners leave a
// gap beside each planted weapon, and losers one behind whoever is lying down.
const winners = [
  [-0.92, -1.7, -0.22],
  [1.15, -1.7, -0.3],
  [-0.08, -4, 0],
  [-2.15, -4, 0.3],
]
const losers = [
  [-0.92, -1.7, -0.22],
  [0.6, -1.7, -0.3],
  [0.5, -4, 0],
  [-1.95, -4, 0.3],
]

export class World {
  readonly renderer = new WebGPURenderer({
    canvas: document.querySelector('#scene')!,
    antialias: true,
    alpha: true,
    stencil: true,
    powerPreference: 'high-performance',
    // `?webgl` tries what a browser without WebGPU gets. Firefox gets it too:
    // there Three leaves out the setting that lets our shaders measure an edge
    // inside a branch, and nobody has seen the game on its WebGPU yet.
    forceWebGL: new URLSearchParams(location.search).has('webgl') || /firefox/i.test(navigator.userAgent),
  })
  private camera = new PerspectiveCamera(42, 1, 0.1, 235)
  private scene = new Scene()
  private match?: MatchWorld
  private preparing?: Promise<MatchWorld>
  private urgent = false
  progress = 0
  onProgress?: (amount: number) => void
  private wakeYield?: () => void
  private pendingDraw?: {
    run: (renderer: Renderer) => void
    resolve: () => void
    reject: (error: unknown) => void
  }
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  numbers = true
  private sun = new DirectionalLight(0xfff7ef, 2.1)
  private sky = new HemisphereLight(0xffffff, 0xe8dbe6, 1.4)
  // Keep the three effect lights in the scene, dark, while the effects are hidden.
  // Three keys programs by light count, so a stable count lets the menu and
  // every match share them.
  private emitters = Array.from({ length: 3 }, () => new PointLight(0xffffff, 0, 10, 1.62))
  private portrait?: Hero
  // Replaced fighters, kept until the next one has been drawn. Three throws
  // shaders away with their last user, and building them again stops the page.
  private leaving: Hero[] = []
  private held = 0
  private wings = new Wings()
  // Soft shadows for whoever is on the way out.
  private trails: Mesh[] = []
  private lineup: { hero: Hero; mood?: Mood; yaw: number }[] = []
  private look = ''
  private role = ''
  private splatter = new Splatter()
  private doorman = new Doorman()
  private closet?: Closet
  private stage?: Lineup
  private pointer?: [number, number]
  private shadowAsset?: { geometry: BufferGeometry; material: Material }
  private blob?: Mesh
  private plane = new Mesh(new PlaneGeometry(42, 42), new PageShadow({ color: 0x1c0f2a }))
  private intro = 0
  spin = 0
  private rear = false
  private facing = 0
  private turn = 0
  private detail = false
  // The closet is open, and leaves no room at the sides.
  private dressing = false
  playing = false
  readonly resolution = new Resolution()
  shake = true
  // Something lands hard on the menu stage, for the sound of it.
  onLand?: (kind: Hit['kind']) => void

  get focusX() {
    return this.match?.focusX ?? 0
  }

  get matchReady() {
    return !!this.match?.ready
  }

  constructor() {
    // Our shaders write finished colors, so nothing converts them afterwards.
    // Say so before starting: the fallback settles its smoothing then.
    this.renderer.outputColorSpace = LinearSRGBColorSpace
    useStock(this.renderer)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.sun.position.set(-10, 20, 8)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.00016
    this.sun.shadow.normalBias = 0.025
    Object.assign(this.sun.shadow, { filterNode: shadowEdge })
    castFrom(this.sun)
    const rim = new DirectionalLight(0xfffaff, 0.6)
    rim.position.set(8, 10, -18)
    for (const light of [this.sun, rim, this.sky, ...this.emitters]) lit(light)
    this.plane.receiveShadow = true
    this.plane.rotation.x = -Math.PI / 2
    this.scene.add(this.splatter.root, this.plane, this.sun, this.sun.target, rim, this.sky, ...this.emitters)
    window.addEventListener('resize', () => this.resize())
    this.getShadow()
  }

  // Wait for the graphics card. Nothing can be drawn before this.
  async start() {
    await this.renderer.init()
    const { backend } = this.renderer as unknown as { backend: { isWebGPUBackend?: boolean } }
    this.renderer.domElement.dataset.backend = backend.isWebGPUBackend ? 'webgpu' : 'webgl2'
    this.resize()
    if (this.software) return
    await compiled(this.renderer, this.scene, this.camera)
    this.renderer.render(this.scene, this.camera)
  }

  private getShadow() {
    if (!this.shadowAsset) {
      this.shadowAsset = makeShadow()
      this.blob = new Mesh(this.shadowAsset.geometry, this.shadowAsset.material)
      this.blob.position.y = 0.013
      this.blob.scale.set(2.8, 1, 1.42)
      this.blob.visible = !this.playing
      this.scene.add(this.blob)
    }
    return this.shadowAsset
  }

  // A software rasteriser compiles one program at a time and draws slowly.
  // There the warm-up would hold the loading screen for several seconds.
  private get software() {
    const { device, gl } = this.renderer.backend as unknown as Graphics
    if (device) return !!device.adapterInfo?.isFallbackAdapter
    const info = gl!.getExtension('WEBGL_debug_renderer_info')
    return /swiftshader|llvmpipe|software/i.test(
      String(gl!.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl!.RENDERER)),
    )
  }

  // A few steps of loading a match stop the screen. Those wait out an entrance,
  // but not for someone who keeps changing fighters. The rest goes on, so that
  // choosing a class doesn't put off the match.
  private get holding() {
    return (
      !this.urgent &&
      !this.playing &&
      (!!this.portrait?.entering || this.wings.leavers.length > 0) &&
      this.held < 5000
    )
  }

  // Wait until no fighter is making an entrance.
  async calm() {
    while (this.holding) {
      const from = performance.now()
      await this.yieldFrame()
      this.held += performance.now() - from
    }
  }

  private yieldFrame() {
    if (this.urgent) return Promise.resolve()
    return new Promise<void>((resolve) => {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        if (this.wakeYield === finish) this.wakeYield = undefined
        resolve()
      }
      this.wakeYield = finish
      requestAnimationFrame(finish)
    })
  }

  private async yieldPace(ms: number) {
    if (this.urgent) return
    await new Promise<void>((resolve) => {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        clearTimeout(timer)
        if (this.wakeYield === finish) this.wakeYield = undefined
        resolve()
      }
      this.wakeYield = finish
      const timer = window.setTimeout(() => requestAnimationFrame(finish), ms)
    })
    await this.calm()
  }

  private runPreMenu(run: (renderer: Renderer) => void) {
    if (this.urgent || this.playing || !this.portrait) {
      try {
        toScreen(this.renderer)
        run(this.renderer)
        if (!this.playing) {
          this.renderer.setClearColor(0x000000, 0)
          this.renderer.clear()
        }
        return Promise.resolve()
      } catch (error) {
        return Promise.reject(error)
      }
    }
    return new Promise<void>((resolve, reject) => {
      this.pendingDraw = { run, resolve, reject }
    })
  }

  prepareMatch(players: Player[]) {
    if (this.preparing) return this.preparing
    this.preparing = Promise.all([import('./matchWorld'), loadHeroRoster()])
      .then(async ([{ MatchWorld }]) => {
        await this.yieldFrame()
        const match = new MatchWorld({
          renderer: this.renderer,
          scene: this.scene,
          camera: this.camera,
          sun: this.sun,
          sky: this.sky,
          emitters: this.emitters,
          resolution: this.resolution,
          reducedMotion: this.reducedMotion,
          shadow: () => this.getShadow(),
          software: () => this.software,
          shake: () => this.shake,
          numbers: () => this.numbers,
          resize: () => this.resize(),
          yieldFrame: () => this.yieldFrame(),
          yieldPace: (ms) => this.yieldPace(ms),
          calm: () => this.calm(),
          runPreMenu: (fn) => this.runPreMenu(fn),
          progress: (amount) => {
            this.progress = amount
            this.onProgress?.(amount)
          },
        })
        this.match = match
        await match.init(players)
        // Hurried draws wipe the fighter off the canvas. Put them back until the
        // match takes over.
        if (this.urgent && !this.playing) this.menu(0)
        return match
      })
      .catch((error) => {
        this.preparing = undefined
        throw error
      })
    return this.preparing
  }

  ensureMatchReady(players: Player[]) {
    this.urgent = true
    const wake = this.wakeYield
    this.wakeYield = undefined
    wake?.()
    if (this.pendingDraw) {
      const pending = this.pendingDraw
      this.pendingDraw = undefined
      try {
        toScreen(this.renderer)
        pending.run(this.renderer)
        if (!this.playing) {
          this.renderer.setClearColor(0x000000, 0)
          this.renderer.clear()
        }
        pending.resolve()
      } catch (error) {
        pending.reject(error)
      }
    }
    return this.prepareMatch(players)
  }

  // Sizing the canvas clears it. A paused match has to draw itself once more.
  stale = false
  resize() {
    this.stale = true
    const w = innerWidth,
      h = innerHeight
    this.renderer.setPixelRatio(this.resolution.fit(w, h, devicePixelRatio))
    frameOutlines(w / h, this.closet || this.stage ? 2 : 1)
    this.renderer.setSize(w, h, false)
    const cam = this.camera
    cam.clearViewOffset()
    cam.aspect = w / h
    if (!this.playing) {
      // The upper row of a portrait lineup has no floor to cast a shadow on.
      this.plane.visible = !this.stage || cam.aspect > 0.88
      const small = w / h < 0.88
      // Leave the controller bar clear of the tallest ears in a full turn.
      cam.fov = small ? (this.detail ? 69 : 56) : w / h < 1.3 ? 34 : 32
      if (this.closet || this.stage) {
        // The fighter takes the middle of the page. The closet moves the camera.
        cam.fov = small ? 44 : w / h < 1.3 ? 38 : 32
        cam.updateProjectionMatrix()
        return
      }
      // Fit the front row's outstretched arms and instruments in the half
      // beside the scoreboard, or the full width above it on a narrow screen.
      if (this.lineup.length > 1) {
        const distance = 5.98 - winners[0][1]
        const span = small ? 0.94 : 0.46
        const angle = Math.atan(2.2 / (distance * cam.aspect * span))
        cam.fov = Math.max(cam.fov, (360 / Math.PI) * angle)
      }
      // Results stand further over, so a planted weapon clears the scoreboard.
      cam.setViewOffset(
        w,
        h,
        small ? 0 : -w * (this.lineup.length ? 0.25 : 0.218),
        small ? h * (this.detail ? 0.285 : 0.23) : h * 0.034,
        w,
        h,
      )
      cam.position.set(0, 1.59, 5.98)
      cam.lookAt(0, 1.13, 0)
    } else cam.fov = w / h < 1.15 ? 54 : 43
    cam.updateProjectionMatrix()
  }

  private lighting(play: boolean) {
    const size = play ? 25 : 3.4
    this.sun.position.set(-10, 20, 8).multiplyScalar(play ? 1.9 : 1)
    // A match brings each stage's own light. The menu keeps white paper.
    this.sun.color.set(0xfff7ef)
    this.sky.color.set(0xffffff)
    this.sky.groundColor.set(0xe8dbe6)
    const intensity = play ? 0.72 : 1
    this.sun.intensity = intensity * 2.1
    this.sky.intensity = intensity * 1.4
    const c = this.sun.shadow.camera
    Object.assign(c, { left: -size, right: size, top: size, bottom: -size, near: 0.1, far: 99 })
    c.updateProjectionMatrix()
    this.sun.shadow.normalBias = play ? 0.025 : 0.002
    this.sun.shadow.radius = play ? 2.6 : 5
    this.plane.visible = !play
    if (this.blob) this.blob.visible = !play
    this.playing = play
    this.resize()
  }

  // Splash and sound whatever a fighter's move puts down. A dance goes quiet
  // once it starts to repeat.
  private listen(hero: Hero, colors: readonly number[]) {
    hero.onHit = ({ kind, x = 0, z = 0 }) => {
      const { rotation } = hero.root
      // The couch lineup moves each fighter's stand, not the fighter.
      const position = hero.root.getWorldPosition(new Vector3())
      const c = Math.cos(rotation.y),
        s = Math.sin(rotation.y)
      this.splatter.burst(position.x + x * c + z * s, position.z - x * s + z * c, kind, colors)
      if (!hero.repeating) this.onLand?.(kind)
    }
  }

  private studio(detail: boolean) {
    if (this.stage) {
      this.stage.leave()
      this.stage = undefined
      this.spread(3.4)
      this.resize()
    }
    if (this.closet) {
      this.closet.leave()
      this.closet = undefined
      this.pointer = undefined
      this.renderer.domElement.style.cursor = ''
      this.resize()
    }
    if (this.lineup.length) {
      for (const { hero } of this.lineup) hero.dispose()
      this.lineup = []
      this.resize()
    }
    if (this.detail !== detail) {
      this.detail = detail
      this.resize()
    }
    if (this.playing || !this.portrait) {
      this.scene.background = null
      this.scene.fog = null
      this.lighting(false)
      this.match?.hide()
    }
  }

  // How far to either side the menu's shadows reach.
  private spread(reach: number) {
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach })
    this.sun.shadow.camera.updateProjectionMatrix()
  }

  // Stand everyone on the couch side by side, each dressed by its own seat.
  gather(spots: readonly Spot[]) {
    const stage = this.stage
    this.stage = undefined
    this.studio(true)
    this.getShadow()
    this.vacate()
    if (this.blob) this.blob.visible = false
    this.stage =
      stage ??
      new Lineup(this.scene, this.doorman, this.reducedMotion, (hero, colors) => this.listen(hero, colors))
    if (!stage) {
      this.spread(5.4)
      this.resize()
    }
    this.stage.show(spots, this.camera)
  }
  // The part of a fighter under the pointer, and whose it is.
  reach(x: number, y: number) {
    return this.stage?.pick((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, this.camera)
  }

  // Clear the start screen's fighters away.
  private vacate() {
    this.wings.clear()
    for (const trail of this.trails) trail.visible = false
    if (this.portrait) this.portrait.root.visible = false
  }

  // Pose the finished match's fighters on the menu stage.
  finale(cast: Standee[], together: boolean) {
    this.studio(true)
    this.getShadow()
    this.vacate()
    this.intro = this.spin = 0
    this.splatter.clear()
    const moves = this.reducedMotion.matches
      ? []
      : castMoves(
          cast.map(({ mood }) => mood),
          together,
        )
    const team = cast[0].mood === 'lose' ? losers : winners
    const places = together && cast.length > 1 ? team : cast.length === 2 ? duel : marks
    this.lineup = cast.slice(0, marks.length).map(({ player, mood }, i) => {
      const hero = new Hero(player)
      hero.perform(moves[i])
      this.listen(hero, inks(player.skin))
      const [x, z, yaw] = places[i]
      hero.root.position.set(x, 0, z)
      this.scene.add(hero.root)
      return { hero, mood, yaw }
    })
    this.resize()
    if (this.blob) this.blob.visible = !together || cast.length === 1
  }

  // Push in on the last blow and slow its fall while the match settles.
  linger(actor: Actor) {
    this.match?.linger(actor)
  }

  preview(player: Player, detail = false, rear = false, force = false) {
    if (this.rear !== rear) this.spin = 0
    this.rear = rear
    this.facing = rear ? Math.PI : 0
    this.studio(detail)
    this.getShadow()
    if (this.blob) this.blob.visible = true
    const { role, weapon, skin, face, avatar, gear, accessory, tint, finish, charm } = player
    const key = [role, weapon ?? 0, skin, face, avatar, gear, accessory, tint, finish, charm].join('-')
    if (force || key !== this.look) {
      // The rest of the models can arrive while a fighter is still landing.
      const before = this.portrait
      const landing = force ? before?.performing : undefined
      const portrait = (this.portrait = new Hero(player))
      this.scene.add(portrait.root)
      this.listen(portrait, inks(skin))
      const room = offstage(this.camera, 0, 0)
      let exit: Move | undefined
      if (landing) portrait.perform(landing, true, before!.performed, room)
      else exit = this.enter(key, room)
      // Nobody waves off a fighter who never made it on.
      if (before && exit && before.root.visible) this.wings.send(before, exit, HOME, room)
      else if (before) {
        before.root.removeFromParent()
        this.leaving.push(before)
      }
      this.look = key
      this.role = role
      if (!force) {
        this.intro = 0
        this.spin = 0
      }
    }
    this.portrait!.root.visible = this.portrait!.performed >= 0
  }

  // Make an entrance for a new class, or a quick turn for a new outfit. A
  // fighter first seen on loading or on the way back from a match just stands.
  // Returns how the last one leaves, if there is somebody new.
  private enter(key: string, room: Room): Move | undefined {
    if (!this.look || this.playing || this.lineup.length || this.reducedMotion.matches) return
    const [role, , skin, , avatar, gear] = key.split('-')
    const [, , oldSkin, , oldAvatar, oldGear] = this.look.split('-')
    if (role !== this.role) {
      const move = this.doorman.next(role, this.dressing)
      const { exit, wait } = handover(this.role, this.dressing ? undefined : move)
      this.portrait!.perform(move, true, -wait, room)
      return exit
    }
    if (this.dressing && (skin !== oldSkin || avatar !== oldAvatar || gear !== oldGear))
      this.portrait!.perform(CHANGED, true)
  }

  // Hang everything the fighter could put on in that place around them.
  dress(player: Player & Look, part: Part, xp: number) {
    const closet = this.closet
    const rear = part === 'accessory'
    if (rear !== this.rear) this.spin = 0
    this.closet = undefined
    const spin = this.spin
    const armed = closet && !this.look.startsWith(`${player.role}-${player.weapon}-`)
    this.dressing = !!closet
    this.preview(player, true, rear)
    this.dressing = false
    this.spin = spin
    this.facing = facing(part)
    this.closet = closet ?? new Closet()
    this.closet.enter(this.scene)
    this.closet.show(player, part, this.portrait!, xp)
    if (this.blob) this.blob.visible = false
    if (armed && !this.portrait!.performing) this.portrait!.attack(false)
    if (!closet) this.resize()
  }
  // Follow the pointer, or let go of it. Coordinates are in page pixels.
  point(x?: number, y?: number) {
    this.pointer = x === undefined || y === undefined ? undefined : [x, y]
    if (this.closet && !this.pointer) this.closet.hovered = undefined
  }
  touch(x: number, y: number) {
    return this.closet?.pick((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, this.camera)
  }

  async primeMenu(player: Player, detail = false) {
    this.preview(player, detail)
    if (!this.software) {
      // Submit main-pass and shadow-pass hero shaders together so DXBC and
      // driver pipeline compilation overlap, then wait non-blockingly for the
      // GPU fence before exposing .home nav so menu animation starts glitch-free.
      await compiled(this.renderer, this.scene, this.camera)
      this.menu(0)
      const { device, gl } = this.renderer.backend as unknown as Graphics
      if (device) return device.queue.onSubmittedWorkDone()
      if (!gl) return
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      if (sync) {
        gl.flush()
        await new Promise<void>((resolve) => {
          const poll = () => {
            const status = gl.clientWaitSync(sync, 0, 0)
            if (
              status === gl.ALREADY_SIGNALED ||
              status === gl.CONDITION_SATISFIED ||
              status === gl.WAIT_FAILED
            ) {
              gl.deleteSync(sync)
              resolve()
            } else {
              requestAnimationFrame(poll)
            }
          }
          requestAnimationFrame(poll)
        })
      }
      return
    }
    this.menu(0)
  }

  menu(dt: number, beat?: { pulse: number; tempo: number }) {
    if (!this.portrait) return
    this.splatter.update(dt)
    if (this.pendingDraw) {
      const pending = this.pendingDraw
      this.pendingDraw = undefined
      try {
        toScreen(this.renderer)
        pending.run(this.renderer)
        pending.resolve()
      } catch (error) {
        pending.reject(error)
      }
    }
    this.intro += dt
    if (this.lineup.length) {
      const still = this.reducedMotion.matches
      this.lineup.forEach(({ hero, mood, yaw }, i) => {
        const enter = still ? 0 : Math.exp(-7 * Math.max(0, this.intro - 0.09 * i))
        hero.root.rotation.y = yaw + (still ? 0 : Math.sin(this.intro * 0.7 + i) * 0.05) + enter * 1.1
        hero.animate(still ? 0 : dt, { menu: true, mood: hero.performing ? undefined : mood, ...beat })
      })
      this.ground(this.lineup[0].hero)
      this.show()
      return
    }
    const still = this.reducedMotion.matches
    if (this.stage) {
      this.stage.update(dt, this.camera, still, beat)
      this.show()
      return
    }
    this.turn += (this.facing - this.turn) * (still ? 1 : 1 - Math.exp(-11 * dt))
    const sway = still ? 0 : Math.sin(this.intro * 0.78) * 0.075 + Math.exp(-12 * this.intro) * 0.58
    this.wings.update(dt)
    this.portrait.root.rotation.y = HOME + this.turn + this.spin + sway
    this.portrait.animate(still ? 0 : dt, { menu: true })
    this.portrait.root.visible = this.portrait.performed >= 0
    this.ground(this.portrait)
    if (this.closet) {
      if (this.pointer) {
        this.closet.hovered = this.touch(...this.pointer)
        this.renderer.domElement.style.cursor = this.closet.hovered ? 'pointer' : ''
        this.pointer = undefined
      }
      this.closet.update(dt, this.camera, still)
    }
    this.show()
  }

  private show() {
    toScreen(this.renderer)
    this.renderer.render(this.scene, this.camera)
    this.release()
  }

  private release() {
    for (const hero of this.leaving.splice(0)) hero.dispose()
  }

  // Keep the soft shadow under a fighter who leaves the ground, and under
  // anyone on the way out.
  private ground(hero: Hero) {
    const { leavers } = this.wings
    this.trails.forEach((trail, i) => (trail.visible = !!this.blob?.visible && i < leavers.length))
    if (!this.blob?.visible) return
    this.shade(this.blob, hero, hero.root.visible ? 1 : 0)
    leavers.forEach(({ hero, length }, i) => {
      if (!this.trails[i]) this.scene.add((this.trails[i] = this.blob!.clone()))
      this.shade(this.trails[i], hero, 1 - (hero.performed / length) ** 2)
    })
  }
  private shade(blob: Mesh, { offset, root }: Hero, size: number) {
    const { x, y, z } = offset
    const c = Math.cos(root.rotation.y),
      s = Math.sin(root.rotation.y)
    const near = Math.max(1e-3, size / (1 + 0.8 * Math.max(0, y)))
    blob.position.set(root.position.x + x * c + z * s, 0.013, root.position.z - x * s + z * c)
    blob.scale.set(2.8 * near, 1, 1.42 * near)
  }

  begin() {
    this.release()
    this.splatter.clear()
    this.studio(false)
    this.vacate()
    this.resolution.begin()
    this.match!.begin()
    this.lighting(true)
    this.scene.background = new Color(0x383838)
    this.scene.fog = new Fog(0x727272, 30, 64)
  }

  aim(game: Game, x: number, y: number) {
    return this.match?.aim(game, x, y) ?? null
  }

  tag(a: Actor) {
    return this.match!.tag(a)
  }

  foot(a: Actor) {
    return this.match!.foot(a)
  }

  signed(left: number, top: number, right: number, bottom: number) {
    return this.match!.signed(left, top, right, bottom)
  }

  // Where a point this far above a fighter's place on the court is on screen.
  spot(a: Actor, up: number) {
    return this.match!.screen(a.x, a.y + up, a.z)
  }

  events(events: GameEvent[], game: Game, self: string) {
    this.match?.events(events, game, self)
  }

  get beats() {
    return this.match?.beats ?? []
  }
  get cut() {
    return this.match?.cut
  }
  get cinema() {
    return !!this.match?.cinema
  }
  get staging() {
    return !!this.match?.staging
  }
  draw(dt: number, game: Game, self: string, online: boolean, couch = false, hidden = false) {
    this.stale = false
    return this.match?.draw(dt, game, self, online, couch, hidden)
  }
}
