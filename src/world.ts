import { SwarmArt } from './swarmArt'
import * as T from 'three'
import { ground } from './collision'
import { reagent } from './alchemy'
import { Impacts } from './impacts'
import { ImpactFrames } from './impactFrames'
import { Atmosphere } from './atmosphere'
import { Hero, type Mood } from './hero'
import { Arena } from './arena'
import { recipe, RECIPES, type Actor, type Game, type GameEvent, type Player } from './model'
import { Effects } from './effects'
import { REFLECTED } from './waterMirror'
import { Resolution } from './resolution'
import { frameOutlines } from './outline'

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
  return new T.Mesh(
    new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  )
}
const shadow = makeShadow()
const vector = new T.Vector3()
const ray = new T.Raycaster(),
  floor = new T.Plane(new T.Vector3(0, 1, 0), 0)
const hex = new T.Color()
export type Standee = { player: Player; mood?: Mood }
// The front fighter leads. Everyone else lines up over their shoulders.
const marks = [
  [0, 0, -0.2],
  [-1.78, -2.2, 0.3],
  [1.45, -2.3, -0.42],
  [-0.96, -4, 0.1],
]
// A team shares the front, with the other two filling the gaps.
const ranks = [
  [-0.75, -1.2, 0.14],
  [1.02, -1.2, -0.3],
  [0.15, -3.2, 0],
  [-1.75, -3.4, 0.3],
]
type Puppet = { hero: Hero; blob: typeof shadow; dead: number; hit: number }
export class World {
  renderer = new T.WebGLRenderer({
    canvas: document.querySelector('#scene')!,
    antialias: true,
    alpha: true,
    stencil: true,
    powerPreference: 'high-performance',
  })
  private camera = new T.PerspectiveCamera(42, 1, 0.1, 235)
  private scene = new T.Scene()
  private effects = new Effects()
  private swarm = new SwarmArt()
  private arena?: Arena
  private air?: Atmosphere
  private damage = new Impacts()
  private impact = new ImpactFrames()
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  numbers = true
  private sun = new T.DirectionalLight(0xfff7ef, 2.1)
  private cast = new Map<string, Puppet>()
  private portrait?: Hero
  private lineup: { hero: Hero; mood?: Mood; yaw: number }[] = []
  private spotlight?: Pick<Actor, 'id' | 'x' | 'y' | 'z' | 'vx' | 'vz'>
  private lingering = 0
  private look = ''
  private blob = shadow.clone()
  private plane = new T.Mesh(new T.PlaneGeometry(42, 42), new T.ShadowMaterial({ opacity: 0.23 }))
  private focus = new T.Vector3()
  get focusX() {
    return this.focus.x
  }
  private distance = 22
  private packet = -1
  private drift = 0
  private sky = new T.HemisphereLight(0xffffff, 0xe8dbe6, 1.4)
  private intensity = 1
  private intro = 0
  private inkId = -1
  spin = 0
  private rear = false
  private turn = 0
  private detail = false
  playing = false
  readonly resolution = new Resolution()
  shake = true
  constructor() {
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.sun.position.set(-10, 20, 8)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.00016
    this.sun.shadow.normalBias = 0.025
    const rim = new T.DirectionalLight(0xfffaff, 0.6)
    rim.position.set(8, 10, -18)
    for (const light of [this.sun, rim, this.sky, ...this.effects.emitters]) light.layers.enable(REFLECTED)
    this.plane.receiveShadow = true
    this.plane.rotation.x = -Math.PI / 2
    this.blob.position.y = 0.013
    this.blob.scale.set(2.8, 1, 1.42)
    this.scene.add(
      this.plane,
      this.blob,
      this.sun,
      this.sun.target,
      rim,
      this.sky,
      this.effects.root,
      this.swarm.root,
      this.impact.root,
      this.damage.root,
    )
    window.addEventListener('resize', () => this.resize())
    this.resize()
  }
  resize() {
    const w = innerWidth,
      h = innerHeight
    this.renderer.setPixelRatio(this.resolution.fit(w, h, devicePixelRatio))
    frameOutlines(w / h)
    this.renderer.setSize(w, h, false)
    const cam = this.camera
    cam.clearViewOffset()
    cam.aspect = w / h
    if (!this.playing) {
      const small = w / h < 0.88
      // Leave the controller bar clear of the tallest ears in a full turn.
      cam.fov = small ? (this.detail ? 69 : 56) : w / h < 1.3 ? 34 : 32
      cam.setViewOffset(
        w,
        h,
        small ? 0 : -w * 0.218,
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
    const size = play ? 34 : 3.4
    this.sun.position.set(-10, 20, 8).multiplyScalar(play ? 1.9 : 1)
    this.intensity = play ? 0.72 : 1
    this.sun.intensity = this.intensity * 2.1
    this.sky.intensity = this.intensity * 1.4
    const c = this.sun.shadow.camera
    Object.assign(c, { left: -size, right: size, top: size, bottom: -size, near: 0.1, far: 99 })
    c.updateProjectionMatrix()
    this.sun.shadow.normalBias = play ? 0.025 : 0.002
    this.sun.shadow.radius = play ? 2.6 : 5
    this.effects.root.visible = this.swarm.root.visible = play
    this.plane.visible = this.blob.visible = !play
    this.playing = play
    this.resize()
  }
  private studio(detail: boolean) {
    for (const { hero } of this.lineup) hero.dispose()
    this.lineup = []
    if (this.detail !== detail) {
      this.detail = detail
      this.resize()
    }
    if (this.playing || !this.portrait) {
      this.scene.background = null
      this.scene.fog = null
      this.lighting(false)
      if (this.arena) this.arena.root.visible = false
      for (const pair of this.cast.values()) this.remove(pair)
      this.cast.clear()
      this.effects.reset()
      this.impact.clear()
      this.damage.clear()
    }
  }
  // Pose the finished match's fighters on the menu stage.
  finale(cast: Standee[], together: boolean) {
    this.studio(true)
    if (this.portrait) this.portrait.root.visible = false
    this.intro = this.spin = 0
    this.lineup = cast.slice(0, marks.length).map(({ player, mood }, i) => {
      const hero = new Hero(player)
      const [x, z, yaw] = (together && cast.length > 1 ? ranks : marks)[i]
      hero.root.position.set(x, 0, z)
      this.scene.add(hero.root)
      return { hero, mood, yaw }
    })
    this.blob.visible = !together || cast.length === 1
  }
  // Push in on the last blow and slow its fall while the match settles.
  linger({ x, y, z }: Actor) {
    if (this.reducedMotion.matches) return
    this.spotlight = { id: '', x, y, z, vx: 0, vz: 0 }
    this.lingering = 0
  }
  preview(player: Player, detail = false, rear = false) {
    if (this.rear !== rear) this.spin = 0
    this.rear = rear
    this.studio(detail)
    this.blob.visible = true
    const key = [player.role, player.skin, player.face, player.avatar, player.gear, player.accessory].join(
      '-',
    )
    if (key !== this.look) {
      this.portrait?.dispose()
      this.portrait = new Hero(player)
      this.scene.add(this.portrait.root)
      this.look = key
      this.intro = 0
      this.spin = 0
    }
    this.portrait!.root.visible = true
  }
  menu(dt: number) {
    if (!this.portrait) return
    this.intro += dt
    if (this.lineup.length) {
      const still = this.reducedMotion.matches
      this.lineup.forEach(({ hero, mood, yaw }, i) => {
        const enter = still ? 0 : Math.exp(-7 * Math.max(0, this.intro - 0.09 * i))
        hero.root.rotation.y = yaw + (still ? 0 : Math.sin(this.intro * 0.7 + i) * 0.05) + enter * 1.1
        hero.animate(still ? 0 : dt, { menu: true, mood })
      })
      this.renderer.render(this.scene, this.camera)
      return
    }
    this.turn += ((this.rear ? Math.PI : 0) - this.turn) * (1 - Math.exp(-11 * dt))
    this.portrait.root.rotation.y =
      -0.23 + this.turn + this.spin + Math.sin(this.intro * 0.78) * 0.075 + Math.exp(-12 * this.intro) * 0.58
    this.portrait.animate(dt, { menu: true })
    this.renderer.render(this.scene, this.camera)
  }
  begin() {
    this.studio(false)
    this.spotlight = undefined
    this.portrait!.root.visible = false
    if (!this.arena) {
      this.arena = new Arena()
      this.air = new Atmosphere()
      this.arena.root.add(this.air.root)
      this.scene.add(this.arena.root)
    } else this.arena.reset()
    this.damage.clear()
    this.resolution.begin()
    this.arena.root.visible = true
    this.lighting(true)
    this.scene.background = new T.Color(0x383838)
    this.scene.fog = new T.Fog(0x727272, 30, 64)
    this.inkId = -1
    this.focus.set(0, 0.4, 0)
    this.intro = 0
  }
  aim(game: Game, x: number, y: number) {
    ray.setFromCamera(new T.Vector2((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight), this.camera)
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
  tag(a: Actor) {
    const p = this.cast.get(a.id)?.hero.root.position
    return this.screen(p?.x ?? a.x, (p?.y ?? a.y) + a.scale * 2.48, p?.z ?? a.z)
  }
  screen(x: number, y: number, z: number) {
    vector.set(x, y, z).project(this.camera)
    return { x: innerWidth * (0.5 + 0.5 * vector.x), y: innerHeight * (0.5 - 0.5 * vector.y) }
  }
  events(events: GameEvent[], game: Game, self: string) {
    this.impact.events(events)
    for (const e of events) {
      this.effects.event(e, game.actors, self)
      if (e.small) continue
      if (this.numbers) this.damage.event(e, self)
      const puppet = this.cast.get(e.target ?? e.owner)
      if (!puppet) continue
      if (e.kind === 'cast') puppet.hero.attack(!!e.heavy)
      if (e.kind === 'hit') {
        puppet.hit = 1
        if (e.shock) puppet.hero.shock()
      }
      if (e.kind === 'death' && puppet.dead === 0) {
        puppet.dead = 0.001
        if (reagent(e.spell) === 'fire') puppet.hero.scorch()
        const victim = game.actors.find((a) => a.id === e.target)
        puppet.hero.fall(
          e.dx * 5 + (victim?.vx ?? 0) * 0.27,
          e.dz * 5 + (victim?.vz ?? 0) * 0.27,
          5.4 + Math.max(0, victim?.vy ?? 0) * 0.32,
          (x, z) => ground(game, { x, z }),
        )
      }
    }
  }
  private remove(p: Puppet) {
    p.hero.dispose()
    p.blob.removeFromParent()
  }
  draw(dt: number, game: Game, self: string, online: boolean, couch = false) {
    const camera = this.camera
    const high = this.resolution.quality !== 'low'
    if (this.resolution.measure(dt)) this.resize()
    this.drift = online && this.packet === game.time ? Math.min(0.05, this.drift + dt) : 0
    this.packet = game.time
    const players = game.actors.filter((a) => a.kind === 'player' && !a.bot)
    const live = players.filter((a) => a.hp > 0)
    const boss = game.actors.find((a) => a.brood && a.hp > 0)
    const shared = couch && players.length > 1
    const group = !this.spotlight && (!!game.tutorial || shared || !!boss)
    const me = players.find((a) => a.id === self)
    // Keep a knocked-out player's position in frame during short Versus
    // respawns. Otherwise each KO zooms straight to the survivor and back.
    const party = game.tutorial
      ? game.actors
      : shared
        ? game.mode === 'pvp' || !live.length
          ? players
          : live
        : [me?.hp ? me : (live[0] ?? me!)]
    // Give the lock-on warning a visible origin even when the boss
    // starts at the far edge of a Horde map.
    const subjects = this.spotlight ? [this.spotlight] : boss ? [...party, boss] : party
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
    this.focus.lerp(focus, this.intro > 0 ? 1 - Math.exp(-dt * (group ? 5.6 : 8.5)) : 1)
    const slope = Math.tan((camera.fov * Math.PI) / 360)
    const angle = group ? 1.04 : 0.99,
      c = Math.cos(angle),
      s = Math.sin(angle)
    let target = this.spotlight ? 13.5 : Math.max(20.2, 5.95 / (slope * camera.aspect))
    if (group)
      for (const a of subjects) {
        // Project head and feet independently. The near plane consumes more room.
        const z = a.z - this.focus.z,
          x = Math.abs(a.x - this.focus.x)
        for (const h of [a.y - 0.6, a.y + (a === boss ? 4.25 : 3.15)]) {
          const offset = c * z + s * (h - this.focus.y)
          const v = s * z - c * (h - this.focus.y)
          target = Math.max(
            target,
            offset +
              Math.max(
                (x + 1.8) / (0.92 * slope * camera.aspect),
                (Math.abs(v) + 1.25) / ((v > 0 ? 0.64 : 0.75) * slope),
              ),
          )
        }
      }
    const k = target > this.distance ? 8.4 : 2.15
    this.distance =
      this.intro > 0
        ? Math.max(this.distance + (target - this.distance) * (1 - Math.exp(-dt * k)), target * 0.94)
        : target
    this.intro += dt
    const dist = this.distance + Math.exp(-this.intro * 3) * 4
    if (this.spotlight) {
      this.lingering += dt
      dt *= Math.min(1, 0.2 + Math.max(0, this.lingering - 0.5) * 1.3)
    }
    const kick = (this.shake ? this.effects.flash ** 1.45 : 0) * (group ? 0.62 : 1)
    camera.position.set(this.focus.x, this.focus.y + dist * s, this.focus.z + dist * c)
    camera.lookAt(this.focus)
    camera.position.x += kick * Math.sin(this.intro * 59)
    camera.position.z += kick * Math.sin(this.intro * 81)
    camera.updateMatrixWorld()
    const fog = this.scene.fog as T.Fog
    fog.near = dist + 8 + (front - back) * 0.35
    fog.far = fog.near + 32
    const dim = game.hazards.length
      ? 0.42
      : game.actors.some((a) => a.kind === 'player' && a.charge > 0.48)
        ? 0.57
        : 0.72
    this.intensity += (dim - this.intensity) * (1 - Math.exp(-dt * 6))
    this.sun.intensity = this.intensity * 2.1
    this.sky.intensity = this.intensity * 1.4
    for (const p of game.paint) {
      if (p.id <= this.inkId) continue
      this.arena!.paint(p)
      this.inkId = p.id
    }
    if (game.mode === 'horde' && game.phase === 'break') this.arena!.ebb(dt)
    this.arena!.update(dt, game, camera)
    this.swarm.update(game, this.drift)
    for (const a of game.actors) {
      let p = this.cast.get(a.id)
      if (!p) {
        p = { hero: new Hero(a), blob: shadow.clone(), dead: 0, hit: 0 }
        p.hero.root.traverse((part) => part.layers.enable(REFLECTED))
        this.cast.set(a.id, p)
        if (a.id === self || (couch && a.kind === 'player')) p.hero.trackThroughCover()
        // Everyone on a shared couch is somebody's friend.
        else if (a.kind !== 'player' || (game.mode === 'pvp' && !couch)) p.hero.standOut()
        p.hero.root.scale.setScalar(a.scale)
        p.hero.root.position.set(a.x, a.y, a.z)
        p.hero.root.rotation.y = Math.atan2(a.dx, a.dz)
        this.scene.add(p.hero.root, p.blob)
      }
      if (a.hp > 0 && p.dead > 0) {
        p.hero.reset()
        p.hero.root.position.set(a.x, a.y, a.z)
        p.dead = 0
      }
      if (a.hp <= 0 && p.dead === 0) {
        p.hero.fall(a.vx, a.vz, 5.8, (x, z) => ground(game, { x, z }))
        p.dead = 0.001
      }
      const model = p.hero.root
      if (p.dead === 0) {
        const drift = a.id === self ? 0 : this.drift
        model.position.lerp(
          vector.set(a.x + a.vx * drift, a.y + a.vy * drift, a.z + a.vz * drift),
          online ? 1 - Math.exp(-dt * 39) : 1,
        )
        const delta = Math.atan2(a.dx, a.dz) - model.rotation.y
        model.rotation.y +=
          Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * (a.attack ? 22 : 14)))
        p.blob.position.set(
          model.position.x,
          0.046 + ground(game, { x: model.position.x, z: model.position.z }),
          model.position.z,
        )
        p.blob.scale.set(2.15 * a.scale, 1, 1.63 * a.scale)
      }
    }
    for (const [id, p] of this.cast) {
      const a = game.actors.find((actor) => actor.id === id)
      if (!a && !p.dead) {
        this.remove(p)
        this.cast.delete(id)
        continue
      }
      if (p.dead) {
        p.dead += dt
        if (p.dead > 2.45 && !a) {
          this.remove(p)
          this.cast.delete(id)
          continue
        }
      }
      p.hero.root.visible = p.dead < 2.45
      p.blob.visible = !p.dead
      p.hit = Math.max(0, p.hit - dt * 6)
      p.hero.animate(
        dt,
        a
          ? {
              speed: Math.hypot(a.vx, a.vz),
              vx: a.vx,
              vz: a.vz,
              ground: (x, z) => ground(game, { x, z }),
              hit: p.hit,
              heat: p.dead ? 0 : Math.max(Math.min(1, a.burn * 3), (a.fieldHeat ?? 0) * 0.68),
              slow: p.dead ? 0 : a.slow,
              fields: game.fields,
              charge: a.charge,
              tint: hex.set(RECIPES[recipe(a.queue)].color).getHex(),
              dash: Math.min(1, a.dash * 7),
            }
          : {},
      )
    }
    this.effects.update(dt, game, camera, self, online, couch, this.arena!.elevation, high)
    this.air!.update(dt, game, this.effects.emitters, this.arena!.contactMap, high)
    if (this.numbers) this.damage.update(dt, camera, dist)
    else this.damage.clear()
    this.impact.update(dt, camera, this.shake && !this.reducedMotion.matches)
    this.effects.mirror.render(this.renderer, this.scene, camera, game.fields, this.arena!.print, high)
    this.renderer.render(this.scene, camera)
  }
}
