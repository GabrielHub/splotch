import type { Object3D } from 'three'

// Only solid foreground objects and their lights. Excluding the paving,
// particles and HUD also keeps the water mirror from sampling its own target.
export const REFLECTED = 1

// Spells bright enough to spill light over what surrounds them.
export const GLOWING = 2

// Whatever stops a ray through the clouds: the court, the hall and the cast.
export const SOLID = 3

// Every pass sees the same lights. Three keys programs by light count, and the
// shadow pass takes its count from whatever was drawn before it, so a pass
// without lights would have each shadow link again in the middle of a fight.
export const lit = (light: Object3D) => {
  light.layers.enable(REFLECTED)
  light.layers.enable(GLOWING)
  light.layers.enable(SOLID)
}

// Reserve one stencil value for the visible pixels of local fighters.
// The other nonzero values distinguish individual opponent outlines.
export const LOCAL_INK = 255

// And one for the paving, so that marks on the floor can find it.
export const FLOOR_INK = 254
