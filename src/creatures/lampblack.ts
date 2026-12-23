// Lampblack, who puts the lamps out, and the moths that come to help.
import { Carving, fang, ink, iron, light, scale, shell } from '../beasts'
import type { Inks, Rig } from '../carved'
import type { Pose } from '../hero'
import { brightness } from '../lampLight'
import type { Actor } from '../model'
import { AIM, CAUGHT, GULP, LAMPBLACK, LUNGE, SMOTHER } from '../systems/bosses/lampblack'
import { Creature, toward } from './creature'

const sides = [-1, 1]
const inks = {
  lampblack: [0x3d3448, 0x1a1522, 0xffc25a],
  moth: [0xd9c7a4, 0x6a5870, 0xffd98a],
} satisfies Record<string, Inks>

// Whoever keeps the lamps, and scrapes the black off their glass for ink. A
// stooped coat of soot with a snuffer on a long pole. Its hood is a snuffer too.
function lampblack(m: Carving) {
  m.joint('body', [0, 0.3, 0])
  m.lathe(
    shell,
    [
      [0, 0.5],
      [0.05, 0.78],
      [0.45, 0.62],
      [0.95, 0.46],
      [1.3, 0.5],
      [1.48, 0.34],
      [1.52, 0],
    ],
    11,
  )
  for (let i = 0; i < 11; i++) {
    // Rags, each burned to its own length.
    const a = (i * Math.PI * 2) / 11
    const s = Math.sin(a),
      c = Math.cos(a)
    const drop = 0.1 + 0.12 * ((i * 4) % 3)
    m.blade(
      i % 2 ? scale : shell,
      [s * 0.46, 1.36, c * 0.46],
      [s * 0.7 + c * 0.2, 0.42, c * 0.7 - s * 0.2],
      [s * (0.98 + drop), 0.02 + drop, c * (0.98 + drop)],
      [s * 0.7 - c * 0.2, 0.42, c * 0.7 + s * 0.2],
    )
  }
  // Scraps of wick at its belt, and a tin for what it scrapes off.
  for (let i = 0; i < 4; i++)
    m.horn(iron, [-0.3 + i * 0.13, 0.86, 0.5, 0.035], [-0.31 + i * 0.13, 0.56 - 0.05 * (i % 2), 0.62, 0.03])
  m.block(iron, [-0.52, 0.72, 0.28], [0.26, 0.32, 0.22], -0.7)
  m.joint('mask', [0, 1.4, 0.16])
  // The hood: a wide brim that runs back to a bent point.
  m.horn(
    shell,
    [0, 1.6, 0.52, 0.42],
    [0, 1.76, 0.2, 0.47],
    [0, 2.02, -0.16, 0.34],
    [0, 2.28, -0.5, 0.17],
    [0, 2.26, -0.86, 0],
  )
  m.gem(ink, 0, 1.6, 0.53, 0.37, 0.36, 0.1, 12)
  for (const s of sides) m.gem(light, s * 0.15, 1.66, 0.61, 0.085, 0.1, 0.05, 9)
  m.gem(iron, 0, 2.03, 0.36, 0.09, 0.12, 0.05, 6)
  m.joint('arm', [-0.42, 1.24, 0.1])
  m.horn(shell, [-0.38, 1.26, 0.08, 0.17], [-0.8, 0.98, 0.26, 0.15], [-0.78, 0.76, 0.6, 0.18])
  for (let i = 0; i < 3; i++)
    m.horn(
      scale,
      [-0.86 + i * 0.09, 0.74, 0.7, 0.05],
      [-0.9 + i * 0.13, 0.66, 0.96, 0.042],
      [-0.88 + i * 0.12, 0.5, 1.12, 0],
    )
  m.joint('pole', [0.5, 1.22, 0.3])
  m.horn(shell, [0.4, 1.28, 0.06, 0.17], [0.78, 1.1, 0.16, 0.15], [0.62, 1.2, 0.46, 0.17])
  m.gem(scale, 0.58, 1.22, 0.52, 0.12, 0.13, 0.12, 7)
  m.horn(
    iron,
    [0.6, 0.05, 0.44, 0.04],
    [0.58, 1.2, 0.56, 0.045],
    [0.56, 2.44, 0.5, 0.045],
    [0.56, 2.72, 0.7, 0.05],
    [0.56, 2.66, 1.02, 0.045],
  )
  // The snuffer hangs from the crook, mouth down.
  m.horn(
    iron,
    [0.56, 2.66, 1.02, 0.03],
    [0.56, 2.5, 1.02, 0.14],
    [0.56, 2.06, 1.02, 0.42],
    [0.56, 1.98, 1.02, 0.48],
  )
  m.gem(ink, 0.56, 1.98, 1.02, 0.4, 0.05, 0.4, 10)
}

