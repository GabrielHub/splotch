import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  type InterleavedBufferAttribute,
  MeshLambertMaterial,
  ShaderChunk,
  Uint16BufferAttribute,
  Vector3,
  Vector4,
} from 'three'
import { DANGLE, GLOW, TINT, TRIM, arsenal, mounts } from './arsenal.ts'
import { chamfer, chamferGently, type ChamferedRun } from './chamfer.ts'
import { clearPanels, readPanelGrid } from './cloth.ts'
import {
  CORE_FILTERS,
  decodeGlb,
  decodeSplf,
  isSplf,
  type DecodedFighter,
  type FighterRun,
} from './fighterCodec.ts'
import {
  gloomHere,
  sunlight,
  sunlightHere,
  sunlightShader,
  sunlightUniforms,
  sunwardHere,
} from './sunlight.ts'
import { ACCESSORIES, AVATARS, CHARMS, FACES, GEAR, SKINS, TINTS, WEAPONS } from './wardrobe.ts'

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
// Each rival's [core, cloth, glow?] inks and the parts layered on the shared
// rig. A humanoid also picks its loose hem (none without one) and arm pose.
// A still rival is a prop: it never walks, flinches in place and never tumbles.
type Rival = {
  inks: [number, number, number?]
  parts: readonly string[]
  hem?: string
  pose?: string
  still?: true
}
export const rivals: Record<string, Rival> = {
  grunt: {
    inks: [0xf6f0ec, 0x464253],
    parts: ['base', 'grunt', 'enemy', 'Classic', 'Jacket'],
    hem: 'Jacket',
  },
  gunner: {
    inks: [0x4f4566, 0xff3a4c, 0xffa02e],
    parts: ['base', 'gunner', 'enemy', 'Classic', 'Jacket', 'ranger', 'Paint rail'],
    hem: 'Jacket',
    pose: 'ranger',
  },
  brute: {
    inks: [0x464258, 0x716777],
    parts: ['base', 'brute', 'enemy', 'Classic', 'Jacket'],
    hem: 'Jacket',
  },
  monolith: {
    inks: [0xff331a, 0x2c202e],
    parts: ['base', 'monolith', 'enemy', 'Classic', 'Jacket', 'boss', 'brute'],
    hem: 'Jacket',
  },
  // A lit lantern on a short suit, a hooded mender and a shelled bruiser.
  wick: { inks: [0xe8343c, 0x2a1e28, 0xffc94a], parts: ['base', 'wick', 'Classic', 'Jacket'] },
  binder: { inks: [0xd2a86a, 0x2f6a45, 0xa8ff4f], parts: ['base', 'binder', 'Classic'], hem: 'Jacket' },
  shellac: { inks: [0x4d2f22, 0x26222b, 0xffd27a], parts: ['base', 'shellac', 'Classic'] },
  pouncer: { inks: [0x36415e, 0x26b9ec, 0x69fdff], parts: ['pouncer'] },
  arcwing: { inks: [0xffde2c, 0x6541a0, 0xffff69], parts: ['arcwing'] },
  sower: { inks: [0x17935f, 0xdbc4a4, 0xb4ff42], parts: ['sower'] },
  thicket: { inks: [0x6b4a30, 0x2f7a45, 0xff8fc8], parts: ['thicket'] },
  pod: { inks: [0x7fd14a, 0x2f6a45, 0xff8fc8], parts: ['pod'], still: true },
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
  // Swing from the weapon. The hero moves both to where it carries them.
  charm: DANGLE,
  lamp: DANGLE,
  // Bends inside a rigid piece. Each shares its parent's origin, so anything
  // measured from the chest, elbow or neck stays where it was. See `hinges`.
  ribs: [0, 330, 0],
  fistL: [162, 357, 8],
  fistR: [-162, 357, 8],
  prop: [-162, 357, 8],
  crest: [0, 509, 0],
}
// Where each of those bends turns, relative to the origin it shares.
export const hinges = {
  ribs: { of: 'chest', at: new Vector3(0, 62, 0).divideScalar(375) },
  fistL: { of: 'handL', at: new Vector3(24, -32, 0).divideScalar(375) },
  fistR: { of: 'handR', at: new Vector3(-24, -32, 0).divideScalar(375) },
  prop: { of: 'handR', at: new Vector3(-60, -80, 0).divideScalar(375) },
  crest: { of: 'head', at: new Vector3(0, 118, 0).divideScalar(375) },
} as const
export type Hinge = keyof typeof hinges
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
  thicket: {
    ...bind,
    chest: [0, 250, 0],
    head: [0, 470, 0],
    tail: [0, 300, -150],
    armR: [-140, 414, 0],
    handR: [-248, 300, 46],
    armL: [140, 414, 0],
    handL: [248, 300, 46],
    thighR: [-78, 170, 0],
    shinR: [-82, 146, 6],
    footR: [-92, 58, 6],
    thighL: [78, 170, 0],
    shinL: [82, 146, 6],
    footL: [92, 58, 6],
  },
  // A prop pivots at the floor. The pod's bulb rides the head.
  pod: { ...bind, chest: [0, 0, 0], head: [0, 167, 0] },
}
const source = new BufferGeometry()
const triangles = new Map<string, number[]>()
// The same parts without their rims, for passes that only need the shape.
const plain = new Map<string, number[]>()
const shapes = new WeakMap<BufferGeometry, BufferGeometry>()
export const shapeOf = (geometry: BufferGeometry) => shapes.get(geometry) ?? geometry
const variants = new Map<string, BufferGeometry>()

