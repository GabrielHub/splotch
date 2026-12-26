import { PLANT, type Key, type Move } from './pose.ts'

// Dances count in beats and follow the soundtrack. Entrances and flourishes
// count in seconds. All of them are our own steps.
const TAU = Math.PI * 2
const ease = (from: number[], to: number[], k: number) => to.forEach((v, i) => (from[i] += (v - from[i]) * k))
const sin = (turns: number) => Math.sin(turns * TAU)
// Fades in after `from` and out before `to`, `speed` times a beat.
const within = (t: number, from: number, to: number, speed: number) =>
  Math.max(0, Math.min(1, (t - from) * speed, (to - t) * speed))
// 0 on the beat and 1 between beats.
const hop = (beat: number) => Math.abs(Math.sin(beat * Math.PI))

// Arms: [upper out, up, front, forearm out, up, front, thumb roll, shrug, stretch].
const REST = [0.62, -0.77, 0.12, -0.1, -0.42, 0.9, 0, 0, 0]
const HIPS = [0.95, -0.36, -0.1, -0.86, -0.42, 0.3, 0, 0.02, 0]
const HIGH = [1, 0.3, 0.12, 0.42, 0.9, 0.12, 0, 0, 0.4]
const WIDE = [1, 0.05, 0.05, 0.9, 0.35, 0.2, 0, 0.04, 0.2]
const REACH = [1, 0.15, 0, 0.75, 0.75, 0, 0, 0, 0.3]
const FLEX = [1, 0.12, 0, 0.02, 1, 0.12, 0, 0.05, 0.12]
const LIMP = [0.58, -0.8, 0.02, 0.24, -0.96, 0.08, 0, -0.04, 0]
const FACE = [0.2, 0.16, 1, -0.3, 0.45, 0.85, 0, 0, 0.6]
// Out in front at the height of the chin, on the way to the face.
const AHEAD = [0.45, 0.25, 0.9, -0.05, 0.15, 1, 0, 0, 0.3]
// Hands on the floor to either side, for sitting down.
const PROP = [0.8, -0.55, -0.3, 0.3, -0.92, -0.1, 0, 0, 0]
const PUFF = [0.9, -0.4, -0.3, 0.3, -0.9, 0, 0, 0.12, 0]
const SHRUG = [0.8, -0.5, 0.2, 0.75, 0.3, 0.6, -1.3, 0.14, 0.15]
const GROUND = [0, 0, 0, 0, 0]
const level = { body: [0, 0, 0], ribs: [0, 0, 0], head: [0, 0, 0], hip: [0, 0, 0], squash: [0] }
const stance = { ...level, armL: REST, armR: REST, footL: GROUND, footR: GROUND }

// Lob the weapon into the ground alongside, to free both hands.
const plantIt: readonly Key[] = [
  [0, stance],
  [0.3, { hip: [0, -0.09, 0], ribs: [0.12, 0.2, 0], armR: [0.6, -0.8, 0.1, 0.1, -0.7, 0.7, 0, 0, 0] }],
  [
    0.6,
    {
      hip: [0, 0, 0],
      ribs: [-0.12, -0.15, 0],
      head: [-0.22, -0.25, 0],
      armR: HIGH,
      toss: [0.35],
      whirl: [0.2],
      stand: [0.25],
    },
    'snap',
  ],
  [0.85, { toss: [0.5], whirl: [0.6], stand: [0.6] }, 'rise'],
  [1.1, { toss: [0], whirl: [1], stand: [1], head: [0.05, -0.3, 0] }, 'fall'],
]
const planted = { at: 1.1, kind: 'land', ...PLANT } as const

// --- Wins ------------------------------------------------------------------

// Forearms roll like a press drum while the feet step wide, then a big point.
const pressRoll: Move = {
  name: 'Press roll',
  face: { sign: 'glad', from: 2 },
  loop: 2,
  keys: [
    ...plantIt,
    [2, { ...stance, ribs: [0.1, 0, 0] }],
    // Two beats to each side.
    [
      2.5,
      {
        hip: [0.13, -0.05, 0],
        body: [0.05, 0.3, -0.1],
        head: [0.05, 0.1, -0.12],
        footL: [0.12, 0, 0, 0, 0.2],
      },
    ],
    [3, { hip: [0.16, -0.12, 0], footR: [-0.05, 0.05, 0, 0.3, 0] }],
    [
      3.5,
      {
        hip: [-0.1, -0.04, 0],
        body: [0.05, -0.3, 0.1],
        head: [0.05, -0.1, 0.12],
        footR: [0.12, 0, 0, 0, 0.2],
      },
    ],
    [4, { hip: [-0.16, -0.12, 0], footL: [-0.05, 0.05, 0, 0.3, 0] }],
    [
      4.5,
      {
        hip: [0, -0.16, 0],
        body: [0.2, 0, 0],
        ribs: [0.24, 0, 0],
        head: [0.1, 0, 0],
        footL: GROUND,
        footR: GROUND,
      },
    ],
    [
      5,
      {
        hip: [0.12, 0.0, 0],
        body: [-0.08, 0.35, -0.12],
        ribs: [-0.1, 0.1, -0.18],
        head: [-0.18, 0.3, -0.1],
        armL: [0.85, 0.52, 0.15, 0.75, 0.66, 0.1, 0, 0.12, 0.6],
        armR: HIPS,
        footR: [0.08, 0.02, 0, 0.35, 0],
      },
      'snap',
    ],
    [5.6, {}],
    [6, { ...stance, ribs: [0.1, 0, 0] }],
    [
      6.5,
      {
        hip: [-0.13, -0.05, 0],
        body: [0.05, -0.3, 0.1],
        head: [0.05, -0.1, 0.12],
        footR: [0.12, 0, 0, 0, 0.2],
      },
    ],
    [7, { hip: [-0.16, -0.12, 0], footL: [-0.05, 0.05, 0, 0.3, 0] }],
    [
      7.5,
      {
        hip: [0.1, -0.04, 0],
        body: [0.05, 0.3, -0.1],
        head: [0.05, 0.1, -0.12],
        footL: [0.12, 0, 0, 0, 0.2],
      },
    ],
    [8, { hip: [0.16, -0.12, 0], footR: [-0.05, 0.05, 0, 0.3, 0] }],
    [
      8.5,
      {
        hip: [0, -0.16, 0],
        body: [0.2, 0, 0],
        ribs: [0.24, 0, 0],
        head: [0.1, 0, 0],
        footL: GROUND,
        footR: GROUND,
      },
    ],
    [
      9,
      {
        hip: [-0.12, 0.0, 0],
        body: [-0.08, -0.35, 0.12],
        ribs: [-0.1, -0.1, 0.18],
        head: [-0.18, -0.3, 0.1],
        armR: [0.85, 0.52, 0.15, 0.75, 0.66, 0.1, 0, 0.12, 0.6],
        armL: HIPS,
        footL: [0.08, 0.02, 0, 0.35, 0],
      },
      'snap',
    ],
    [9.6, {}],
    [10, { ...stance, ribs: [0.1, 0, 0] }],
  ],
  hits: [planted],
  groove(t, p) {
    const dip = (1 - hop(t)) * Math.min(1, Math.max(0, t - 1) * 2)
    p.hip[1] -= 0.035 * dip
    p.squash[0] += 0.05 * dip
    if (t < 2) return
    const bar = (t - 2) % 4
    // The drum turns twice a beat until the point.
    const k = Math.min(1, bar * 4) * Math.min(1, Math.max(0, (2.75 - bar) * 4))
    for (const [arm, s] of [
      [p.armL, 0],
      [p.armR, 0.5],
    ] as const) {
      const a = (t * 1.5 + s) * TAU
      const goal = [
        0.62,
        -0.42,
        0.62,
        -0.98,
        0.12 + 0.42 * Math.sin(a),
        0.5 + 0.42 * Math.cos(a),
        0,
        0.03,
        0.3,
      ]
      ease(arm, goal, k)
    }
  },
}

