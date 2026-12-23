import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { brotliCompressSync, constants } from 'node:zlib'
import { test } from 'vite-plus/test'
import { Mesh, SkinnedMesh } from 'three'
import { Sound } from '../src/audio.ts'
import band from '../src/band.mp3'
import { CORE_FILTERS, decodeGlb, decodeSplf, isGlb, isSplf } from '../src/fighterCodec.ts'
import { equipmentTips, resetHero } from '../src/fighterArt.ts'
import {
  ACCESSORIES,
  AVATARS,
  FACES,
  GEAR,
  Hero,
  eyeGlyphs,
  hasHeroRoster,
  loadHero,
  loadHeroCore,
  loadHeroRoster,
  needsHeroRoster,
} from '../src/hero.ts'
import { createGame } from '../src/sim.ts'
import { packFighter } from '../tools/packFighter.mjs'

const rawGlb = await readFile(new URL('../public/fighter.glb', import.meta.url))
const glbBuffer = rawGlb.buffer.slice(rawGlb.byteOffset, rawGlb.byteOffset + rawGlb.byteLength)

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
}

function brotli11(bytes: Uint8Array): Buffer {
  return brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_GENERIC,
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength,
    },
  })
}

test('direct GLB reader extracts exact glyphs, equipment tips, cloth panels, and vertex counts', () => {
  assert.ok(isGlb(glbBuffer))
  assert.ok(!isSplf(glbBuffer))
  const decoded = decodeGlb(glbBuffer)

  // Verify directly against the GLB JSON chunk.
  const dv = new DataView(glbBuffer)
  const jsonLen = dv.getUint32(12, true)
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glbBuffer, 20, jsonLen)))
  let expectedRigidVerts = 0
  let expectedPanelVerts = 0
  let expectedPanels = 0
  for (const nodeId of json.scenes[json.scene ?? 0].nodes) {
    const node = json.nodes[nodeId]
    const [piece] = (node.name ?? '').split('__')
    for (const prim of json.meshes[node.mesh].primitives) {
      const count = json.accessors[prim.attributes.POSITION].count
      if (piece.startsWith('panel')) {
        expectedPanelVerts += count
        expectedPanels++
      } else {
        expectedRigidVerts += count
      }
    }
  }

  assert.equal(decoded.vertCount, expectedRigidVerts)
  assert.equal(decoded.panels.length, expectedPanels)
  assert.equal(
    decoded.panels.reduce((sum, p) => sum + p.stride * p.rows, 0),
    expectedPanelVerts,
  )
  for (const face of FACES) assert.ok(decoded.glyphs[face], 'missing glyph for ' + face)
  assert.equal(Object.keys(decoded.glyphs).length, FACES.length)
  for (const role of ['warrior', 'ranger']) {
    const tip = decoded.tips[role]
    assert.ok(Array.isArray(tip) && tip.length === 3 && tip.every(Number.isFinite))
  }
})