// A moth the size of a terrier, furred with dust. The eyes on its wings catch
// the light it has come to put out.
function moth(m: Carving) {
  m.joint('body', [0, 0.95, 0])
  m.gem(shell, 0, 0.98, 0.08, 0.24, 0.24, 0.3, 9)
  m.horn(scale, [0, 0.96, -0.1, 0.19], [0, 0.88, -0.42, 0.16], [0, 0.78, -0.72, 0.03])
  m.gem(fang, 0, 1.06, 0.2, 0.26, 0.19, 0.16, 10)
  m.gem(scale, 0, 1.02, 0.42, 0.17, 0.16, 0.14, 8)
  for (const s of sides) {
    m.gem(ink, s * 0.12, 1.06, 0.5, 0.085, 0.1, 0.07, 7)
    m.gem(light, s * 0.13, 1.08, 0.55, 0.045, 0.05, 0.04, 6)
    // Feathered antennae.
    m.horn(fang, [s * 0.07, 1.16, 0.44, 0.03], [s * 0.24, 1.46, 0.6, 0.026], [s * 0.42, 1.62, 0.72, 0])
    for (let i = 0; i < 3; i++)
      m.blade(
        fang,
        [s * (0.14 + i * 0.08), 1.3 + i * 0.09, 0.52 + i * 0.05],
        [s * (0.3 + i * 0.07), 1.27 + i * 0.09, 0.56 + i * 0.05],
        [s * (0.36 + i * 0.07), 1.2 + i * 0.09, 0.58 + i * 0.05],
        [s * (0.2 + i * 0.07), 1.22 + i * 0.09, 0.54 + i * 0.05],
      )
  }
  for (const s of sides) {
    m.joint('wing' + s, [s * 0.16, 1.06, 0.08])
    m.blade(
      shell,
      [s * 0.14, 1.06, 0.22],
      [s * 0.86, 1.16, 0.52],
      [s * 1.22, 1.12, 0.1],
      [s * 0.2, 1.04, -0.12],
    )
    m.blade(
      scale,
      [s * 0.86, 1.17, 0.5],
      [s * 1.3, 1.16, 0.4],
      [s * 1.36, 1.1, -0.02],
      [s * 1.12, 1.13, 0.14],
    )
    m.gem(ink, s * 0.78, 1.17, 0.2, 0.17, 0.05, 0.17, 9)
    m.gem(light, s * 0.78, 1.2, 0.2, 0.09, 0.04, 0.09, 8)
    m.joint('tail' + s, [s * 0.14, 1, -0.08])
    m.blade(
      scale,
      [s * 0.12, 1.02, 0],
      [s * 0.92, 1.02, -0.12],
      [s * 0.78, 0.94, -0.66],
      [s * 0.14, 0.98, -0.26],
    )
    m.blade(
      shell,
      [s * 0.7, 1.03, -0.2],
      [s * 0.94, 1.02, -0.16],
      [s * 0.82, 0.93, -0.72],
      [s * 0.58, 0.97, -0.5],
    )
  }
}

const cut = (carve: (m: Carving) => void) => {
  const m = new Carving()
  carve(m)
  return m.finish()
}
let keeper: ReturnType<typeof cut> | undefined
let wings: ReturnType<typeof cut> | undefined