// Two knee pumps, a jump and a fist into the ground. Quarter turn, repeat.
const bigStamp: Move = {
  name: 'Big stamp',
  face: { sign: 'glad', from: 2 },
  loop: 2,
  keys: [
    ...plantIt,
    [2, { ...stance, armL: FLEX, armR: FLEX, hip: [0, -0.06, 0] }],
    [
      2.5,
      {
        hip: [-0.1, 0, 0],
        body: [-0.05, 0.12, 0.08],
        ribs: [0.1, 0, -0.16],
        head: [0, -0.1, 0.1],
        footL: [0.05, 0.3, 0.16, 0.2, 0.2],
      },
      'snap',
    ],
    [
      3,
      { hip: [0, -0.1, 0], body: [0.06, 0, 0], ribs: [0, 0, 0], head: [0.08, 0, 0], footL: GROUND },
      'fall',
    ],
    [
      3.5,
      {
        hip: [0.1, 0, 0],
        body: [-0.05, -0.12, -0.08],
        ribs: [0.1, 0, 0.16],
        head: [0, 0.1, -0.1],
        footR: [0.05, 0.3, 0.16, 0.2, 0.2],
      },
      'snap',
    ],
    [
      4,
      { hip: [0, -0.1, 0], body: [0.06, 0, 0], ribs: [0, 0, 0], head: [0.08, 0, 0], footR: GROUND },
      'fall',
    ],
    [
      4.4,
      { hip: [0, -0.2, 0], body: [0.25, 0, 0], ribs: [0.2, 0, 0], armL: LIMP, armR: LIMP, squash: [0.1] },
    ],
    [
      4.8,
      {
        travel: [0, 0.5, 0],
        hip: [0, 0.02, 0],
        body: [-0.15, 0, 0],
        ribs: [-0.2, 0, 0],
        head: [-0.15, 0, 0],
        squash: [-0.1],
        armL: HIGH,
        armR: HIGH,
        footL: [0.02, 0.12, 0, 0.5, 0],
        footR: [0.02, 0.2, 0.02, 0.4, 0],
      },
      'rise',
    ],
    [
      5.1,
      {
        travel: [0, 0, 0],
        hip: [0, -0.27, 0],
        body: [0.42, 0, 0],
        ribs: [0.3, 0, 0],
        head: [-0.3, 0, 0],
        squash: [0.14],
        armL: [0.85, -0.5, 0.4, 0.2, -0.92, 0.3, 0, 0, 0.2],
        armR: [0.85, -0.5, 0.4, 0.2, -0.92, 0.3, 0, 0, 0.2],
        footL: [0.16, 0, 0, 0, 0.35],
        footR: [0.16, 0, 0, 0, 0.35],
      },
      'fall',
    ],
    [5.4, { hip: [0, -0.22, 0], squash: [0] }, 'snap'],
    [6, { ...stance, armL: FLEX, armR: FLEX, hip: [0, -0.06, 0] }],
  ],
  hits: [
    planted,
    { at: 3, kind: 'step', x: 0.25 },
    { at: 4, kind: 'step', x: -0.25 },
    { at: 5.1, kind: 'land' },
  ],
}

// Boots that can't find any grip, arms like windmills, then the save.
const wetFloor: Move = {
  name: 'Wet floor',
  face: { sign: 'glad', from: 2 },
  loop: 2,
  keys: [
    ...plantIt,
    [2, { ...stance, body: [0.1, 0, 0] }],
    [2.4, { hip: [0, -0.08, -0.05], body: [0.36, 0, 0], ribs: [0.1, 0, 0], head: [-0.3, 0, 0] }],
    [3.5, { hip: [0, -0.06, 0.02], body: [-0.12, 0.1, 0], ribs: [-0.2, 0, 0], head: [0.15, 0, 0] }],
    [4.5, { hip: [0, -0.09, -0.08], body: [0.44, -0.1, 0], ribs: [0.1, 0, 0], head: [-0.4, 0, 0] }],
    [5.2, { hip: [0, -0.02, 0.04], body: [-0.3, 0, 0], ribs: [-0.24, 0, 0], head: [0.3, 0, 0] }],
    // Caught it. Hold very still, then sell it.
    [5.6, { hip: [0, -0.2, 0], body: [0, 0, 0], ribs: [0, 0, 0], head: [0, 0, 0], squash: [0.12] }, 'fall'],
    [6.2, { squash: [0] }, 'snap'],
    [
      6.6,
      {
        hip: [0, -0.04, 0],
        body: [-0.08, 0.2, 0.1],
        ribs: [-0.1, 0, 0.1],
        head: [-0.05, 0.1, 0.16],
        footL: [0.12, 0.02, 0.12, -0.35, 0.3],
      },
      'snap',
    ],
    [7.6, {}],
    [8, { ...stance, body: [0.1, 0, 0] }],
  ],
  hits: [planted, { at: 5.6, kind: 'land' }],
  groove(t, p) {
    if (t < 2) return
    const run = Math.min(1, (t - 2) * 3) * Math.min(1, Math.max(0, (5.5 - t) * 5))
    const a = t * 2.5
    if (run) {
      const swing = [
        [p.footL, p.armL, 0],
        [p.footR, p.armR, 0.5],
      ] as const
      for (const [foot, arm, s] of swing) {
        foot[2] += run * 0.24 * sin(a + s)
        foot[1] += run * 0.12 * Math.max(0, Math.cos((a + s) * TAU))
        foot[3] += run * 0.3 * Math.max(0, Math.cos((a + s) * TAU))
        const r = (t * 1.25 + s) * TAU
        const goal = [
          0.8,
          0.55 * Math.sin(r),
          0.55 * Math.cos(r),
          0.7,
          0.75 * Math.sin(r - 0.5),
          0.75 * Math.cos(r - 0.5),
          0,
          0.06,
          0.35,
        ]
        ease(arm, goal, run)
      }
    }
    const show = Math.min(1, Math.max(0, (t - 5.4) * 6)) * Math.min(1, Math.max(0, (8 - t) * 2.5))
    const jazz = [1, 0.18, 0.2, 0.62, 0.8, 0.25, 0, 0.06, 0.35]
    for (const arm of [p.armL, p.armR]) ease(arm, jazz, show)
    const shake = within(t, 6.4, 8, 3) * 0.5 * sin(t * 4)
    p.fistL[2] += shake
    p.fistR[2] += shake
  },
}

