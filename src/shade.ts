import { mat2, mix, sRGBTransferOETF, uniform, vec2 } from 'three/tsl'
import { NodeMaterial, type Node } from 'three/webgpu'

// A value inside a shader. Three types each step of a chain by its exact kind,
// which says little about a drawing and a great deal about the type checker.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Shade = Node & Record<string, any>

// A 2 x 2 matrix by columns, in the order GLSL takes them. Three reads four
// plain numbers by rows, which would turn every halftone the other way.
export const turn = (a: number, b: number, c: number, d: number): Shade => mat2(vec2(a, b), vec2(c, d))
// The angle our halftone screens are printed at.
export const SCREEN = turn(0.92, 0.39, -0.39, 0.92)

// 1 while a pass draws finished colors for the eye, 0 while it draws light for
// another pass to use, such as the water mirror.
export const finished = uniform(1)
// Every material ends here. The canvas takes our colors as they are, so that
// inks blend the way they do on paper, and nothing after us converts them.
export const display = (light: Shade): Shade => mix(light, sRGBTransferOETF(light), finished) as Shade

// A material drawn wholly by us. `uniforms` holds what the rest of the game
// sets by name, exactly as before.
export class Drawn<U extends Record<string, unknown> = Record<string, unknown>> extends NodeMaterial {
  constructor(
    readonly uniforms: U,
    options: Partial<NodeMaterial> = {},
  ) {
    super()
    this.fog = this.lights = false
    Object.assign(this, options)
  }
}
