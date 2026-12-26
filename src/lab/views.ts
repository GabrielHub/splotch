// Ways of looking at a stage that show what color hides: its values in gray,
// its shapes in flat black, and how the picture is divided up. Entries at the
// bottom switch them. Nothing here is drawn until one is on.
import type { Object3D } from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { uniform, vec3 } from 'three/tsl'
import { onPage } from '../picture.ts'
import type { World } from '../world.ts'
import { overlay } from './composition.ts'
import type { LabApi } from './index.ts'
import { registerLab } from './registry.ts'

export const VIEWS = ['color', 'gray', 'three values', 'bodies', 'every solid'] as const
export type View = (typeof VIEWS)[number]
let view: View = 'color'

// A picture in flat tones. Three draws everything with the one material, which
// asks for the tone of whatever it is drawing.
const tones = new Map<unknown, number>()
const flat = new MeshBasicNodeMaterial({ fog: false, toneMapped: false })
flat.colorNode = vec3(
  uniform(0).onObjectUpdate((frame) => tones.get((frame as { object: unknown }).object) ?? 0) as never,
) as never
const FLOOR = 1
const BEYOND = 0.55

type Drawn = Object3D & {
  isMesh?: boolean
  material?: { transparent?: boolean; depthWrite?: boolean; colorWrite?: boolean }
}
// What casts a shape, and not a glow, a name or a mark.
const solid = ({ isMesh, material }: Drawn) =>
  !!isMesh && !material?.transparent && material?.depthWrite !== false && material?.colorWrite !== false

// Draw the court as shapes. `body` gives each creature a tone, by its place in
// the cast, and `cover` is the tone of what stands on the floor.
function shapes(world: World, draw: () => void, cover: number, body: (i: number) => number = () => 0) {
  const { scene } = world.court
  const { arena, cast, swarm } = world.match!
  tones.clear()
  ;[...cast.values()].forEach(({ hero }, i) =>
    hero.root.traverse((o: Drawn) => void (solid(o) && tones.set(o, body(i)))),
  )
  tones.set(swarm.root, 0)
  for (const mesh of arena.solids()) tones.set(mesh, cover)
  const hidden: Object3D[] = []
  scene.traverse((o: Drawn) => {
    if (!o.isMesh || tones.has(o)) return
    // The paving is drawn at 2.5 and whatever stands beyond it at 2.55. See floorCast.ts.
    if (o.renderOrder === 2.5) tones.set(o, FLOOR)
    else if (o.renderOrder === 2.55) tones.set(o, BEYOND)
    else if (o.visible) hidden.push(o)
  })
  for (const o of hidden) o.visible = false
  const { background, fog } = scene
  Object.assign(scene, { background: null, fog: null, overrideMaterial: flat })
  const { renderer } = world
  renderer.setClearColor(0xffffff, 1)
  renderer.setClearColor(BEYOND_HEX, 1)
  try {
    draw()
  } finally {
    Object.assign(scene, { background, fog, overrideMaterial: null })
    renderer.setClearColor(0x000000, 0)
    for (const o of hidden) o.visible = true
  }
}
const BEYOND_HEX = 0x010101 * Math.round(BEYOND * 255)

// Stand between the match and its last draw of each frame.
let watching: World | undefined
let after: ((draw: () => void) => void)[] = []
function watch(world: World) {
  if (watching === world) return
  watching = world
  const { renderer } = world
  const real = renderer.render.bind(renderer)
  renderer.render = (scene, camera) => {
    const draw = () => real(scene, camera)
    if (scene !== world.court.scene || camera !== world.camera || renderer.getRenderTarget()) return draw()
    for (const take of after.splice(0)) take(draw)
    if (view === 'bodies' || view === 'every solid') shapes(world, draw, view === 'bodies' ? 0.78 : 0)
    else draw()
  }
}

export function look(world: World, next: View) {
  watch(world)
  view = next
  const { dataset } = document.documentElement
  if (next === 'gray') dataset.labView = 'gray'
  else if (next === 'three values') {
    dataset.labView = 'three'
    if (!document.querySelector('#lab-values')) document.body.insertAdjacentHTML('beforeend', VALUES)
  } else delete dataset.labView
  return next
}
export const looking = () => view