export class Lampblack extends Creature {
  // How far it has crouched to spring, and leaned over a lamp.
  private low = 0
  private over = 0
  constructor() {
    super(inks.lampblack, (keeper ??= cut(lampblack)))
    this.animate(0)
  }
  // It leans on its pole and creeps. In the dark only its eyes are drawn.
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    this.relax()
    this.art.effects.palette.value[light].set(inks.lampblack[2]).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    const k = rig ? undefined : actor?.lampblack
    const caught = rig ? rig.limp : k?.state === CAUGHT ? 1 : 0
    const over = k?.state === SMOTHER ? 1 : 0
    const low = rig ? rig.fold : k?.state === LUNGE ? 1 : k?.state === AIM ? 0.55 : 0
    const draw = k?.state === GULP ? 1 : 0
    const run = Math.min(1, (pose.speed ?? 0) * 0.3)
    this.bare(!!caught)
    if (caught) this.clean(0.25)
    // Its snuffer held high, and the blow as it comes down.
    const raised = rig?.roar ?? 0,
      struck = rig?.land ?? 0
    const quick = toward(12, dt)
    this.low += (low - this.low) * quick
    this.over += (over - this.over) * toward(over ? 7 : 16, dt)
    const { body, mask, arm, pole } = this.bone
    const creep = Math.sin(t * (2 + 5 * run))
    this.skin.position.y = 0.05 * creep * (1 - caught)
    this.skin.rotation.x = 0.14 + 0.62 * this.low - 0.42 * caught - 0.2 * draw - 0.25 * (pose.hit ?? 0)
    this.skin.rotation.z = 0.05 * creep * run + 0.06 * caught * Math.sin(t * 19)
    body.rotation.y = 0.08 * Math.sin(t * 1.3)
    mask.rotation.x = -0.12 + 0.05 * Math.sin(t * 1.7) - 0.4 * this.low + 0.3 * over - 0.35 * draw
    mask.rotation.z = 0.12 * Math.sin(t * 0.8) + 0.2 * caught * Math.sin(t * 13)
    arm.rotation.x =
      -0.2 * creep * run - 0.9 * this.low - 1.5 * caught - 1.1 * draw - 1.3 * raised + 0.35 * struck
    // The pole swings out over the lamp, slides down, and drops at the last.
    const f = over ? Math.min(1, Math.max(0, 1 - k!.clock / LAMPBLACK.smother.seconds)) : 0
    pole.rotation.x = 0.1 * this.over + 1.25 * this.low - 0.7 * caught
    pole.rotation.z = -0.5 * caught
    pole.position.y += 0.45 * raised - 0.25 * struck - this.over * (0.5 * f + 0.5 * f ** 8)
    if (pose.menu) pole.rotation.x = 0.1
    const near = caught || pose.menu || !actor ? 1 : brightness(actor.x, actor.z)
    this.trace(Math.min(1, near * 1.6))
    this.art.effects.power.value = caught * (0.16 + 0.1 * Math.sin(t * 11)) + 1.4 * (rig?.heat ?? 0)
    this.art.effects.pigment.value.set(0xffb347)
    this.sink(fall)
  }
}

export class Moth extends Creature {
  constructor() {
    super(inks.moth, (wings ??= cut(moth)))
    this.art.effects.grain.value = 40
    this.animate(0)
  }
  animate(dt: number, pose: Pose = {}, actor?: Actor, rig?: Rig) {
    const fall = this.begin(dt, pose, rig)
    const t = this.clock
    this.relax()
    this.art.effects.palette.value[light].set(inks.moth[2]).multiplyScalar((1 - fall) * (rig?.lamp ?? 1))
    const phase = actor ? Number(actor.id.slice(4)) * 1.7 : 0
    const smother = actor?.windup && actor.attack === 'heavy' ? 1 : 0
    const bite = actor?.windup && !smother ? actor.charge : 0
    const beat = Math.sin(t * (smother ? 34 : 19) + phase)
    this.skin.position.y = 0.34 + 0.13 * Math.sin(t * 3.7 + phase) + 0.05 * beat + 0.75 * smother + 0.2 * bite
    this.skin.position.x = 0.12 * Math.sin(t * 2.9 + phase * 2)
    this.skin.rotation.x = -0.12 + 0.12 * Math.min(1, pose.speed ?? 0) + 0.5 * smother - 0.5 * bite
    this.skin.rotation.z = 0.12 * Math.sin(t * 2.3 + phase) + 0.3 * (pose.hit ?? 0)
    for (const s of sides) {
      this.bone['wing' + s].rotation.z = s * (0.2 + 0.72 * beat)
      this.bone['tail' + s].rotation.z = s * (0.1 + 0.5 * Math.sin(t * 19 + phase - 0.7))
    }
    this.sink(fall)
  }
}
