// What a fighter's visor says. The eyes they chose blink, narrow as they wind
// up and shut against a blow. A few drawn signs take their place: screwed up
// when it hurts, crossed out by a knockout and curved for a win. Each sign is a
// joint of its own that shrinks out of sight, as the lit shapes of a boss do.
import type { Bone } from 'three'
import type { DecodedFighter, FighterRun } from './fighterCodec.ts'
import { look, shown } from './looks.ts'
import type { Joint } from './rig.ts'

export const faces = look('faces', { title: 'Visors that react', on: true, free: true, ms: 0 })

// The eyes are lit, so the glass around them takes a little of their color. The
// ink shader reads this one. See inkMaterial.ts.
export const visorLight = look('visorLight', {
  title: 'Eyes that light the glass they float in',
  on: true,
  free: true,
  ms: 0,
})

const PX = 1 / 375
const LIT = 8
export const SIGNS = ['wince', 'out', 'glad'] as const
export type Sign = (typeof SIGNS)[number]
// The part of an outfit that holds the signs.
export const VISOR_SIGNS = 'signs'
// The middle of the eyes, from the neck they turn on. A monster's sit higher.
const NECK = 509
const MIDDLE = (591 - NECK) * PX,
  FOE = (634 - NECK) * PX

type P = readonly [x: number, y: number]
type Stroke = readonly [P, P]
// One eye, drawn from its own middle. +X is away from the nose.
const strokes: Record<Sign, readonly Stroke[]> = {
  wince: [
    [
      [-33, 1],
      [34, 30],
    ],
    [
      [-33, -1],
      [34, -28],
    ],
  ],
  out: [
    [
      [-27, 27],
      [27, -27],
    ],
    [
      [-27, -27],
      [27, 27],
    ],
  ],
  glad: [
    [
      [-35, -15],
      [1, 21],
    ],
    [
      [-1, 21],
      [35, -15],
    ],
  ],
}
const EYE = 46
// The glass leans out towards the brow.
const glass = (y: number) => 89 + 0.128 * (y - 535) + 3

export function signs(joint: (name: Sign) => number): DecodedFighter {
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    runs: FighterRun[] = []
  for (const sign of SIGNS) {
    const vertOffset = positions.length / 3
    const indices: number[] = []
    for (const side of [1, -1])
      for (const [a, b] of strokes[sign]) {
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
        const reach = 8 / Math.hypot(dx, dy)
        const [nx, ny] = [-dy * reach, dx * reach]
        const at = positions.length / 3 - vertOffset
        for (const [x, y] of [
          [a[0] - nx, a[1] - ny],
          [b[0] - nx, b[1] - ny],
          [b[0] + nx, b[1] + ny],
          [a[0] + nx, a[1] + ny],
        ]) {
          positions.push(side * (EYE + x) * PX, (591 + y) * PX, glass(591 + y) * PX)
          normals.push(0, -0.13, 0.99)
          uvs.push(1, 0)
        }
        indices.push(...(side === 1 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => at + i))
      }
    runs.push({
      filter: VISOR_SIGNS,
      joint: joint(sign),
      slot: LIT,
      vertOffset,
      vertCount: positions.length / 3 - vertOffset,
      indices: Uint16Array.from(indices),
    })
  }
  return {
    vertCount: positions.length / 3,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    runs,
    panels: [],
    glyphs: {},
    tips: {},
  }
}

export type Feeling = {
  hit: number
  // How far a blow is wound up, 0 to 1.
  charge: number
  mood?: 'win' | 'lose'
  // What a dance or a sulk calls for.
  acting?: Sign
  down: boolean
}
// Seconds a face stays screwed up, and how long an eye takes to blink.
const STING = 0.34
const BLINK = 0.15
// How far the eyes can slide before they reach the frame.
const GAZE = 9 * PX
let made = 0

export class Visor {
  private readonly rig: Record<Joint, Bone>
  // A monster has only the eyes it came with.
  private readonly foe: boolean
  // Nobody blinks along with their neighbour.
  private readonly beat = (made = (made + 1) % 97) * 0.618
  private clock = 0
  private next: number
  private last = 0
  private sting = 0
  private open = 1
  // How far along the glass the eyes have wandered, and where to.
  private gaze = 0
  private glance = 0
  // How brightly the glass is lit, for the ink that prints it.
  private readonly light: { value: unknown }

  constructor(rig: Record<Joint, Bone>, foe: boolean, light: { value: unknown }) {
    this.rig = rig
    this.foe = foe
    this.light = light
    this.next = 2 + 2.6 * (this.beat % 1)
    this.show()
  }

  private show(sign?: Sign, open = 1) {
    for (const name of SIGNS) this.rig[name].scale.setScalar(name === sign ? 1 : 1e-4)
    const { eyes } = this.rig
    if (!this.foe) this.light.value = sign === 'out' ? 0.35 : sign ? 1 : open
    if (sign) return void eyes.scale.setScalar(1e-4)
    eyes.scale.set(1, open, 1)
    eyes.position.set(this.gaze, (this.foe ? FOE : MIDDLE) * (1 - open), 0)
  }

  update(dt: number, { hit, charge, mood, acting, down }: Feeling) {
    if (!shown(faces)) {
      this.gaze = 0
      return this.show()
    }
    this.clock += dt
    if (hit > this.last + 0.2) this.sting = STING
    this.last = hit
    this.sting = Math.max(0, this.sting - dt)
    const sign: Sign | undefined = down ? 'out' : this.sting ? 'wince' : mood === 'win' ? 'glad' : acting
    if (sign && !this.foe) return this.show(sign)
    if (this.clock > this.next + BLINK)
      // Now and then a second blink follows straight after the first.
      this.next =
        this.clock +
        (Math.sin(this.next * 91.7) > 0.72 ? 0.12 : 2.2 + 2.8 * Math.abs(Math.sin(this.next * 37.3)))
    const blink = this.clock > this.next ? 0.1 : 1
    const rest = down
      ? 0.08
      : this.sting
        ? 0.3
        : mood === 'lose'
          ? 0.42
          : 1 - 0.42 * Math.min(1, charge * 1.4)
    this.open += (rest - this.open) * (1 - Math.exp(-22 * dt))
    // Someone with nothing to do looks about. A fighter winding up does not.
    const beat = this.clock * 0.42 + this.beat
    const turn = Math.sin(Math.floor(beat) * 12.99 + this.beat) * 0.9
    this.glance = beat % 1 < 0.45 && !charge && !down && Math.abs(turn) > 0.35 ? turn : 0
    this.gaze += (this.glance * GAZE - this.gaze) * (1 - Math.exp(-18 * dt))
    this.show(undefined, Math.min(this.open, blink))
  }

  reset() {
    this.sting = this.last = this.gaze = 0
    this.open = 1
    this.show()
  }
}
