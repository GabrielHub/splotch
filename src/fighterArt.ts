import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshLambertMaterial,
  ShaderChunk,
  Uint16BufferAttribute,
  Vector3,
  type Group,
  type Material,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { readPanel } from './cloth.ts'
import { ACCESSORIES, AVATARS, FACES, GEAR, SKINS } from './wardrobe.ts'

let patchedSkinning = false
// Fighters bind at most two bones per vertex (skinWeight.zw are always 0).
// Patch the shared skinning chunks so main, shadow, mirror, silhouette and
// outline passes fetch only boneMatX and conditionally boneMatY.
export function patchTwoBoneSkinning() {
  if (patchedSkinning) return
  patchedSkinning = true
  ShaderChunk.skinbase_vertex = /* glsl */ `
#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = mat4( 0.0 );
	if ( skinWeight.y > 0.0 ) {
		boneMatY = getBoneMatrix( skinIndex.y );
	}
#endif`
  ShaderChunk.skinnormal_vertex = /* glsl */ `
#ifdef USE_SKINNING
	vec4 skinNormal = bindMatrix * vec4( objectNormal, 0.0 );
	vec4 skinnedNormal = boneMatX * skinNormal * skinWeight.x;
	if ( skinWeight.y > 0.0 ) skinnedNormal += boneMatY * skinNormal * skinWeight.y;
	objectNormal = ( bindMatrixInverse * skinnedNormal ).xyz;
	#ifdef USE_TANGENT
		vec4 skinTangent = bindMatrix * vec4( objectTangent, 0.0 );
		vec4 skinnedTangent = boneMatX * skinTangent * skinWeight.x;
		if ( skinWeight.y > 0.0 ) skinnedTangent += boneMatY * skinTangent * skinWeight.y;
		objectTangent = ( bindMatrixInverse * skinnedTangent ).xyz;
	#endif
#endif`
  ShaderChunk.skinning_vertex = /* glsl */ `
#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = boneMatX * skinVertex * skinWeight.x;
	if ( skinWeight.y > 0.0 ) skinned += boneMatY * skinVertex * skinWeight.y;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`
}
patchTwoBoneSkinning()

export const eyeGlyphs = new Map<string, string>()
export const equipmentTips = new Map<string, Vector3>()
// Elbow to palm in the hanging bind pose (forearm in art/fighter.py).
export const palm = {
  handL: new Vector3(54, -72, 0),
  handR: new Vector3(-54, -72, 0),
}
const outfitName = (gear: number) => (GEAR[gear] ?? 'Jacket').replace(' ', '')
const backName = (accessory: number) => (ACCESSORIES[accessory] ?? 'None').replace(' cape', 'Cape')
// Only the original three looks share the jacket body and a loose hem.
const hems: Record<string, string | undefined> = {
  Jacket: 'Jacket',
  Wrap: 'Jacket',
  Flightsuit: 'Flightsuit',
}
// Replace the free hem rather than stacking intersecting simulations.
export function clothName(gear: number, accessory: number) {
  const back = backName(accessory)
  if (back !== 'None') return back
  return hems[outfitName(gear)]
}
const rivals: Record<string, [number, number, number?]> = {
  grunt: [0xf6f0ec, 0x464253],
  gunner: [0x4f4566, 0xf8f0e6],
  brute: [0x464258, 0x716777],
  boss: [0xff331a, 0x2c202e],
  pouncer: [0x36415e, 0x26b9ec, 0x69fdff],
  arcwing: [0xffde2c, 0x6541a0, 0xffff69],
  sower: [0x17935f, 0xdbc4a4, 0xb4ff42],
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
  thighL: [48, 325, 0],
  shinL: [72, 202, 0],
  footL: [87, 121, 0],
  coat: [0, 330, 0],
  sleeveL: [103, 422, 0],
  sleeveR: [-103, 422, 0],
}
export const seams = { coat: 'chest', sleeveL: 'armL', sleeveR: 'armR' } as const
export type Joint = keyof typeof bind
export const joints = Object.keys(bind) as Joint[]
// Match the creature anatomy in art/fighter.py. Keep the shared set of
// joint indices so the skinning, hit effects and KO solver remain common.
export const creatures: Record<string, typeof bind> = {
  pouncer: {
    ...bind,
    chest: [0, 217, -20],
    head: [0, 260, 126],
    tail: [0, 237, -193],
    armR: [-95, 219, 96],
    handR: [-149, 95, 106],
    armL: [95, 219, 96],
    handL: [149, 95, 106],
    thighR: [-88, 231, -154],
    shinR: [-118, 136, -204],
    footR: [-126, 60, -154],
    thighL: [88, 231, -154],
    shinL: [118, 136, -204],
    footL: [126, 60, -154],
  },
  arcwing: {
    ...bind,
    chest: [0, 403, 2],
    head: [0, 438, 64],
    tail: [0, 278, -101],
    armR: [-60, 416, -38],
    handR: [-112, 394, -75],
    armL: [60, 416, -38],
    handL: [112, 394, -75],
  },
  sower: {
    ...bind,
    chest: [0, 217, 0],
    head: [0, 359, 30],
    armR: [-94, 290, 1],
    handR: [-186, 248, 38],
    armL: [94, 290, 1],
    handL: [186, 248, 38],
    thighR: [-68, 184, 0],
    shinR: [-92, 113, 12],
    footR: [-96, 57, 0],
    thighL: [68, 184, 0],
    shinL: [92, 113, 12],
    footL: [96, 57, 0],
  },
}
const slots = ['Ink', 'Core', 'Cloth', 'Sole', 'Rubber', 'Visor', 'Glass', 'Flash', 'Neon', 'Steel']
const source = new BufferGeometry()
const triangles = new Map<string, number[]>()
const variants = new Map<string, BufferGeometry>()

