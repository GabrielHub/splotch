// A table to pose a fighter on. Pick who and what they are doing, stop the clock
// anywhere, then drag a glove, a boot, the hips or the head. The rest of the
// body follows through the same reach and the same planted legs the game uses.
import {
  Color,
  Group,
  RenderTarget,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Matrix4,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  SkeletonHelper,
  SphereGeometry,
  Vector2,
  Vector3,
  Plane,
  type Bone,
  type SkinnedMesh,
} from 'three'
import { ENTRANCES, LOSSES, WINS } from '../emotes/moves.ts'
import type { Move } from '../emotes/pose.ts'
import { joints, palm, rivals, type Joint } from '../fighterArt.ts'
import { Hero, loadHeroRoster, type Pose } from '../hero.ts'
import { plant } from '../limbs.ts'
import { canTrace } from '../rays.ts'
import { LEFT, reachFor, RIGHT } from '../reach.ts'
import { lights } from '../stageScene.ts'
import { sunlight } from '../sunlight.ts'
import { aside, type Renderer } from '../passes.ts'
import { SIGNS, type Sign } from '../visor.ts'
import { registerLab } from './registry.ts'

type Rig = Record<Joint, Bone>
type Act = { pose?: Pose; at?: (hero: Hero, t: number) => void; move?: Move }
const once = (when: number, run: (hero: Hero) => void) => (hero: Hero, t: number) => {
  if (Math.abs(t - when) < 1 / 120) run(hero)
}
const ground = () => 0
const ACTS: Record<string, Act> = {
  Stand: {},
  Run: { pose: { vx: 0, vz: 5 } },
  Sidestep: { pose: { vx: 4, vz: 0 } },
  'Wind up': { pose: { charge: 1 } },
  Swing: { at: once(0.2, (h) => h.attack(false)) },
  'Heavy swing': { at: once(0.2, (h) => h.attack(true)) },
  Dash: { pose: { dash: 1, vz: 7, vx: 0 } },
  Struck: { at: once(0.2, (h) => h.buffet(0.7, 0.7, 7)) },
  Knockout: { at: once(0.2, (h) => h.fall(3, 1, 5, ground)) },
  Win: { pose: { mood: 'win' } },
  Lose: { pose: { mood: 'lose' } },
}
for (const move of [...WINS, ...LOSSES, ...Object.values(ENTRANCES).flat()]) ACTS[move.name] = { move }

const WHO: Record<string, { role: string; kind?: string; weapon?: number }> = {
  Mage: { role: 'mage' },
  'Mage, brush staff': { role: 'mage', weapon: 1 },
  Warrior: { role: 'warrior' },
  Ranger: { role: 'ranger' },
  ...Object.fromEntries(Object.keys(rivals).map((kind) => [kind, { role: 'fighter', kind }])),
}
const HANDLES = ['handL', 'handR', 'footL', 'footR', 'hips', 'head'] as const
type Handle = (typeof HANDLES)[number]
const PX = 1 / 375
const grip = { L: palm.handL.clone().multiplyScalar(PX), R: palm.handR.clone().multiplyScalar(PX) }

const m = new Matrix4(),
  back = new Quaternion(),
  way = new Vector3(),
  spot = new Vector3()

// A row of pixels comes back in steps of 64.
const WIDE = 832,
  TALL = 956

