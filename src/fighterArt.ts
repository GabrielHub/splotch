import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshLambertMaterial,
  Uint16BufferAttribute,
  type Group,
  type Material,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export const SKINS = [
  { name: 'High Voltage', primary: 0xffe400, secondary: 0xf21a72 },
  { name: 'Afterglow', primary: 0x21ebfc, secondary: 0x9431e5 },
  { name: 'Citrus', primary: 0xccff32, secondary: 0xff6810 },
  { name: 'Wildfire', primary: 0xff3344, secondary: 0xffefdf },
  { name: 'Daydream', primary: 0xba77ff, secondary: 0x23febb },
  { name: 'Eclipse', primary: 0x34303f, secondary: 0xffc300 },
]
export const FACES = ['Grin', 'Rush', 'Lovestruck', 'Knockout']
const rivals: Record<string, [number, number]> = {
  grunt: [0xf6f0ec, 0x464253],
  gunner: [0x4f4566, 0xf8f0e6],
  brute: [0x464258, 0x716777],
  boss: [0xff331a, 0x2c202e],
}

// Bind pivots in art/fighter.py coordinates.
export const bind = {
  chest: [0, 330, 0],
  head: [0, 509, 0],
  armR: [-103, 422, 0],
  handR: [-162, 357, 8],
  armL: [103, 422, 0],
  handL: [162, 357, 8],
  thighR: [-48, 325, 0],
  shinR: [-72, 202, 0],
  thighL: [48, 325, 0],
  shinL: [72, 202, 0],
}
export type Joint = keyof typeof bind
export const joints = Object.keys(bind) as Joint[]
const slots = ['Ink', 'Core', 'Cloth', 'Sole', 'Rubber', 'Visor', 'Glass', 'Flash', 'Neon', 'Steel']
const variants = new Map<string, BufferGeometry[]>()

// Combine all of a fighter's rigid parts into one shared skinned mesh. Palette
// lookup replaces the Blender materials so each fighter takes one draw call.
function assemble(scene: Group, variant: string) {
  const positions: number[] = [],
    normals: number[] = [],
    artwork: number[] = []
  const indices: number[] = [],
    bones: number[] = [],
    weights: number[] = []
  const enemy = variant in rivals
  const displays = FACES.map(() => [] as number[])
  const parts = new Set<string>([variant])
  if (enemy) parts.add('enemy')
  if (variant === 'boss') parts.add('brute')
  if (variant === 'gunner') parts.add('ranger')
  for (const piece of scene.children) {
    const [name, filter] = piece.name.split('__')
    const face = FACES.indexOf(filter)
    if (face >= 0 ? enemy : filter ? !parts.has(filter) : name === 'head' && enemy) continue
    const triangles = face < 0 ? indices : displays[face]
    const id = joints.indexOf(name as Joint)
    if (id < 0) throw new Error('Unknown joint ' + name)
    piece.traverse((mesh) => {
      if (!(mesh instanceof Mesh)) return
      const slot = slots.indexOf((mesh.material as Material).name)
      const { position, normal, uv } = mesh.geometry.attributes
      const index = mesh.geometry.index
      const offset = positions.length / 3
      for (let i = 0; i < position.count; i++) {
        positions.push(position.getX(i), position.getY(i), position.getZ(i))
        normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
        artwork.push(slot, uv.getX(i), uv.getY(i))
        bones.push(id, 0, 0, 0)
        weights.push(1, 0, 0, 0)
      }
      for (let i = 0; i < (index?.count ?? position.count); i++)
        triangles.push(offset + (index ? index.getX(i) : i))
    })
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  g.setAttribute('art', new Float32BufferAttribute(artwork, 3))
  g.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4))
  g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  // Visors share all vertex attributes. Only the triangle index changes,
  // so unlocking extra expressions doesn't duplicate the whole character.
  const faces = enemy ? [[]] : displays
  variants.set(
    variant,
    faces.map((visor, i) => {
      const mesh = i === 0 ? g : new BufferGeometry()
      if (mesh !== g) {
        for (const [name, attr] of Object.entries(g.attributes)) mesh.setAttribute(name, attr)
      }
      return mesh.setIndex(indices.concat(visor))
    }),
  )
}

