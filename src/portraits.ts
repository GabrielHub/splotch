import { DirectionalLight, HemisphereLight, OrthographicCamera, Scene, Vector4 } from 'three'
import { Hero } from './hero'
import { onPage } from './picture.ts'
import { compiled, type Renderer } from './passes.ts'
import { skyLevels } from './skyLight'
import { spellLevel } from './spellMap'
import { sunlight } from './sunlight.ts'

const crew = {
  Rook: { role: 'warrior', skin: 1, avatar: 1, face: 1, gear: 1, accessory: 1 },
  Pulse: { role: 'mage', skin: 0, avatar: 0, face: 0, gear: 0, accessory: 0 },
  Jinx: { role: 'ranger', skin: 2, avatar: 2, face: 0, gear: 2, accessory: 1 },
}
export type Speaker = keyof typeof crew
export const speakers = Object.keys(crew) as Speaker[]
const faces = new Map<Speaker, string>()

function studio() {
  const scene = new Scene()
  const r = 0.72
  const camera = new OrthographicCamera(-r, r, r, -r, 0.1, 10)
  camera.position.set(0, 1.37, 4)
  const key = new DirectionalLight(0xfff8ed, 2.3)
  key.position.set(-3, 5, 5)
  scene.add(key, new HemisphereLight(0xffffff, 0xe8dbe6, 1.6))
  return { scene, camera }
}

// Portraits have their own lights, so they need their own ink program. Three
// drops a program with its last material. This model keeps it for the session.
let sitter: Hero | undefined
export function warmPortraits(renderer: Renderer) {
  if (sitter) return Promise.resolve()
  const { scene, camera } = studio()
  sitter = new Hero(crew.Pulse)
  scene.add(sitter.root)
  return compiled(renderer, scene, camera)
}

// Draw a shipped model just before the arena draws over it.
function portrait(renderer: Renderer, name: Speaker) {
  const { scene, camera } = studio()
  const canvas = document.createElement('canvas')
  const size =
    (canvas.width =
    canvas.height =
      Math.min(256, renderer.domElement.width, renderer.domElement.height))
  const old = renderer.getViewport(new Vector4())
  // The renderer drops what is left of a pixel, so leave it a little to drop.
  const side = (size + 0.01) / renderer.getPixelRatio()
  renderer.setViewport(0, 0, side, side)
  const hero = new Hero(crew[name])
  // A sitter stands in the studio, not in the shade of the court.
  const court = [sunlight.veil, spellLevel, ...skyLevels]
  const was = court.map((u) => u.value)
  for (const u of court) u.value = 0
  try {
    hero.root.rotation.y = name === 'Pulse' ? -0.26 : 0.34
    hero.animate(0.05, { menu: true })
    scene.add(hero.root)
    renderer.render(scene, camera)
    // The canvas keeps its picture until this task ends, so copy it right away.
    canvas.getContext('2d')!.drawImage(renderer.domElement, 0, 0, size, size, 0, 0, size, size)
    return canvas
  } finally {
    court.forEach((u, i) => (u.value = was[i]))
    hero.dispose()
    renderer.setViewport(old)
  }
}

// A speaker's face as an image address, captured once.
export function face(renderer: Renderer, name: Speaker) {
  let url = faces.get(name)
  if (!url) faces.set(name, (url = onPage(() => portrait(renderer, name)).toDataURL()))
  return url
}