// Plant the weapon first, then catch the neck and strike the opening chord.
const encore: Move = {
  name: 'Encore',
  face: { sign: 'glad', from: 1.4 },
  loop: 2,
  keys: [
    ...plantIt,
    [1.38, { hip: [0, -0.17, 0], head: [0.2, 0, 0], armL: AHEAD, armR: WIDE }],
    [
      1.78,
      {
        guitar: [1.05, 0.48, 0.73, 1],
        armL: [0.7, -0.3, 0.6, -0.2, 0.38, 0.9, 0.3, 0, 0],
        armR: [0.9, -0.45, 0.1, -0.65, 0.05, 0.8, 0, 0, 0.2],
      },
      'rise',
    ],
    [
      2,
      {
        guitar: [1, 0.32, 0.72, 0],
        hip: [0, -0.1, 0.04],
        body: [-0.1, -0.2, 0.06],
        ribs: [-0.12, 0, 0],
        head: [0.1, 0.1, 0],
        armR: [0.9, -0.45, 0.1, -0.65, -0.32, 0.8, 0, 0, 0.2],
        footL: [0.12, 0, 0.12, 0, 0.3],
        footR: [0.1, 0, -0.08, 0, 0.3],
      },
      'fall',
    ],
    [4, { body: [-0.1, 0.2, -0.06], hip: [0.08, -0.1, 0.04] }],
    [6, { body: [-0.1, -0.2, 0.06], hip: [-0.08, -0.1, 0.04] }],
    // Lean right back into the long note.
    [7, { body: [-0.16, 0, 0], ribs: [-0.18, 0, 0], head: [-0.14, 0, 0], hip: [0, -0.16, 0.14] }],
    [8.5, {}],
    [
      9,
      { body: [0.1, 0, 0], ribs: [0.14, 0, 0], head: [0.2, 0, 0], hip: [0, -0.14, 0], squash: [0.08] },
      'fall',
    ],
    [
      9.4,
      {
        travel: [0, 0.42, 0],
        body: [-0.1, 0.25, 0],
        ribs: [-0.1, 0, 0],
        head: [-0.1, 0, 0],
        hip: [0, 0, 0],
        squash: [-0.08],
        footL: [0.3, 0.26, 0.2, -0.3, 0.3],
        footR: [0.1, 0.16, -0.04, 0.5, 0.2],
      },
      'rise',
    ],
    [
      9.8,
      {
        travel: [0, 0, 0],
        hip: [0, -0.24, 0],
        body: [0.2, 0, 0],
        squash: [0.12],
        footL: [0.2, 0, 0.12, 0, 0.3],
        footR: [0.2, 0, -0.08, 0, 0.3],
      },
      'fall',
    ],
    [
      10,
      {
        hip: [0, -0.1, 0.04],
        body: [-0.1, -0.2, 0.06],
        ribs: [-0.12, 0, 0],
        head: [0.1, 0.1, 0],
        squash: [0],
        footL: [0.12, 0, 0.12, 0, 0.3],
        footR: [0.1, 0, -0.08, 0, 0.3],
      },
    ],
  ],
  hits: [planted, { at: 1.78, kind: 'catch' }, { at: 9.8, kind: 'land' }],
  groove(t, p) {
    if (t < 2) return
    // The long note takes over from the riff and hands back to it.
    const solo = within(t, 6.5, 8.9, 3)
    const strum = -sin(t * 2) * (1 - solo) - 0.48 * sin(t * 4) * solo
    p.guitar[1] += 0.14 * solo - 0.05 * sin(t * 0.5)
    p.guitar[2] += 0.08 * sin(t * 0.5) * (1 - solo) - 0.06 * solo
    p.guitar[3] = strum
    p.armR[4] += 0.42 * strum
    const riff = within(t, 2, 9, 2) * (1 - solo)
    const nod = 1 - hop(t)
    p.head[0] += (0.05 * solo + 0.26 * riff) * nod
    p.hip[1] -= 0.04 * nod * (riff + solo)
    p.footL[3] -= 0.24 * (1 - nod) * riff
  },
}

// Crank the handle, watch the pressure rise, then blow the lid off.
const inkPump: Move = {
  name: 'Ink pump',
  face: { sign: 'glad', from: 2 },
  loop: 2,
  keys: [
    ...plantIt,
    [2, { ...stance, body: [0, 0.5, 0], armL: HIPS, footL: [0.05, 0, -0.06, 0, 0.3] }],
    [5.5, { body: [0, 0.5, 0] }],
    [
      6,
      {
        hip: [0, -0.26, 0],
        body: [0.3, 0.2, 0],
        ribs: [0.3, 0, 0],
        head: [0.2, 0, 0],
        squash: [0.16],
        armL: LIMP,
        armR: LIMP,
      },
    ],
    [
      6.4,
      {
        travel: [0, 0.34, 0],
        turn: [0, TAU / 2, 0],
        hip: [0, 0.02, 0],
        body: [-0.14, 0, 0],
        ribs: [-0.2, 0, 0],
        head: [-0.2, 0, 0],
        squash: [-0.12],
        armL: HIGH,
        armR: HIGH,
        footL: [0, 0.06, 0, 0.7, 0],
        footR: [0, 0.18, 0, 0.5, 0],
      },
      'rise',
    ],
    [
      6.8,
      {
        travel: [0, 0, 0],
        turn: [0, TAU, 0],
        hip: [0, -0.18, 0],
        body: [0.1, 0, 0],
        ribs: [0, 0, 0],
        head: [0, 0, 0],
        squash: [0.1],
        footL: [0.1, 0, 0, 0, 0.3],
        footR: [0.1, 0, 0, 0, 0.3],
      },
      'fall',
    ],
    [7.1, { hip: [0, 0, 0], squash: [0], armL: WIDE, armR: WIDE, body: [-0.08, 0, 0] }, 'snap'],
    [7.6, {}],
    [8, { ...stance, turn: [0, TAU, 0], body: [0, 0.5, 0], armL: HIPS, footL: [0.05, 0, -0.06, 0, 0.3] }],
  ],
  hits: [planted, { at: 6.8, kind: 'land' }],
  groove(t, p) {
    if (t < 2 || t > 5.8) return
    const k = Math.min(1, (t - 2) * 4) * Math.min(1, (5.8 - t) * 4)
    // Faster and lower as the pressure builds.
    const n = t < 4 ? t : 4 + (t - 4) * 2
    const push = 0.5 - 0.5 * Math.cos(n * TAU)
    const goal = [0.5, -0.4 - 0.4 * push, 0.7, -0.25, 0.42 - 1.1 * push, 0.8, 0, 0.1 - 0.12 * push, 0.2]
    ease(p.armR, goal, k)
    p.hip[1] -= k * 0.13 * push
    p.body[0] += k * 0.26 * push
    p.ribs[0] += k * (0.2 * push - 0.1)
    p.head[0] -= k * 0.2 * push
    p.squash[0] += k * 0.06 * push
    p.footR[1] += k * 0.09 * (1 - push)
    p.footR[3] += k * 0.3 * (1 - push)
  },
}

