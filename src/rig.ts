import { Bone, Matrix4, Skeleton, Uint32BufferAttribute } from 'three'
import { DANGLE } from './arsenal.ts'

// Bind pivots in art/fighter.py coordinates.
export const bind = {
  chest: [0, 330, 0],
  head: [0, 509, 0],
  armR: [-103, 422, 0],
  handR: [-162, 357, 8],
  armL: [103, 422, 0],
  handL: [162, 357, 8],
  thighR: [-48, 325, 0],
  shinR: [-72, 202, 0],
  footR: [-87, 121, 0],
  tail: [-70, 492, -96],
  thighL: [48, 325, 0],
  shinL: [72, 202, 0],
  footL: [87, 121, 0],
  coat: [0, 330, 0],
  sleeveL: [103, 422, 0],
  sleeveR: [-103, 422, 0],
  // Swing from the weapon. The hero moves both to where it carries them.
  charm: DANGLE,
  lamp: DANGLE,
  // Bends inside a rigid piece. Each shares its parent's origin, so anything
  // measured from the chest, elbow or neck stays where it was. See `hinges`.
  ribs: [0, 330, 0],
  fistL: [162, 357, 8],
  fistR: [-162, 357, 8],
  prop: [-162, 357, 8],
  crest: [0, 509, 0],
  // The eyes in the visor, and the signs that take their place. See visor.ts.
  eyes: [0, 509, 0],
  wince: [0, 509, 0],
  out: [0, 509, 0],
  glad: [0, 509, 0],
  // The hair of the brush staff.
  tuft: [-162, 357, 8],
}
export type Joint = keyof typeof bind
export const joints = Object.keys(bind) as Joint[]

const moved = new Matrix4()
// Fills the places that nobody uses.
const spare = new Bone()
// A shader is made for a skeleton of one size. With the same size for everyone,
// whoever walks in finds theirs ready. No creature has more bones than this.
export const BONES = 50
export class Frame extends Skeleton {
  private readonly real: number
  constructor(bones: Bone[]) {
    super([...bones, ...Array<Bone>(BONES - bones.length).fill(spare)])
    this.real = bones.length
  }
  override update() {
    const { bones, boneInverses, boneMatrices, real } = this
    for (let i = 0; i < real; i++)
      moved.multiplyMatrices(bones[i].matrixWorld, boneInverses[i]).toArray(boneMatrices!, i * 16)
  }
}

// Which bones each corner follows. In 16 bits they would fit as well, but the
// fallback on Windows then makes every skinned shader a second time when it is
// first drawn, a tenth of a second each.
export const boneNumbers = (bones: ArrayLike<number>) => new Uint32BufferAttribute(bones as number[], 4)
