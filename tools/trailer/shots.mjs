// The trailer's shots. The song is Overprint at 112 BPM, so a bar is 60 / 112 * 4
// seconds and 28 bars make exactly one minute.
//
// url     where the shot starts. `?lab` options are in CONTRIBUTING.md
// warm    seconds played before the first frame is kept
// bars    how long the kept part is
// set     runs once on the match before the clock is taken over
// keys    [seconds into the shot, press]. A press is a key code, `+code` or
//         `-code` to hold or let go, `light`, `heavy+`, `heavy-` or `[data-act]`
// aim     'foe', 'boss' or a court point. Follows the target with the mouse
// play    true hands player 1 to the bot
// cam     dolly: [from, to] share of the way in, or pos and look on the court
// hud     true keeps the interface on screen
export const BAR = 240 / 112

const LOOK = { name: 'Splat', role: 'mage', skin: 0, face: 0, avatar: 0, gear: 0, accessory: 1, weapon: 0 }
const mix = (at, ...digits) => digits.map((d, i) => [at + i * 0.07, 'Digit' + d])
const heavy = (at, charge = 0.75) => [
  [at, 'heavy+'],
  [at + charge, 'heavy-'],
]
const lab = (q) => '?lab&god=1&difficulty=normal&' + q
// A fixed crowd in front of the fighter, and nothing else coming.
const crowd = (kinds, r = 6.5) =>
  `(g) => {
    const me = g.actors.find((a) => a.id === 'p1')
    me.x = 0; me.z = 3.5
    for (const a of g.actors) if (a.kind !== 'player') a.hp = 0
    g.remaining = 0;
    ${JSON.stringify(kinds)}.forEach((kind, i, all) => {
      const [id] = window.__lab.spawn(kind, 1)
      const a = g.actors.find((a) => a.id === id)
      const t = ((i + 0.5) / all.length - 0.5) * 2.2
      a.x = Math.sin(t) * ${r}; a.z = 3.5 - Math.cos(t) * ${r}
    })
  }`
const pack = ['grunt', 'grunt', 'grunt', 'grunt', 'grunt', 'grunt', 'grunt']
const boss = (kind, warm, cam, extra = {}) => ({
  url: `?boss=${kind}&god=1&difficulty=normal&players=3&role=mage&seed=7`,
  warm,
  bars: 2,
  play: true,
  cam: { on: kind, ...cam },
  ...extra,
})
const spell = (digits, extra = {}) => ({
  url: lab('mode=horde&wave=3&seed=11&role=mage'),
  set: crowd(pack, 9),
  warm: 0.5,
  bars: 1.5,
  aim: [0, -0.8],
  keys: [...mix(0, ...digits), ...heavy(0.35)],
  cam: {
    on: 'me',
    from: [
      [4.2, 4.4, 5.6],
      [2.6, 5.4, 8],
    ],
    at: [
      [0, 1, -2],
      [0, 0.8, -2],
    ],
  },
  ...extra,
})