// --- Losses ----------------------------------------------------------------

// Nobody sulks with a sword in hand. It sticks in the ground where they drop it.
const letGo: readonly Key[] = [
  [0, stance],
  [
    0.5,
    {
      ribs: [0.14, 0.1, 0],
      head: [0.16, 0.1, 0],
      armL: LIMP,
      armR: [0.8, -0.6, 0.2, 0.3, 0.1, 0.9, 0, 0, 0],
    },
  ],
  [0.9, { ribs: [0.2, 0, 0], head: [0.26, 0, 0], armR: LIMP, stand: [1] }, 'fall'],
]
const dropped = { at: 0.9, kind: 'step', ...PLANT } as const

// Drop straight onto the seat of the shorts and have a moment.
const AROUND = [1, 0.05, 0.35, 0.5, 0.35, 0.8, 0, 0, 0.3]
const SAT = [0.48, 0, 0.3, -0.5, 0.75]
const puddle: Move = {
  name: 'Puddle',
  face: { sign: 'wince', from: 1.9 },
  low: 1,
  loop: 4,
  keys: [
    ...letGo,
    [
      1.5,
      {
        hip: [0, -0.02, 0],
        body: [-0.1, 0, 0],
        ribs: [-0.1, 0, 0],
        head: [-0.1, 0, 0],
        armL: WIDE,
        armR: WIDE,
      },
    ],
    [
      1.9,
      {
        hip: [0, -0.56, -0.2],
        body: [0.06, 0, 0],
        ribs: [0.1, 0, 0],
        head: [0.16, 0, 0],
        squash: [0.16],
        footL: SAT,
        footR: SAT,
        armL: PROP,
        armR: PROP,
      },
      'fall',
    ],
    [2.3, { squash: [0], ribs: [0.14, 0, 0], head: [0.2, 0, 0] }, 'snap'],
    // Around the knees on the way up, not through them.
    [3, { armL: AROUND, armR: AROUND }],
    [3.5, { armL: AHEAD, armR: AHEAD }],
    [4, { body: [0.1, 0, 0], ribs: [0.2, 0, 0], head: [0.24, 0, 0], armL: FACE, armR: FACE }],
    [5.7, {}],
    [6, { armL: AHEAD, armR: AHEAD }],
    [6.35, { armL: AROUND, armR: AROUND }],
    // A look up, just in case it changed.
    [6.8, { body: [0, 0, 0], ribs: [0, 0, 0], head: [-0.06, 0.3, 0.1], armL: PROP, armR: PROP }],
    [7.6, { head: [-0.06, -0.34, -0.1] }],
    [8.1, { head: [0.06, 0, 0], squash: [0.05], armL: AROUND, armR: AROUND }],
    [8.5, { armL: AHEAD, armR: AHEAD }],
    [9, { body: [0.1, 0, 0], ribs: [0.2, 0, 0], head: [0.24, 0, 0], armL: FACE, armR: FACE, squash: [0] }],
    [10, {}],
  ],
  hits: [dropped, { at: 1.9, kind: 'land', z: -0.2 }],
  groove(t, p) {
    if (t < 4) return
    const sob = 1 - 0.85 * within(t, 6, 9.4, 2)
    p.ribs[0] += 0.045 * sob * sin(t * 1.5)
    for (const arm of [p.armL, p.armR]) arm[7] += 0.03 * sob * Math.max(0, sin(t * 1.5))
    p.head[1] += 0.1 * sob * sin(t * 0.5)
    p.footL[4] += 0.12 * sin((t - 4) / 6)
    p.footR[4] += 0.12 * sin((t - 4) / 6)
  },
}

// Wobble, wobble, timber. One boot takes a while to get the news.
const DOWN = 0.95
const timber: Move = {
  name: 'Timber',
  face: { sign: 'out', from: 2.6 },
  low: 2,
  loop: 4,
  keys: [
    [0, stance],
    [0.6, { turn: [0.09, 0, 0], pivot: [0], head: [0.1, 0, 0] }],
    [1.1, { turn: [-0.12, 0, 0.06], armL: WIDE, armR: WIDE }],
    [1.6, { turn: [0.07, 0, -0.04], armL: HIGH, armR: WIDE }],
    [2, { turn: [-0.16, 0.1, 0], armL: LIMP, armR: WIDE, head: [-0.1, 0, 0] }],
    [2.6, { turn: [-1.42, DOWN, 0], travel: [0.8, 0.16, 0.4], head: [0.1, 0, 0] }, 'fall'],
    [
      2.8,
      {
        turn: [-1.3, DOWN, 0],
        travel: [0.8, 0.26, 0.4],
        footL: [0, 0.26, 0.12, -0.2, 0],
        footR: [0, 0.3, 0.16, -0.2, 0],
        armL: WIDE,
      },
      'rise',
    ],
    [
      3.1,
      {
        turn: [-1.44, DOWN, 0],
        travel: [0.8, 0.16, 0.4],
        footL: GROUND,
        footR: [0.02, 0.14, 0.1, 0, 0],
        squash: [0.1],
      },
      'fall',
    ],
    [4, { squash: [0], footR: [0.02, 0.12, 0.1, 0, 0.1] }],
    [5, {}],
    // Lift the head, take in the scene, put it back.
    [5.7, { ribs: [0.36, 0, 0], head: [0.6, 0, 0] }],
    [6.2, { head: [0.6, 0.35, 0] }],
    [6.8, { head: [0.6, -0.35, 0] }],
    [7.3, { head: [0.5, 0, 0] }],
    [7.6, { ribs: [0, 0, 0], head: [0.1, 0, 0], squash: [0.08] }, 'fall'],
    [8, { squash: [0] }],
    [10, {}],
  ],
  hits: [
    { at: 2.6, kind: 'land', x: 0.1, z: -0.2 },
    { at: 7.6, kind: 'step', x: -0.7, z: -0.6 },
  ],
  groove(t, p) {
    if (t < 3.1) return
    const twitch = Math.max(0, sin(t * 2.5)) * Math.max(0, sin(t / 3))
    p.footR[1] += 0.12 * twitch
    p.ribs[0] += 0.03 * sin(t / 3)
  },
}