test('direct GLB reader applies hierarchical node TRS transforms to positions and normals', () => {
  const pos = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])
  const norm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])
  const uv = new Float32Array([1, 0, 1, 0, 1, 0])
  const idx = new Uint16Array([0, 1, 2])
  const binLen = pos.byteLength + norm.byteLength + uv.byteLength + idx.byteLength
  const binPad = (4 - (binLen % 4)) % 4
  const bin = new Uint8Array(binLen + binPad)
  bin.set(new Uint8Array(pos.buffer), 0)
  bin.set(new Uint8Array(norm.buffer), pos.byteLength)
  bin.set(new Uint8Array(uv.buffer), pos.byteLength + norm.byteLength)
  bin.set(new Uint8Array(idx.buffer), pos.byteLength + norm.byteLength + uv.byteLength)

  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'head__base', translation: [1, 2, 3], children: [1] },
      { mesh: 0, rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 2, 2] },
    ],
    materials: [{ name: 'Core' }],
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }],
      },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
      { buffer: 0, byteOffset: pos.byteLength, byteLength: norm.byteLength },
      { buffer: 0, byteOffset: pos.byteLength + norm.byteLength, byteLength: uv.byteLength },
      { buffer: 0, byteOffset: pos.byteLength + norm.byteLength + uv.byteLength, byteLength: idx.byteLength },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    buffers: [{ byteLength: bin.byteLength }],
  }
  let jsonStr = JSON.stringify(gltf)
  const jsonPad = (4 - (new TextEncoder().encode(jsonStr).length % 4)) % 4
  jsonStr += ' '.repeat(jsonPad)
  const jsonBytes = new TextEncoder().encode(jsonStr)
  const total = 12 + 8 + jsonBytes.length + 8 + bin.length
  const glb = new ArrayBuffer(total)
  const dv = new DataView(glb)
  dv.setUint32(0, 0x46546c67, true)
  dv.setUint32(4, 2, true)
  dv.setUint32(8, total, true)
  dv.setUint32(12, jsonBytes.length, true)
  dv.setUint32(16, 0x4e4f534a, true)
  new Uint8Array(glb, 20, jsonBytes.length).set(jsonBytes)
  const binOff = 20 + jsonBytes.length
  dv.setUint32(binOff, bin.length, true)
  dv.setUint32(binOff + 4, 0x004e4942, true)
  new Uint8Array(glb, binOff + 8, bin.length).set(bin)

  const decoded = decodeGlb(glb)
  // Rotation +90deg around Y maps (1,0,0) -> (0,0,-1); scale 2 + translate (1,2,3) -> (1,2,1).
  assert.ok(Math.abs(decoded.positions[0] - 1) < 1e-5)
  assert.ok(Math.abs(decoded.positions[1] - 2) < 1e-5)
  assert.ok(Math.abs(decoded.positions[2] - 1) < 1e-5)
  // Normal (0,0,1) rotated +90deg around Y -> (1,0,0).
  assert.ok(Math.abs(decoded.normals[0] - 1) < 1e-5)
  assert.ok(Math.abs(decoded.normals[1]) < 1e-5)
  assert.ok(Math.abs(decoded.normals[2]) < 1e-5)
})

