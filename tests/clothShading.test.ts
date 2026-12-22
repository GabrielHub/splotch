import { test } from 'vite-plus/test'
import assert from 'node:assert/strict'
import { BufferAttribute, BufferGeometry, PlaneGeometry } from 'three'
import { shade } from '../src/cloth.ts'

test('cloth is shaded with the normals Three.js would give it', () => {
  const g = new PlaneGeometry(1, 1, 5, 7)
  g.deleteAttribute('normal')
  const p = g.attributes.position
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(i * 12.9 + pass) * 0.2)
    const expected = new BufferGeometry()
    expected.setIndex(g.index)
    expected.setAttribute('position', new BufferAttribute(p.array.slice(), 3))
    expected.computeVertexNormals()
    shade(g)
    const [a, b] = [g.attributes.normal.array, expected.attributes.normal.array]
    for (let i = 0; i < b.length; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-5)
  }
})
