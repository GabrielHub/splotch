// A person two metres tall and a rod marked every quarter of a metre, to set
// down beside scenery that has no size of its own.
import { DoubleSide, Group, Mesh, MeshBasicMaterial, type BufferGeometry } from 'three'
import { attribute, vec3 } from 'three/tsl'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { ground } from '../collision.ts'
import { broken, type Block, type Point } from '../model.ts'
import { Sculpt } from '../stands.ts'
import { activeIn, layout } from '../terrain.ts'
import type { LabApi } from './index.ts'
import { registerLab } from './registry.ts'

export const TALL = 2
export function person() {
  const m = new Sculpt()
  for (const s of [-1, 1]) {
    m.brick(s * 0.13, 0, 0, 0.18, 0.92, 0.2, 60, 0.03)
    m.brick(s * 0.34, 0.86, 0, 0.13, 0.68, 0.16, 90, 0.03)
  }
  m.brick(0, 0.9, 0, 0.5, 0.68, 0.26, 40, 0.05)
  m.brick(0, 1.58, 0, 0.12, 0.1, 0.12, 60)
  m.brick(0, 1.68, 0, 0.28, 0.32, 0.28, 90, 0.06)
  for (let i = 0; i < 8; i++) m.brick(0.72, i * 0.25, 0, 0.09, 0.25, 0.09, i % 2 ? 255 : 10)
  return m.geometry()
}

const plain = new MeshBasicNodeMaterial({ fog: false, side: DoubleSide })
plain.colorNode = vec3(attribute('finish', 'vec3').x) as never
const rim = new MeshBasicMaterial({ color: 0xff2fb0, fog: false, depthWrite: false })
let shape: BufferGeometry | undefined

// How big the nearest thing on the court is, in metres.
function nearest(lab: LabApi, p: Point) {
  const game = lab.game!
  const map = layout(game)
  const standing = map.structures.filter((b) => !broken(game, b) && activeIn(game, map.blocks, b))
  const far = (b: Block) => Math.hypot(b.x - p.x, b.z - p.z)
  return standing.toSorted((a, b) => far(a) - far(b))[0] as Block | undefined
}

const placed: Group[] = []
export function setDown(lab: LabApi, where: string) {
  const { game, world } = lab
  const me = game?.actors.find((a) => a.kind === 'player')
  if (!game || !me) throw new Error('No local match')
  const b = nearest(lab, me)
  let at: Point = { x: me.x + 1.3, z: me.z }
  if (where === 'nearest piece' && b) {
    // In front of it, on the side the camera sees.
    const out = Math.abs(Math.cos(b.yaw)) * (b.d / 2) + Math.abs(Math.sin(b.yaw)) * (b.w / 2)
    at = { x: b.x, z: b.z + out + 0.5 }
  }
  shape ??= person()
  const figure = new Group()
  // A bright edge keeps it from being taken for part of the scene.
  const edge = new Mesh(shape, rim)
  edge.scale.set(1.14, 1.02, 1.3)
  edge.position.y = -0.02
  edge.renderOrder = 8
  const body = new Mesh(shape, plain)
  body.renderOrder = 8.1
  figure.add(edge, body)
  figure.position.set(at.x, ground(game, at), at.z)
  world.court.scene.add(figure)
  placed.push(figure)
  return b && where === 'nearest piece' ? `${b.kind} ${b.w} × ${b.d} × ${b.h} m` : 'Two metres tall'
}
export function clearAway() {
  for (const f of placed.splice(0)) f.removeFromParent()
}

registerLab(
  {
    id: 'figure.put',
    group: 'Two metre figure',
    label: 'Set down',
    args: [{ type: 'choice', label: 'where', options: () => ['beside me', 'nearest piece'] }],
    run: (lab, [where]) => setDown(lab, where),
  },
  { id: 'figure.clear', group: 'Two metre figure', label: 'Clear away', run: clearAway },
)
