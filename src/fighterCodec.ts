export const GLB_MAGIC = 0x46546c67
export const SPLF_MAGIC = 0x464c5053
export const SPLF_VERSION = 1

export const SLOTS = [
  'Ink',
  'Core',
  'Cloth',
  'Sole',
  'Rubber',
  'Visor',
  'Glass',
  'Flash',
  'Neon',
  'Steel',
] as const

export const JOINTS = [
  'chest',
  'head',
  'armR',
  'handR',
  'armL',
  'handL',
  'thighR',
  'shinR',
  'footR',
  'tail',
  'thighL',
  'shinL',
  'footL',
  'coat',
  'sleeveL',
  'sleeveR',
] as const

export const CORE_FILTERS = new Set([
  'base',
  'player',
  'Classic',
  'Pulse',
  'Jacket',
  'Grin',
  'warrior',
  'ranger',
])

export type PanelGrid = {
  filter: string
  stride: number
  rows: number
  positions: Float32Array
}

export type FighterRun = {
  filter: string
  joint: number
  slot: number
  vertOffset: number
  vertCount: number
  indices: Uint16Array
}

export type DecodedFighter = {
  vertCount: number
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  runs: FighterRun[]
  panels: PanelGrid[]
  glyphs: Record<string, string>
  tips: Record<string, [number, number, number]>
}

export type SplfMeta = {
  posScale: number
  uMin: number
  uStep: number
  vMin: number
  vStep: number
  vertCount: number
  nonInkCount: number
  indexCount: number
  panelVertCount: number
  filters: string[]
  runs: [number, number, number, number, number][]
  panels: [number, number, number][]
  glyphs?: Record<string, string>
  tips?: Record<string, [number, number, number]>
}

const COMP_SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
const TYPE_COUNT: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }

export function isGlb(buffer: ArrayBuffer): boolean {
  return buffer.byteLength >= 12 && new DataView(buffer).getUint32(0, true) === GLB_MAGIC
}

export function isSplf(buffer: ArrayBuffer): boolean {
  return buffer.byteLength >= 12 && new DataView(buffer).getUint32(0, true) === SPLF_MAGIC
}

type GlbNode = {
  name?: string
  mesh?: number
  children?: number[]
  matrix?: number[]
  translation?: [number, number, number]
  rotation?: [number, number, number, number]
  scale?: [number, number, number]
  extras?: { glyph?: string; tip?: [number, number, number] }
}

type GlbJson = {
  scene?: number
  scenes?: { nodes?: number[] }[]
  nodes?: GlbNode[]
  materials?: { name?: string }[]
  meshes?: {
    primitives: {
      attributes: Record<string, number>
      indices?: number
      material?: number
    }[]
  }[]
  accessors?: {
    bufferView?: number
    byteOffset?: number
    componentType: number
    count: number
    type: string
  }[]
  bufferViews?: { byteOffset?: number; byteLength: number; byteStride?: number }[]
}

function nodeMatrix(node: GlbNode): Float64Array | null {
  if (node.matrix) return Float64Array.from(node.matrix)
  if (!node.translation && !node.rotation && !node.scale) return null
  const [tx, ty, tz] = node.translation ?? [0, 0, 0]
  const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = node.scale ?? [1, 1, 1]
  const x2 = qx + qx,
    y2 = qy + qy,
    z2 = qz + qz
  const xx = qx * x2,
    xy = qx * y2,
    xz = qx * z2
  const yy = qy * y2,
    yz = qy * z2,
    zz = qz * z2
  const wx = qw * x2,
    wy = qw * y2,
    wz = qw * z2
  return Float64Array.from([
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ])
}

