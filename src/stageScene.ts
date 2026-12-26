import { Color, DirectionalLight, Fog, HemisphereLight, PointLight, Scene, type Light } from 'three'
import { lit } from './layers.ts'
import { castFrom } from './passes.ts'
import { shadowEdge } from './printMaterial.ts'
import { SpellShadows } from './rays.ts'

// How each place is lit. A match brings its stages' own light on top of this.
// The menu keeps white paper.
const PLACES = {
  menu: { far: 1, reach: 3.4, bright: 1, bias: 0.002, soft: 5 },
  court: { far: 1.9, reach: 25, bright: 0.72, bias: 0.025, soft: 2.6 },
}

export function lights(place: keyof typeof PLACES) {
  const { far, reach, bright, bias, soft } = PLACES[place]
  const sun = new DirectionalLight()
  const sky = new HemisphereLight()
  const rim = new DirectionalLight(0xfffaff, 0.6)
  rim.position.set(8, 10, -18)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.00016
  sun.shadow.normalBias = bias
  sun.shadow.radius = soft
  Object.assign(sun.shadow, { filterNode: shadowEdge })
  // How far to either side the shadows reach.
  const spread = (reach: number) => {
    const { camera } = sun.shadow
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: 99 })
    camera.updateProjectionMatrix()
  }
  const reset = () => {
    sun.position.set(-10, 20, 8).multiplyScalar(far)
    sun.color.set(0xfff7ef)
    sky.color.set(0xffffff)
    sky.groundColor.set(0xe8dbe6)
    sun.intensity = bright * 2.1
    sky.intensity = bright * 1.4
    spread(reach)
  }
  reset()
  const all: Light[] = [sun, rim, sky]
  all.forEach(lit)
  return { sun, sky, rim, all, spread, reset }
}

// Where every fight is drawn. It is made once and kept. A shader belongs to the
// very lights and fog it was built with, so a rehearsal in a scene that only
// looks the same would make nothing ready.
export function courtScene() {
  const scene = new Scene()
  const { sun, sky, rim, all, reset } = lights('court')
  const emitters = Array.from({ length: 3 }, () => new PointLight(0xffffff, 0, 10, 1.62))
  emitters.forEach(lit)
  const spellShadows = new SpellShadows(emitters)
  scene.add(...all, sun.target, ...emitters)
  const fog = new Fog(0x727272, 30, 64)
  const background = new Color(0x383838)
  Object.assign(scene, { fog, background })
  castFrom(sun)
  return {
    scene,
    sun,
    sky,
    rim,
    emitters,
    spellShadows,
    begin() {
      reset()
      fog.color.set(0x727272)
      background.set(0x383838)
    },
  }
}
