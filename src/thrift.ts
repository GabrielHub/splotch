import type { Renderer } from './passes.ts'

// Three sends every list a shader reads, such as a fighter's bones and inks, to
// the graphics card again for each draw of each pass, changed or not. Everyone
// is drawn about five times a frame, so in a crowd that was most of what was
// sent. Here a list goes out only when it has changed, and once for everything
// that is drawn from it.
//
// The same goes for a mesh: leave its attributes as they are and set
// `needsUpdate`. One marked `DynamicDrawUsage` is sent on every draw.

type List = Float32Array | Int32Array | Uint32Array
type Range = { start: number; count: number }
type Binding = {
  isNodeUniformBuffer?: boolean
  readonly buffer: List
  readonly updateRanges: Range[]
  readonly nodeUniform?: { isArrayBufferNode?: boolean }
}
// `Backend` as far as this needs it. `get` holds what the card knows it by.
export type Sender = {
  get(binding: Binding): object
  delete(binding: Binding): void
  createUniformBuffer(binding: Binding): void
  destroyUniformBuffer(binding: Binding): void
  updateBinding(binding: Binding): void
}
type Held = { onCard: object; users: number; sent?: List }

function same(a: List, b: List) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

export function frugal(sender: Sender) {
  const { createUniformBuffer, destroyUniformBuffer, updateBinding } = sender
  const held = new WeakMap<Binding, Held>()
  const bodies = new WeakMap<List, Held>()
  Object.assign(sender, {
    createUniformBuffer(binding: Binding) {
      if (!binding.isNodeUniformBuffer) return createUniformBuffer.call(sender, binding)
      const list = binding.buffer
      // Bones belong to one body, whatever pass or outline draws it. The other
      // kind of list is a scratch pad that every material fills in turn.
      const own = !binding.nodeUniform?.isArrayBufferNode
      let kept = own ? bodies.get(list) : undefined
      if (kept) Object.assign(sender.get(binding), kept.onCard)
      else {
        createUniformBuffer.call(sender, binding)
        kept = { onCard: { ...sender.get(binding) }, users: 0 }
        if (own) bodies.set(list, kept)
      }
      kept.users++
      held.set(binding, kept)
    },
    destroyUniformBuffer(binding: Binding) {
      const kept = held.get(binding)
      held.delete(binding)
      if (!kept || --kept.users === 0) {
        if (kept && bodies.get(binding.buffer) === kept) bodies.delete(binding.buffer)
        destroyUniformBuffer.call(sender, binding)
      } else sender.delete(binding)
    },
    updateBinding(binding: Binding) {
      const kept = held.get(binding)
      const ranges = binding.updateRanges
      if (kept && !ranges.length) {
        const list = binding.buffer
        if (kept.sent && same(kept.sent, list)) return
        if (kept.sent?.length === list.length) kept.sent.set(list)
        else kept.sent = list.slice()
      } else if (ranges.length > 1) {
        // A few numbers here and there. One piece with the gaps in it is quicker
        // to send than each by itself.
        let from = Infinity
        let to = 0
        for (const { start, count } of ranges) {
          from = Math.min(from, start)
          to = Math.max(to, start + count)
        }
        ranges.length = 0
        ranges.push({ start: from, count: to - from })
      }
      updateBinding.call(sender, binding)
    },
  })
}

export const thrifty = (renderer: Renderer) => frugal(renderer.backend as unknown as Sender)