function mulMat4(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(16)
  for (let c = 0; c < 4; c++) {
    const c4 = c * 4
    const b0 = b[c4],
      b1 = b[c4 + 1],
      b2 = b[c4 + 2],
      b3 = b[c4 + 3]
    out[c4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3
    out[c4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3
    out[c4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3
    out[c4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3
  }
  return out
}

function normalMatrix3(m: Float64Array): Float64Array {
  const a00 = m[0],
    a01 = m[1],
    a02 = m[2]
  const a10 = m[4],
    a11 = m[5],
    a12 = m[6]
  const a20 = m[8],
    a21 = m[9],
    a22 = m[10]
  const c00 = a11 * a22 - a12 * a21
  const c01 = a12 * a20 - a10 * a22
  const c02 = a10 * a21 - a11 * a20
  const c10 = a02 * a21 - a01 * a22
  const c11 = a00 * a22 - a02 * a20
  const c12 = a01 * a20 - a00 * a21
  const c20 = a01 * a12 - a02 * a11
  const c21 = a02 * a10 - a00 * a12
  const c22 = a00 * a11 - a01 * a10
  const det = a00 * c00 + a01 * c01 + a02 * c02 || 1
  const inv = 1 / det
  return Float64Array.from([
    c00 * inv,
    c01 * inv,
    c02 * inv,
    c10 * inv,
    c11 * inv,
    c12 * inv,
    c20 * inv,
    c21 * inv,
    c22 * inv,
  ])
}

function readComponent(dv: DataView, off: number, type: number): number {
  switch (type) {
    case 5120:
      return dv.getInt8(off)
    case 5121:
      return dv.getUint8(off)
    case 5122:
      return dv.getInt16(off, true)
    case 5123:
      return dv.getUint16(off, true)
    case 5125:
      return dv.getUint32(off, true)
    case 5126:
      return dv.getFloat32(off, true)
    default:
      throw new Error('Unsupported glTF componentType ' + type)
  }
}

// Direct zero-dependency glTF 2.0 GLB reader for static fighter geometry.
export function decodeGlb(buffer: ArrayBuffer): DecodedFighter {
  const dv = new DataView(buffer)
  if (buffer.byteLength < 12 || dv.getUint32(0, true) !== GLB_MAGIC || dv.getUint32(4, true) !== 2)
    throw new Error('Invalid GLB header')
  const totalLen = dv.getUint32(8, true)
  let json: GlbJson | undefined
  let binOffset = 0
  let binLength = 0
  let offset = 12
  while (offset + 8 <= totalLen) {
    const chunkLen = dv.getUint32(offset, true)
    const chunkType = dv.getUint32(offset + 4, true)
    const dataStart = offset + 8
    if (chunkType === 0x4e4f534a)
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, dataStart, chunkLen))) as GlbJson
    else if (chunkType === 0x004e4942) {
      binOffset = dataStart
      binLength = chunkLen
    }
    offset = dataStart + chunkLen
  }
  if (!json || !binLength) throw new Error('Missing GLB JSON or BIN chunk')

  const accessors = json.accessors ?? []
  const bufferViews = json.bufferViews ?? []
  const nodes = json.nodes ?? []
  const meshes = json.meshes ?? []
  const materials = json.materials ?? []

  function readFloat(accIdx: number): Float32Array {
    const acc = accessors[accIdx]
    const bv = bufferViews[acc.bufferView!]
    const comps = TYPE_COUNT[acc.type]
    const elemSize = COMP_SIZE[acc.componentType]
    const start = binOffset + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0)
    const stride = bv.byteStride || comps * elemSize
    if (acc.componentType === 5126 && stride === comps * 4 && start % 4 === 0)
      return new Float32Array(buffer, start, acc.count * comps)
    const out = new Float32Array(acc.count * comps)
    for (let i = 0; i < acc.count; i++) {
      const base = start + i * stride
      for (let k = 0; k < comps; k++)
        out[i * comps + k] = readComponent(dv, base + k * elemSize, acc.componentType)
    }
    return out
  }

  function readIndices(accIdx: number): Uint16Array {
    const acc = accessors[accIdx]
    const bv = bufferViews[acc.bufferView!]
    const elemSize = COMP_SIZE[acc.componentType]
    const start = binOffset + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0)
    const stride = bv.byteStride || elemSize
    if (acc.componentType === 5123 && stride === 2 && start % 2 === 0)
      return new Uint16Array(buffer, start, acc.count).slice()
    const out = new Uint16Array(acc.count)
    for (let i = 0; i < acc.count; i++) out[i] = readComponent(dv, start + i * stride, acc.componentType)
    return out
  }

  const glyphs: Record<string, string> = {}
  const tips: Record<string, [number, number, number]> = {}
  const panels: PanelGrid[] = []
  const rawRuns: {
    filter: string
    joint: number
    slot: number
    pos: Float32Array
    norm: Float32Array
    uv: Float32Array
    indices: Uint16Array
  }[] = []
  let totalVerts = 0

  const rootIds = json.scenes?.[json.scene ?? 0]?.nodes ?? []
  for (const rootId of rootIds) {
    const root = nodes[rootId]
    const [name, filter = 'base'] = (root.name ?? '').split('__')
    if (root.extras?.glyph) glyphs[filter] = root.extras.glyph
    if (root.extras?.tip) tips[filter] = root.extras.tip
    if (name.startsWith('panel')) {
      if (root.mesh === undefined) throw new Error('Expected a cloth panel mesh')
      const m = nodeMatrix(root)
      for (const prim of meshes[root.mesh].primitives) {
        const pos = readFloat(prim.attributes.POSITION)
        const uv = readFloat(prim.attributes.TEXCOORD_0)
        const count = uv.length / 2
        let stride = 0
        for (let i = 0; i < count; i++) if (uv[i * 2 + 1] === 0) stride++
        const rows = count / stride
        if (stride < 2 || !Number.isInteger(rows) || rows < 2)
          throw new Error('Invalid cloth grid for ' + filter)
        const ordered = new Float32Array(count * 3)
        for (let i = 0; i < count; i++) {
          const col = Math.round(uv[i * 2] * (stride - 1))
          const row = Math.round(uv[i * 2 + 1] * (rows - 1))
          const dst = (row * stride + col) * 3
          let x = pos[i * 3],
            y = pos[i * 3 + 1],
            z = pos[i * 3 + 2]
          if (m) {
            const tx = m[0] * x + m[4] * y + m[8] * z + m[12]
            const ty = m[1] * x + m[5] * y + m[9] * z + m[13]
            const tz = m[2] * x + m[6] * y + m[10] * z + m[14]
            x = tx
            y = ty
            z = tz
          }
          ordered[dst] = x
          ordered[dst + 1] = y
          ordered[dst + 2] = z
        }
        panels.push({ filter, stride, rows, positions: ordered })
      }
      continue
    }
    const joint = JOINTS.indexOf(name as (typeof JOINTS)[number])
    if (joint < 0) throw new Error('Unknown joint ' + name)

    const walk = (nodeIdx: number, parentMat: Float64Array | null) => {
      const node = nodes[nodeIdx]
      const local = nodeMatrix(node)
      const world = parentMat && local ? mulMat4(parentMat, local) : (local ?? parentMat)
      if (node.mesh !== undefined) {
        const nm = world ? normalMatrix3(world) : null
        for (const prim of meshes[node.mesh].primitives) {
          const matName = prim.material !== undefined ? (materials[prim.material]?.name ?? '') : ''
          const slot = SLOTS.indexOf(matName as (typeof SLOTS)[number])
          const srcPos = readFloat(prim.attributes.POSITION)
          const srcNorm = readFloat(prim.attributes.NORMAL)
          const uv = readFloat(prim.attributes.TEXCOORD_0)
          const vc = srcPos.length / 3
          let pos = srcPos
          let norm = srcNorm
          if (world && nm) {
            pos = new Float32Array(vc * 3)
            norm = new Float32Array(vc * 3)
            for (let i = 0; i < vc; i++) {
              const i3 = i * 3
              const x = srcPos[i3],
                y = srcPos[i3 + 1],
                z = srcPos[i3 + 2]
              pos[i3] = world[0] * x + world[4] * y + world[8] * z + world[12]
              pos[i3 + 1] = world[1] * x + world[5] * y + world[9] * z + world[13]
              pos[i3 + 2] = world[2] * x + world[6] * y + world[10] * z + world[14]
              const nx = srcNorm[i3],
                ny = srcNorm[i3 + 1],
                nz = srcNorm[i3 + 2]
              const tx = nm[0] * nx + nm[3] * ny + nm[6] * nz
              const ty = nm[1] * nx + nm[4] * ny + nm[7] * nz
              const tz = nm[2] * nx + nm[5] * ny + nm[8] * nz
              const inv = 1 / (Math.hypot(tx, ty, tz) || 1)
              norm[i3] = tx * inv
              norm[i3 + 1] = ty * inv
              norm[i3 + 2] = tz * inv
            }
          }
          let indices: Uint16Array
          if (prim.indices !== undefined) indices = readIndices(prim.indices)
          else {
            indices = new Uint16Array(vc)
            for (let i = 0; i < vc; i++) indices[i] = i
          }
          rawRuns.push({ filter, joint, slot, pos, norm, uv, indices })
          totalVerts += vc
        }
      }
      if (node.children) for (const child of node.children) walk(child, world)
    }
    walk(rootId, null)
  }

  const positions = new Float32Array(totalVerts * 3)
  const normals = new Float32Array(totalVerts * 3)
  const uvs = new Float32Array(totalVerts * 2)
  const runs: FighterRun[] = []
  let vertOffset = 0
  for (const r of rawRuns) {
    const vc = r.pos.length / 3
    positions.set(r.pos, vertOffset * 3)
    normals.set(r.norm, vertOffset * 3)
    uvs.set(r.uv, vertOffset * 2)
    runs.push({
      filter: r.filter,
      joint: r.joint,
      slot: r.slot,
      vertOffset,
      vertCount: vc,
      indices: r.indices,
    })
    vertOffset += vc
  }

  return { vertCount: totalVerts, positions, normals, uvs, runs, panels, glyphs, tips }
}