let coreData: DecodedFighter | undefined
let corePromise: Promise<void> | undefined
let rosterPromise: Promise<void> | undefined
let rosterLoaded = false

export type HeroLook = {
  role?: string
  kind?: string
  face?: number
  avatar?: number
  gear?: number
  accessory?: number
}

export function hasHeroRoster(): boolean {
  return rosterLoaded
}

export function needsHeroRoster(look: HeroLook): boolean {
  const kind = look.kind ?? 'player'
  if (kind !== 'player') return true
  if (look.role && look.role !== 'mage' && !CORE_FILTERS.has(look.role)) return true
  if ((FACES[look.face ?? 0] ?? 'Grin') !== 'Grin') return true
  if ((AVATARS[look.avatar ?? 0] ?? 'Pulse') !== 'Pulse') return true
  if (outfitName(look.gear ?? 0) !== 'Jacket') return true
  if (backName(look.accessory ?? 0) !== 'None') return true
  return false
}

// The two weapons modeled with the fighter. Their paint moves to the weapon
// slots, and the ranger's tanks stay on whichever launcher is in hand.
const fitted: Record<string, string> = { warrior: 'Brushblade', ranger: 'Paint rail' }
// Everything carved for the fist, apart from the gloves themselves.
const arms = new Set(
  Object.values(WEAPONS).flatMap((rack) => rack.map(({ name }) => name).filter((name) => name !== 'Gloves')),
)
const weaponSlots: Record<number, number | undefined> = { 1: TINT, 2: TRIM, 8: GLOW }