// Stamp both boots, shake both fists, then run out of puff.
const tantrum: Move = {
  name: 'Tantrum',
  face: { sign: 'wince', from: 1.5 },
  loop: 1.5,
  keys: [
    ...letGo,
    [1.5, { hip: [0, -0.05, 0], ribs: [0.12, 0, 0], head: [0.05, 0, 0], armL: FLEX, armR: FLEX }],
    [5.5, { ribs: [0, 0, 0], head: [-0.12, 0, 0] }],
    // A huge breath in, and all of it out again.
    [
      6.2,
      { hip: [0, 0.01, 0], ribs: [-0.26, 0, 0], head: [-0.2, 0, 0], squash: [-0.1], armL: PUFF, armR: PUFF },
    ],
    [
      7.1,
      {
        hip: [0, -0.12, 0],
        body: [0.12, 0, 0],
        ribs: [0.28, 0, 0],
        head: [0.2, 0, 0],
        squash: [0.05],
        armL: LIMP,
        armR: LIMP,
      },
    ],
    [7.7, { head: [0.2, 0.3, 0] }],
    [8.3, { head: [0.2, -0.3, 0] }],
    [8.8, { head: [0.18, 0, 0] }],
    [
      9.5,
      {
        hip: [0, -0.05, 0],
        body: [0, 0, 0],
        ribs: [0.12, 0, 0],
        head: [0.05, 0, 0],
        squash: [0],
        armL: FLEX,
        armR: FLEX,
      },
    ],
  ],
  hits: [
    dropped,
    ...[2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5].map((at, i) => ({
      at,
      kind: 'step' as const,
      x: i % 2 ? -0.24 : 0.24,
    })),
  ],
  groove(t, p) {
    const k = Math.min(1, Math.max(0, (t - 1.5) * 5)) * Math.min(1, Math.max(0, (5.6 - t) * 5))
    if (!k) return
    const n = (t - 1.5) * 2
    const left = Math.floor(n) % 2 === 0
    const foot = left ? p.footL : p.footR
    const up = Math.sin((n % 1) * Math.PI)
    foot[1] += k * 0.24 * up
    foot[2] += k * 0.1 * up
    p.body[2] += k * 0.13 * (left ? up : -up)
    p.hip[0] += k * 0.07 * (left ? -up : up)
    p.head[1] += k * 0.34 * sin(t)
    const shake = sin(t)
    for (const [arm, s] of [
      [p.armL, shake],
      [p.armR, -shake],
    ] as const) {
      arm[4] -= k * 0.5 * Math.max(0, s)
      arm[5] += k * 0.8 * Math.max(0, s)
    }
  },
}

// One boot worrying at a pebble that isn't there, then a shrug.
const SULK = {
  hip: [-0.07, -0.02, 0],
  body: [0.04, -0.2, 0.05],
  ribs: [0.18, 0, -0.05],
  head: [0.24, -0.15, 0.06],
  armL: LIMP,
  armR: LIMP,
}
const BACK = [0.02, 0.07, -0.2, 0.7, 0],
  KICK = [0.02, 0.16, 0.36, -0.35, 0.1]
const scuff: Move = {
  name: 'Scuff',
  loop: 2,
  keys: [
    ...letGo,
    [2, SULK],
    [2.6, { footL: BACK }],
    [3, { footL: KICK, ribs: [0.06, 0, -0.05] }, 'snap'],
    [3.7, { footL: GROUND, ribs: SULK.ribs }],
    [4.4, { footL: BACK }],
    [4.8, { footL: KICK, ribs: [0.06, 0, -0.05] }, 'snap'],
    [5.4, { footL: GROUND, hip: [0, -0.02, 0] }],
    // Oh well.
    [6, { body: [0, 0.1, 0], ribs: [0, 0, 0], head: [-0.05, 0.2, 0.26], armL: SHRUG, armR: SHRUG }, 'snap'],
    [7, {}],
    [8, SULK],
  ],
  hits: [dropped, { at: 2.8, kind: 'step', x: 0.24, z: 0.1 }, { at: 4.6, kind: 'step', x: 0.24, z: 0.1 }],
}

// --- Entrances -------------------------------------------------------------

