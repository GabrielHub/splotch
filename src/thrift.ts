import type { Object3D } from 'three'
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

// `NodeManager` as far as this needs it.
type Step = { getUpdateType(): string; object?: unknown }
type Turn = { frameId: number; renderId: number; camera: unknown; updateNode(step: Step): void }
export type Refresher = {
  getNodeFrameForRender(drawn: Drawn): Turn
  updateForRender(drawn: Drawn): void
}
type Drawn = { getNodeBuilderState(): { updateNodes: Step[] } }

// Before each draw Three asks everything its shader reads for its value of now.
// Most of that is about the scene: its lights, its fog, the shadow map. It stays
// the same for as long as one picture takes, so ask for it once in each.
export function brisk(nodes: Refresher) {
  type Plan = { each: Step[]; once: Step[]; frame: number; render: number; camera: unknown }
  const plans = new WeakMap<object, Plan>()
  // A reference to a thing of its own reads the same whatever is drawn. Without
  // one it follows the object, and so does anything else that updates with it.
  const lasting = (step: Step) => step.getUpdateType() !== 'object' || !!step.object
  nodes.updateForRender = (drawn) => {
    const turn = nodes.getNodeFrameForRender(drawn)
    const state = drawn.getNodeBuilderState()
    let plan = plans.get(state)
    if (!plan) {
      const { updateNodes } = state
      const once = updateNodes.filter(lasting)
      const each = updateNodes.filter((step) => !lasting(step))
      plans.set(state, (plan = { each, once, frame: -1, render: -1, camera: undefined }))
    }
    if (plan.render !== turn.renderId || plan.frame !== turn.frameId || plan.camera !== turn.camera) {
      plan.render = turn.renderId
      plan.frame = turn.frameId
      plan.camera = turn.camera
      for (const step of plan.once) turn.updateNode(step)
    }
    for (const step of plan.each) turn.updateNode(step)
  }
}

// In every pass Three looks along each limb for something to draw, twenty bones
// to a fighter. Hide the ones with nothing on them. Their joints move all the same.
export function quieten(body: Object3D): boolean {
  let holds = !(body as { isBone?: boolean }).isBone
  for (const part of body.children) if (quieten(part)) holds = true
  return (body.visible &&= holds)
}

export function thrifty(renderer: Renderer) {
  const { backend, _nodes } = renderer as unknown as { backend: Sender; _nodes: Refresher }
  frugal(backend)
  brisk(_nodes)
}
