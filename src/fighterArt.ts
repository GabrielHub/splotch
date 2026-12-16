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
export const AVATARS = ['Pulse', 'Rook', 'Jinx']
export const GEAR = ['Jacket', 'Scarf', 'Flight suit']
export const ACCESSORIES = ['None', 'Phones', 'Crown', 'Halo']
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
  footR: [-87, 121, 0],
  tail: [-70, 492, -96],
  orbit: [0, 800, -98],
  thighL: [48, 325, 0],
  shinL: [72, 202, 0],
  footL: [87, 121, 0],
}
export type Joint = keyof typeof bind
export const joints = Object.keys(bind) as Joint[]
const slots = ['Ink', 'Core', 'Cloth', 'Sole', 'Rubber', 'Visor', 'Glass', 'Flash', 'Neon', 'Steel']
const source = new BufferGeometry()
const triangles = new Map<string, number[]>()
const variants = new Map<string, BufferGeometry>()

// Combine all of a fighter's rigid parts into one shared skinned mesh. Palette
// lookup replaces the Blender materials so each fighter takes one draw call.
function assemble(scene: Group) {
  const positions: number[] = [],
    normals: number[] = [],
    artwork: number[] = []
  const bones: number[] = [],
    weights: number[] = []
  for (const piece of scene.children) {
    const [name, filter = 'base'] = piece.name.split('__')
    if (!triangles.has(filter)) triangles.set(filter, [])
    const indices = triangles.get(filter)!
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
        indices.push(offset + (index ? index.getX(i) : i))
    })
  }
  const g = source
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  g.setAttribute('art', new Float32BufferAttribute(artwork, 3))
  g.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4))
  g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
}

// Outfits share the same uploaded attributes. Only triangle indices vary.
function outfit(kind: string, face: number, avatar: number, gear: number, accessory: number) {
  const parts = ['base', kind]
  if (kind in rivals) {
    parts.push('enemy', 'Jacket')
    if (kind === 'boss') parts.push('brute')
    if (kind === 'gunner') parts.push('ranger')
  } else {
    parts.push(
      'player',
      FACES[face] ?? 'Grin',
      AVATARS[avatar] ?? 'Pulse',
      (GEAR[gear] ?? 'Jacket').replace(' ', ''),
      ACCESSORIES[accessory] ?? 'None',
    )
  }
  const key = parts.join('+')
  let geometry = variants.get(key)
  if (geometry) return geometry
  if (!triangles.size) throw new Error('Call loadHero() before creating a fighter.')
  geometry = new BufferGeometry()
  for (const [name, attr] of Object.entries(source.attributes)) geometry.setAttribute(name, attr)
  geometry.setIndex(parts.flatMap((name) => triangles.get(name) ?? []))
  variants.set(key, geometry)
  return geometry
}

let loading: Promise<void> | undefined
export function loadHero(source?: ArrayBuffer) {
  if (loading) return loading
  const loader = new GLTFLoader()
  const model = source ? loader.parseAsync(source, '') : loader.loadAsync('/fighter.glb')
  loading = model.then(({ scene }) => {
    assemble(scene)
  })
  return loading
}

export function fighterArt(
  role: string,
  skin: number,
  kind: string,
  face: number,
  avatar: number,
  gear: number,
  accessory: number,
) {
  const variant = kind in rivals ? kind : role
  const geometry = outfit(variant, face, avatar, gear, accessory)
  const { primary, secondary } = SKINS[skin] ?? SKINS[0]
  const [core, cloth] = rivals[variant] ?? [primary, secondary]
  const colors = [
    0x0c080b,
    core,
    cloth,
    0xfff1eb,
    0x211c20,
    0x1b1419,
    0x655b61,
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
      printCoord = mat2(.866,.50,-.50,.866) * plane * 60.0;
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
      float occlusion = .91 + .09 * dot(normal,eye);
      vec3 base = paint * printData.y * (.34 + illumination*.68 + .26*facet)*occlusion;
      vec3 ink = pigment * (power*.55) * (.15+rim);
      if (slot==1 || slot==2 || slot==3) {
        float gloss = slot==1?1.:slot==2?.21:.62;
        vec3 reflection = reflect(-eye,normal);
        float glint = pow(max(0.,dot(reflection,normalize(vec3(-.3,.73,.61)))),27.);
        float strip = smoothstep(.72,.75,reflection.y)*(1.-smoothstep(.77,.79,reflection.y));
        base += vec3(.98,.94,.91)*(.31*glint+.085*rim+.18*strip)*gloss;
        base += ink;
        if (slot==1) base *= mix(vec3(1.,.82,.67),vec3(1.),smoothstep(.31,.78,illumination.r));
      } else if (slot==5) {
        vec3 reflection = reflect(-eye,normal);
        float gleam = smoothstep(.44,.85, reflection.y - reflection.x*.21);
        base = paint * (.75 + .35*facet) + .035*rim + ink*.3 + gleam*.046;
      } else if (slot==9) {
        base += pow(max(0.,dot(reflect(-eye,normal),normalize(vec3(.15,.6,.79)))),24.)*.53;
      } else if (slot==8) {
        base = mix(paint*1.13*printData.y,pigment,power);
      } else if (slot==0) {
        base = paint;
      }
      float radius = clamp(printData.z,0.,1.)*.398;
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