// Combine the fitted pieces into a shared skinned mesh. Loose fabric is
// batched separately because its positions are unique to each fighter.
function assemble(scene: Group) {
  const positions: number[] = [],
    normals: number[] = [],
    artwork: number[] = []
  const bones: number[] = [],
    weights: number[] = []
  for (const piece of scene.children) {
    const [name, filter = 'base'] = piece.name.split('__')
    if (piece.userData.glyph) eyeGlyphs.set(filter, piece.userData.glyph)
    if (piece.userData.tip) equipmentTips.set(filter, new Vector3().fromArray(piece.userData.tip))
    if (name.startsWith('panel')) {
      if (!(piece instanceof Mesh)) throw Error('Expected a cloth panel mesh')
      readPanel(filter, piece.geometry)
      continue
    }
    if (!triangles.has(filter)) triangles.set(filter, [])
    const indices = triangles.get(filter)!
    const id = joints.indexOf(name as Joint)
    if (id < 0) throw new Error('Unknown joint ' + name)
    const anchor = name in seams ? joints.indexOf(seams[name as keyof typeof seams]) : -1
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
        if (anchor < 0) {
          bones.push(id, 0, 0, 0)
          weights.push(1, 0, 0, 0)
        } else {
          // Ease from the sewn neckline/shoulder to the moving hem/cuff.
          const y = 375 * position.getY(i)
          const along = (426 - y) * 0.8 + (375 * Math.abs(position.getX(i)) - 93) * 0.6
          const free = Math.max(0, Math.min(1, name === 'coat' ? (450 - y) / 100 : along / 65))
          bones.push(anchor, id, 0, 0)
          weights.push(1 - free, free, 0, 0)
        }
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
  const parts = kind in creatures ? [kind] : ['base', kind]
  if (!(kind in rivals)) {
    const suit = outfitName(gear)
    if (hems[suit]) parts.push('Classic')
    parts.push('player', FACES[face] ?? 'Grin', AVATARS[avatar] ?? 'Pulse', suit, backName(accessory))
  } else if (!(kind in creatures)) {
    parts.push('enemy', 'Classic', 'Jacket')
    if (kind === 'boss') parts.push('brute')
    if (kind === 'gunner') parts.push('ranger')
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
  const [core, cloth, glow] = rivals[variant] ?? [primary, secondary]
  const colors = [
    0x0c080b,
    core,
    cloth,
    0xfff1eb,
    0x211c20,
    0x1b1419,
    0x655b61,
    0xfffcf5,
    glow ?? (variant in rivals ? 0xff1540 : secondary),
    0x988d9b,
  ].map((value) => new Color(value))
  const material = new MeshLambertMaterial({ toneMapped: false })
  const effects = {
    palette: { value: colors },
    hitFlash: { value: 0 },
    shock: { value: 0 },
    scorch: { value: 0 },
    heat: { value: 0 },
    wet: { value: 0 },
    dampCloth: { value: 0 },
    burntCloth: { value: 0 },
    power: { value: 0 },
    pigment: { value: new Color() },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, effects)
    shader.vertexShader =
      `
      attribute vec3 art;
      varying float fitted;
      varying vec3 rest;
      uniform vec3 palette[10];
      varying vec3 paint;
      varying vec3 printData;
      varying vec2 printCoord;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      rest = position;
      fitted=step(.5,skinIndex.y);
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
      varying vec3 rest;
      uniform float shock, scorch, heat, wet;
      varying float fitted;
      uniform float dampCloth, burntCloth;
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
      float moisture=max(wet,fitted*dampCloth);
      if (moisture>0. && slot!=0) {
        vec3 reflected=reflect(-eye,normal);
        float stripe=smoothstep(.64,.69,reflected.y+.16*reflected.x);
        float glint=pow(max(0.,dot(reflected,normalize(vec3(-.42,.54,.74)))),46.);
        base=mix(base,base*vec3(.34,.69,.84)+vec3(.05,.56,1.)*(.12+rim+.24*stripe)+1.7*glint,moisture);
      }
      float soot=max(scorch,fitted*burntCloth);
      if (soot>0. && slot!=0) {
        // Burn through the original print in bind space. Hot contours
        // quench with the status, leaving just the cooling charcoal.
        vec3 p=rest*17.;
        float ash=dot(sin(p+cos(p.zxy*1.63)),vec3(.34,.29,.37));
        float coverage=smoothstep(-.52,-.2,ash+.11)*soot;
        float seam=1.-smoothstep(.018,.12,abs(ash+.25));
        vec3 coal=vec3(.014,.009,.018)*(.81+facet)+base*.055;
        base=mix(base,coal,coverage);
        base+=vec3(1.,.15,.012)*heat*(seam*1.45+rim*.61+.045);
        if (slot==8) base+=heat*vec3(1.,.53,.08);
      }
      base = mix(base,vec3(1.,.94,.91),hitFlash*(slot==0?.18:.88));
      outgoingLight=mix(base,vec3(.009,.003,.028)+vec3(.36,.23,1.)*rim,shock);
      #include <opaque_fragment>
    `,
      )
  }
  return { geometry, material, effects }
}
