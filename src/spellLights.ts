import { Color, Vector4, type PointLight } from 'three'

// The custom shaders work in display colors. Give the fog and wet surfaces
// one snapshot of the same three lights that illuminate the stone and cast.
const count = 3
export const spellLightShader = /* glsl */ `
const int LIGHTS=${count};
uniform vec4 sources[LIGHTS];
uniform vec3 radiance[LIGHTS];
`

export class SpellLights {
  readonly uniforms = {
    sources: { value: Array.from({ length: count }, () => new Vector4()) },
    radiance: { value: Array.from({ length: count }, () => new Color()) },
  }
  active = false

  update(lights: readonly PointLight[]) {
    this.active = false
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
      if (y > 0.5 || light.intensity > 0.5) this.active = true
    }
  }
}
