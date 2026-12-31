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
// Few enough to halve without a closer look.
const FEW = 4
const MOST = 1 << 16
const order = new Uint32Array(MOST)
const middle = new Float32Array(MOST * 3)
const counts = new Uint32Array(BINS)
// Six numbers for each bin, and for the box that is growing.
const bins = new Float32Array(BINS * 6)
const box = new Float32Array(6)
const behind = new Float32Array(BINS)

function clear(list: Float32Array) {
  for (let i = 0; i < list.length; i++) list[i] = i % 6 < 3 ? Infinity : -Infinity
}
function grow(into: Float32Array, i: number, from: Float32Array, a: number) {
  if (from[a] < into[i]) into[i] = from[a]
  if (from[a + 1] < into[i + 1]) into[i + 1] = from[a + 1]
  if (from[a + 2] < into[i + 2]) into[i + 2] = from[a + 2]
  if (from[a + 3] > into[i + 3]) into[i + 3] = from[a + 3]
  if (from[a + 4] > into[i + 4]) into[i + 4] = from[a + 4]
  if (from[a + 5] > into[i + 5]) into[i + 5] = from[a + 5]
}
// Half the surface. The bigger a box is, the more rays go through it.
function surface() {
  const x = box[3] - box[0]
  const y = box[4] - box[1]
  const z = box[5] - box[2]
  return x * y + y * z + z * x
}

// Where to cut a run of the list: along the side its boxes are spread out on
// most, where the two halves are least likely to both be in a ray's way.
function cut(boxes: Float32Array, from: number, to: number) {
  let axis = 0
  let start = 0
  let span = -1
  for (let k = 0; k < 3; k++) {
    let lo = Infinity
    let hi = -Infinity
    for (let i = from; i < to; i++) {
      const at = middle[order[i] * 3 + k]
      if (at < lo) lo = at
      if (at > hi) hi = at
    }
    if (hi - lo > span) {
      axis = k
      start = lo
      span = hi - lo
    }
  }
  const half = (from + to) >> 1
  if (to - from <= FEW || span <= 0) {
    for (let i = from + 1; i < to; i++) {
      const id = order[i]
      const at = middle[id * 3 + axis]
      let j = i
      for (; j > from && middle[order[j - 1] * 3 + axis] > at; j--) order[j] = order[j - 1]
      order[j] = id
    }
    return half
  }
  const scale = (BINS * 0.9999) / span
  counts.fill(0)
  clear(bins)
  for (let i = from; i < to; i++) {
    const id = order[i]
    const bin = ((middle[id * 3 + axis] - start) * scale) | 0
    counts[bin]++
    grow(bins, bin * 6, boxes, id * 6)
  }
  clear(box)
  let n = 0
  for (let bin = BINS - 1; bin > 0; bin--) {
    if (counts[bin]) grow(box, 0, bins, bin * 6)
    n += counts[bin]
    behind[bin] = n * surface()
  }
  clear(box)
  n = 0
  let best = Infinity
  let edge = 0
  for (let bin = 1; bin < BINS; bin++) {
    if (!counts[bin - 1]) continue
    grow(box, 0, bins, bin * 6 - 6)
    n += counts[bin - 1]
    const cost = n * surface() + behind[bin]
    if (cost >= best) continue
    best = cost
    edge = bin
  }
  let at = from
  for (let i = from; i < to; i++) {
    const id = order[i]
    if ((((middle[id * 3 + axis] - start) * scale) | 0) >= edge) continue
    order[i] = order[at]
    order[at++] = id
  }
  return at
}

// Split a list of boxes until no more than `most` are left. `leaf` stores what a
// node ends with and gives back its name. Returns the node after the last.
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
  const split = (from: number, to: number) => {
    const node = next++ * 8
    clear(box)
    for (let i = from; i < to; i++) grow(box, 0, boxes, order[i] * 6)
    for (let k = 0; k < 3; k++) {
      nodes[node + k] = box[k]
      nodes[node + 4 + k] = box[3 + k]
    }
    if (to - from <= most) nodes[node + 7] = leaf(order.subarray(from, to))
    else {
      nodes[node + 7] = -1
      const at = cut(boxes, from, to)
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

// The boxes have moved a little. Keep a tree of single boxes as it is and only
// let its nodes follow, which takes a tenth of the time of a new one.
export function refit(nodes: Float32Array, boxes: Float32Array, count: number) {
  for (let node = count * 2 - 2; node >= 0; node--) {
    const n = node * 8
    const id = nodes[n + 7]
    clear(box)
    if (id >= 0) grow(box, 0, boxes, id * 6)
    else {
      // The first half comes right after, and knows where the second begins.
      for (const at of [n + 8, nodes[n + 11] * 8])
        for (let k = 0; k < 3; k++) {
          if (nodes[at + k] < box[k]) box[k] = nodes[at + k]
          if (nodes[at + 4 + k] > box[3 + k]) box[3 + k] = nodes[at + 4 + k]
        }
    }
    for (let k = 0; k < 3; k++) {
      nodes[n + k] = box[k]
      nodes[n + 4 + k] = box[3 + k]
    }
  }
}