// Bare gloves are a weapon too, so they come in a second print that takes the
// weapon's paint. Everyone else keeps the suit's.
// Ears and fins that flop. Horns, hoops and hoods stay stiff.
const floppy = new Set(['Pulse', 'Rook', 'Jinx', 'Pip'])
// Straps and tanks ride the upper back in one piece.
const strapped = new Set(['ranger', 'Flightsuit'])
const ramp = (from: number, to: number, x: number) => {
  const k = Math.max(0, Math.min(1, (x - from) / (to - from)))
  return k * k * (3 - 2 * k)
}
// Which bend a piece takes, and how far along it each vertex follows. A
// creature has its own anatomy and keeps its pieces whole.
function flex(joint: Joint, filter: string, armed: boolean) {
  if (filter in creatures) return
  if (joint === 'chest')
    return {
      to: 'ribs',
      by: (_: number, y: number) => (strapped.has(filter) ? 1 : ramp(338, 428, y)),
    } as const
  // The hem of the shorts tips halfway with the knee, clear of the boot.
  if (joint === 'thighL' || joint === 'thighR')
    return {
      to: joint === 'thighL' ? 'shinL' : 'shinR',
      by: (_: number, y: number) => 0.5 * ramp(262, 206, y),
    } as const
  if (joint === 'head' && floppy.has(filter))
    return { to: 'crest', by: (_: number, y: number) => 0.9 * ramp(628, 760, y) } as const
  if (joint === 'handR' && armed) return { to: 'prop', by: () => 1 } as const
  if (joint === 'handL' || joint === 'handR') {
    const to = joint === 'handL' ? 'fistL' : 'fistR'
    // Distance down the forearm, past the end of the cuff.
    return {
      to,
      by: (x: number, y: number) => ramp(34, 48, 0.6 * (Math.abs(x) - 162) - 0.8 * (y - 357)),
    } as const
  }
}
const isHand = (run: FighterRun) => run.filter === 'base' && joints[run.joint].startsWith('hand')
function gloves(model: DecodedFighter): DecodedFighter {
  const kept = model.runs.filter(isHand)
  const cut = (from: Float32Array, size: number) =>
    Float32Array.from(
      kept.flatMap((run) => [
        ...from.subarray(run.vertOffset * size, (run.vertOffset + run.vertCount) * size),
      ]),
    )
  let vertCount = 0
  const runs = kept.map((run) => {
    const slot = run.slot === 1 ? TINT : run.slot
    const moved = { ...run, filter: 'Gloves', slot, vertOffset: vertCount }
    vertCount += run.vertCount
    return moved
  })
  const { positions, normals, uvs } = model
  return {
    vertCount,
    positions: cut(positions, 3),
    normals: cut(normals, 3),
    uvs: cut(uvs, 2),
    runs,
    panels: [],
    glyphs: {},
    tips: {},
  }
}

let carved: DecodedFighter | undefined
const rack = () => (carved ??= chamfer(arsenal((name) => joints.indexOf(name))))

