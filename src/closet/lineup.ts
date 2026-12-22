import { Color, Group, MathUtils, Mesh, Raycaster, Vector2, type PerspectiveCamera, type Scene } from 'three'
import type { MeshBasicMaterial } from 'three'
import { handover, type Doorman } from '../emotes/casting.ts'
import { CHANGED, WINS } from '../emotes/moves.ts'
import type { Room } from '../emotes/performer.ts'
import { offstage, Wings } from '../emotes/wings.ts'
import { Hero } from '../hero.ts'
import type { Player } from '../model.ts'
import type { Look, Part } from './parts.ts'
import { eraseTrace, facing, flat, partAt, tracePart, type Trace } from './scene.ts'
import { splash } from './shapes.ts'

export type Spot = {
  color: string
  // Nobody has taken an empty spot yet.
  // Someone in another browser shows no part being changed.
  seat?: { fighter: Player & Look; part?: Part; ready: boolean; twist?: () => number }
}
// A spot is this share of the page wide, unless the page is very wide. The
// labels in lineup.css use the same two numbers.
const SHARE = 0.23,
  WIDEST = 2.76
const NARROWEST = 1.72
const DISTANCE = 9.4
// Weapons reach out to the left, so everyone stands a little to the right.
const REACH = 0.16
const EMPTY = 0xcfc8c4,
  INK = 0x151319,
  PALE = 0xfffaf0

type Stand = {
  root: Group
  puddle: Mesh
  burst: Mesh
  rim: Mesh
  hero: Hero
  key: string
  spot: Spot
  trace?: Trace
  traced?: string
  turn: number
  spin: number
  entered: number
  wings: Wings
}

const nobody = { role: 'mage', skin: 0 }
const outfit = (f: Look) =>
  [f.role, f.weapon, f.tint, f.finish, f.charm, f.avatar, f.face, f.gear, f.accessory, f.skin].join('-')

// Up to four fighters side by side, each being dressed by somebody else.
export class Lineup {
  private readonly scene: Scene
  private stands: Stand[] = []
  private ray = new Raycaster()

  private readonly doorman: Doorman
  private readonly calm: { matches: boolean }
  private readonly listen: (hero: Hero, colors: readonly number[]) => void

  constructor(
    scene: Scene,
    doorman: Doorman,
    calm: { matches: boolean },
    listen: (hero: Hero, colors: readonly number[]) => void,
  ) {
    this.scene = scene
    this.doorman = doorman
    this.calm = calm
    this.listen = listen
  }

  show(spots: readonly Spot[], camera: PerspectiveCamera) {
    this.aim(camera)
    spots.forEach((spot, i) => {
      const fighter = spot.seat?.fighter
      const key = fighter ? outfit(fighter) : 'empty'
      const stand = (this.stands[i] ??= this.raise(i, spot))
      const before = stand.key
      if (key !== before) {
        this.erase(stand)
        const last = stand.hero
        const room = offstage(camera, stand.root.position.x, 0)
        stand.hero = new Hero(fighter ?? nobody)
        if (!fighter) stand.hero.sketch()
        stand.root.add(stand.hero.root)
        stand.key = key
        if (!fighter || before === 'empty') stand.spin = stand.entered = 0
        // Try out a new weapon with a swing.
        else if (before.split('-', 2).join() !== key.split('-', 2).join()) stand.hero.attack(false)
        if (fighter) {
          this.listen(stand.hero, [new Color(spot.color).getHex(), PALE])
          if (!this.calm.matches) this.enter(stand, before, key, room)
        }
        this.part(stand, last, before, key, room)
      }
      // Whoever is ready dances until the match starts.
      if (spot.seat?.ready) {
        if (!stand.hero.performing?.loop && !this.calm.matches)
          stand.hero.perform(WINS[(i * 2 + 1) % WINS.length])
      } else if (stand.hero.performing?.loop) stand.hero.perform(undefined)
      if (spot.seat?.part !== stand.spot.seat?.part) stand.spin = 0
      stand.spot = spot
      const color = fighter ? spot.color : EMPTY
      for (const mesh of [stand.puddle, stand.burst]) (mesh.material as MeshBasicMaterial).color.set(color)
      stand.burst.visible = !!fighter
      const traced = spot.seat && !spot.seat.ready && spot.seat.part !== 'skin' ? spot.seat.part : undefined
      if (stand.traced !== traced) this.erase(stand)
      if (traced && !stand.trace) stand.trace = tracePart(stand.hero, spot.seat!.fighter, traced)
      stand.traced = traced
      const inked = spot.seat?.part === 'skin' && !spot.seat.ready
      stand.rim.scale.setScalar(inked ? 0.86 : 0.8)
    })
  }

  // Drop in to take a spot or a new class. Turn once in a new outfit.
  private enter(stand: Stand, before: string, key: string, room: Room) {
    const [role, , , , , avatar, , gear, , skin] = key.split('-')
    const [oldRole, , , , , oldAvatar, , oldGear, , oldSkin] = before.split('-')
    if (role !== oldRole) {
      const wait = before === 'empty' ? 0 : handover(oldRole).wait
      stand.hero.perform(this.doorman.next(role, true), true, -wait, room)
    } else if (avatar !== oldAvatar || gear !== oldGear || skin !== oldSkin) stand.hero.perform(CHANGED, true)
  }