// Weigh the colors as the eye does, then leave dark, middle and light.
const VALUES = `<svg width="0" height="0" style="position:absolute"><filter id="lab-values" color-interpolation-filters="sRGB">
  <feColorMatrix type="matrix" values="${'0.2126 0.7152 0.0722 0 0 '.repeat(3)} 0 0 0 1 0"/>
  <feComponentTransfer>${['R', 'G', 'B'].map((c) => `<feFunc${c} type="discrete" tableValues="0.08 0.5 0.96"/>`).join('')}</feComponentTransfer>
</filter></svg>`

// How far every body stands out from the floor right behind it, measured in the
// picture itself. Each is first drawn in a tone of its own, to know its pixels.
export type Standing = { who: string; body: number; floor: number; apart: number }
const [WIDE, HIGH] = [960, 540]
export function standOut(world: World, names: (id: string) => string) {
  watch(world)
  return new Promise<Standing[]>((done, fail) => {
    // The fight may be drawn to a sheet that can't be read, so draw to the page.
    const measure = (draw: () => void) => {
      const canvas = world.renderer.domElement
      const read = () => {
        const ctx = new OffscreenCanvas(WIDE, HIGH).getContext('2d')!
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(canvas, 0, 0, WIDE, HIGH)
        return ctx.getImageData(0, 0, WIDE, HIGH).data
      }
      const step = 4
      shapes(world, draw, 0.55, (i) => ((i + 1) * step) / 255)
      const mask = read()
      draw()
      const picture = read()
      const luma = (p: number) =>
        (0.2126 * picture[p] + 0.7152 * picture[p + 1] + 0.0722 * picture[p + 2]) / 255
      const rows: Standing[] = []
      for (const [i, id] of [...world.match!.cast.keys()].entries()) {
        const tone = (i + 1) * step
        let [left, top, right, bottom, sum, count] = [WIDE, HIGH, 0, 0, 0, 0]
        for (let y = 0; y < HIGH; y++)
          for (let x = 0; x < WIDE; x++) {
            const p = 4 * (y * WIDE + x)
            if (mask[p] !== tone) continue
            left = Math.min(left, x)
            right = Math.max(right, x)
            top = Math.min(top, y)
            bottom = Math.max(bottom, y)
            sum += luma(p)
            count++
          }
        if (count < 20) continue
        const [pad, body] = [Math.round((right - left) * 0.3) + 4, sum / count]
        let [ground, stones] = [0, 0]
        for (let y = Math.max(0, top - pad); y < Math.min(HIGH, bottom + pad); y++)
          for (let x = Math.max(0, left - pad); x < Math.min(WIDE, right + pad); x++) {
            const p = 4 * (y * WIDE + x)
            if (mask[p] !== 255) continue
            ground += luma(p)
            stones++
          }
        if (!stones) continue
        const floor = ground / stones
        const two = (n: number) => +n.toFixed(2)
        rows.push({
          who: names(id),
          body: two(body),
          floor: two(floor),
          apart: two(Math.abs(body - floor)),
        })
      }
      return rows.toSorted((a, b) => a.apart - b.apart)
    }
    // This runs inside a frame of the match, which has to go on whatever happens.
    after.push((draw) => {
      try {
        done(onPage(() => measure(draw)))
      } catch (error) {
        fail(error)
      }
    })
  })
}

registerLab(
  ...VIEWS.map((name) => ({
    id: 'view.' + name.replace(' ', '-'),
    group: 'View',
    label: name[0].toUpperCase() + name.slice(1),
    pressed: () => view === name,
    run: (lab: LabApi) => look(lab.world, name),
  })),
  {
    id: 'view.lines',
    group: 'View',
    label: 'Thirds, HUD and lines',
    pressed: () => overlay.on,
    run: (lab: LabApi) => overlay.toggle(lab),
  },
  {
    id: 'view.stand-out',
    group: 'View',
    label: 'Who stands out',
    run: async (lab: LabApi) => {
      const rows = await standOut(lab.world, (id) => {
        const a = lab.game?.actors.find((a) => a.id === id)
        return a ? `${a.name} (${a.kind})` : id
      })
      console.table(rows)
      return rows.length ? `Least: ${rows[0].who}, ${rows[0].apart} from the floor` : 'Nobody in view'
    },
  },
) as never
