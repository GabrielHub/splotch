// A sheet of every part the courts are built from, each beside a person two
// metres tall. Look here before cutting a new part: most scenery is an old one
// at another size or angle.
import { Box3, Color, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3, type BufferGeometry } from 'three'
import { floorCards } from '../floorCards.ts'
import { brazier, chapterCover, vessel } from '../stageProps.ts'
import { bumper, flywheel, gate, orrery, parapet, slab, tower } from '../stands.ts'
import { sunlight } from '../sunlight.ts'
import { batch, shaft, stages } from '../surroundings.ts'
import { PLACES } from '../systems/tower.ts'
import { onPage } from '../picture.ts'
import type { World } from '../world.ts'
import { person } from './figure.ts'
import { registerLab } from './registry.ts'

export type Part = { group: string; name: string; make: () => BufferGeometry; kind: number; dye?: string }
export function kitParts(): Part[] {
  const court = 'Every court'
  const parts: Part[] = [
    { group: court, name: 'slab', make: () => slab(false), kind: 0 },
    { group: court, name: 'slab, broken', make: () => slab(true), kind: 0 },
    { group: court, name: 'parapet', make: parapet, kind: 3 },
    { group: court, name: 'gate', make: gate, kind: 2 },
    { group: court, name: 'bumper', make: () => bumper(), kind: 1 },
    { group: court, name: 'brazier', make: brazier, kind: 2.75 },
    { group: court, name: 'shaft, one bay', make: shaft, kind: 4 },
    ...[tower, flywheel, orrery].map((make) => ({ group: court, name: make.name, make, kind: 4 })),
  ]
  // Pages of the top floor borrow from each other. Show a part once.
  const seen = new Set<string>()
  for (const place of PLACES) {
    const dye = floorCards[place].color
    parts.push(
      { group: place, name: 'cover', make: () => chapterCover(place), kind: 1, dye },
      { group: place, name: 'prop', make: () => vessel(place), kind: 2.75, dye },
    )
    for (const { geometry } of stages[place]) {
      // A part made with a choice is written as a call, so read its name there.
      const name =
        /^\w+$/.test(geometry.name) && geometry.name !== 'geometry' ? geometry.name : calls(geometry)
      if (seen.has(name)) continue
      seen.add(name)
      parts.push({ group: place, name, make: geometry, kind: 4, dye })
    }
  }
  return parts
}
const calls = (make: () => unknown) =>
  /(\w+\([^)]*\))/.exec(String(make).replace(/^[^>]*>/, ''))?.[1] ?? 'part'

const [WIDE, HIGH, COLUMNS] = [264, 238, 7]
// Draw each part alone in the court's scene and light, and copy it to the sheet.
export async function kitSheet(world: World, parts = kitParts()) {
  const { renderer, court, match } = world
  const { scene } = court
  const sheet = new OffscreenCanvas(WIDE * COLUMNS, HIGH * Math.ceil(parts.length / COLUMNS))
  const ctx = sheet.getContext('2d')!
  ctx.fillStyle = '#dcdad2'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  const [across, down] = onPage(() => [renderer.domElement.width, renderer.domElement.height])
  const camera = new PerspectiveCamera(16, across / down, 1, 2000)
  const [box, size, middle, tint] = [new Box3(), new Vector3(), new Vector3(), new Color()]
  const man = new Mesh(person(), new MeshBasicMaterial({ color: 0xe0218a }))
  for (const [i, part] of parts.entries()) {
    const shape = part.make()
    const b = batch(shape, part.kind, 1, match!.arena.material)
    b.put(new Mesh(), part.dye ? tint.set(part.dye) : undefined)
    b.flush()
    shape.computeBoundingBox()
    box.copy(shape.boundingBox!).getSize(size)
    man.position.set(box.max.x + 0.5, box.min.y, 0)
    box.expandByPoint(man.position).expandByPoint(middle.copy(man.position).setY(box.min.y + 2))
    box.getCenter(middle)
    const away = (box.getSize(new Vector3()).length() / 2 / Math.tan((camera.fov * Math.PI) / 360)) * 1.02
    camera.position.set(0.5, 0.52, 0.86).normalize().multiplyScalar(away).add(middle)
    camera.lookAt(middle)
    camera.updateMatrixWorld()
    const { children, background, fog } = scene
    const veil = sunlight.veil.value
    scene.children = [...children.filter((o) => 'isLight' in o), b.mesh, man]
    scene.background = tint.set('#dcdad2').convertLinearToSRGB()
    const [near, far] = [fog!, fog!].map(
      (f, k) => (f as unknown as Record<string, number>)[k ? 'far' : 'near'],
    )
    Object.assign(fog!, { near: 1e5, far: 2e5 })
    sunlight.veil.value = 0
    scene.updateMatrixWorld()
    try {
      const [x, y] = [(i % COLUMNS) * WIDE, Math.floor(i / COLUMNS) * HIGH]
      onPage(() => {
        const canvas = renderer.domElement
        renderer.setRenderTarget(null)
        renderer.render(scene, camera)
        const high = Math.min(canvas.height, (canvas.width * (HIGH - 40)) / WIDE)
        const wide = (high * WIDE) / (HIGH - 40)
        const from = [(canvas.width - wide) / 2, (canvas.height - high) / 2, wide, high] as const
        ctx.drawImage(canvas, ...from, x, y, WIDE, HIGH - 40)
      })
      ctx.fillStyle = '#17131f'
      ctx.fillRect(x, y + HIGH - 40, WIDE - 2, 38)
      ctx.fillStyle = '#fff'
      ctx.font = 'bold 13px sans-serif'
      ctx.fillText(part.name, x + 6, y + HIGH - 24)
      ctx.font = '11px sans-serif'
      ctx.fillStyle = part.dye ?? '#bbb'
      const metres = [size.x, size.y, size.z].map((n) => +n.toFixed(1)).join(' × ')
      const faces = (shape.index?.count ?? 0) / 3
      ctx.fillText(`${part.group} · ${metres} m · ${faces} faces`, x + 6, y + HIGH - 8)
    } finally {
      sunlight.veil.value = veil
      Object.assign(fog!, { near, far })
      Object.assign(scene, { children, background })
      b.mesh.dispose()
      shape.dispose()
    }
    // Let the match draw too, or the screen would stand still until the end.
    if (i % 6 === 5) await new Promise((done) => requestAnimationFrame(done))
  }
  man.geometry.dispose()
  return sheet.convertToBlob({ type: 'image/png' })
}

registerLab({
  id: 'kit.sheet',
  group: 'Kit',
  label: 'Sheet of every part',
  run: async (lab) => {
    const url = URL.createObjectURL(await kitSheet(lab.world))
    const link = Object.assign(document.createElement('a'), { href: url, download: 'splotch-kit.png' })
    link.click()
    return `${kitParts().length} parts, saved as splotch-kit.png`
  },
})
