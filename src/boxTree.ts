// A tree of boxes for rays to walk. Nodes lie in the order a ray visits them, and
// each knows where to go on when the ray misses it. A ray then only has to
// remember one number, which matters: every point that sends one out would
// otherwise set room aside for a stack it seldom needs.
//
// Each node is eight numbers: its lower corner, the node after everything inside
// it, its upper corner, and what it ends with, or -1.
//
// `boxes` holds six numbers for each item, lower corner first.

const BINS = 12
const MOST = 1 << 16
const order = new Uint32Array(MOST)
const middle = new Float32Array(MOST * 3)
const counts = new Uint32Array(BINS)
const low = new Float32Array(BINS * 3)
const high = new Float32Array(BINS * 3)
const behind = new Float64Array(BINS)
const lo = new Float64Array(3)
const hi = new Float64Array(3)

const open = () => {
  lo.fill(Infinity)
  hi.fill(-Infinity)
}
function around(from: ArrayLike<number>, a: number, to: ArrayLike<number>, b: number) {
  for (let k = 0; k < 3; k++) {
    if (from[a + k] < lo[k]) lo[k] = from[a + k]
    if (to[b + k] > hi[k]) hi[k] = to[b + k]
  }
}
// Half the surface. The bigger a box is, the more rays go through it.
function surface() {
  const [x, y, z] = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]
  return x * y + y * z + z * x
}

// Split a list of boxes until few are left, each time where the two halves are
// least likely to both be in a ray's way. `leaf` stores what a node ends with
// and gives back its name. Returns the node after the last.
export function plant(
  nodes: Float32Array,
  first: number,
  boxes: Float32Array,
  count: number,
  most: number,
  leaf: (ids: Uint32Array) => number,
) {
  let next = first
  for (let i = 0; i < count; i++) {
    order[i] = i
    for (let k = 0; k < 3; k++) middle[i * 3 + k] = boxes[i * 6 + k] + boxes[i * 6 + 3 + k]
  }

  // Where to cut a run of the list, or its middle if every box is in one spot.
  const cut = (from: number, to: number) => {
    open()
    for (let i = from; i < to; i++) around(middle, order[i] * 3, middle, order[i] * 3)
    const start = Float64Array.from(lo)
    const span = Float64Array.from(hi, (v, k) => v - lo[k])
    let best = Infinity
    let axis = -1
    let edge = 0
    for (let k = 0; k < 3; k++) {
      if (span[k] <= 0) continue
      counts.fill(0)
      low.fill(Infinity)
      high.fill(-Infinity)
      const scale = (BINS * 0.9999) / span[k]
      for (let i = from; i < to; i++) {
        const id = order[i]
        const bin = Math.floor((middle[id * 3 + k] - start[k]) * scale)
        counts[bin]++
        for (let j = 0; j < 3; j++) {
          low[bin * 3 + j] = Math.min(low[bin * 3 + j], boxes[id * 6 + j])
          high[bin * 3 + j] = Math.max(high[bin * 3 + j], boxes[id * 6 + 3 + j])
        }
      }
      open()
      let n = 0
      for (let bin = BINS - 1; bin > 0; bin--) {
        if (counts[bin]) around(low, bin * 3, high, bin * 3)
        n += counts[bin]
        behind[bin] = n ? n * surface() : Infinity
      }
      open()
      n = 0
      for (let bin = 1; bin < BINS; bin++) {
        if (counts[bin - 1]) around(low, bin * 3 - 3, high, bin * 3 - 3)
        n += counts[bin - 1]
        const cost = n ? n * surface() + behind[bin] : Infinity
        if (cost < best) [best, axis, edge] = [cost, k, bin]
      }
    }
    if (axis < 0) return (from + to) >> 1
    const scale = (BINS * 0.9999) / span[axis]
    let at = from
    for (let i = from; i < to; i++) {
      const id = order[i]
      if (Math.floor((middle[id * 3 + axis] - start[axis]) * scale) >= edge) continue
      order[i] = order[at]
      order[at++] = id
    }
    return at
  }

  const split = (from: number, to: number) => {
    const node = next++ * 8
    open()
    for (let i = from; i < to; i++) around(boxes, order[i] * 6, boxes, order[i] * 6 + 3)
    nodes.set(lo, node)
    nodes.set(hi, node + 4)
    if (to - from <= most) nodes[node + 7] = leaf(order.subarray(from, to))
    else {
      nodes[node + 7] = -1
      const at = cut(from, to)
      // The fuller half first. Whatever is in the way is most likely there, and
      // a shadow needs no more than one thing.
      if (at - from >= to - at) {
        split(from, at)
        split(at, to)
      } else {
        split(at, to)
        split(from, at)
      }
    }
    nodes[node + 3] = next
  }
  if (count) split(0, count)
  return next
}
