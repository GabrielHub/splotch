// In edit order. The soundtrack is Overprint, four beats to a bar.
export const BAR = 240 / 112
export const INTRO = 2
export const LOOK = {
  name: 'Splat',
  role: 'mage',
  skin: 0,
  face: 0,
  avatar: 0,
  gear: 0,
  accessory: 1,
  weapon: 0,
}

// Time the controls from the start of the match, including the run-up before
// the cut. Only the camera and edit change what we'd see in a regular fight.
const hold = (at, code, seconds) => [
  [at, '+' + code],
  [at + seconds, '-' + code],
]
const cast = (at, mix, seconds, button = 'heavy') => [
  ...[...mix].map((n, i) => [at + i * 0.07, 'Digit' + n]),
  [at + mix.length * 0.07, button + '+'],
  [at + mix.length * 0.07 + seconds, button + '-'],
]
const fight = (query, warm, bars, keys, cam) => ({
  url: '?lab&difficulty=normal&' + query,
  warm,
  bars,
  keys,
  cam,
})
const track = (from, to, at = [0, 1, -1], on = 'me') => ({ on, from: [from, to], at })

export const shots = {
  // Stretch the run-up under the title. Reach normal speed at the water cast.
  // A pouncer runs into the stream. Change elements while the floor is wet.
  first: fight(
    'wave=2&seed=3',
    0.88,
    INTRO + 1.5,
    [
      ...hold(0.45, 'KeyW', 0.92),
      ...hold(1.44, 'KeyA', 0.65),
      ...cast(1.23, '1', 0.84, 'light'),
      ...cast(2.3, '3', 0.64),
      ...hold(3.15, 'KeyD', 1.5),
      [3.24, 'Space'],
    ],
    track([5.6, 2.45, 3.5], [3, 7.3, 9.5], [0, 1, -1.35]),
  ),
  rush: fight(
    'wave=12&seed=3&players=2&role=warrior',
    1.2,
    1.5,
    [
      ...hold(0.3, 'KeyS', 1.45),
      ...cast(0.86, '44', 0.54, 'light'),
      ...hold(1.7, 'KeyD', 1.55),
      [1.86, 'Space'],
      ...cast(1.98, '3', 0.51),
      ...hold(3.28, 'KeyW', 1.5),
      ...cast(3.4, '2', 0.29, 'light'),
    ],
    track([5, 5, -9], [-1, 8, -10], [0, 1, 0]),
  ),
  mix: {
    ...fight(
      'wave=3&seed=3',
      0.4,
      3,
      [
        ...hold(0.16, 'KeyW', 1.23),
        [0.67, 'Digit2'],
        [1.2, 'Digit2'],
        [1.74, 'Digit3'],
        ...hold(1.35, 'KeyD', 0.84),
        [1.85, 'heavy+'],
        [2.81, 'heavy-'],
        ...hold(2.92, 'KeyS', 1.34),
        [4.15, 'Digit1'],
        [4.68, 'Digit3'],
        ...hold(4.26, 'KeyA', 1.09),
        [4.83, 'heavy+'],
        [5.75, 'heavy-'],
        ...hold(5.81, 'KeyD', 1.25),
        [5.98, 'Space'],
      ],
      { dolly: [0.19, 0.12] },
    ),
    hud: true,
    caption: 'Mix the elements',
    hide: '#notice, #banner, #stop, #labels, #help, #status, #vitals, #boss',
  },
  duel: fight(
    'mode=versus&seed=8&role=ranger&bots=2',
    0.86,
    1.75,
    [
      ...hold(0.05, 'KeyW', 2.26),
      [0.34, 'Space'],
      ...cast(0.65, '4', 0.48, 'light'),
      ...cast(1.65, '33', 0.46),
      ...hold(2.26, 'KeyA', 1.1),
      ...cast(2.66, '1', 0.42, 'light'),
      ...hold(3.36, 'KeyD', 1.66),
      [3.41, 'Space'],
      ...cast(3.55, '11', 0.62),
    ],
    { dolly: [0.12, 0.19] },
  ),
  burn: fight(
    'wave=17&seed=4',
    1.1,
    1.25,
    [
      ...hold(0.35, 'KeyS', 1.55),
      ...cast(1.16, '22', 0.86),
      ...hold(2.4, 'KeyA', 1.44),
      ...cast(2.73, '3', 0.42, 'light'),
    ],
    track([-5, 3.3, 5.5], [-8, 5.6, 2], [0.4, 1, 1.05]),
  ),
  flood: fight(
    'wave=8&seed=1&players=3',
    2.04,
    1.5,
    [
      ...hold(0.15, 'KeyA', 1.53),
      ...cast(0.75, '4', 0.25, 'light'),
      ...hold(1.79, 'KeyS', 1.15),
      ...cast(2.12, '111', 0.61),
      ...hold(3.38, 'KeyD', 1.35),
      ...cast(3.62, '33', 0.52),
    ],
    track([2, 8, 9], [4, 10, 8], [0, 0.9, 0]),
  ),
  breach: fight(
    'boss=undertow&players=3&seed=1',
    6.62,
    2,
    [
      ...hold(6.06, 'KeyW', 1.4),
      ...cast(6.2, '33', 0.63),
      ...cast(7.42, '223', 0.61),
      ...hold(7.58, 'KeyD', 1.16),
      [7.72, 'Space'],
      ...hold(8.9, 'KeyA', 1.8),
      ...cast(9.1, '3', 0.46, 'light'),
    ],
    track([4, 4.2, 11], [-2, 8, 14], [0, 1.4, 1.6], 'undertow'),
  ),
  drop: fight('boss=hellbox&players=3&seed=2', 4.99, 0.5, []),
  clash: fight(
    'boss=hellbox&players=3&seed=2',
    6.62,
    1.5,
    [
      ...hold(6.03, 'KeyW', 0.86),
      [6.14, 'Space'],
      ...cast(6.1, '11', 0.67),
      ...hold(6.94, 'KeyA', 1.27),
      ...cast(7.37, '13', 0.5),
      ...hold(8.35, 'KeyW', 1.48),
      ...cast(8.62, '11', 0.5),
    ],
    track([-6, 6.2, 11], [3, 9, 14], [0, 1.4, 2.2], 'hellbox'),
  ),
  last: fight(
    'wave=4&seed=4',
    2.34,
    2,
    [
      ...hold(0.1, 'KeyW', 0.85),
      ...cast(1, '4', 0.51, 'light'),
      ...hold(1.65, 'KeyA', 1.05),
      ...cast(2, '3', 0.55, 'light'),
      ...hold(2.88, 'KeyS', 1.2),
      ...cast(3.7, '1234', 0.75),
      ...hold(4.5, 'KeyD', 1.4),
      [4.89, 'Space'],
    ],
    { ...track([-5, 4.2, 8], [-2, 9, 11], [-0.6, 1, -1.1]), lock: 0.55 },
  ),
  winners: {
    url: '?lab&wave=3&players=4&seed=3',
    end: 'clear',
    scale: 1.6,
    // Enter on beat five of Encore. The jump resolves on the last beat.
    warm: (5 * BAR) / 4,
    bars: 1.25,
    crop: 'crop=iw*0.625:ih*0.625:iw*0.375:ih*0.09',
  },
  logo: {
    url: '',
    page: 'play',
    warm: 0.01,
    bars: 1.25,
    hud: true,
    hide: 'aside, footer, .role, .home nav, #echo',
    keys: [[0, 'Escape']],
  },
}