function decodeOct(ix: number, iy: number, out: Float32Array, off: number) {
  let x = ix / 127
  let y = iy / 127
  const z = 1 - Math.abs(x) - Math.abs(y)
  if (z < 0) {
    const ox = x
    const oy = y
    x = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1)
    y = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1)
  }
  const invLen = 1 / (Math.hypot(x, y, z) || 1)
  out[off] = x * invLen
  out[off + 1] = y * invLen
  out[off + 2] = z * invLen
}

export function decodeSplf(buffer: ArrayBuffer): DecodedFighter {
  const dv = new DataView(buffer)
  if (
    buffer.byteLength < 12 ||
    dv.getUint32(0, true) !== SPLF_MAGIC ||
    dv.getUint32(4, true) !== SPLF_VERSION
  )
    throw new Error('Invalid SPLF header')
  const metaLen = dv.getUint32(8, true)
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 12, metaLen))) as SplfMeta

  let off = 12 + metaLen
  const qPos = new Int16Array(buffer, off, meta.vertCount * 3)
  off += meta.vertCount * 6
  const qIdx = new Uint16Array(buffer, off, meta.indexCount)
  off += meta.indexCount * 2
  const qPanel = new Int16Array(buffer, off, meta.panelVertCount * 3)
  off += meta.panelVertCount * 6
  const qNormX = new Int8Array(buffer, off, meta.nonInkCount)
  off += meta.nonInkCount
  const qNormY = new Int8Array(buffer, off, meta.nonInkCount)
  off += meta.nonInkCount
  const qU = new Uint8Array(buffer, off, meta.nonInkCount)
  off += meta.nonInkCount
  const qV = new Uint8Array(buffer, off, meta.nonInkCount)

  const invScale = 1 / meta.posScale
  const positions = new Float32Array(meta.vertCount * 3)
  for (let i = 0; i < positions.length; i++) positions[i] = qPos[i] * invScale

  const normals = new Float32Array(meta.vertCount * 3)
  const uvs = new Float32Array(meta.vertCount * 2)
  const runs: FighterRun[] = []
  let vertOffset = 0
  let nonInkIdx = 0
  let indexPos = 0
  for (const [filterIdx, joint, slot, vertCount, indexCount] of meta.runs) {
    if (slot === 0) {
      for (let i = 0; i < vertCount; i++) {
        const v = vertOffset + i
        normals[v * 3 + 2] = 1
        uvs[v * 2] = 1
      }
    } else {
      for (let i = 0; i < vertCount; i++) {
        const v = vertOffset + i
        decodeOct(qNormX[nonInkIdx], qNormY[nonInkIdx], normals, v * 3)
        uvs[v * 2] = meta.uMin + qU[nonInkIdx] * meta.uStep
        uvs[v * 2 + 1] = meta.vMin + qV[nonInkIdx] * meta.vStep
        nonInkIdx++
      }
    }
    const indices = new Uint16Array(indexCount)
    let prev = 0
    for (let i = 0; i < indexCount; i++) {
      prev = (prev + qIdx[indexPos++]) & 0xffff
      indices[i] = prev
    }
    runs.push({
      filter: meta.filters[filterIdx],
      joint,
      slot,
      vertOffset,
      vertCount,
      indices,
    })
    vertOffset += vertCount
  }

  const panels: PanelGrid[] = []
  let panelPos = 0
  for (const [filterIdx, stride, rows] of meta.panels) {
    const count = stride * rows * 3
    const panelVerts = new Float32Array(count)
    for (let i = 0; i < count; i++) panelVerts[i] = qPanel[panelPos++] * invScale
    panels.push({ filter: meta.filters[filterIdx], stride, rows, positions: panelVerts })
  }

  return {
    vertCount: meta.vertCount,
    positions,
    normals,
    uvs,
    runs,
    panels,
    glyphs: meta.glyphs ?? {},
    tips: meta.tips ?? {},
  }
}