  // Whoever stood there jumps clear for someone new, or when the seat empties.
  private part(stand: Stand, last: Hero, before: string, key: string, room: Room) {
    const [role] = before.split('-')
    if (this.calm.matches || before === 'empty' || role === key.split('-')[0] || !last.root.visible)
      return last.dispose()
    stand.wings.send(last, handover(role).exit, last.root.rotation.y, room)
  }

  private raise(i: number, spot: Spot): Stand {
    const root = new Group()
    const puddle = new Mesh(splash(0.98, 1.7 + i * 0.37), flat(EMPTY))
    const rim = new Mesh(puddle.geometry, flat(INK))
    const burst = new Mesh(splash(0.98, 2.3 + i * 0.61), flat(EMPTY))
    for (const mesh of [rim, puddle]) mesh.rotation.x = -Math.PI / 2
    puddle.scale.setScalar(0.77)
    rim.position.y = 0.003
    puddle.position.y = 0.006
    burst.position.set(0.05, 1.3, -1.2)
    burst.renderOrder = -3
    rim.renderOrder = -2
    puddle.renderOrder = -1
    const hero = new Hero(nobody)
    hero.sketch()
    root.add(burst, rim, puddle, hero.root)
    this.scene.add(root)
    return {
      root,
      puddle,
      rim,
      burst,
      hero,
      key: 'empty',
      spot,
      turn: 0,
      spin: 0,
      entered: 0,
      wings: new Wings(),
    }
  }

  // Place the camera, and return how far apart everyone stands.
  private aim(camera: PerspectiveCamera) {
    // Step back on a narrow page until everyone fits.
    const slope = Math.tan(MathUtils.degToRad(camera.fov / 2))
    const distance = Math.max(DISTANCE, NARROWEST / (2 * SHARE * camera.aspect * slope))
    const lane = Math.min(WIDEST * (distance / DISTANCE), 2 * SHARE * camera.aspect * slope * distance)
    const look = 0.8
    camera.position.set(0, look + 0.32, distance)
    camera.lookAt(0, look, 0)
    camera.updateMatrixWorld()
    return { lane, distance }
  }

  update(dt: number, camera: PerspectiveCamera, still: boolean, beat?: { pulse: number; tempo: number }) {
    const { lane, distance } = this.aim(camera)
    this.stands.forEach((stand, i) => {
      const { seat } = stand.spot
      stand.entered += dt
      stand.root.position.x = (i - (this.stands.length - 1) / 2) * lane + REACH
      if (seat) stand.spin += (seat.twist?.() ?? 0) * dt * 3.4
      const goal = seat?.part && !seat.ready ? facing(seat.part) : 0
      if (seat?.ready) stand.spin *= Math.exp(-9 * dt)
      stand.turn += (goal - stand.turn) * (still ? 1 : 1 - Math.exp(-11 * dt))
      const arrive = still ? 0 : Math.exp(-10 * stand.entered)
      const sway = still ? 0 : 0.06 * Math.sin(stand.entered * 0.8 + i)
      // Each one stands square to the camera, not to the middle of the row.
      const square = Math.atan2(stand.root.position.x, distance)
      stand.hero.root.rotation.y = -0.16 - square + stand.turn + stand.spin + sway + arrive * 0.9
      stand.burst.scale.setScalar(1 - 0.6 * arrive)
      stand.hero.animate(still || !seat ? 0 : dt, {
        menu: true,
        mood: seat?.ready && !stand.hero.performing ? 'win' : undefined,
        ...beat,
      })
      stand.hero.root.visible = stand.hero.performed >= 0
      stand.wings.update(dt)
    })
  }

  pick(x: number, y: number, camera: PerspectiveCamera): { index: number; part: Part } | undefined {
    this.ray.setFromCamera(new Vector2(x, y), camera)
    let best: { index: number; part: Part } | undefined,
      depth = Infinity
    this.stands.forEach(({ hero, puddle, spot: { seat } }, index) => {
      if (!seat) return
      const targets = hero.loose ? [hero.model, hero.loose, puddle] : [hero.model, puddle]
      const hit = this.ray.intersectObjects(targets, false)[0]
      if (!hit || hit.distance >= depth) return
      depth = hit.distance
      best = {
        index,
        part: hit.object === puddle ? 'skin' : partAt(hit, hero, seat.fighter, seat.part ?? 'weapon'),
      }
    })
    return best
  }

  private erase(stand: Stand) {
    if (stand.trace) eraseTrace(stand.trace)
    stand.trace = undefined
  }
  leave() {
    for (const stand of this.stands) {
      this.erase(stand)
      stand.wings.clear()
      stand.hero.dispose()
      stand.root.removeFromParent()
      stand.puddle.geometry.dispose()
      stand.burst.geometry.dispose()
      for (const mesh of [stand.puddle, stand.rim, stand.burst])
        (mesh.material as MeshBasicMaterial).dispose()
    }
    this.stands = []
  }
}
