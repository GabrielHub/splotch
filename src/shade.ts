import {
  int,
  mat2,
  mix,
  normalize,
  positionView,
  screenCoordinate,
  screenSize,
  sRGBTransferOETF,
  uniform,
  vec2,
} from 'three/tsl'
import { NodeMaterial, UniformArrayNode, Vector4, type Node } from 'three/webgpu'

// A value inside a shader. Three types each step of a chain by its exact kind,
// which says little about a drawing and a great deal about the type checker.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Shade = Node & { [name: string]: any } & ((...parts: any[]) => Shade)
/* eslint-enable @typescript-eslint/no-explicit-any */

// A 2 x 2 matrix by columns, in the order GLSL takes them. Three reads four
// plain numbers by rows, which would turn every halftone the other way.
export const turn = (a: number, b: number, c: number, d: number): Shade => mat2(vec2(a, b), vec2(c, d))
// The angle our halftone screens are printed at.
export const SCREEN = turn(0.92, 0.39, -0.39, 0.92)
// Towards the camera. Three's own answer is a fixed one for a flat camera, such
// as the one that takes the portraits.
export const toEye = normalize(positionView.negate())
// Where a point is on the picture, in pixels up from its lower left corner.
// Three counts down from the top, which would lean every screen the other way.
export const onScreen = vec2(screenCoordinate.x, screenSize.y.sub(screenCoordinate.y))

// 1 while a pass draws finished colors for the eye, 0 while it draws light for
// another pass to use, such as the water mirror.
export const finished = uniform(1)
// Every material ends here. The canvas takes our colors as they are, so that
// inks blend the way they do on paper, and nothing after us converts them.
export const display = (light: Shade): Shade => mix(light, sRGBTransferOETF(light), finished) as Shade

// A material drawn wholly by us. `uniforms` holds what the rest of the game
// sets by name, exactly as before.
export class Drawn<U extends Record<string, unknown> = Record<string, unknown>> extends NodeMaterial {
  readonly uniforms: U
  constructor(uniforms: U, options: Partial<NodeMaterial> = {}) {
    super()
    this.uniforms = uniforms
    this.fog = this.lights = false
    // Glass and paper seen from both sides are still drawn once.
    this.forceSinglePass = true
    Object.assign(this, options)
  }
  // Our shaders multiply by their own alpha. The flag only picks the blending.
  override setupPremultipliedAlpha(_builder: unknown, out: Shade) {
    return out as never
  }
}

// Every fighter has its own colors and wounds but shares one shader. Reading
// them from whichever material is being drawn keeps it that way: a value of a
// material's own would have Three build the whole shader again for each spawn.
type Worn = { effects: Record<string, { value: unknown }> }
const worn = (frame: { material?: unknown }, name: string) => (frame.material as Worn).effects[name].value
export const wornValue = (name: string, start: unknown): Shade =>
  uniform(start as number).onObjectUpdate((frame: unknown) =>
    worn(frame as { material: unknown }, name),
  ) as Shade

type ListNode = new (
  list: unknown[],
  type: string,
) => { array: unknown[]; value: Float32Array; updateType: string; update(frame: unknown): void }
class WornList extends (UniformArrayNode as unknown as ListNode) {
  readonly wears: string
  constructor(name: string, list: unknown[], type: string) {
    super(list, type)
    this.wears = name
    this.updateType = 'object'
  }
  override update(frame: unknown) {
    this.array = worn(frame as { material?: unknown }, this.wears) as unknown[]
    super.update(frame)
  }
}
export const wornList = (name: string, list: unknown[], type: string): Shade =>
  new WornList(name, list, type) as unknown as Shade

// Single numbers, four to a vector. Three works each value out anew for every
// draw of every fighter, so a dozen of them cost more than drawing with them.
class WornNumbers extends (UniformArrayNode as unknown as ListNode) {
  readonly wears: readonly string[]
  constructor(names: readonly string[]) {
    super(
      Array.from({ length: Math.ceil(names.length / 4) }, () => new Vector4()),
      'vec4',
    )
    this.wears = names
    this.updateType = 'object'
  }
  override update(frame: unknown) {
    this.wears.forEach((name, i) => (this.value[i] = worn(frame as { material?: unknown }, name) as number))
  }
}
export function wornNumbers<const N extends readonly string[]>(...names: N) {
  const list = new WornNumbers(names) as unknown as Shade
  return names.map((_, i) => list.element(int(i >> 2))['xyzw'[i % 4]]) as { [K in keyof N]: Shade }
}