// Combine the fitted pieces into a shared skinned mesh. Loose fabric is
// batched separately because its positions are unique to each fighter.
function commit(models: DecodedFighter[]) {
  const chunks = [...models.map(chamfer), ...models.map(gloves).map(chamfer), rack()]
  let totalVerts = 0
  for (const chunk of chunks) totalVerts += chunk.vertCount
  const positions = new Float32Array(totalVerts * 3)
  const normals = new Float32Array(totalVerts * 3)
  const artwork = new Float32Array(totalVerts * 3)
  const bones = new Uint16Array(totalVerts * 4)
  const weights = new Float32Array(totalVerts * 4)

  triangles.clear()
  plain.clear()
  clearPanels()
  let chunkOffset = 0
  for (const chunk of chunks) {
    for (const [filter, glyph] of Object.entries(chunk.glyphs)) eyeGlyphs.set(filter, glyph)
    for (const [filter, tip] of Object.entries(chunk.tips))
      equipmentTips.set(fitted[filter] ?? filter, new Vector3(tip[0], tip[1], tip[2]))
    for (const panel of chunk.panels) readPanelGrid(panel.filter, panel.stride, panel.rows, panel.positions)

    positions.set(chunk.positions, chunkOffset * 3)
    normals.set(chunk.normals, chunkOffset * 3)
    for (const run of chunk.runs) {
      const jointId = run.joint
      const jointName = joints[jointId]
      const weapon = jointName === 'handR' ? fitted[run.filter] : undefined
      const part = weapon ?? (isHand(run) ? 'hands' : run.filter)
      const slot = (weapon ? weaponSlots[run.slot] : undefined) ?? run.slot
      let indices = triangles.get(part)
      if (!indices) {
        indices = []
        triangles.set(part, indices)
        plain.set(part, [])
      }
      const lean = plain.get(part)!
      const anchor =
        jointName in seams
          ? joints.indexOf(jointName === 'coat' ? 'ribs' : seams[jointName as keyof typeof seams])
          : -1
      const bend = flex(jointName, run.filter, !!weapon || arms.has(run.filter))
      const bendId = bend ? joints.indexOf(bend.to) : 0
      const baseVert = chunkOffset + run.vertOffset
      for (let i = 0; i < run.vertCount; i++) {
        const srcV = run.vertOffset + i
        const dstV = baseVert + i
        const v3 = dstV * 3
        const v4 = dstV * 4
        artwork[v3] = slot + 16 * ((chunk as { facing?: Uint8Array }).facing?.[srcV] ?? 0)
        artwork[v3 + 1] = chunk.uvs[srcV * 2]
        artwork[v3 + 2] = chunk.uvs[srcV * 2 + 1]
        if (anchor < 0) {
          bones[v4] = jointId
          weights[v4] = 1
          const k = bend ? bend.by(375 * positions[v3], 375 * positions[v3 + 1]) : 0
          if (k >= 1) bones[v4] = bendId
          else if (k > 0) {
            bones[v4 + 1] = bendId
            weights[v4] = 1 - k
            weights[v4 + 1] = k
          }
        } else {
          // Ease from the sewn neckline/shoulder to the moving hem/cuff.
          const y = 375 * positions[v3 + 1]
          const along = (426 - y) * 0.8 + (375 * Math.abs(positions[v3]) - 93) * 0.6
          const free = Math.max(0, Math.min(1, jointName === 'coat' ? (450 - y) / 100 : along / 65))
          bones[v4] = anchor
          bones[v4 + 1] = jointId
          weights[v4] = 1 - free
          weights[v4 + 1] = free
        }
      }
      for (const i of run.indices) indices.push(baseVert + i)
      for (const i of (run as ChamferedRun).lean ?? run.indices) lean.push(baseVert + i)
    }
    chunkOffset += chunk.vertCount
  }

  source.setAttribute('position', new Float32BufferAttribute(positions, 3))
  source.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  source.setAttribute('art', new Float32BufferAttribute(artwork, 3))
  source.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4))
  source.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))

  source.boundingSphere = null

  // Keep any previously constructed variants sharing the same uploaded attributes.
  for (const [key, geometry] of variants) {
    for (const [name, attr] of Object.entries(source.attributes)) geometry.setAttribute(name, attr)
    dress(geometry, key.split('+'))
    geometry.boundingSphere = girth()
  }
}

// Every outfit shares the same vertices, so they share the sphere around them.
function girth() {
  if (!source.boundingSphere) source.computeBoundingSphere()
  return source.boundingSphere!.clone()
}

function gather(from: Map<string, number[]>, parts: string[]) {
  const runs = parts.map((name) => from.get(name) ?? [])
  const all = new Uint32Array(runs.reduce((n, run) => n + run.length, 0))
  let at = 0
  for (const run of runs) {
    all.set(run, at)
    at += run.length
  }
  return new BufferAttribute(all, 1)
}

// Enemies come in crowds and are only seen from a distance, where softened
// edges are too thin to show.
const FAR = 'far'

function dress(geometry: BufferGeometry, parts: string[]) {
  geometry.setIndex(gather(parts[0] === FAR ? plain : triangles, parts))
  const shape = shapes.get(geometry) ?? new BufferGeometry()
  shape.attributes = geometry.attributes
  shape.setIndex(gather(plain, parts))
  shapes.set(geometry, shape)
}

// Outfits share the same uploaded attributes. Only triangle indices vary.
function outfit(
  kind: string,
  face: number,
  avatar: number,
  gear: number,
  accessory: number,
  weapon: string,
  charm: number,
) {
  const suit = outfitName(gear)
  const rival = rivals[kind]?.parts.flatMap((name) => (name === 'base' ? ['base', 'hands'] : name))
  const parts = rival
    ? [FAR, ...rival]
    : [
        'base',
        ...(weapon === 'Gloves' ? [] : ['hands']),
        kind,
        ...(hems[suit] ? ['Classic'] : []),
        'player',
        FACES[face] ?? 'Grin',
        AVATARS[avatar] ?? 'Pulse',
        suit,
        backName(accessory),
        weapon,
        ...(charm && CHARMS[charm] ? [CHARMS[charm]] : []),
      ]
  const key = parts.join('+')
  let geometry = variants.get(key)
  if (geometry) return geometry
  if (!triangles.size) throw new Error('Call loadHero() before creating a fighter.')
  geometry = new BufferGeometry()
  for (const [name, attr] of Object.entries(source.attributes)) geometry.setAttribute(name, attr)
  dress(geometry, parts)
  geometry.boundingSphere = girth()
  variants.set(key, geometry)
  return geometry
}