export const shots = {
  open: {
    url: lab('mode=horde&wave=1&seed=5&role=mage'),
    set: crowd(['grunt', 'grunt', 'grunt'], 12.5),
    warm: 0.3,
    bars: 4.5,
    aim: 'foe',
    keys: [...mix(3.2, 1), ...heavy(3.5, 0.6), ...mix(5.3, 2, 2), ...heavy(5.6, 0.6)],
    cam: {
      on: 'me',
      from: [
        [2.1, 1.3, -2.6],
        [2.8, 3.6, 7],
      ],
      at: [
        [0, 1.45, 0],
        [0, 0.9, -2.5],
      ],
    },
  },
  steam: spell([1, 2]),
  storm: spell([1, 3]),
  explosion: spell([2, 3]),
  // Water pours for as long as light is held.
  jet: spell([1], {
    keys: [...mix(0, 1), [0.3, 'light+'], [2.6, 'light-']],
    cam: {
      on: 'me',
      from: [
        [5, 2.6, 2.6],
        [3.6, 2.2, 5],
      ],
      at: [
        [0, 1.1, -2.6],
        [0, 1.1, -3],
      ],
    },
  }),
  tsunami: spell([1, 1, 1], { bars: 2 }),
  shower: spell([2, 2, 2, 3], { bars: 2 }),
  supernova: spell([1, 2, 3, 4], { bars: 3 }),
  fighter: {
    url: '',
    page: 'style',
    // The film's own words go where the menu's would be.
    hide: '.worn, footer, .hint, aside, #nickname',
    warm: 1.5,
    bars: 3,
    hud: true,
    keys: ['avatar', 'gear', 'weapon'].flatMap((part, i) => [
      [i * BAR * 0.6, `[data-act="part:${part}"]`],
      ...[1, 2, 3].map((n) => [(i + n * 0.25) * BAR * 0.6, 'ArrowRight']),
    ]),
  },
  ride: {
    url: lab('mode=horde&wave=5&players=4&seed=7&role=mage'),
    ride: true,
    warm: 0,
    bars: 5,
  },
  monolith: boss('monolith', 7, {
    from: [
      [4, 2.2, 10],
      [2, 3.4, 9],
    ],
    at: [
      [0, 2.4, 0],
      [0, 2, 1],
    ],
  }),
  undertow: boss('undertow', 9, {
    from: [
      [5, 4, 8],
      [-3, 4.5, 8],
    ],
    lag: 0.03,
  }),
  thicket: boss('thicket', 5, {
    from: [
      [-6, 4, 10],
      [5, 4.6, 10],
    ],
    at: [
      [0, 2.2, 0],
      [0, 2.2, 0],
    ],
  }),
  kingpin: boss('kingpin', 4.5, {
    from: [
      [5, 2.6, 9],
      [2, 5, 11],
    ],
    at: [
      [0, 2, 0],
      [0, 1, 2],
    ],
  }),
  hellbox: boss('hellbox', 9, {
    from: [
      // High enough to look over the team's heads.
      [4.5, 6.2, 10.5],
      [-4, 7, 10.5],
    ],
    at: [
      [0, 2, 0],
      [0, 1.8, 0],
    ],
    lag: 0.12,
  }),
  hush: boss('hush', 10, {
    from: [
      [4.5, 3, 13],
      [1, 7, 15],
    ],
    at: [
      [0, 4.6, 0],
      [0, 2.8, 1],
    ],
  }),
  maker: boss('maker', 10, {}, { cam: { dolly: [0.12, 0.3] } }),
  crowd: {
    url: lab('mode=horde&wave=8&players=4&seed=21&role=ranger'),
    warm: 6,
    bars: 2,
    play: true,
    cam: { dolly: [0.05, 0.15] },
  },
  versus: {
    url: '?lab&mode=versus&seed=4&role=warrior&god=1&bots=3',
    // Everyone starts within reach of everyone else.
    set: `(g) => g.actors.forEach((a, i) => Object.assign(a, { x: Math.cos(i * 1.57) * 3.4, z: Math.sin(i * 1.57) * 3.4 }))`,
    warm: 1.2,
    bars: 2,
    play: true,
    cam: {
      pos: [
        [6, 5.5, 10],
        [-4, 6.5, 10.5],
      ],
      look: [
        [0, 1, 0],
        [0, 0.8, 0],
      ],
    },
  },
  winners: {
    url: lab('mode=horde&wave=3&players=4&seed=3'),
    end: 'clear',
    // Drawn larger, because the cut crops in on the team.
    scale: 1.75,
    warm: 0.4,
    bars: 3,
  },
  // The main screen lands, which is also where the film leaves the player.
  logo: {
    url: '',
    page: 'play',
    warm: 0.6,
    bars: 3,
    hud: true,
    // #echo is the menu on its way out.
    hide: 'aside, footer, .role, .home nav, #echo',
    keys: [[0, 'Escape']],
  },
}
export { LOOK }