test(
  'packFighter SPLF round-trips every vertex, normal, UV, index, and cloth panel within bounds',
  { timeout: 20000 },
  () => {
    const glb = decodeGlb(glbBuffer)
    const { core, roster } = packFighter(glbBuffer)
    const coreBuf = toArrayBuffer(core)
    const rosterBuf = toArrayBuffer(roster)
    assert.ok(isSplf(coreBuf) && !isGlb(coreBuf))
    assert.ok(isSplf(rosterBuf) && !isGlb(rosterBuf))

    const coreBr = brotli11(core)
    const rosterBr = brotli11(roster)
    assert.ok(coreBr.byteLength < 42 * 1024, `fighter-core.bin.br too large: ${coreBr.byteLength}`)
    assert.ok(
      coreBr.byteLength + rosterBr.byteLength < 180 * 1024,
      `combined .br too large: ${coreBr.byteLength + rosterBr.byteLength}`,
    )

    const decCore = decodeSplf(coreBuf)
    const decRoster = decodeSplf(rosterBuf)
    assert.deepEqual(decCore.glyphs, glb.glyphs)
    assert.deepEqual(decCore.tips, glb.tips)
    assert.equal(decCore.vertCount + decRoster.vertCount, glb.vertCount)

    let maxPosErr = 0
    let maxNormErr = 0
    let maxUvErr = 0

    for (const [isCore, subset] of [
      [true, decCore],
      [false, decRoster],
    ] as const) {
      const expectedRuns = glb.runs.filter((r) => CORE_FILTERS.has(r.filter) === isCore)
      assert.equal(subset.runs.length, expectedRuns.length)
      for (let r = 0; r < expectedRuns.length; r++) {
        const exp = expectedRuns[r]
        const got = subset.runs[r]
        assert.equal(got.filter, exp.filter)
        assert.equal(got.joint, exp.joint)
        assert.equal(got.slot, exp.slot)
        assert.equal(got.vertCount, exp.vertCount)
        assert.deepEqual(got.indices, exp.indices)
        for (let i = 0; i < exp.vertCount; i++) {
          const ev = exp.vertOffset + i
          const gv = got.vertOffset + i
          for (let k = 0; k < 3; k++) {
            const err = Math.abs(subset.positions[gv * 3 + k] - glb.positions[ev * 3 + k])
            if (err > maxPosErr) maxPosErr = err
          }
          if (exp.slot === 0) {
            assert.equal(subset.normals[gv * 3], 0)
            assert.equal(subset.normals[gv * 3 + 1], 0)
            assert.equal(subset.normals[gv * 3 + 2], 1)
            assert.equal(subset.uvs[gv * 2], 1)
            assert.equal(subset.uvs[gv * 2 + 1], 0)
          } else {
            const nLen = Math.hypot(
              subset.normals[gv * 3],
              subset.normals[gv * 3 + 1],
              subset.normals[gv * 3 + 2],
            )
            assert.ok(Math.abs(nLen - 1) < 1e-5)
            const nErr = Math.hypot(
              subset.normals[gv * 3] - glb.normals[ev * 3],
              subset.normals[gv * 3 + 1] - glb.normals[ev * 3 + 1],
              subset.normals[gv * 3 + 2] - glb.normals[ev * 3 + 2],
            )
            if (nErr > maxNormErr) maxNormErr = nErr
            const uErr = Math.abs(subset.uvs[gv * 2] - glb.uvs[ev * 2])
            const vErr = Math.abs(subset.uvs[gv * 2 + 1] - glb.uvs[ev * 2 + 1])
            if (uErr > maxUvErr) maxUvErr = uErr
            if (vErr > maxUvErr) maxUvErr = vErr
            if (glb.uvs[ev * 2] === 1) assert.equal(subset.uvs[gv * 2], 1)
            if (glb.uvs[ev * 2 + 1] === 0) assert.equal(subset.uvs[gv * 2 + 1], 0)
          }
        }
      }

      const expectedPanels = glb.panels.filter((p) => CORE_FILTERS.has(p.filter) === isCore)
      assert.equal(subset.panels.length, expectedPanels.length)
      for (let p = 0; p < expectedPanels.length; p++) {
        assert.equal(subset.panels[p].filter, expectedPanels[p].filter)
        assert.equal(subset.panels[p].stride, expectedPanels[p].stride)
        assert.equal(subset.panels[p].rows, expectedPanels[p].rows)
        for (let k = 0; k < expectedPanels[p].positions.length; k++) {
          const err = Math.abs(subset.panels[p].positions[k] - expectedPanels[p].positions[k])
          if (err > maxPosErr) maxPosErr = err
        }
      }
    }

    assert.ok(maxPosErr < 0.0005, `maxPosErr ${maxPosErr} >= 0.0005`)
    assert.ok(maxNormErr < 0.025, `maxNormErr ${maxNormErr} >= 0.025`)
    assert.ok(maxUvErr < 0.015, `maxUvErr ${maxUvErr} >= 0.015`)
  },
)

