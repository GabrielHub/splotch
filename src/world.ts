import * as T from 'three'
import { Hero } from './hero'
import { Arena } from './arena'
import { recipe, RECIPES, type Actor, type Game, type GameEvent, type Player } from './model'
import { Effects } from './effects'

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
type Puppet = { hero: Hero; blob: typeof shadow; dead: number; hit: number }
export class World {
  renderer = new T.WebGLRenderer({
    canvas: document.querySelector('#scene')!,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  private camera = new T.PerspectiveCamera(42, 1, 0.1, 108)
  private scene = new T.Scene()
  private effects = new Effects()
  private arena?: Arena
  private sun = new T.DirectionalLight(0xfff7ef, 2.1)
  private cast = new Map<string, Puppet>()
  private portrait?: Hero
  private look = ''
  private blob = shadow.clone()
  private plane = new T.Mesh(new T.PlaneGeometry(42, 42), new T.ShadowMaterial({ opacity: 0.23 }))
  private focus = new T.Vector3()
  private intro = 0
  private inkId = -1
  spin = 0
  private detail = false
  playing = false
  quality = true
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
      new T.HemisphereLight(0xffffff, 0xe8dbe6, 1.4),
      this.effects.root,
    )
    window.addEventListener('resize', () => this.resize())
    this.resize()
  }
  resize() {
    const w = innerWidth,
      h = innerHeight
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, Math.sqrt((this.quality ? 2450000 : 950000) / (w * h))),
    )
    this.renderer.setSize(w, h, false)
    const cam = this.camera
    cam.clearViewOffset()
    cam.aspect = w / h
    if (!this.playing) {
      const small = w / h < 0.88
      cam.fov = small ? (this.detail ? 66 : 53) : w / h < 1.3 ? 34 : 30
      cam.setViewOffset(
        w,
        h,
        small ? 0 : -w * 0.218,
        small ? h * (this.detail ? 0.302 : 0.244) : h * 0.054,
        w,
        h,
      )
      cam.position.set(0, 1.59, 5.98)
      cam.lookAt(0, 1.13, 0)
    } else cam.fov = w / h < 1.15 ? 54 : 43
    cam.updateProjectionMatrix()
  }
  private lighting(play: boolean) {
    const size = play ? 23 : 3.4
    const c = this.sun.shadow.camera
    Object.assign(c, { left: -size, right: size, top: size, bottom: -size, near: 0.1, far: 61 })
    c.updateProjectionMatrix()
    this.sun.shadow.normalBias = play ? 0.025 : 0.002
    this.sun.shadow.radius = play ? 2.6 : 5
    this.effects.root.visible = play
    this.plane.visible = this.blob.visible = !play
    this.playing = play
    this.resize()
  }
  preview(player: Player, detail = false) {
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
    }
    const key = player.role + player.skin + '-' + player.face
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
    this.portrait.animate(dt, { menu: true })
    this.portrait.root.rotation.y =
      -0.23 + this.spin + Math.sin(this.intro * 0.78) * 0.075 + Math.exp(-12 * this.intro) * 0.58
    this.renderer.render(this.scene, this.camera)
  }
  begin() {
    this.portrait!.root.visible = false
    if (!this.arena) {
      this.arena = new Arena()
      this.scene.add(this.arena.root)
    } else this.arena.reset()
    this.arena.root.visible = true
    this.lighting(true)
    this.scene.background = new T.Color(0xece8e3)
    this.scene.fog = new T.Fog(0xede9e6, 30, 56)
    this.inkId = -1
    this.focus.set(0, 0.4, 0)
    this.intro = 0
  }
  aim(x: number, y: number) {
    ray.setFromCamera(new T.Vector2((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight), this.camera)
    ray.ray.intersectPlane(floor, vector)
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
    for (const e of events) {
      this.effects.event(e, game.actors, self)
      const puppet = this.cast.get(e.target ?? e.owner)
      if (!puppet) continue
      if (e.kind === 'cast') puppet.hero.attack(!!e.heavy)
      if (e.kind === 'hit') puppet.hit = 1
      if (e.kind === 'death' && puppet.dead === 0) {
        puppet.dead = 0.001
        puppet.hero.fall(e.dx * 5, e.dz * 5)
      }
    }
  }
  private remove(p: Puppet) {
    p.hero.dispose()
    p.blob.removeFromParent()
  }
  draw(dt: number, game: Game, self: string, online: boolean) {
    const character = game.actors.find((a) => a.id === self)
    const subject = character?.hp
      ? character
      : (game.actors.find((a) => a.kind === 'player' && a.hp > 0) ?? character)
    const camera = this.camera
    if (subject) {
      this.focus.lerp(
        vector.set(subject.x * 0.81, 0.44, subject.z * 0.85 - 1.15),
        this.intro > 0 ? 1 - Math.exp(-dt * 6) : 1,
      )
    }
    this.intro += dt
    const s = this.shake ? this.effects.flash * 0.82 : 0
    const zoom = 1 + Math.exp(-this.intro * 3) * 0.29
    camera.position.set(
      this.focus.x + s * (Math.random() - 0.5),
      18 * zoom + this.focus.y,
      this.focus.z + 12 * zoom + s * (Math.random() - 0.5),
    )
    camera.lookAt(this.focus)
    camera.updateMatrixWorld()
    for (const p of game.paint) {
      if (p.id <= this.inkId) continue
      this.arena!.paint(p.x, p.z, p.r, p.color)
      this.inkId = p.id
    }
    this.arena!.update(dt, game, camera)
    for (const a of game.actors) {
      let p = this.cast.get(a.id)
      if (!p) {
        p = { hero: new Hero(a), blob: shadow.clone(), dead: 0, hit: 0 }
        this.cast.set(a.id, p)
        if (a.id === self) p.hero.trackThroughCover()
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
        p.hero.fall(a.vx, a.vz)
        p.dead = 0.001
      }
      const model = p.hero.root
      if (p.dead === 0) {
        model.position.lerp(vector.set(a.x, a.y, a.z), online ? 1 - Math.exp(-dt * 27) : 1)
        const delta = Math.atan2(a.dx, a.dz) - model.rotation.y
        model.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 24))
        p.blob.position.set(model.position.x, 0.03 + Math.min(a.y, 0), model.position.z)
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
        if (p.dead > 1.65 && !a) {
          this.remove(p)
          this.cast.delete(id)
          continue
        }
      }
      p.hero.root.visible = p.dead < 1.65
      p.blob.visible = !p.dead
      p.hit = Math.max(0, p.hit - dt * 6)
      p.hero.animate(
        dt,
        a
          ? {
              speed: Math.hypot(a.vx, a.vz),
              hit: p.hit,
              charge: a.charge,
              tint: hex.set(RECIPES[recipe(a.queue)].color).getHex(),
              dash: Math.min(1, a.dash * 7),
            }
          : {},
      )
    }
    this.effects.update(dt, game, camera, self, online)
    this.renderer.render(this.scene, camera)
  }
}