const LANDED = {
  travel: [0, 0, 0],
  turn: [0, 0, 0],
  hip: [0, -0.3, 0],
  body: [0.5, 0, 0],
  ribs: [0.24, 0, 0],
  head: [0.1, 0, 0],
  squash: [0.2],
  armL: [0.95, -0.1, -0.3, 0.8, 0.3, -0.5, 0, 0.05, 0],
  armR: [0.8, -0.5, 0.5, 0.25, -0.9, 0.35, 0, 0, 0.3],
  footL: [0.16, 0, -0.08, 0, 0.4],
  footR: [0.1, 0, 0.1, 0, 0.3],
}
// Cannonball out of the sky, burst open, land on a fist.
const splashdown: Move = {
  name: 'Splashdown',
  above: true,
  keys: [
    [
      0,
      {
        ...stance,
        travel: [0, 3.4, 0],
        turn: [-TAU * 1.0, 0, 0],
        hip: [0, -0.1, 0],
        body: [0.4, 0, 0],
        ribs: [0.3, 0, 0],
        head: [0.3, 0, 0],
        armL: [0.9, -0.4, 0.4, 0.1, -0.5, 0.85, 0, 0, 0.2],
        armR: [0.9, -0.4, 0.4, 0.1, -0.5, 0.85, 0, 0, 0.2],
        footL: [0.03, 0.2, 0.42, -0.2, 0.2],
        footR: [0.03, 0.2, 0.42, -0.2, 0.2],
      },
    ],
    [0.3, { travel: [0, 1.3, 0], turn: [-0.5, 0, 0] }, 'fall'],
    [0.42, { ...LANDED }, 'even'],
    [0.6, { hip: [0, -0.24, 0], squash: [-0.04] }, 'soft'],
    [0.86, { head: [-0.2, 0, 0] }],
    [
      1.1,
      {
        hip: [0, 0.02, 0],
        body: [-0.12, 0, 0],
        ribs: [-0.16, 0, 0],
        head: [-0.12, 0, 0],
        squash: [-0.06],
        armL: WIDE,
        armR: HIGH,
        footL: [0.05, 0, 0, 0, 0.1],
        footR: [0.02, 0, 0, 0, 0.1],
      },
      'snap',
    ],
    [1.4, { squash: [0] }],
    [1.8, stance],
  ],
  hits: [{ at: 0.42, kind: 'land' }],
}
// Spin in like a loose bobbin, stop dead, then wait for the head to catch up.
const twister: Move = {
  name: 'Twister',
  above: true,
  keys: [
    [
      0,
      {
        ...stance,
        travel: [0, 3.3, 0],
        turn: [0, -TAU * 3, 0],
        armL: HIGH,
        armR: HIGH,
        footL: [0.01, 0, 0, 0.9, 0],
        footR: [0.01, 0.08, 0, 0.9, 0],
      },
    ],
    [
      0.4,
      {
        travel: [0, 0, 0],
        turn: [0, -TAU * 1.5, 0],
        armL: WIDE,
        armR: WIDE,
        footL: [0.01, 0, 0, 0.6, 0],
        footR: [0.01, 0, 0, 0.6, 0],
      },
      'even',
    ],
    [
      0.85,
      {
        turn: [0, 0.25, 0],
        hip: [0, -0.16, 0],
        ribs: [0, 0.3, 0],
        squash: [0.1],
        footL: [0.1, 0, 0, 0, 0.2],
        footR: [0.1, 0, 0, 0, 0.2],
      },
      'rise',
    ],
    [1.05, { turn: [0, 0, 0], ribs: [0.05, -0.1, 0.12], head: [0.1, -0.2, 0.25], squash: [0] }],
    [1.25, { ribs: [0.05, 0.1, -0.12], head: [0.1, 0.2, -0.25] }],
    [
      1.45,
      { hip: [0, 0, 0], ribs: [-0.1, 0, 0], head: [-0.12, 0, 0], armL: HIPS, armR: HIGH, whirl: [-1] },
      'snap',
    ],
    [1.7, {}],
    [2, { ...stance }],
  ],
  hits: [
    { at: 0.4, kind: 'step' },
    { at: 0.85, kind: 'land' },
  ],
}
// Cartwheel in from the wing, stick it, throw the weapon and catch it blind.
const cartwheel: Move = {
  name: 'Cartwheel',
  keys: [
    [
      0,
      {
        ...stance,
        travel: [2.7, 0, 0],
        turn: [0, 0, -TAU],
        pivot: [0.95],
        armL: REACH,
        armR: REACH,
        footL: [0.22, 0, 0, 0.2, 0],
        footR: [0.22, 0, 0, 0.2, 0],
        hip: [0, 0.01, 0],
      },
    ],
    [0.28, { travel: [1.2, 0.26, 0], turn: [0, 0, -TAU / 2] }, 'even'],
    [0.54, { travel: [0.1, 0, 0], turn: [0, 0, 0.1] }, 'even'],
    [
      0.68,
      {
        travel: [-0.06, 0, 0],
        hip: [0, -0.24, 0],
        body: [0.2, 0, 0],
        ribs: [0.1, 0, 0.1],
        squash: [0.16],
        armL: WIDE,
        armR: [0.7, -0.7, 0.2, 0.2, -0.4, 0.8, 0, 0, 0],
        footL: [0.12, 0, 0, 0, 0.3],
        footR: [0.14, 0, 0, 0, 0.3],
      },
      'fall',
    ],
    [
      0.85,
      {
        travel: [0, 0, 0],
        turn: [0, 0, 0],
        hip: [0, 0.02, 0],
        body: [-0.08, 0.25, 0],
        ribs: [-0.14, 0, 0],
        head: [-0.35, -0.2, 0],
        squash: [-0.08],
        armR: HIGH,
        armL: HIPS,
        toss: [0.2],
        whirl: [0.2],
      },
      'rise',
    ],
    [1.08, { toss: [0.62], whirl: [1], squash: [0] }, 'rise'],
    [1.3, { toss: [0], whirl: [2], head: [0, 0.15, 0.08] }, 'fall'],
    [1.4, { hip: [0, -0.08, 0], armR: [0.7, -0.5, 0.3, 0.1, 0.2, 0.95, 0, 0, 0] }],
    [1.6, {}],
    [1.9, { ...stance }],
  ],
  hits: [
    { at: 0.68, kind: 'land' },
    { at: 1.3, kind: 'catch' },
  ],
}
// Skid in on one knee, throwing up a wake, and pop up pointing.
const skid: Move = {
  name: 'Skid',
  keys: [
    [
      0,
      {
        ...stance,
        travel: [2.8, 0, 0],
        turn: [0, -0.5, 0],
        hip: [0, -0.24, 0.06],
        body: [-0.18, 0, 0],
        ribs: [-0.12, 0, 0],
        head: [0.2, 0, 0],
        armL: WIDE,
        armR: HIGH,
        footL: [0.05, 0, 0.36, -0.3, 0.1],
        footR: [0.05, 0.02, -0.4, 0.9, 0],
      },
    ],
    [0.6, { travel: [0.05, 0, 0] }, 'rise'],
    [
      0.72,
      {
        travel: [0, 0, 0],
        turn: [0, -0.1, 0],
        hip: [0, -0.2, 0.06],
        body: [0.18, 0, 0],
        footR: [0.05, 0.02, -0.46, 0.9, 0],
        ribs: [0.2, 0, 0],
        squash: [0.14],
      },
    ],
    [
      0.95,
      {
        travel: [0, 0.3, 0],
        turn: [0, TAU / 2, 0],
        hip: [0, 0.02, 0],
        body: [0, 0, 0],
        ribs: [-0.1, 0, 0],
        head: [0, 0, 0],
        squash: [-0.1],
        armL: FLEX,
        footL: [0.01, 0.08, 0, 0.6, 0],
        footR: [0.01, 0.16, 0, 0.6, 0],
      },
      'rise',
    ],
    [
      1.2,
      {
        travel: [0, 0, 0],
        turn: [0, TAU, 0],
        hip: [0, -0.16, 0],
        squash: [0.12],
        footL: [0.12, 0, 0.1, 0, 0.3],
        footR: [0.12, 0, -0.06, 0, 0.3],
      },
      'fall',
    ],
    [
      1.35,
      {
        hip: [0, -0.05, 0],
        squash: [0],
        body: [-0.05, 0.35, 0],
        head: [-0.05, -0.3, 0.1],
        armR: [0.5, -0.15, 0.95, 0.1, 0.1, 1, 0, 0.04, 0],
        armL: HIPS,
      },
      'snap',
    ],
    [1.7, {}],
    [2, { ...stance, turn: [0, TAU, 0] }],
  ],
  hits: [
    { at: 0.08, kind: 'step', x: 0, z: 0.1 },
    { at: 0.3, kind: 'step', x: 0, z: 0.1 },
    { at: 0.6, kind: 'land' },
    { at: 1.2, kind: 'step' },
  ],
}
// Fall behind the weapon, drive it home, then wrench it back out.
const hammerfall: Move = {
  name: 'Hammerfall',
  above: true,
  keys: [
    [
      0,
      {
        ...stance,
        travel: [0, 3.2, -0.3],
        body: [-0.3, 0, 0],
        ribs: [-0.35, 0, 0],
        armL: HIGH,
        armR: [0.55, 0.85, 0, 0.1, 0.8, -0.4, 0, 0.1, 0],
        footL: [0, 0.12, -0.04, 0.6, 0],
        footR: [0, 0.2, 0.14, 0.3, 0],
      },
    ],
    [0.26, { travel: [0, 1.1, -0.1] }, 'fall'],
    [
      0.38,
      {
        ...LANDED,
        hip: [0, -0.28, 0.02],
        armR: [0.6, -0.35, 0.8, 0.05, -0.65, 0.75, 0, 0, 0.4],
        armL: [0.9, -0.1, -0.3, 0.8, 0.4, -0.4, 0, 0.05, 0],
      },
      'even',
    ],
    [0.55, { hip: [0, -0.25, 0.02], squash: [0] }, 'snap'],
    [0.85, { body: [0.56, 0, 0], squash: [0.05] }],
    [
      1.1,
      {
        hip: [0, 0.01, 0],
        body: [-0.16, -0.2, 0],
        ribs: [-0.16, 0, 0],
        head: [-0.1, 0.15, 0],
        squash: [-0.08],
        armR: HIGH,
        armL: HIPS,
        whirl: [-1],
        footL: [0.08, 0, 0, 0, 0.2],
        footR: [0.08, 0, 0, 0, 0.2],
      },
      'snap',
    ],
    [1.45, { squash: [0] }],
    [1.85, { ...stance }],
  ],
  hits: [{ at: 0.38, kind: 'land', z: 0.2 }],
}
// Two steps like falling safes, a windmill, and a stare.
const heavyTread: Move = {
  name: 'Heavy tread',
  keys: [
    [
      0,
      {
        ...stance,
        travel: [2.8, 0, -0.5],
        turn: [0, -0.9, 0],
        hip: [-0.05, 0, 0],
        footL: [0.05, 0.36, 0.3, -0.2, 0],
        armL: FLEX,
        armR: WIDE,
        body: [-0.12, 0, 0.1],
      },
    ],
    [
      0.22,
      {
        travel: [1.5, 0, -0.3],
        hip: [0.05, -0.16, 0.1],
        footL: [0.08, 0, 0.2, 0, 0],
        footR: [0.02, 0.02, -0.2, 0.4, 0],
        body: [0.2, 0, -0.06],
        squash: [0.12],
      },
      'fall',
    ],
    [
      0.42,
      {
        travel: [0.8, 0, -0.15],
        hip: [0.06, 0, 0],
        footL: GROUND,
        footR: [0.05, 0.36, 0.3, -0.2, 0],
        body: [-0.12, 0, -0.1],
        squash: [0],
      },
    ],
    [
      0.62,
      {
        travel: [0.1, 0, 0],
        turn: [0, -0.4, 0],
        hip: [-0.05, -0.2, 0.08],
        footR: [0.1, 0, 0.18, 0, 0.2],
        footL: [0.1, 0, -0.1, 0, 0.2],
        body: [0.24, 0, 0.06],
        squash: [0.14],
      },
      'fall',
    ],
    [
      0.8,
      {
        travel: [0, 0, 0],
        turn: [0, 0, 0],
        hip: [0, -0.06, 0],
        footR: [0.1, 0, 0, 0, 0.2],
        footL: [0.1, 0, 0, 0, 0.2],
        body: [-0.05, 0.3, 0],
        squash: [0],
        armR: WIDE,
        armL: HIPS,
      },
    ],
    [1.4, { whirl: [-2], body: [-0.05, 0.1, 0] }, 'even'],
    [1.5, { ribs: [-0.14, 0, 0], head: [0.12, -0.1, 0], armR: HIGH, body: [-0.05, -0.1, 0] }, 'snap'],
    [1.75, {}],
    [2.05, { ...stance }],
  ],
  hits: [
    { at: 0.22, kind: 'land', x: 0.1 },
    { at: 0.62, kind: 'land', x: -0.1 },
    { at: 1.5, kind: 'catch' },
  ],
}

