import { Color, Vector4, type PointLight } from 'three'
import { uniformArray } from 'three/tsl'

// The custom shaders work in display colors. Give the fog and wet surfaces
// one snapshot of the same three lights that illuminate the stone and cast.
const count = 3
export const LIGHTS = count

export class SpellLights {
  readonly uniforms = {
    sources: { value: Array.from({ length: count }, () => new Vector4()) },
    radiance: { value: Array.from({ length: count }, () => new Color()) },
  }
  // What the shaders read. Both follow the lists above.
  readonly sources = uniformArray(this.uniforms.sources.value, 'vec4')
  readonly radiance = uniformArray(this.uniforms.radiance.value, 'color')

  update(lights: readonly PointLight[]) {
    const { sources, radiance } = this.uniforms
    for (let i = 0; i < count; i++) {
      const light = lights[i]
      if (!light || light.intensity <= 0.01) {
        sources.value[i].w = 0
        continue
      }
      const { x, y, z } = light.position
      sources.value[i].set(x, y, z, light.intensity)
      radiance.value[i].copy(light.color).convertLinearToSRGB()
    }
  }
}
