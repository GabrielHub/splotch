// Only solid foreground objects and their lights. Excluding the paving,
// particles and HUD also keeps the water mirror from sampling its own target.
export const REFLECTED = 1

// Spells bright enough to spill light over what surrounds them.
export const GLOWING = 2

// Reserve one stencil value for the visible pixels of local fighters.
// The other nonzero values distinguish individual opponent outlines.
export const LOCAL_INK = 255