class PoseTable {
  readonly root = document.createElement('div')
  private readonly canvas = document.createElement('canvas')
  private readonly renderer: Renderer
  // Drawn off to the side by the game's own renderer. A second one would build
  // every shader again and quarrel over the pictures they share.
  private readonly sheet = new RenderTarget(WIDE, TALL, { stencilBuffer: true, samples: 4 })
  private reading = false
  private stale = false
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 60)
  private readonly turntable = new Group()
  private readonly balls = {} as Record<Handle, Mesh>
  // Where each handle has been dragged to, in the fighter's own space.
  private readonly edits = new Map<Handle, Vector3>()
  private hero?: Hero
  private bones?: SkeletonHelper
  private held?: Handle
  private playing = false
  private time = 0.6
  private who = 'Mage'
  private act = 'Stand'
  private face?: Sign
  private drawn = false
  private last = 0

  constructor(renderer: Renderer) {
    this.renderer = renderer
    const { root, canvas } = this
    canvas.width = WIDE
    canvas.height = TALL
    // The fallback reads a picture from the bottom up.
    if (!canTrace(renderer)) canvas.style.transform = 'scaleY(-1)'
    root.id = 'lab-pose'
    root.innerHTML = `<div class="lab-head"><b>Pose</b><span>Drag a dot. Drag the paper to turn.</span><button type="button" data-pose="close" aria-label="Close pose view">×</button></div>
      <div class="lab-row"><select data-pose="who" aria-label="who">${Object.keys(WHO).map(option).join('')}</select><select data-pose="act" aria-label="doing">${Object.keys(ACTS).map(option).join('')}</select><select data-pose="face" aria-label="face">${['Own face', ...SIGNS].map(option).join('')}</select></div>
      <div class="lab-row"><button type="button" data-pose="play">Play</button><input data-pose="time" aria-label="time" type="range" min="0" max="4" step="0.0166" value="${this.time}"><span data-pose="clock"></span></div>
      <div class="lab-row"><button type="button" data-pose="bones">Bones</button><button type="button" data-pose="reset">Let go</button><button type="button" data-pose="copy">Copy</button></div>`
    root.insertBefore(canvas, root.children[1])
    document.body.append(root)
    root.addEventListener('keydown', (e) => e.stopPropagation())
    root.addEventListener('click', (e) => this.press((e.target as HTMLElement).dataset.pose))
    root.addEventListener('input', (e) => {
      const { dataset, value } = e.target as HTMLInputElement
      if (dataset.pose === 'time') this.time = Number(value)
      if (dataset.pose === 'act') this.act = value
      if (dataset.pose === 'who') this.dress(value)
      if (dataset.pose === 'face') this.face = SIGNS.find((sign) => sign === value)
      // Another face is no reason to let go of the pose.
      if (dataset.pose !== 'face') this.edits.clear()
      this.pose()
    })
    canvas.addEventListener('pointerdown', (e) => this.grab(e))
    canvas.addEventListener('pointermove', (e) => this.drag(e))
    for (const name of ['pointerup', 'pointercancel'])
      canvas.addEventListener(name, () => (this.held = undefined))
  }

  async open() {
    this.root.hidden = false
    if (this.drawn) return this.tick()
    await loadHeroRoster()
    const { scene, camera, turntable } = this
    camera.aspect = WIDE / TALL
    camera.position.set(0, 1.7, 6.6)
    camera.lookAt(0, 0.95, 0)
    camera.updateProjectionMatrix()
    scene.background = new Color(0xefe7de)
    const light = lights('menu')
    const floor = new Mesh(new PlaneGeometry(30, 30), new MeshLambertMaterial({ color: 0xe2d8d0 }))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(...light.all, light.sun.target, floor, turntable)
    for (const name of HANDLES) {
      const color = name === 'head' ? 0x19b7ff : name === 'hips' ? 0xffc400 : 0xff2d62
      const ball = new Mesh(
        new SphereGeometry(0.055, 12, 8),
        new MeshBasicMaterial({ color, depthTest: false, transparent: true }),
      )
      ball.renderOrder = 50
      this.balls[name] = ball
      turntable.add(ball)
    }
    turntable.rotation.y = 0.5
    this.drawn = true
    this.dress(this.who)
    this.pose()
    this.tick()
  }
  // Runs for as long as the view is open.
  private tick = (now = 0) => {
    if (this.root.hidden) return void (this.last = 0)
    requestAnimationFrame(this.tick)
    const dt = this.last && now ? Math.min(0.05, (now - this.last) / 1000) : 0
    this.last = now
    if (!this.playing) return
    this.time = (this.time + dt) % 4
    this.pose()
  }
  close() {
    this.root.hidden = true
    this.playing = false
  }

  private press(name?: string) {
    if (name === 'close') this.close()
    if (name === 'play') {
      this.playing = !this.playing
      this.edits.clear()
    }
    if (name === 'bones') this.bones!.visible = !this.bones!.visible
    if (name === 'reset') this.edits.clear()
    if (name === 'copy') {
      const text = JSON.stringify(this.read())
      console.log(text)
      void navigator.clipboard?.writeText(text).catch(() => {})
    }
    if (name && name !== 'close') this.pose()
  }

  private dress(who: string) {
    this.who = who
    this.hero?.dispose()
    this.bones?.removeFromParent()
    this.hero = new Hero({ skin: 0, ...WHO[who] })
    this.turntable.add(this.hero.root)
    const shown = this.bones?.visible ?? false
    this.bones = new SkeletonHelper(this.hero.root)
    this.bones.visible = shown
    const line = this.bones.material as MeshBasicMaterial
    Object.assign(line, { depthTest: false, toneMapped: false })
    this.scene.add(this.bones)
  }

  private get rig() {
    const { bones } = (this.hero!.model as SkinnedMesh).skeleton
    return Object.fromEntries(joints.map((name, i) => [name, bones[i]])) as Rig
  }
  // The turns of every joint, as [x, y, z] in degrees.
  read() {
    const { rig } = this
    return Object.fromEntries(
      joints
        .map(
          (name) =>
            [
              name,
              rig[name].rotation
                .toArray()
                .slice(0, 3)
                .map((a) => Math.round(((a as number) * 1800) / Math.PI) / 10),
            ] as const,
        )
        .filter(([, angles]) => angles.some((a) => a !== 0)),
    )
  }

  // Play the move from the start to where the clock stands, then lay the
  // dragged handles over it. Nothing is kept, so nothing can drift.
  private pose() {
    const hero = this.hero!
    const { pose = {}, at, move } = ACTS[this.act]
    hero.reset()
    if (move) hero.perform(move, true)
    for (let t = 0; t <= this.time + 1e-6; t += 1 / 60) {
      at?.(hero, t)
      hero.animate(1 / 60, { ground, menu: !!move, ...pose })
    }
    this.solve()
    if (this.face)
      for (const name of ['eyes', ...SIGNS] as const)
        this.rig[name].scale.setScalar(name === this.face ? 1 : 1e-4)
    this.place()
    this.draw()
    const clock = this.root.querySelector<HTMLElement>('[data-pose="clock"]')!
    clock.textContent = this.time.toFixed(2)
    this.root.querySelector<HTMLInputElement>('[data-pose="time"]')!.value = String(this.time)
    this.root.querySelector('[data-pose="play"]')!.setAttribute('aria-pressed', String(this.playing))
  }

  private solve() {
    const { rig, edits } = this
    const hips = edits.get('hips')
    const at = { L: this.where('footL'), R: this.where('footR') }
    if (hips) {
      const move = hips.clone().sub(this.where('hips'))
      for (const name of ['chest', 'thighL', 'thighR'] as const) rig[name].position.add(move)
    }
    for (const side of ['L', 'R'] as const) {
      const foot = edits.get(`foot${side}`)
      if (foot || hips)
        plant(
          rig[`thigh${side}`],
          rig[`shin${side}`],
          rig[`foot${side}`],
          (foot ?? at[side]).clone(),
          side === 'L' ? 0.06 : -0.06,
          0,
        )
      const hand = edits.get(`hand${side}`)
      if (hand) reachFor(rig, side === 'L' ? LEFT : RIGHT, grip[side], hand, 14)
    }
    const gaze = edits.get('head')
    if (!gaze) return
    const { head } = rig
    this.space(head.parent as Bone, m)
    back.setFromRotationMatrix(m).invert()
    way.copy(gaze).sub(spot.copy(head.position).applyMatrix4(m)).applyQuaternion(back).normalize()
    head.quaternion.setFromUnitVectors(spot.set(0, 0.12, 1).normalize(), way)
  }

  // From a joint to the space the fighter stands in.
  private space(bone: Bone, out: Matrix4) {
    this.hero!.root.updateMatrixWorld(true)
    return out.copy(this.hero!.root.matrixWorld).invert().multiply(bone.matrixWorld)
  }
  private where(name: Handle) {
    const { rig } = this
    const at = new Vector3()
    if (name === 'hips') return at.setFromMatrixPosition(this.space(rig.chest, m))
    if (name === 'head') return at.set(0, 0.24, 0.9).applyMatrix4(this.space(rig.head, m))
    if (name === 'handL' || name === 'handR')
      return at.copy(grip[name === 'handL' ? 'L' : 'R']).applyMatrix4(this.space(rig[name], m))
    return at.setFromMatrixPosition(this.space(rig[name], m))
  }
  private place() {
    const free = !this.playing && this.act !== 'Knockout'
    for (const name of HANDLES) {
      this.balls[name].visible = free
      this.balls[name].position.copy(this.where(name))
    }
  }
  private draw() {
    // One picture at a time. If the pose moves on meanwhile, draw it again.
    if (this.reading) return void (this.stale = true)
    this.stale = false
    this.reading = true
    const { renderer, sheet, scene, camera } = this
    this.bones!.updateMatrixWorld(true)
    // It stands in the studio, not in the shade of the court.
    const { veil } = sunlight
    const shade = veil.value
    veil.value = 0
    aside(renderer, true, () => {
      renderer.setRenderTarget(sheet)
      renderer.render(scene, camera)
    })
    veil.value = shade
    void renderer
      .readRenderTargetPixelsAsync(sheet, 0, 0, WIDE, TALL)
      .then((pixels) => {
        const g = this.canvas.getContext('2d')!
        g.putImageData(
          new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer, 0, WIDE * TALL * 4), WIDE, TALL),
          0,
          0,
        )
      })
      .catch((e: Error) => console.warn('No picture of the pose', e.message))
      .finally(() => {
        this.reading = false
        if (this.stale) this.draw()
      })
  }

  private point(e: PointerEvent) {
    const box = this.canvas.getBoundingClientRect()
    return new Vector2(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      1 - ((e.clientY - box.top) / box.height) * 2,
    )
  }
  private grab(e: PointerEvent) {
    this.canvas.setPointerCapture(e.pointerId)
    const p = this.point(e)
    let near = 0.09
    this.held = undefined
    for (const name of HANDLES) {
      if (!this.balls[name].visible) continue
      this.balls[name].getWorldPosition(spot).project(this.camera)
      const far = Math.hypot(spot.x - p.x, spot.y - p.y)
      if (far < near) [near, this.held] = [far, name]
    }
  }
  private drag(e: PointerEvent) {
    if (!e.buttons) return
    if (!this.held) {
      this.turntable.rotation.y += e.movementX * 0.012
      return this.pose()
    }
    // Along the plane that faces the camera, through where the handle is now.
    const ball = this.balls[this.held]
    const ray = new Raycaster()
    ray.setFromCamera(this.point(e), this.camera)
    const plane = new Plane().setFromNormalAndCoplanarPoint(
      this.camera.getWorldDirection(new Vector3()).negate(),
      ball.getWorldPosition(new Vector3()),
    )
    const to = ray.ray.intersectPlane(plane, new Vector3())
    if (!to) return
    this.edits.set(this.held, this.turntable.worldToLocal(to))
    this.pose()
  }
}
const option = (name: string) => `<option>${name}</option>`

let table: PoseTable | undefined
registerLab({
  id: 'pose.open',
  group: 'Pose',
  label: 'Pose view',
  pressed: () => !!table && !table.root.hidden,
  run: async (lab) => {
    if (table && !table.root.hidden) return table.close()
    table ??= new PoseTable(lab.renderer())
    await table.open()
  },
})
