import { Shape, ShapeGeometry } from 'three'

// A blot of ink with ragged arms.
export function splash(radius: number, seed: number) {
  const shape = new Shape()
  const spokes = 64
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2
    const spike = i % 5 === 0 ? 0.5 * Math.abs(Math.sin(i * seed)) : 0
    const r = radius * (0.8 + 0.09 * Math.sin(3 * a + seed) + 0.05 * Math.sin(7 * a) + spike)
    if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  return new ShapeGeometry(shape)
}
