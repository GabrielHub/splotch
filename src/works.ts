import type { HazardKind, Spell } from './recipes.ts'

// What each big mix does, as a script of blows. The rules play it, the aim
// previews it and the effects draw along it, so all three always agree.
// Distances are meters for a full-size cast. A smaller cast scales them down.
export type Blow = {
  // Seconds after the windup, then how far ahead and to the side it lands.
  t: number
  f: number
  s: number
  r: number
  // Part of the spell's power that this blow carries.
  share: number
  kind: HazardKind
  // A plain element or pair, so the blow soaks, lights or sets off like one.
  as?: Spell
  // Leaves everything nearer than this alone, for a ring that spreads.
  hollow?: number
  // Lands on the nth nearest foe within `within`. The spot is only a fallback.
  seek?: number
  within?: number
  // Hunts around its own spot, for a body that travels.
  near?: boolean
  // Counts the nth foe along a chain that jumps from body to body.
  hop?: number
  // An arc is drawn from the spell, or from the last body in the chain.
  arc?: boolean
  // Which way a body goes. Outward from the blow unless stated.
  way?: 'ahead' | 'back'
  push?: number
  lift?: number
  stun?: number
  mend?: number
  // Leaves its pool and marks the floor.
  lay?: boolean
  // The full explosion. It can hurt the team, and the aim warns of it.
  loud?: boolean
  // No burst of its own. The spell's body already shows it.
  quiet?: boolean
}
export type Work = {
  // Where the script is anchored. A followed caster carries it along.
  from: 'target' | 'caster' | 'follow'
  wind: number
  last: number
  blows: readonly Blow[]
  // Largest share of damage delivered by one strike in this sequence.
  peak: number
  // Windows in which it hauls foes toward the middle.
  // `spin` also turns them around it, as a share of the haul.
  pull?: { r: number; spans: readonly (readonly [from: number, to: number])[]; spin?: number }
  // Several copies, each waiting for a foe to come this close.
  mines?: { r: number; spots: readonly (readonly [f: number, s: number])[] }
}

const each = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))
const blow = (
  t: number,
  f: number,
  s: number,
  r: number,
  share: number,
  extra: Partial<Blow> = {},
): Blow => ({
  t,
  f,
  s,
  r,
  share,
  kind: 'work',
  ...extra,
})
// Evenly scattered spots that fill a disc.
const scatter = (i: number, n: number, r: number) => {
  const d = r * Math.sqrt((i + 0.4) / n)
  return [d * Math.cos(i * 2.4), d * Math.sin(i * 2.4)] as const
}
const polar = (angle: number, d: number) => [d * Math.cos(angle), d * Math.sin(angle)] as const
function work(from: Work['from'], wind: number, blows: Blow[], extra: Partial<Work> = {}): Work {
  const sorted = blows.sort((a, b) => a.t - b.t)
  return {
    from,
    wind,
    peak: Math.max(...blows.map((b) => b.share)),
    last: Math.max(...blows.map((b) => b.t)),
    blows: sorted,
    ...extra,
  }
}

// Where a Tempest's funnel stands, u of the way through its walk: a figure
// eight across the target, so it comes back through the middle of a crowd.
export const TWISTER = { blows: 22, every: 0.13 } as const
export const twister = (u: number) =>
  [3 * Math.sin(u * Math.PI * 4), 3.4 * Math.sin(u * Math.PI * 2)] as const
// Three eels fan out from the caster and weave as they swim.
export const EELS = { count: 3, steps: 8, every: 0.24 } as const
export function eel(i: number, step: number) {
  const d = 1.7 + step * 1.05,
    a = (i - 1) * 0.42 + 0.16 * Math.sin(step * 1.5 + i * 2)
  return polar(a, d)
}

export const FLOOD = { steps: 4, stride: 2.1, every: 0.22 } as const