let loading: Promise<void> | undefined
export function loadHero(source?: ArrayBuffer) {
  if (loading) return loading
  const loader = new GLTFLoader()
  const model = source ? loader.parseAsync(source, '') : loader.loadAsync('/fighter.glb')
  loading = model.then(({ scene }) => {
    for (const variant of ['mage', 'ranger', 'warrior', ...Object.keys(rivals)]) assemble(scene, variant)
  })
  return loading
}

export function fighterArt(role: string, skin: number, kind: string, face: number) {
  const variant = kind in rivals ? kind : role
  const faces = variants.get(variant) ?? variants.get('mage')
  const geometry = faces?.[face] ?? faces?.[0]
  if (!geometry) throw new Error('Call loadHero() before creating a fighter.')
  const { primary, secondary } = SKINS[skin] ?? SKINS[0]
  const [core, cloth] = rivals[variant] ?? [primary, secondary]
  const colors = [
    0x0b070d,
    core,
    cloth,
    0xfff1eb,
    0x282127,
    0x19151b,
    0x5c5460,
    0xfffcf5,
    variant in rivals ? 0xff1540 : secondary,
    0x988d9b,
  ].map((value) => new Color(value))
  const material = new MeshLambertMaterial({ toneMapped: false })
  const effects = {
    palette: { value: colors },
    hitFlash: { value: 0 },
    power: { value: 0 },
    pigment: { value: new Color() },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, effects)
    shader.vertexShader =
      `
      attribute vec3 art;
      uniform vec3 palette[10];
      varying vec3 paint;
      varying vec3 printData;
      varying vec2 printCoord;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      int slot = int(art.x+0.5);
      paint = palette[slot];
      printData = art;
      // Per-facet planar projection in bind space keeps the dots registered
      // to the surface as the fighter moves or changes screen size.
      vec3 n = abs(normal);
      vec2 plane = n.x > n.z && n.x > n.y ? position.zy
                 : n.y > n.z ? position.xz : position.xy;
      printCoord = mat2(.866,.50,-.50,.866) * plane * 52.0;
    `,
      )
    shader.fragmentShader =
      `
      varying vec3 paint;
      varying vec3 printData;
      varying vec2 printCoord;
      uniform float hitFlash;
      uniform float power;
      uniform vec3 pigment;
    ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      int slot = int(printData.x+0.5);
      vec3 eye = normalize(vViewPosition);
      float rim = pow(1.0-clamp(dot(eye,normal),0.0,1.0), 4.0);
      float facet = dot(normal,normalize(vec3(-.6,.8,.6)));
      vec3 illumination = clamp(outgoingLight,.05,1.8);
      vec3 base = paint * printData.y * (.28 + illumination*.69 + .33*facet);
      vec3 ink = pigment * (power*.55) * (.15+rim);
      if (slot==1 || slot==2 || slot==3) {
        float glint = pow(max(0.,dot(normal,normalize(vec3(-.32,.58,.75)))),32.);
        base += vec3(.98,.94,.91)*(.133*glint+.095*rim);
        base += ink;
      } else if (slot==5) {
        base = paint * (.8 + .4*facet) + .055*rim + ink*.3;
      } else if (slot==8) {
        base = mix(paint*1.13,pigment,power);
      } else if (slot==0) {
        base = paint;
      }
      float radius = clamp(printData.z,0.,1.)*.43;
      float footprint = max(fwidth(printCoord.x),fwidth(printCoord.y));
      float edge = max(.025,footprint*.5);
      float dots = 1. - smoothstep(radius-edge,radius+edge,length(fract(printCoord)-.5));
      base *= 1.-.988*dots*(1.-smoothstep(.25,.87,footprint))*smoothstep(.0,.15,radius);
      outgoingLight = mix(base,vec3(1.,.94,.91),hitFlash*(slot==0?.18:.88));
      #include <opaque_fragment>
    `,
      )
  }
  return { geometry, material, effects }
}
