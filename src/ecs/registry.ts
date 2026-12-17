// An entity owns one plain data row. Components occupy disjoint fields in
// that row, so writes through any query are immediately visible to all the
// others. Tags own no fields. Only the registry changes membership.
export type Entity = { id: string | number }
type Join<S, K extends keyof S> = {
  [P in K]: (part: S[P]) => void
}[K] extends (part: infer R) => void
  ? R
  : never
type Row<S, K extends keyof S> = Entity & Join<S, K>
type Entry = { data: Entity; mask: number; order: number }
type Query = { mask: number; rows: Entity[] }

export class Registry<S> {
  private bits = new Map<keyof S, number>()
  private entries = new Map<Entity['id'], Entry>()
  private queries = new Map<number, Query>()
  private queryList: Query[] = []
  private retired = new Set<Entity>()
  private singleRetired: Entity | undefined
  private retiredMask = 0
  private nextOrder = 0

  private bit(key: keyof S) {
    let bit = this.bits.get(key)
    if (!bit) {
      if (this.bits.size === 32) throw Error('Component mask exhausted')
      bit = 1 << this.bits.size
      this.bits.set(key, bit)
    }
    return bit
  }

  private mask(keys: readonly (keyof S)[]) {
    let result = 0
    for (let i = 0; i < keys.length; i++) result |= this.bit(keys[i])
    return result
  }

  maskOf(...keys: (keyof S)[]) {
    return this.mask(keys)
  }

  spawnByMask<T extends Entity>(data: T, mask: number): T {
    if (this.entries.has(data.id)) throw Error('Duplicate entity ' + data.id)
    this.entries.set(data.id, { data, mask, order: this.nextOrder++ })
    const list = this.queryList
    for (let i = 0; i < list.length; i++) {
      const q = list[i]
      if ((q.mask & mask) === q.mask) q.rows.push(data)
    }
    return data
  }

  spawn<K extends keyof S>(data: Row<S, K>, ...keys: K[]) {
    return this.spawnByMask(data, this.mask(keys))
  }

  // A query is a live, stable-order view. Reuse it between frames.
  query<K extends keyof S>(...keys: K[]): readonly Row<S, K>[] {
    const mask = this.mask(keys)
    let q = this.queries.get(mask)
    if (!q) {
      q = { mask, rows: [] }
      for (const e of this.entries.values()) if ((e.mask & mask) === mask) q.rows.push(e.data)
      this.queries.set(mask, q)
      this.queryList.push(q)
    }
    return q.rows as Row<S, K>[]
  }

  getByMask<T extends Entity>(id: Entity['id'], mask: number): T | undefined {
    const entry = this.entries.get(id)
    if (entry && (entry.mask & mask) === mask) return entry.data as T
  }

  get<K extends keyof S>(id: Entity['id'], ...keys: K[]): Row<S, K> | undefined {
    const entry = this.entries.get(id)
    if (!entry) return
    const need = this.mask(keys)
    if ((entry.mask & need) === need) return entry.data as Row<S, K>
  }

  // All joins use spawn order, even when entities gain a capability in
  // a different order. Rebuilding a snapshot must resolve ties identically.
  private index(rows: Entity[], entry: Entry) {
    let lo = 0,
      hi = rows.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.entries.get(rows[mid].id)!.order < entry.order) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  add<K extends keyof S>(entity: Entity, key: K, component: S[K]) {
    const entry = this.entries.get(entity.id)
    if (!entry || entry.data !== entity) throw Error('Missing entity')
    const bit = this.bit(key)
    Object.assign(entity, component)
    if (entry.mask & bit) return
    entry.mask |= bit
    const mask = entry.mask
    const list = this.queryList
    for (let i = 0; i < list.length; i++) {
      const q = list[i]
      if (q.mask & bit && (q.mask & mask) === q.mask) {
        const rows = q.rows
        const len = rows.length
        if (!len || this.entries.get(rows[len - 1].id)!.order < entry.order) rows.push(entity)
        else rows.splice(this.index(rows, entry), 0, entity)
      }
    }
  }

  detach<K extends keyof S>(entity: Entity, key: K, ...fields: (keyof S[K])[]) {
    const entry = this.entries.get(entity.id)
    const bit = this.bit(key)
    if (!entry || entry.data !== entity || !(entry.mask & bit)) return
    const record = entity as Record<PropertyKey, unknown>
    for (let i = 0; i < fields.length; i++) record[fields[i]] = undefined
    const mask = entry.mask
    const list = this.queryList
    for (let i = 0; i < list.length; i++) {
      const q = list[i]
      if (q.mask & bit && (q.mask & mask) === q.mask) {
        const rows = q.rows
        const last = rows.length - 1
        if (last >= 0 && rows[last] === entity) rows.pop()
        else rows.splice(this.index(rows, entry), 1)
      }
    }
    entry.mask &= ~bit
  }

  // Mark during iteration. Compact each affected list just once even if
  // one explosion removes the entire crowd. Never reuse an entity object.
  destroy(entity: Entity) {
    const entry = this.entries.get(entity.id)
    if (entry?.data === entity) {
      if (!this.retired.size) this.singleRetired = entity
      this.retired.add(entity)
      this.retiredMask |= entry.mask
    }
  }

  flush() {
    const count = this.retired.size
    if (!count) return
    const list = this.queryList
    if (count === 1) {
      const target = this.singleRetired!
      const entry = this.entries.get(target.id)
      if (entry) {
        const mask = entry.mask
        for (let i = 0; i < list.length; i++) {
          const q = list[i]
          if ((q.mask & mask) !== q.mask) continue
          const rows = q.rows
          const last = rows.length - 1
          if (last >= 0 && rows[last] === target) rows.pop()
          else {
            const idx = this.index(rows, entry)
            if (rows[idx] === target) rows.splice(idx, 1)
          }
        }
        this.entries.delete(target.id)
      }
    } else {
      let mask = this.retiredMask
      for (const row of this.retired) {
        const entry = this.entries.get(row.id)
        if (entry) mask |= entry.mask
        this.entries.delete(row.id)
      }
      for (let i = 0; i < list.length; i++) {
        const q = list[i]
        if ((q.mask & mask) !== q.mask) continue
        const rows = q.rows
        let keep = 0
        for (let j = 0; j < rows.length; j++) {
          const row = rows[j]
          if (!this.retired.has(row)) rows[keep++] = row
        }
        rows.length = keep
      }
    }
    this.retired.clear()
    this.singleRetired = undefined
    this.retiredMask = 0
  }

  remove(rows: readonly Entity[]) {
    for (const row of rows) this.destroy(row)
    this.flush()
  }

  get size() {
    return this.entries.size
  }
}