test('core-only load constructs default roles and upgrades in place when roster loads', async () => {
  const { core, roster } = packFighter(glbBuffer)
  resetHero()
  assert.equal(hasHeroRoster(), false)
  assert.equal(needsHeroRoster({ role: 'mage' }), false)
  assert.equal(needsHeroRoster({ role: 'warrior', avatar: 0, gear: 0, face: 0, accessory: 0 }), false)
  assert.equal(needsHeroRoster({ role: 'ranger' }), false)
  assert.equal(needsHeroRoster({ avatar: 1 }), true)
  assert.equal(needsHeroRoster({ gear: 1 }), true)
  assert.equal(needsHeroRoster({ accessory: 1 }), true)
  assert.equal(needsHeroRoster({ face: 1 }), true)
  assert.equal(needsHeroRoster({ kind: 'grunt' }), true)
  assert.equal(needsHeroRoster({ kind: 'pouncer' }), true)

  await loadHeroCore(toArrayBuffer(core))
  assert.equal(hasHeroRoster(), false)
  for (const name of FACES) assert.ok(eyeGlyphs.get(name), 'core must include glyph ' + name)
  assert.ok(equipmentTips.get('Brushblade') && equipmentTips.get('Paint rail'))

  // Default mage, warrior, ranger all build and animate from core alone.
  const coreHeroes = ['mage', 'warrior', 'ranger'].map((role) => {
    const hero = new Hero({ role, skin: 0 })
    hero.animate(1 / 60, { menu: true })
    const body = hero.root.children[0] as SkinnedMesh
    assert.ok(body.geometry.index!.count > 0)
    let hasCloth = false
    hero.root.traverse((obj) => {
      if (obj instanceof Mesh && obj.geometry.attributes.fabric) hasCloth = true
    })
    assert.ok(hasCloth, role + ' must have Jacket cloth in core')
    return hero
  })

  // Upgrade with roster while coreHeroes remain alive.
  await loadHeroRoster(toArrayBuffer(roster))
  assert.equal(hasHeroRoster(), true)

  const looks = [
    ...AVATARS.map((_, avatar) => ({ avatar })),
    ...FACES.slice(1).map((_, i) => ({ face: i + 1 })),
    ...GEAR.slice(1).map((_, i) => ({ gear: i + 1 })),
    ...ACCESSORIES.slice(1).map((_, i) => ({ accessory: i + 1 })),
  ].map((options) => new Hero({ role: 'mage', skin: 0, ...options }))

  const kinds = [
    'grunt',
    'gunner',
    'brute',
    'monolith',
    'pouncer',
    'arcwing',
    'sower',
    'wick',
    'binder',
    'shellac',
    'thicket',
    'pod',
  ]
  const rivals = kinds.map((kind) => {
    const hero = new Hero({ role: 'mage', skin: 0, kind })
    hero.animate(1 / 60, { speed: 2 })
    return hero
  })
  // Every rival has its own silhouette, the bosses and their props included.
  const shapes = rivals.map((hero) => (hero.root.children[0] as SkinnedMesh).geometry.index!.array.join(','))
  assert.equal(new Set(shapes).size, kinds.length)

  const basePos = (looks[0].root.children[0] as SkinnedMesh).geometry.attributes.position
  const indexSets = new Set<string>()
  for (const hero of [...coreHeroes, ...looks, ...rivals]) {
    const body = hero.root.children[0] as SkinnedMesh
    assert.equal(body.geometry.attributes.position, basePos)
    assert.ok(body.geometry.index!.count > 0)
  }
  for (const hero of looks) {
    const body = hero.root.children[0] as SkinnedMesh
    indexSets.add(body.geometry.index!.array.join(','))
  }
  assert.equal(indexSets.size, looks.length)

  for (const hero of [...coreHeroes, ...looks, ...rivals]) hero.dispose()
})

