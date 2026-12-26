import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vite-plus/test'
import { frugal, type Sender } from '../src/thrift.ts'

type Binding = Parameters<Sender['updateBinding']>[0]

// A graphics card that keeps count of what it is told.
function card() {
  const known = new Map<Binding, { buffer?: number }>()
  const log = { made: 0, freed: [] as number[], sent: [] as string[] }
  const sender: Sender = {
    get(b) {
      if (!known.has(b)) known.set(b, {})
      return known.get(b)!
    },
    delete: (b) => void known.delete(b),
    createUniformBuffer(b) {
      ;(sender.get(b) as { buffer?: number }).buffer = ++log.made
    },
    destroyUniformBuffer(b) {
      log.freed.push((sender.get(b) as { buffer: number }).buffer)
      known.delete(b)
    },
    updateBinding(b) {
      const { buffer } = sender.get(b) as { buffer: number }
      log.sent.push(buffer + ':' + (b.updateRanges.map((r) => r.start + '+' + r.count).join() || 'all'))
    },
  }
  frugal(sender)
  return { log, sender }
}
const list = (buffer: Float32Array, scratch = false): Binding => ({
  isNodeUniformBuffer: true,
  buffer,
  updateRanges: [],
  nodeUniform: { isArrayBufferNode: scratch },
})

describe('what is sent to the graphics card', () => {
  test('a list goes out once, and again only when it changes', () => {
    const { log, sender } = card()
    const inks = list(new Float32Array([1, 2, 3]), true)
    sender.createUniformBuffer(inks)
    for (let i = 0; i < 3; i++) sender.updateBinding(inks)
    expect(log.sent).toEqual(['1:all'])
    inks.buffer[1] = 7
    for (let i = 0; i < 3; i++) sender.updateBinding(inks)
    expect(log.sent).toEqual(['1:all', '1:all'])
  })

  test('every draw of a body reads the same bones', () => {
    const { log, sender } = card()
    const bones = new Float32Array(16)
    const draws = [list(bones), list(bones), list(bones)]
    for (const draw of draws) {
      sender.createUniformBuffer(draw)
      sender.updateBinding(draw)
    }
    expect(log.made).toBe(1)
    expect(log.sent).toHaveLength(1)
    // It is let go with the last of them, and a new body starts afresh.
    sender.destroyUniformBuffer(draws[0])
    sender.destroyUniformBuffer(draws[1])
    expect(log.freed).toEqual([])
    sender.destroyUniformBuffer(draws[2])
    expect(log.freed).toEqual([1])
    const next = list(bones)
    sender.createUniformBuffer(next)
    sender.updateBinding(next)
    expect(log.made).toBe(2)
    expect(log.sent).toHaveLength(2)
  })

  test('two fighters that fill the same scratch pad keep their own inks', () => {
    const { log, sender } = card()
    const pad = new Float32Array([1, 1, 1])
    const [one, two] = [list(pad, true), list(pad, true)]
    sender.createUniformBuffer(one)
    sender.createUniformBuffer(two)
    expect(log.made).toBe(2)
    for (let i = 0; i < 2; i++) {
      pad.fill(1)
      sender.updateBinding(one)
      pad.fill(2)
      sender.updateBinding(two)
    }
    expect(log.sent).toEqual(['1:all', '2:all'])
  })

  test('scattered numbers of one group go out together', () => {
    const { log, sender } = card()
    const group: Binding = {
      buffer: new Float32Array(32),
      updateRanges: [
        { start: 4, count: 1 },
        { start: 8, count: 16 },
      ],
    }
    sender.createUniformBuffer(group)
    sender.updateBinding(group)
    expect(log.sent).toEqual(['1:4+20'])
  })

  test('no mesh is marked so that Three sends it on every draw', () => {
    const src = new URL('../src/', import.meta.url)
    for (const file of readdirSync(src, { recursive: true }) as string[])
      if (file.endsWith('.ts') && !file.endsWith('thrift.ts'))
        expect(readFileSync(new URL(file.replaceAll('\\', '/'), src), 'utf8'), file).not.toMatch(
          /DynamicDrawUsage/,
        )
  })
})