async function fetchBinary(url: string): Promise<ArrayBuffer | null> {
  const response = await fetch(url)
  if (!response.ok) return null
  return response.arrayBuffer()
}

async function fetchGlb(): Promise<ArrayBuffer> {
  const response = await fetch('/fighter.glb')
  if (!response.ok) throw new Error(`Failed to fetch /fighter.glb (${response.status})`)
  return response.arrayBuffer()
}

export function resetHero() {
  coreData = undefined
  corePromise = undefined
  rosterPromise = undefined
  rosterLoaded = false
  triangles.clear()
  plain.clear()
  variants.clear()
  eyeGlyphs.clear()
  equipmentTips.clear()
  clearPanels()
}

export function loadHeroCore(data?: ArrayBuffer): Promise<void> {
  if (data) {
    const decoded = isSplf(data) ? decodeSplf(data) : decodeGlb(data)
    coreData = decoded
    commit([decoded])
    rosterLoaded = !isSplf(data)
    corePromise = Promise.resolve()
    rosterPromise = rosterLoaded ? corePromise : undefined
    return corePromise
  }
  if (corePromise) return corePromise
  corePromise = (async () => {
    try {
      const buf = await fetchBinary('/fighter-core.bin')
      if (buf && isSplf(buf)) {
        coreData = decodeSplf(buf)
        await chamferGently(coreData)
        if (!rosterLoaded) commit([coreData])
      } else {
        commit([decodeGlb(await fetchGlb())])
        coreData = undefined
        rosterLoaded = true
        rosterPromise = corePromise
      }
    } catch (err) {
      corePromise = undefined
      throw err
    }
  })()
  return corePromise
}

export function loadHeroRoster(data?: ArrayBuffer): Promise<void> {
  if (data) {
    const roster = isSplf(data) ? decodeSplf(data) : decodeGlb(data)
    commit(isSplf(data) && coreData ? [coreData, roster] : [roster])
    coreData = undefined
    rosterLoaded = true
    corePromise = rosterPromise = Promise.resolve()
    return rosterPromise
  }
  if (rosterLoaded) return Promise.resolve()
  if (rosterPromise) return rosterPromise
  rosterPromise = (async () => {
    try {
      const coreTask = loadHeroCore()
      const [, rosterBuf] = await Promise.all([coreTask, fetchBinary('/fighter-roster.bin')])
      if (rosterLoaded) return
      if (rosterBuf && isSplf(rosterBuf) && coreData) {
        const roster = decodeSplf(rosterBuf)
        await chamferGently(roster)
        if (rosterLoaded) return
        commit([coreData, roster])
      } else {
        commit([decodeGlb(await fetchGlb())])
      }
      coreData = undefined
      rosterLoaded = true
    } catch (err) {
      rosterPromise = undefined
      throw err
    }
  })()
  return rosterPromise
}

export function loadHero(data?: ArrayBuffer): Promise<void> {
  if (data) {
    const decoded = isSplf(data) ? decodeSplf(data) : decodeGlb(data)
    commit([decoded])
    coreData = undefined
    rosterLoaded = true
    corePromise = rosterPromise = Promise.resolve()
    return rosterPromise
  }
  if (rosterLoaded) return Promise.resolve()
  if (rosterPromise) return rosterPromise
  if (corePromise) return loadHeroRoster()
  const task = (async () => {
    try {
      const [coreBuf, rosterBuf] = await Promise.all([
        fetchBinary('/fighter-core.bin'),
        fetchBinary('/fighter-roster.bin'),
      ])
      if (coreBuf && isSplf(coreBuf) && rosterBuf && isSplf(rosterBuf)) {
        const models = [decodeSplf(coreBuf), decodeSplf(rosterBuf)]
        for (const model of models) await chamferGently(model)
        commit(models)
      } else {
        commit([decodeGlb(await fetchGlb())])
      }
      coreData = undefined
      rosterLoaded = true
    } catch (err) {
      corePromise = undefined
      rosterPromise = undefined
      throw err
    }
  })()
  corePromise = rosterPromise = task
  return task
}