// Drop in from above. For a ranger in a lane too narrow to wheel through.
const dropIn: Move = {
  name: 'Drop in',
  above: true,
  keys: [
    [
      0,
      {
        ...stance,
        travel: [0, 3.2, 0],
        turn: [0, -TAU, 0],
        armL: HIGH,
        armR: HIGH,
        footL: [0, 0.08, 0.1, 0.4, 0],
        footR: [0, 0.18, 0.02, 0.5, 0],
      },
    ],
    [0.36, { ...LANDED, body: [0.3, 0.2, 0], armR: WIDE }, 'fall'],
    [0.55, { hip: [0, -0.22, 0], squash: [0] }, 'snap'],
    [
      0.8,
      {
        hip: [0, 0.02, 0],
        body: [-0.08, 0.2, 0],
        ribs: [-0.14, 0, 0],
        head: [-0.3, -0.2, 0],
        squash: [-0.08],
        armR: HIGH,
        armL: HIPS,
        toss: [0.2],
        whirl: [0.2],
        footL: [0.05, 0, 0, 0, 0.1],
        footR: [0.05, 0, 0, 0, 0.1],
      },
      'rise',
    ],
    [1.0, { toss: [0.6], whirl: [1], squash: [0] }, 'rise'],
    [1.2, { toss: [0], whirl: [2], head: [0, 0.1, 0.08] }, 'fall'],
    [1.35, { hip: [0, -0.06, 0] }],
    [1.7, stance],
  ],
  hits: [
    { at: 0.36, kind: 'land' },
    { at: 1.2, kind: 'catch' },
  ],
}
// A hop and a full turn, for coming out in something new.
export const CHANGED: Move = {
  name: 'Changed',
  keys: [
    [
      0,
      {
        ...stance,
        travel: [0, 0.34, 0],
        turn: [0, -TAU * 0.7, 0],
        squash: [-0.12],
        armL: WIDE,
        armR: WIDE,
        footL: [0.01, 0.05, 0, 0.6, 0],
        footR: [0.01, 0.16, 0, 0.6, 0],
      },
    ],
    [
      0.24,
      {
        travel: [0, 0, 0],
        turn: [0, 0, 0],
        hip: [0, -0.18, 0],
        squash: [0.14],
        footL: [0.08, 0, 0, 0, 0.2],
        footR: [0.08, 0, 0, 0, 0.2],
      },
      'fall',
    ],
    [0.4, { hip: [0, 0, 0], squash: [-0.03], ribs: [-0.08, 0, 0] }, 'snap'],
    [0.75, stance],
  ],
  hits: [{ at: 0.24, kind: 'step' }],
}

