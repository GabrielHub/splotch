import { createHash } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { CORE_FILTERS, SPLF_MAGIC, SPLF_VERSION, decodeGlb } from '../src/fighterCodec.ts'

function encodeOct(nx, ny, nz) {
  const inv = 1 / (Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1)
  let ox = nx * inv
  let oy = ny * inv
  if (nz < 0) {
    const tx = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1)
    const ty = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1)
    ox = tx
    oy = ty
  }
  return [
    Math.max(-127, Math.min(127, Math.round(ox * 127))),
    Math.max(-127, Math.min(127, Math.round(oy * 127))),
  ]
}

function quantizeRange(minVal, maxVal, exactAnchor) {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return { min: 0, step: 1 }
  if (maxVal === minVal) return { min: minVal, step: 1 }
  if (exactAnchor >= minVal && exactAnchor <= maxVal) {
    const rawStep = (maxVal - minVal) / 255
    const anchorIdx = Math.max(0, Math.min(255, Math.round((exactAnchor - minVal) / rawStep)))
    const lowStep = anchorIdx > 0 ? (exactAnchor - minVal) / anchorIdx : 0
    const highStep = anchorIdx < 255 ? (maxVal - exactAnchor) / (255 - anchorIdx) : 0
    const step = Math.max(lowStep, highStep) || 1
    return { min: exactAnchor - anchorIdx * step, step }
  }
  return { min: minVal, step: (maxVal - minVal) / 255 }
}

