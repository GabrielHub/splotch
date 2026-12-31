import { Sphere, type Frustum, type Group } from 'three'

export type PuppetBounds = { hero: { root: Group; roughly?(on: boolean): void }; dead: number }
const body = new Sphere()

// The root is at the feet, directly under the scene. Leave room for a
// fully extended weapon and trailing cloth without skinning any vertices.
// Detached pieces can tumble far beyond the bind pose.
export function inView(frustum: Frustum, puppet: PuppetBounds, pad = 0) {
  if (puppet.dead > 0) return true
  const { position, scale } = puppet.hero.root
  body.center.copy(position)
  body.center.y += scale.x
  body.radius = 2.8 * scale.x + pad
  return frustum.intersectsSphere(body)
}