export const WORKS: Partial<Record<Spell, Work>> = {
  // Water rolls.
  xxx: work(
    'caster',
    0.35,
    each(9, (i) =>
      blow(i * 0.11, 1.6 + i * 1.15, 0, 2, 0.34, {
        way: 'ahead',
        push: 0.62,
        quiet: i % 4 > 0,
        lay: i % 3 === 2,
      }),
    ),
  ),
  xxb: work(
    'target',
    0.45,
    each(5, (i) => blow(i * 0.62, 0, 0, 1.9, 0.95, { kind: 'quake', push: 0.25, lift: 0.95, lay: i === 4 })),
  ),
  xxy: work('caster', 0.25, [
    ...each(4, (i) =>
      blow(i * 0.12, 1.9 + i * 2.2, 0, 1.6, 0.14, { as: 'x', way: 'ahead', push: 0.45, lay: true }),
    ),
    blow(0.95, 1.9, 0, 1.6, 0.95, { as: 'y', kind: 'bolt', lay: true }),
  ]),
  xxa: work(
    'follow',
    0.2,
    each(8, (i) => blow(i * 0.6, 0, 0, 2.7, 0.13, { as: 'xa', mend: 0.3, push: 0.1, quiet: true })),
  ),
  // Fire stands and bursts.
  bbb: work(
    'target',
    0.4,
    each(30, (i) =>
      blow(Math.floor(i / 5) * 0.5, 0, ((i % 5) - 2) * 1.75, 1.15, 0.52, { push: 0.4, quiet: i > 4 }),
    ),
  ),
  xbb: work('target', 1, [blow(0, 0, 0, 3.7, 1.12, { kind: 'quake', push: 1.7, loud: true, lay: true })]),
  bba: work('target', 0.35, [blow(9, 0, 0, 1.75, 0.72, { kind: 'quake', push: 0.7, loud: true })], {
    mines: {
      r: 1.05,
      spots: [
        [0, 0],
        [1.9, 1.9],
        [1.9, -1.9],
        [-1.7, 2.1],
        [-1.7, -2.1],
      ],
    },
  }),
  // Spark hunts.
  yyy: work(
    'target',
    0.4,
    each(TWISTER.blows, (i) => {
      const [f, s] = twister(i / (TWISTER.blows - 1))
      return blow(i * TWISTER.every, f, s, 1.1, 0.36, { kind: 'quake', push: -0.3, lift: 0.6, quiet: true })
    }),
  ),
  xyy: work(
    'caster',
    0.3,
    each(10, (i) =>
      i % 2
        ? blow(i * 0.32, 2 + i * 0.75, 0, 1.2, 0.34, {
            as: 'y',
            kind: 'bolt',
            seek: 0,
            within: 2.6,
            near: true,
          })
        : blow(i * 0.32, 2 + i * 0.75, 0, 2.1, 0.08, { as: 'x', push: 0.05, quiet: true }),
    ),
  ),
  byy: work('caster', 0.25, [
    ...each(12, (i) =>
      blow(i * 0.16, 1.4 + i * 0.72, 0, 0.65, 0.2, {
        kind: 'bolt',
        seek: i % 3,
        within: 2.9,
        near: true,
        arc: true,
        push: 0.3,
      }),
    ),
    blow(1.95, 10.2, 0, 2.4, 0.85, { kind: 'meteor', loud: true, lay: true }),
  ]),
  yya: work('target', 0.3, [blow(1.05, 0, 0, 2.5, 1.4, { kind: 'bolt', stun: 1, loud: true })], {
    pull: { r: 4.4, spans: [[0, 1]] },
  }),
  // Growth holds.
  aaa: work(
    'target',
    0.4,
    each(32, (i) => {
      const [f, s] = polar(((i % 8) * Math.PI) / 4, 3)
      return blow(Math.floor(i / 8) * 0.8, f, s, 0.95, 0.5, { kind: 'bloom', push: 0, quiet: i > 7 })
    }),
  ),
  xaa: work('target', 0.4, [
    blow(0, 0, 0, 2.7, 0.55, { as: 'aa', kind: 'bloom', push: 0 }),
    ...each(6, (i) => blow(0.5 + i * 0.85, 0, 0, 2.9, 0.1, { as: 'xa', mend: 0.42, push: 0, quiet: true })),
  ]),
  baa: work('caster', 0.2, [
    ...each(3, (i) =>
      blow(i * 0.07, 3 + i, (i - 1) * 2, 0.95, 0.32, {
        as: 'aa',
        kind: 'bloom',
        seek: i,
        within: 9,
        arc: true,
        push: 0,
      }),
    ),
    ...each(3, (i) =>
      blow(0.75 + i * 0.07, 3 + i, (i - 1) * 2, 1.05, 0.26, {
        as: 'b',
        seek: i,
        within: 9,
        arc: true,
        push: 0.6,
      }),
    ),
  ]),
  yaa: work(
    'caster',
    0.25,
    each(25, (i) =>
      blow((i % 5) * 0.09 + Math.floor(i / 5) * 0.62, 1.8 + (i % 5) * 1.65, 0, 0.95, 0.19, {
        kind: 'bloom',
        stun: 0.3,
        push: 0.2,
        quiet: i > 4,
      }),
    ),
  ),

  xxxx: work(
    'target',
    0.4,
    [
      ...each(6, (i) => blow(0.3 + i * 0.35, 0, 0, 3.6, 0.07, { push: 0, quiet: true })),
      blow(2.5, 0, 0, 3.4, 0.6, { kind: 'quake', push: 0.4, lift: 1.1, lay: true }),
    ],
    { pull: { r: 5.4, spans: [[0, 2.4]], spin: 0.3 } },
  ),
  xxxb: work(
    'target',
    0.4,
    each(7, (i) => {
      const [f, s] = scatter(i, 7, 4)
      return blow(i * 0.24, f, s, 1.45, 0.42, { kind: 'quake', seek: i, within: 6, push: 0.2, lift: 0.9 })
    }),
  ),
  xxxy: work('caster', 0.25, [
    // Each eel wets the ground it is on, then bites whoever is standing there.
    ...each(EELS.count * EELS.steps, (i) => {
      const step = Math.floor(i / EELS.count)
      const [f, s] = eel(i % EELS.count, step)
      return blow(step * EELS.every, f, s, 1.05, 0.05, {
        as: 'x',
        push: 0.05,
        quiet: true,
        lay: step % 3 === 1,
      })
    }),
    ...each((EELS.count * EELS.steps) / 2, (i) => {
      const step = Math.floor(i / EELS.count) * 2 + 1
      const [f, s] = eel(i % EELS.count, step)
      return blow(step * EELS.every + 0.12, f, s, 1, 0.14, {
        as: 'y',
        kind: 'bolt',
        seek: 0,
        within: 1.9,
        near: true,
        arc: true,
        push: 0.2,
      })
    }),
  ]),
  xxxa: work('caster', 0.3, [
    ...each(6, (i) =>
      blow(i * 0.11, 0, 0, 1.6 + i, 0.32, { as: 'x', hollow: i - 0.4, push: 0.6, quiet: true }),
    ),
    ...each(6, (i) =>
      blow(1.05 + i * 0.11, 0, 0, 6.6 - i, 0.05, {
        as: 'xa',
        hollow: 4.6 - i,
        push: 0,
        mend: 0.55,
        quiet: true,
      }),
    ),
  ]),
  bbbb: work('target', 0.5, [
    blow(0, 0, 0, 2.2, 0.7, { kind: 'quake', loud: true, lay: true }),
    ...each(9, (i) => {
      const [f, s] = scatter(i, 9, 5)
      return blow(0.35 + i * 0.27, f, s, 1.3, 0.46, {
        kind: 'meteor',
        seek: i % 2 ? undefined : i / 2,
        within: 5.5,
        push: 0.4,
        lift: 0.6,
      })
    }),
  ]),
  xbbb: work(
    'caster',
    0.3,
    each(6, (i) =>
      blow(i * 0.22, 2.5 + i * 1.4, i % 2 ? 0.95 : -0.95, 1.75, 0.95, {
        kind: 'meteor',
        way: 'ahead',
        push: 0.8,
        lay: i === 5,
      }),
    ),
  ),
  bbby: work(
    'target',
    0.6,
    each(9, (i) => {
      const [f, s] = scatter(i, 9, 4.2)
      return blow(i * 0.17, f, s, 1.6, 0.85, { kind: 'meteor', loud: i === 0, lay: i % 4 === 0 })
    }),
  ),
  bbba: work(
    'follow',
    0.3,
    each(24, (i) => {
      const step = Math.floor(i / 3),
        [f, s] = polar(-0.75 + (step * 1.5) / 7, [2, 3.8, 5.7][i % 3])
      return blow(step * 0.18, f, s, [0.9, 1.2, 1.5][i % 3], 0.2, { push: 0.45, quiet: true })
    }),
  ),
  yyyy: work('target', 0.95, [
    blow(0, 0, 0, 2.3, 1.45, { kind: 'bolt', stun: 1.4, loud: true, lay: true }),
    blow(0.05, 0, 0, 6.8, 0.16, { kind: 'bolt', hollow: 2.3, stun: 1.4, push: 0.5, quiet: true }),
  ]),
  xyyy: work(
    'target',
    0.3,
    each(8, (i) =>
      blow(i * 0.13, i * 0.8, i % 2 ? 0.8 : -0.8, 0.8, 0.5 * 0.92 ** i, {
        kind: 'bolt',
        hop: i,
        within: 5.5,
        arc: i > 0,
        push: 0.3,
      }),
    ),
  ),
  byyy: work(
    'target',
    0.4,
    each(54, (i) => {
      const step = Math.floor(i / 6),
        [f, s] = polar(step * 0.35 + (i % 2) * Math.PI, 1.2 + 1.45 * (Math.floor(i / 2) % 3))
      return blow(step * 0.17, f, s, 0.8, 0.27, { push: 0.3, quiet: true })
    }),
  ),
  yyya: work(
    'target',
    0.35,
    each(36, (i) => {
      const edge = i % 3,
        q = (Math.floor(i / 3) % 2) * 0.4 + 0.3
      const a = polar((edge * Math.PI * 2) / 3, 3.2),
        b = polar(((edge + 1) * Math.PI * 2) / 3, 3.2)
      return blow(
        0.35 + Math.floor(i / 6) * 0.4,
        a[0] + (b[0] - a[0]) * q,
        a[1] + (b[1] - a[1]) * q,
        1,
        0.12,
        {
          kind: 'bolt',
          stun: 0.35,
          push: 0,
          quiet: true,
        },
      )
    }),
    { pull: { r: 4.6, spans: [[0, 0.4]] } },
  ),
  aaaa: work('target', 0.65, [
    blow(0, 0, 0, 4.8, 0.93, { kind: 'bloom', push: 0, lay: true }),
    ...each(5, (i) => blow(0.7 + i * 0.7, 0, 0, 4.8, 0.06, { as: 'xa', mend: 0.32, push: 0, quiet: true })),
  ]),
  xaaa: work(
    'target',
    0.4,
    each(4, (i) => {
      const [f, s] = polar((i * Math.PI) / 2, 2.6)
      return blow(i * 0.16, f, s, 1.75, 1, { kind: 'bloom', push: 1, lay: true })
    }),
    // The trees stand for as long as the ground under them heals.
    { last: 5 },
  ),
  baaa: work('target', 0.4, [
    blow(0, 0, 0, 2.1, 0.5, { as: 'aa', kind: 'bloom', push: 0 }),
    ...each(5, (i) =>
      blow(1.15, 0.8 + i * 1.6, 0, 1.3, 0.8, {
        kind: 'quake',
        way: 'ahead',
        push: 0.35,
        loud: i === 2,
        lay: true,
      }),
    ),
  ]),
  yaaa: work('caster', 0.25, [
    ...each(15, (i) => {
      const [f, s] = polar(((i % 3) - 1) * 0.42, 1.8 + Math.floor(i / 3) * 1.45)
      return blow(Math.floor(i / 3) * 0.07, f, s, 0.85, 0.27, { stun: 0.7, push: 0, quiet: true })
    }),
    ...each(12, (i) => {
      const [f, s] = polar(((i % 3) - 1) * 0.42, 3.2 + Math.floor(i / 3) * 1.45)
      return blow(0.62, f, s, 0.95, 0.33, { way: 'back', push: 0.75, stun: 0.3, quiet: true })
    }),
  ]),

  // An even split keeps the pair's own reaction and lets it loose.
  xxbb: work(
    'caster',
    0.3,
    each(9, (i) => blow(i * 0.3, 1.6 + i * 0.95, 0, 2.3, 0.3, { push: 0.12, stun: 0.34, quiet: true })),
  ),
  xxyy: work('target', 0.4, [
    blow(0, 0, 0, 5, 0.08, { as: 'x', push: 0, quiet: true }),
    ...each(11, (i) => {
      const [f, s] = scatter(i, 11, 5)
      return blow(0.4 + i * 0.22, f, s, 1.15, 0.3, {
        as: 'y',
        kind: 'bolt',
        seek: i % 2 ? undefined : i / 2,
        within: 5.5,
      })
    }),
  ]),
  xxaa: work(
    'target',
    0.4,
    each(3, (i) =>
      blow(i * 0.32, 0, 0, 2 + i * 1.5, 0.62, {
        as: 'xa',
        hollow: i * 1.5 - 0.4,
        push: 1.2,
        mend: 0.7,
        quiet: i > 0,
      }),
    ),
    { last: 1.5 },
  ),
  bbyy: work(
    'target',
    0.4,
    each(6, (i) =>
      blow(i * 0.24, i * 1.3, 0, 1.75, 0.72, { kind: 'quake', hop: i, within: 6, push: 0.7, lay: i === 0 }),
    ),
  ),
  bbaa: work(
    'target',
    0.35,
    each(6, (i) => {
      const r = 1.4 + i * 0.95
      return blow(i * 0.42, 0, 0, r, 0.26, { hollow: r - 1.7, push: 0.3, quiet: true, lay: i === 0 })
    }),
  ),
  yyaa: work(
    'target',
    0.3,
    each(3, (i) => blow(0.36 + i * 0.6, 0, 0, 2.3, 0.4, { kind: 'bloom', push: 0, stun: 0.35 })),
    {
      pull: {
        r: 4.8,
        spans: [
          [0, 0.34],
          [0.6, 0.94],
          [1.2, 1.54],
        ],
      },
    },
  ),

  // A third color added after a reaction. The crest shocks whatever it
  // soaks, then the vents turn the water it left behind into steam.
  xxby: work(
    'caster',
    0.32,
    each(FLOOD.steps, (i) => {
      const t = i * FLOOD.every,
        f = FLOOD.stride * (i + 1)
      return [
        blow(t, f, 0, 1.8, 0.21, { as: 'x', kind: 'bolt', way: 'ahead', push: 0.16, lay: true, quiet: true }),
        blow(t + 0.26, f, 0, 1.95, 0.34, { as: 'xb', kind: 'quake', push: 0.32, lift: 0.46, lay: true }),
      ]
    }).flat(),
  ),
  xxba: work(
    'target',
    0.45,
    [
      blow(0, 0, 0, 3.1, 0.27, { as: 'aa', kind: 'bloom', push: 0 }),
      blow(0.55, 0, 0, 3.1, 0.43, { as: 'b', push: 0.15 }),
      blow(1.25, 0, 0, 3.1, 0.13, { as: 'xa', mend: 0.9, push: 0, lay: true }),
    ],
    { last: 1.75 },
  ),
  xxya: work(
    'target',
    0.4,
    [
      // A drowned root holds the catch in the eye for the bolt.
      blow(0.8, 0, 0, 2.85, 0.22, { as: 'x', kind: 'bloom', push: 0 }),
      blow(1.2, 0, 0, 2.85, 0.63, { as: 'y', kind: 'bolt', stun: 0.8, push: 0.4, lay: true }),
    ],
    { pull: { r: 4.7, spans: [[0, 0.8]], spin: 0.5 } },
  ),
  bbya: work(
    'target',
    0.5,
    each(5, (i) =>
      blow(i * 0.31, 0, 0, 1.25, 0.24, {
        as: 'by',
        kind: 'meteor',
        seek: i,
        within: 5,
        arc: true,
        push: 0.22,
        lift: 0.25,
      }),
    ),
  ),
}

// A work keeps its scale in the mark's radius, so nothing extra has to travel.
export const WORK_UNIT = 3
export const workSpots = (w: Work) => w.mines?.spots ?? ([[0, 0]] as const)