function encodeSubset(decoded, isCore) {
  const runs = decoded.runs.filter((r) => CORE_FILTERS.has(r.filter) === isCore)
  const panels = decoded.panels.filter((p) => CORE_FILTERS.has(p.filter) === isCore)

  let maxAbsPos = 0
  let vertCount = 0
  let nonInkCount = 0
  let indexCount = 0
  let minU = Infinity,
    maxU = -Infinity,
    minV = Infinity,
    maxV = -Infinity

  for (const r of runs) {
    vertCount += r.vertCount
    indexCount += r.indices.length
    if (r.slot !== 0) nonInkCount += r.vertCount
    for (let i = 0; i < r.vertCount; i++) {
      const v = r.vertOffset + i
      const v3 = v * 3
      maxAbsPos = Math.max(
        maxAbsPos,
        Math.abs(decoded.positions[v3]),
        Math.abs(decoded.positions[v3 + 1]),
        Math.abs(decoded.positions[v3 + 2]),
      )
      if (r.slot !== 0) {
        const u = decoded.uvs[v * 2]
        const vt = decoded.uvs[v * 2 + 1]
        if (u < minU) minU = u
        if (u > maxU) maxU = u
        if (vt < minV) minV = vt
        if (vt > maxV) maxV = vt
      }
    }
  }
  let panelVertCount = 0
  for (const p of panels) {
    panelVertCount += p.stride * p.rows
    for (let i = 0; i < p.positions.length; i++) maxAbsPos = Math.max(maxAbsPos, Math.abs(p.positions[i]))
  }

  let posScale = 8192
  while (maxAbsPos * posScale > 32766 && posScale > 1) posScale >>= 1
  const { min: uMin, step: uStep } = quantizeRange(minU, maxU, 1)
  const { min: vMin, step: vStep } = quantizeRange(minV, maxV, 0)

  const filterIndex = new Map()
  const filters = []
  const internFilter = (name) => {
    let idx = filterIndex.get(name)
    if (idx === undefined) {
      idx = filters.length
      filters.push(name)
      filterIndex.set(name, idx)
    }
    return idx
  }

  const qPos = new Int16Array(vertCount * 3)
  const qIdx = new Uint16Array(indexCount)
  const qPanel = new Int16Array(panelVertCount * 3)
  const qNormX = new Int8Array(nonInkCount)
  const qNormY = new Int8Array(nonInkCount)
  const qU = new Uint8Array(nonInkCount)
  const qV = new Uint8Array(nonInkCount)

  const metaRuns = []
  let outVert = 0
  let outNonInk = 0
  let outIdx = 0
  for (const r of runs) {
    metaRuns.push([internFilter(r.filter), r.joint, r.slot, r.vertCount, r.indices.length])
    for (let i = 0; i < r.vertCount; i++) {
      const srcV = r.vertOffset + i
      const src3 = srcV * 3
      const dst3 = outVert * 3
      qPos[dst3] = Math.round(decoded.positions[src3] * posScale)
      qPos[dst3 + 1] = Math.round(decoded.positions[src3 + 1] * posScale)
      qPos[dst3 + 2] = Math.round(decoded.positions[src3 + 2] * posScale)
      if (r.slot !== 0) {
        const [ox, oy] = encodeOct(
          decoded.normals[src3],
          decoded.normals[src3 + 1],
          decoded.normals[src3 + 2],
        )
        qNormX[outNonInk] = ox
        qNormY[outNonInk] = oy
        qU[outNonInk] = Math.max(0, Math.min(255, Math.round((decoded.uvs[srcV * 2] - uMin) / uStep)))
        qV[outNonInk] = Math.max(0, Math.min(255, Math.round((decoded.uvs[srcV * 2 + 1] - vMin) / vStep)))
        outNonInk++
      }
      outVert++
    }
    let prev = 0
    for (let i = 0; i < r.indices.length; i++) {
      const idx = r.indices[i]
      qIdx[outIdx++] = (idx - prev) & 0xffff
      prev = idx
    }
  }

  const metaPanels = []
  let outPanel = 0
  for (const p of panels) {
    metaPanels.push([internFilter(p.filter), p.stride, p.rows])
    for (let i = 0; i < p.positions.length; i++) qPanel[outPanel++] = Math.round(p.positions[i] * posScale)
  }

  const meta = {
    posScale,
    uMin,
    uStep,
    vMin,
    vStep,
    vertCount,
    nonInkCount,
    indexCount,
    panelVertCount,
    filters,
    runs: metaRuns,
    panels: metaPanels,
    ...(isCore ? { glyphs: decoded.glyphs, tips: decoded.tips } : {}),
  }

  let metaJson = JSON.stringify(meta)
  let metaBytes = new TextEncoder().encode(metaJson)
  const pad = (4 - (metaBytes.length % 4)) % 4
  if (pad) {
    metaJson += ' '.repeat(pad)
    metaBytes = new TextEncoder().encode(metaJson)
  }

  const payloadSize =
    qPos.byteLength +
    qIdx.byteLength +
    qPanel.byteLength +
    qNormX.byteLength +
    qNormY.byteLength +
    qU.byteLength +
    qV.byteLength
  const totalBytes = 12 + metaBytes.length + payloadSize
  const out = new Uint8Array(totalBytes)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, SPLF_MAGIC, true)
  dv.setUint32(4, SPLF_VERSION, true)
  dv.setUint32(8, metaBytes.length, true)
  out.set(metaBytes, 12)

  let off = 12 + metaBytes.length
  const copy = (view) => {
    out.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength), off)
    off += view.byteLength
  }
  copy(qPos)
  copy(qIdx)
  copy(qPanel)
  copy(qNormX)
  copy(qNormY)
  copy(qU)
  copy(qV)
  return out
}

export function packFighter(glbBuffer) {
  const decoded = decodeGlb(glbBuffer)
  return {
    core: encodeSubset(decoded, true),
    roster: encodeSubset(decoded, false),
  }
}

// Ship the packed fighters under names that follow their content, so a browser
// can keep them for good and still never pair old models with new code.
export function fighterFiles() {
  let files
  const rename = (text) => {
    for (const { from, name } of files) text = text.replaceAll(from, '/' + name)
    return text
  }
  return {
    name: 'fighter-files',
    apply: 'build',
    async buildStart() {
      const raw = await readFile('public/fighter.glb')
      const packed = packFighter(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
      files = Object.entries(packed).map(([part, source]) => {
        const hash = createHash('sha256').update(source).digest('base64url').slice(0, 8)
        return { from: `/fighter-${part}.bin`, name: `assets/fighter-${part}-${hash}.bin`, source }
      })
    },
    transform(code, id) {
      if (id.endsWith('/src/fighterArt.ts')) return { code: rename(code), map: null }
    },
    transformIndexHtml: rename,
    generateBundle() {
      for (const { name, source } of files) this.emitFile({ type: 'asset', fileName: name, source })
    },
    async closeBundle() {
      await rm('dist/fighter.glb', { force: true })
    },
  }
}
