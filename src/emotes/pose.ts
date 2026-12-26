// A pose is a short list of numbers, so a move is a few keys and the space
// between them. Lengths are in fighter units (a fighter stands about 2 tall)
// and angles in radians. Every axis is the fighter's own: +X is their left,
// +Y is up and +Z is where they face.
export const CHANNELS = {
  // The whole figure. `turn` is [flip, spin, tilt] about a point `pivot` high.
  travel: [0, 0, 0],
  turn: [0, 0, 0],
  pivot: [0.85],
  // Hips, then the bend above them. Angles are [pitch, turn, roll].
  hip: [0, 0, 0],
  body: [0, 0, 0],
  ribs: [0, 0, 0],
  head: [0, 0, 0],
  // Squeezes the helmet down when positive and stretches it when negative.
  squash: [0],
  // Which way the upper arm and then the forearm point, as [out, up, front],
  // how far the thumb rolls outward, how high the shoulder rises and how much
  // the arm stretches.
  armL: [0.62, -0.77, 0.12, -0.1, -0.42, 0.9, 0, 0, 0],
  armR: [0.62, -0.77, 0.12, -0.1, -0.42, 0.9, 0, 0, 0],
  fistL: [0, 0, 0],
  fistR: [0, 0, 0],
  // Each boot against a planted stance: [out, up, front, toe down, toe out].
  footL: [0, 0, 0, 0, 0],
  footR: [0, 0, 0, 0, 0],
  // The weapon: how far it has left the hand for the ground beside its owner,
  // how high it is thrown and how many times it has turned.
  stand: [0],
  toss: [0],
  whirl: [0],
  // Guitar size, neck angle, distance up the frets and pick stroke.
  guitar: [0, 0.32, 0.72, 0],
} as const satisfies Record<string, readonly number[]>
export type Channel = keyof typeof CHANNELS
export type Pose = Record<Channel, number[]>
export const channels = Object.keys(CHANNELS) as Channel[]

const eases = {
  // Settle in and out.
  soft: (t: number) => t * t * (3 - 2 * t),
  // Gather speed, as a fall does.
  fall: (t: number) => t * t,
  // Leave fast and drift to a stop, as a jump does.
  rise: (t: number) => 1 - (1 - t) ** 2,
  // Arrive fast, pass the mark and come back to it.
  snap: (t: number) => 1 + 2.7 * (t ** 1.3 - 1) ** 3 + 1.7 * (t ** 1.3 - 1) ** 2,
  even: (t: number) => t,
}
export type Ease = keyof typeof eases
// When, what changes by then and how it gets there. A channel left out keeps
// its last value.
export type Key = readonly [at: number, change: Partial<Record<Channel, readonly number[]>>, ease?: Ease]
export type Hit = { at: number; kind: 'land' | 'step' | 'catch'; x?: number; z?: number }
// Where a weapon stands once it is planted: at the shoulder and a step back, so
// it hides neither its owner nor whoever dances behind them.
export const PLANT = { x: -0.8, z: -0.5 }

export type Move = {
  name: string
  keys: readonly Key[]
  // Repeat from one key's time to the last key's.
  loop?: number
  // Drops straight in, so it fits a narrow lane.
  above?: true
  // Goes out of sight, and stays there.
  exit?: true
  // Ends up sitting (1) or lying (2), so it needs a clear view of the floor.
  low?: 1 | 2
  // What the visor says from this moment on. See visor.ts.
  face?: { sign: 'wince' | 'out' | 'glad'; from: number }
  // Moments that land: they splash ink and make a sound.
  hits?: readonly Hit[]
  // Continuous motion laid over the keys.
  groove?: (t: number, pose: Pose) => void
}

type Track = { times: number[]; poses: number[][][]; eases: ((t: number) => number)[] }
const tracks = new WeakMap<Move, Track>()
function track(move: Move) {
  let made = tracks.get(move)
  if (made) return made
  made = { times: [], poses: [], eases: [] }
  let pose = channels.map((name) => [...CHANNELS[name]] as number[])
  for (const [at, change, ease = 'soft'] of move.keys) {
    pose = channels.map((name, i) => {
      const next = change[name]
      return next ? pose[i].map((was, k) => next[k] ?? was) : pose[i]
    })
    made.times.push(at)
    made.poses.push(pose)
    made.eases.push(eases[ease])
  }
  tracks.set(move, made)
  return made
}

export const duration = (move: Move) => move.keys[move.keys.length - 1][0]
export const wrap = (move: Move, t: number) => {
  const end = duration(move)
  if (t < end) return t
  if (move.loop === undefined) return end
  return move.loop + ((t - move.loop) % (end - move.loop))
}

export const blank = () => Object.fromEntries(channels.map((name) => [name, [...CHANNELS[name]]])) as Pose
export function sample(move: Move, time: number, out: Pose) {
  const t = wrap(move, Math.max(0, time))
  const { times, poses, eases } = track(move)
  let i = times.findIndex((at) => at > t)
  if (i < 0) i = times.length - 1
  const from = Math.max(0, i - 1)
  const span = times[i] - times[from]
  const k = span > 0 ? eases[i](Math.min(1, Math.max(0, (t - times[from]) / span))) : 1
  channels.forEach((name, n) => {
    const a = poses[from][n],
      b = poses[i][n]
    const to = out[name]
    for (let c = 0; c < to.length; c++) to[c] = a[c] + (b[c] - a[c]) * k
  })
  move.groove?.(t, out)
  return out
}
// Everything that landed after `before`, up to and including `now`.
export function landed(move: Move, before: number, now: number): Hit[] {
  if (!move.hits) return []
  const end = duration(move)
  return move.hits.filter(({ at }) => {
    if (at > before && at <= now) return true
    if (move.loop === undefined || now < end || at < move.loop) return false
    const span = end - move.loop
    return Math.floor((now - at) / span) > Math.floor(Math.max(0, before - at) / span)
  })
}