const MISPRINT: [number, number, number] = [0xd9d4cf, 0x6b6670, 0xffffff]
// The paint a corner wears. The same number also carries which way it faces.
export const paintOf = (art: BufferAttribute | InterleavedBufferAttribute, vertex: number) =>
  art.getX(vertex) % 16

export type Kit = { weapon?: number; tint?: number; finish?: number; charm?: number }
export const heldBy = (role: string, weapon = 0) => {
  const rack = WEAPONS[role as keyof typeof WEAPONS] ?? WEAPONS.mage
  return rack[weapon] ?? rack[0]
}

export function fighterArt(
  role: string,
  skin: number,
  kind: string,
  face: number,
  avatar: number,
  gear: number,
  accessory: number,
  { weapon = 0, tint = 0, finish = 0, charm = 0 }: Kit = {},
) {
  // A Misprint is a teammate run through the press with the color missing.
  const bleached = kind === 'misprint'
  const variant = kind in rivals ? kind : role
  const held = heldBy(role, weapon).name
  const geometry = outfit(variant, face, avatar, gear, accessory, held, charm)
  const { primary, secondary } = SKINS[skin] ?? SKINS[0]
  const [core, cloth, glow] = rivals[variant]?.inks ?? (bleached ? MISPRINT : [primary, secondary])
  const art = inkMaterial(core, cloth, glow ?? (variant in rivals ? 0xff1540 : secondary))
  if (!(variant in rivals)) {
    const { paint, trim } = TINTS[bleached ? 0 : tint] ?? TINTS[0]
    if (paint !== undefined) art.effects.palette.value[TINT].setHex(paint)
    if (trim !== undefined) for (const slot of [TRIM, GLOW]) art.effects.palette.value[slot].setHex(trim)
    art.effects.finish.value = finish
    art.effects.brim.value = mounts[held].brim
  }
  return { geometry, ...art }
}

// Paint jobs for the weapon slots. Each one swaps between the weapon's paint
// and its trim in bind space, so the pattern stays put as the weapon swings.
const weaponFinish = /* glsl */ `
  float grain(float n) { return fract(sin(n*91.7)*437.58); }
  vec3 weaponFinish(int slot, out float gilt) {
    vec3 own = palette[slot], other = palette[21-slot];
    int kind = int(finish+.5);
    gilt = 0.;
    if (kind==1) {
      // Back into the glove, where +Y is up. Each column runs its own length.
      vec3 p = rest*375. - vec3(-162.,357.,8.);
      float across = (.8*p.x-.6*p.y - .8*(.6*p.x+.8*p.y))/21.;
      float n = floor(across), f = 2.*fract(across)-1.;
      float run = 14. + 92.*grain(n)*sqrt(max(0.,1.-f*f*.82));
      return mix(own, other, smoothstep(-1.2,1.2,p.z-brim+run));
    }
    if (kind==2) {
      float climb = rest.z*375.-8.-brim;
      vec2 cell = fract(printCoord*.3)-.5;
      float r = .74*smoothstep(-190.,150.,climb), w = fwidth(printCoord.x)*.3+.02;
      return mix(other, own, smoothstep(r-w,r+w,length(cell)));
    }
    if (kind==3) {
      vec2 flat2 = (mat2(.866,-.50,.50,.866)*printCoord)*6.25/46.;
      vec2 w = fwidth(flat2)+.001;
      vec2 s = smoothstep(vec2(0.),w,abs(fract(flat2)-.5)) * sign(fract(flat2)-.5);
      return mix(own, other, .5+.5*s.x*s.y);
    }
    if (kind==4) {
      vec3 p = rest*7.5;
      float a = dot(sin(p*1.3+2.1*cos(p.yzx*1.7)),vec3(.41,.33,.37));
      float b = dot(sin(p.zxy*2.3+1.6*cos(p.xyz*2.9)),vec3(.37,.4,.31));
      float vein = 1.-smoothstep(.022,.05,min(abs(a),abs(b)+.03));
      gilt = vein;
      return mix(own, vec3(1.,.56,.08), vein);
    }
    return own;
  }
`