// --- Exits -----------------------------------------------------------------

// Each class goes up or out to its left, whichever way the next one isn't
// coming from. All of them duck first, then clear the spot at once.
const duck = { hip: [0, -0.2, 0], body: [0.24, 0, 0], ribs: [0.14, 0, 0], squash: [0.12] }
const stretch = { hip: [0, 0.02, 0], body: [-0.08, 0, 0], ribs: [-0.12, 0, 0], squash: [-0.1] }
const TOES = [0.02, 0.05, 0, 0.7, 0]
const bobbinUp: Move = {
  name: 'Bobbin up',
  exit: true,
  keys: [
    [0, stance],
    [0.16, { ...duck, turn: [0, 0.5, 0], armL: WIDE, armR: WIDE }],
    [
      0.3,
      {
        ...stretch,
        travel: [0, 0.85, -0.2],
        turn: [0, -1.8, 0],
        armL: HIGH,
        armR: HIGH,
        footL: TOES,
        footR: TOES,
      },
      'even',
    ],
    [0.6, { travel: [0, 3.5, -0.5], turn: [0, -TAU * 1.5, 0] }, 'even'],
  ],
  hits: [{ at: 0.17, kind: 'step' }],
}
const backflip: Move = {
  name: 'Backflip out',
  exit: true,
  keys: [
    [0, stance],
    [0.16, { ...duck, armL: PUFF, armR: PUFF }],
    [
      0.3,
      {
        ...stretch,
        travel: [0, 0.95, -0.3],
        turn: [-0.7, 0, 0],
        armL: REACH,
        armR: REACH,
        footL: TOES,
        footR: TOES,
      },
      'even',
    ],
    [
      0.6,
      {
        travel: [0, 3.6, -0.7],
        turn: [-TAU, 0, 0],
        footL: [0.06, 0.16, 0.24, 0, 0.2],
        footR: [0.06, 0.16, 0.24, 0, 0.2],
      },
      'even',
    ],
  ],
  hits: [{ at: 0.17, kind: 'step' }],
}
const liftOff: Move = {
  name: 'Lift off',
  exit: true,
  keys: [
    [0, stance],
    [
      0.2,
      { ...duck, hip: [0, -0.27, 0], footL: [0.12, 0, 0, 0, 0.3], footR: [0.12, 0, 0, 0, 0.3], armL: LIMP },
    ],
    [
      0.34,
      {
        ...stretch,
        travel: [0, 0.9, -0.2],
        head: [-0.25, 0, 0],
        armL: HIGH,
        armR: LIMP,
        footL: TOES,
        footR: [0.02, 0.12, 0.02, 0.6, 0],
      },
      'even',
    ],
    [0.62, { travel: [0, 3.5, -0.5] }, 'even'],
  ],
  hits: [{ at: 0.21, kind: 'land' }],
}
const whiskOff: Move = {
  name: 'Whisk off',
  exit: true,
  keys: [
    [0, stance],
    [0.15, { ...duck, body: [0.1, 0, 0.12], turn: [0, -0.4, 0], armL: WIDE, armR: WIDE }],
    [0.36, { ...stretch, travel: [1.2, 0.34, 0], turn: [0, 2.4, 0], footL: TOES, footR: TOES }, 'even'],
    [0.62, { travel: [2.9, 0.1, 0], turn: [0, TAU * 1.1, 0] }, 'even'],
  ],
  hits: [{ at: 0.16, kind: 'step' }],
}
const wheelAway: Move = {
  name: 'Wheel away',
  exit: true,
  keys: [
    [0, stance],
    [
      0.15,
      {
        hip: [-0.08, -0.12, 0],
        body: [0, 0, 0.12],
        turn: [0, 0, 0.08],
        armL: REACH,
        armR: REACH,
        footR: [0.14, 0, 0, 0, 0.2],
      },
    ],
    [
      0.4,
      {
        ...level,
        travel: [1.3, 0.3, 0],
        turn: [0, 0, -TAU / 2],
        footL: [0.22, 0, 0, 0.2, 0],
        footR: [0.22, 0, 0, 0.2, 0],
      },
      'even',
    ],
    [0.64, { travel: [2.9, 0, 0], turn: [0, 0, -TAU] }, 'even'],
  ],
  hits: [{ at: 0.16, kind: 'step' }],
}
const chargeOff: Move = {
  name: 'Charge off',
  exit: true,
  keys: [
    [0, stance],
    [
      0.18,
      {
        ...duck,
        travel: [-0.12, 0, 0],
        turn: [0, 0.9, 0],
        armL: FLEX,
        footR: [0.06, 0, -0.16, 0.2, 0.1],
        footL: [0.06, 0, 0.12, 0, 0.1],
      },
    ],
    [
      0.36,
      {
        travel: [0.9, 0.1, 0],
        turn: [0, 1.3, 0],
        hip: [0, -0.03, 0],
        body: [0.2, 0, 0],
        head: [-0.2, 0, 0],
        squash: [0],
        footL: [0.02, 0.1, -0.34, 0.8, 0],
        footR: [0.04, 0.15, 0.26, 0, 0],
      },
      'fall',
    ],
    [
      0.46,
      {
        travel: [1.7, 0, 0],
        hip: [0, -0.12, 0],
        footR: [0.02, 0, 0.02, 0, 0],
        footL: [0.02, 0.2, 0, 0.6, 0],
      },
      'even',
    ],
    [
      0.6,
      {
        travel: [2.9, 0.1, 0],
        hip: [0, -0.03, 0],
        footR: [0.02, 0.1, -0.34, 0.8, 0],
        footL: [0.04, 0.15, 0.26, 0, 0],
      },
      'even',
    ],
  ],
  hits: [
    { at: 0.19, kind: 'step' },
    { at: 0.46, kind: 'step' },
  ],
}

export const WINS = [pressRoll, bigStamp, wetFloor, encore, inkPump] as const
export const LOSSES = [puddle, timber, tantrum, scuff] as const
// Each class has two ways in, and at least one that drops straight down.
export const ENTRANCES: Record<string, readonly Move[]> = {
  mage: [splashdown, twister],
  ranger: [cartwheel, skid, dropIn],
  warrior: [hammerfall, heavyTread],
}
// Straight up, and off to the side.
export const EXITS: Record<string, { up: Move; side: Move }> = {
  mage: { up: bobbinUp, side: whiskOff },
  ranger: { up: backflip, side: wheelAway },
  warrior: { up: liftOff, side: chargeOff },
}
