import type { Piece } from './courts.ts'

// A few stones and what stands on them, worked out once and set down whole. A
// court asks for some by name and the builder finds room, turning each a quarter
// at a time. To make one, sculpt it in the dev lab and copy it.
//
// `stones` is seen from above with the far row first. A dot leaves the court as it
// is, and a digit is how many steps a stone stands above it. Stone slopes from the
// middle of one to the middle of the next. Both sides are odd, so there is a stone
// in the middle to set it down by. `cover` is placed from there too, and its height
// counts from the stone it stands on.
export type Unit = { stones: readonly string[]; cover?: readonly Piece[] }
export const STEP = 0.11
// Any higher and a level shot, which leaves a hand 1.1 metres up, would hit the stone.
export const STEPS = 5

export const UNITS = {
  // A planting bed on its own earth.
  bed: {
    stones: ['.121.', '14441', '.121.'],
    cover: [{ x: 0, z: 0, w: 3.2, d: 1.3, h: 2.1, yaw: 0 }],
  },
  // A low hill with nothing on it. From the top a shot clears most low cover.
  knoll: { stones: ['.121.', '13553', '.1331'] },
} as const satisfies Record<string, Unit>
export type UnitName = keyof typeof UNITS

export type Stone = { i: number; j: number; rise: number }
// The stones and the cover of a unit after some quarter turns, counted in stones
// and metres from its middle.
export function turned(unit: Unit, turns: number) {
  const { stones, cover = [] } = unit
  const [right, near] = [(stones[0].length - 1) / 2, (stones.length - 1) / 2]
  // The way `yaw` turns things: x goes to -z.
  const spin = (x: number, z: number) => {
    for (let n = 0; n < turns % 4; n++) [x, z] = [z, -x]
    return [x + 0, z + 0]
  }
  return {
    stones: stones.flatMap((row, r) =>
      [...row].flatMap((mark, c): Stone[] => {
        if (mark === '.') return []
        const [i, j] = spin(c - right, r - near)
        return [{ i, j, rise: +(Number(mark) * STEP).toFixed(2) }]
      }),
    ),
    cover: cover.map((p): Piece => {
      const [x, z] = spin(p.x, p.z)
      return { ...p, x, z, yaw: p.yaw + ((turns % 4) * Math.PI) / 2 }
    }),
  }
}