const CORES = 6
export function inkMaterial(core: number, cloth: number, glow: number) {
  const colors = [
    0x0c080b,
    core,
    cloth,
    0xfff1eb,
    0x211c20,
    0x1b1419,
    0x655b61,
    0xfffcf5,
    glow,
    0x988d9b,
    core,
    cloth,
    glow,
  ].map((value) => new Color(value))
  const material = new MeshLambertMaterial({ toneMapped: false })
  const effects = {
    palette: { value: colors },
    // Index into FINISHES, and how high up the weapon running paint starts.
    finish: { value: 0 },
    brim: { value: 0 },
    hitFlash: { value: 0 },
    shock: { value: 0 },
    scorch: { value: 0 },
    heat: { value: 0 },
    wet: { value: 0 },
    dampCloth: { value: 0 },
    burntCloth: { value: 0 },
    power: { value: 0 },
    pigment: { value: new Color() },
    // Halftone dots to a unit. Fewer on a body seen from further away.
    grain: { value: 60 },
    // A body made of jelly shows what is inside it: each core's middle and
    // size in the body's own space, and its color. See slimes.ts.
    jelly: { value: 0 },
    cores: { value: Array.from({ length: CORES }, () => new Vector4(0, 0, 0, 0)) },
    dyes: { value: Array.from({ length: CORES }, () => new Color()) },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, effects, sunlightUniforms, { keyTint: sunlight.keyTint })
    shader.vertexShader =
      `
      attribute vec3 art;
      varying float fitted;
      varying vec3 rest;
      uniform vec3 palette[13];
      uniform float grain;
      varying vec3 paint;
      varying vec3 printData;
      varying vec2 printCoord;
      uniform float jelly;
      varying vec3 lens;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      rest = position;
      lens = jelly > 0. ? (inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz : vec3(0.);
      fitted=step(${joints.indexOf('coat') - 0.5},skinIndex.y)*step(skinIndex.y,${joints.indexOf('sleeveR') + 0.5});
      int code = int(art.x+0.5), slot = code%16, facing = code/16;
      paint = palette[slot];
      printData = vec3(float(slot), art.yz);
      // Per-facet planar projection in bind space keeps the dots registered
      // to the surface as the fighter moves or changes screen size.
      vec3 n = abs(normal);
      if (facing==0) facing = n.x > n.z && n.x > n.y ? 1 : n.y > n.z ? 2 : 3;
      vec2 plane = facing==1 ? position.zy : facing==2 ? position.xz : position.xy;
      printCoord = mat2(.866,.50,-.50,.866) * plane * grain;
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
      uniform vec3 palette[13];
      uniform float finish, brim, jelly;
      uniform vec4 cores[${CORES}];
      uniform vec3 dyes[${CORES}];
      varying vec3 lens;
      ${weaponFinish}
      ${sunlightShader}
      uniform vec3 keyTint;
    ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      int slot = int(printData.x+0.5);
      vec3 coat = paint;
      float gilt = 0.;
      if (slot==12) slot = 8;
      else if (slot>=10) {
        coat = weaponFinish(slot, gilt);
        slot -= 9;
      }
      vec3 eye = normalize(vViewPosition);
      float rim = pow(1.0-clamp(dot(eye,normal),0.0,1.0), 4.0);
      // Shade each cut from the sun that throws the shadows.
      vec3 sun = ${sunwardHere};
      float facet = dot(normal,sun);
      vec3 illumination = clamp(outgoingLight*${sunlightHere},.05,1.8);
      float occlusion = .91 + .09 * dot(normal,eye);
      vec3 base = coat * printData.y * (.34 + illumination*.68 + .26*facet)*occlusion;
      vec3 ink = pigment * (power*.55) * (.15+rim);
      if (slot==1 || slot==2 || slot==3) {
        float gloss = slot==1?1.:slot==2?.21:.62;
        vec3 reflection = reflect(-eye,normal);
        float glint = pow(max(0.,dot(reflection,normalize(vec3(-.3,.73,.61)))),27.);
        // A softened edge sweeps past the band within a pixel or two. Spread it
        // out there, or it breaks into dashes.
        float sweep = fwidth(reflection.y);
        float strip = smoothstep(.72-sweep,.75+sweep,reflection.y)*(1.-smoothstep(.77-sweep,.79+sweep,reflection.y))/(1.+24.*sweep);
        glint /= 1.+6.*sweep;
        base += vec3(.98,.94,.91)*(.31*glint+.085*rim+.18*strip)*gloss;
        // Light wraps the edge that faces the sun and leaves the other in ink.
        base += keyTint*.2*rim*smoothstep(.1,.7,facet)*gloss;
        base += ink;
        base += gilt*vec3(1.,.77,.34)*(.12+.9*glint+.5*strip);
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
      float print = 1.;
      if (jelly>0. && slot==1) {
        // Look on through the skin. It is darker the deeper it goes, and
        // light gathers along the edge furthest from the sun.
        print = 0.;
        vec3 ray = normalize(rest-lens);
        float face = clamp(dot(eye,normal),0.,1.);
        vec3 deep = palette[2];
        base = mix(coat*1.04, mix(deep,coat,.32), smoothstep(.3,.95,face)*.72)*(.62+.4*illumination);
        // It is cut like glass, so each face catches the sun its own way.
        base *= printData.y*(.84+.3*smoothstep(-.5,.9,facet));
        base += coat*.5*pow(1.-face,2.)*smoothstep(.5,-.6,facet);
        float near = 1e3;
        float grain = length(fwidth(rest));
        for (int i=0;i<${CORES};i++) {
          vec4 core = cores[i];
          if (core.w<.01) continue;
          vec3 to = core.xyz-rest;
          float along = dot(to,ray), h = core.w*core.w-dot(to,to)+along*along;
          if (along<=0.) continue;
          // A soft halo of its color, then the core with a hard edge.
          float miss = sqrt(max(0.,dot(to,to)-along*along))/core.w;
          float murk = exp(-.55*max(0.,along));
          base = mix(base,dyes[i],.38*murk*(1.-smoothstep(1.,1.9,miss)));
          if (h<=0. || along>near) continue;
          near = along;
          vec3 at = normalize(ray*(along-sqrt(h))-to);
          float lit = .5+.5*dot(at,-ray);
          vec3 orb = dyes[i]*(.62+.6*lit)+vec3(1.)*.75*smoothstep(.93,.97,dot(at,normalize(vec3(-.4,.75,.5)-ray*.4)));
          float brink = max(.02,grain/core.w);
          base = mix(base,mix(orb,vec3(.02,.012,.018),smoothstep(.87,.92,miss)),(.55+.45*murk)*(1.-smoothstep(1.-brink,1.,miss)));
        }
        vec3 bounce = reflect(-eye,normal);
        float window_ = smoothstep(.955,.97,dot(bounce,normalize(vec3(-.6,.79,.12))));
        base += vec3(1.,.98,.95)*(.72*window_+.22*smoothstep(.55,.95,1.-face)*smoothstep(-.1,.7,facet));
        base += ink;
      }
      float radius = clamp(printData.z,0.,1.)*.398*print;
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
      if (gloom>0. && slot!=0 && slot!=8) base *= ${gloomHere};
      base = mix(base,vec3(1.,.94,.91),hitFlash*(slot==0?.18:jelly>0.?.34:.88));
      outgoingLight=mix(base,vec3(.009,.003,.028)+vec3(.36,.23,1.)*rim,shock);
      #include <opaque_fragment>
    `,
      )
  }
  return { material, effects }
}
