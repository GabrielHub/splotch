// The share of health below which a player is close to a knockout.
export const LOW = 0.3
export const BEAT = 0.94
// Two thumps, then a rest. The picture and the sound share this clock.
export function heartbeat(time: number) {
  const t = time % BEAT
  const thump = (at: number) => (t < at ? 0 : Math.exp(-(t - at) * 11))
  return Math.min(1, thump(0) + 0.7 * thump(0.24))
}
