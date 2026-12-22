import {
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  Scene,
  Vector4,
  type WebGLRenderer,
} from 'three'
import { Carved } from './carved'
import { isBoss, type BossKind } from './enemies'
import { Hero } from './hero'
import { carved } from './puppets'
import { sunlight } from './sunlight.ts'

const crew = {
  Rook: { role: 'warrior', skin: 1, avatar: 1, face: 1, gear: 1, accessory: 1 },
  Pulse: { role: 'mage', skin: 0, avatar: 0, face: 0, gear: 0, accessory: 0 },
  Jinx: { role: 'ranger', skin: 2, avatar: 2, face: 0, gear: 2, accessory: 1 },
}
export type Speaker = keyof typeof crew
export const speakers = Object.keys(crew) as Speaker[]
const faces = new Map<Speaker, string>()

function studio(boss: boolean) {
  const scene = new Scene()
  const r = boss ? 1.45 : 0.72
  const camera = new OrthographicCamera(-r, r, r, -r, 0.1, 10)
  camera.position.set(0, boss ? 1.15 : 1.37, 4)
  const key = new DirectionalLight(0xfff8ed, 2.3)
  key.position.set(-3, 5, 5)
  scene.add(key, new HemisphereLight(0xffffff, 0xe8dbe6, 1.6))
  return { scene, camera }
}

// Portraits have their own lights, so they need their own ink program. Three
// drops a program with its last material. This model keeps it for the session.
let sitter: Hero | undefined
export function warmPortraits(renderer: WebGLRenderer) {
  if (sitter) return Promise.resolve()
  const { scene, camera } = studio(false)
  sitter = new Hero(crew.Pulse)
  scene.add(sitter.root)
  return renderer.compileAsync(scene, camera)
}

// Draw a shipped model just before the arena draws over it.
export function portrait(renderer: WebGLRenderer, name: Speaker | BossKind) {
  const boss = isBoss(name)
  const { scene, camera } = studio(boss)
  const canvas = document.createElement('canvas')
  const size =
    (canvas.width =
    canvas.height =
      Math.min(boss ? 960 : 256, renderer.domElement.width, renderer.domElement.height))
  const old = renderer.getViewport(new Vector4())
  renderer.setViewport(0, 0, size / renderer.getPixelRatio(), size / renderer.getPixelRatio())
  const hero = boss ? carved(name)! : new Hero(crew[name])
  // A sitter stands in the studio, not in the shade of the court.
  const { veil } = sunlight
  const shade = veil.value
  veil.value = 0
  try {
    if (hero instanceof Carved) hero.portrait()
    else {
      hero.root.rotation.y = name === 'Pulse' ? -0.26 : 0.34
      hero.animate(0.05, { menu: true })
    }
    scene.add(hero.root)
    renderer.render(scene, camera)
    canvas
      .getContext('2d')!
      .drawImage(renderer.domElement, 0, renderer.domElement.height - size, size, size, 0, 0, size, size)
    return canvas
  } finally {
    veil.value = shade
    hero.dispose()
    renderer.setViewport(old)
  }
}

// A speaker's face as an image address, captured once.
export function face(renderer: WebGLRenderer, name: Speaker) {
  let url = faces.get(name)
  if (!url) faces.set(name, (url = portrait(renderer, name).toDataURL()))
  return url
}