test('browser loaders fall back to /fighter.glb when .bin assets 404 or return SPA HTML', async () => {
  const originalFetch = globalThis.fetch
  try {
    // 1) 404 fallback in loadHero()
    resetHero()
    const seen: string[] = []
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input)
      seen.push(url)
      if (url === '/fighter.glb') return new Response(glbBuffer.slice(0), { status: 200 })
      return new Response('Not found', { status: 404 })
    }) as typeof fetch
    await loadHero()
    assert.equal(hasHeroRoster(), true)
    assert.ok(seen.includes('/fighter-core.bin') && seen.includes('/fighter.glb'))
    const hero1 = new Hero({ role: 'warrior', skin: 0, kind: 'pouncer' })
    assert.ok((hero1.root.children[0] as SkinnedMesh).geometry.index!.count > 0)
    hero1.dispose()

    // 2) SPA HTML fallback in loadHeroCore() -> loadHeroRoster() becomes a no-op
    resetHero()
    const seenSpa: string[] = []
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input)
      seenSpa.push(url)
      if (url === '/fighter.glb') return new Response(glbBuffer.slice(0), { status: 200 })
      return new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    }) as typeof fetch
    await loadHeroCore()
    assert.equal(hasHeroRoster(), true)
    await loadHeroRoster()
    assert.ok(!seenSpa.includes('/fighter-roster.bin'))
    const hero2 = new Hero({ role: 'ranger', skin: 0, gear: 8, accessory: 2 })
    assert.ok((hero2.root.children[0] as SkinnedMesh).geometry.index!.count > 0)
    hero2.dispose()
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Sound defers band.mp3 fetch until match start or audio preview', () => {
  const g = globalThis as unknown as {
    window?: unknown
    document?: unknown
    AudioContext?: unknown
    fetch?: typeof fetch
  }
  const prevWindow = g.window
  const prevDocument = g.document
  const prevAudioContext = g.AudioContext
  const prevFetch = g.fetch

  const fetched: string[] = []
  const param = () => ({
    value: 0,
    setTargetAtTime() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  })
  const node = () => ({
    gain: param(),
    threshold: param(),
    knee: param(),
    ratio: param(),
    attack: param(),
    release: param(),
    frequency: param(),
    Q: param(),
    pan: param(),
    type: '',
    buffer: null,
    context: { currentTime: 0 },
    connect(target: unknown) {
      return target
    },
    setPeriodicWave() {},
    start() {},
    stop() {},
  })
  class FakeAudioContext {
    state = 'running'
    sampleRate = 44100
    currentTime = 0
    destination = {}
    createGain = node
    createDynamicsCompressor = node
    createStereoPanner = node
    createConvolver = node
    createBiquadFilter = node
    createOscillator = node
    createBufferSource = node
    createPeriodicWave() {
      return {}
    }
    createBuffer(_ch: number, len: number) {
      return { getChannelData: () => new Float32Array(len), copyToChannel() {} }
    }
    resume() {
      return Promise.resolve()
    }
    decodeAudioData() {
      return Promise.resolve({ getChannelData: () => new Float32Array(1) })
    }
  }

  try {
    g.AudioContext = FakeAudioContext
    g.window = { AudioContext: FakeAudioContext }
    g.document = { hidden: false }
    g.fetch = (async (input: string | URL | Request) => {
      fetched.push(String(input))
      return new Response(new ArrayBuffer(8), { status: 200 })
    }) as typeof fetch

    const settings = { sound: true, musicVolume: 70, effectsVolume: 90, track: 'shuffle' as const }
    const sound = new Sound(settings)
    sound.enable()
    sound.configure()
    sound.track(undefined, 'menu')
    assert.deepEqual(fetched, [], 'menu clicks and configure() must not fetch band.mp3')

    // Audio preview triggers deferred load.
    sound.track(undefined, 'audio')
    assert.deepEqual(fetched, [band])

    // Match start triggers deferred load too (fresh instance).
    fetched.length = 0
    const matchSound = new Sound({ sound: true, musicVolume: 70, effectsVolume: 90, track: 'tide' })
    matchSound.enable()
    assert.deepEqual(fetched, [])
    const game = createGame('training', [{ id: 'p1', name: 'Rae', role: 'mage', skin: 0 }])
    matchSound.begin(game, 'p1', false)
    assert.deepEqual(fetched, [band])

    // Classic synth track never fetches band.mp3.
    fetched.length = 0
    const classicSound = new Sound({ sound: true, musicVolume: 70, effectsVolume: 90, track: 'classic' })
    classicSound.enable()
    classicSound.begin(game, 'p1', false)
    classicSound.track(game)
    assert.deepEqual(fetched, [])
  } finally {
    g.window = prevWindow
    g.document = prevDocument
    g.AudioContext = prevAudioContext
    g.fetch = prevFetch
  }
})
