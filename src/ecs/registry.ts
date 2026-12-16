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
  private retired = new Set<Entity>()
  private nextOrder = 0

  private mask(keys: readonly (keyof S)[]) {
    let result = 0
    for (const key of keys) {
      let bit = this.bits.get(key)
      if (!bit) {
        if (this.bits.size === 32) throw Error('Component mask exhausted')
        bit = 1 << this.bits.size
        this.bits.set(key, bit)
      }
      result |= bit
    }
    return result
  }

  spawn<K extends keyof S>(data: Row<S, K>, ...keys: K[]) {
    if (this.entries.has(data.id)) throw Error('Duplicate entity ' + data.id)
    const mask = this.mask(keys)
    this.entries.set(data.id, { data, mask, order: this.nextOrder++ })
    for (const q of this.queries.values()) if ((q.mask & mask) === q.mask) q.rows.push(data)
    return data
  }

  // A query is a live, stable-order view. Reuse it between frames.
  query<K extends keyof S>(...keys: K[]): readonly Row<S, K>[] {
    const mask = this.mask(keys)
    let q = this.queries.get(mask)
    if (!q) {
      q = { mask, rows: [] }
      for (const e of this.entries.values()) if ((e.mask & mask) === mask) q.rows.push(e.data)
      this.queries.set(mask, q)
    }
    return q.rows as Row<S, K>[]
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
    const bit = this.mask([key])
    Object.assign(entity, component)
    if (entry.mask & bit) return
    entry.mask |= bit
    for (const q of this.queries.values())
      if (q.mask & bit && (q.mask & entry.mask) === q.mask)
        q.rows.splice(this.index(q.rows, entry), 0, entity)
  }

  detach<K extends keyof S>(entity: Entity, key: K, ...fields: (keyof S[K])[]) {
    const entry = this.entries.get(entity.id)
    const bit = this.mask([key])
    if (!entry || entry.data !== entity || !(entry.mask & bit)) return
    for (const field of fields) Reflect.deleteProperty(entity, field)
    for (const q of this.queries.values()) {
      if (q.mask & bit && (q.mask & entry.mask) === q.mask) q.rows.splice(this.index(q.rows, entry), 1)
    }
    entry.mask &= ~bit
  }

  // Mark during iteration. Compact each affected list just once even if
  // one explosion removes the entire crowd. Never reuse an entity object.
  destroy(entity: Entity) {
    if (this.entries.get(entity.id)?.data === entity) this.retired.add(entity)
  }

  flush() {
    if (!this.retired.size) return
    for (const row of this.retired) this.entries.delete(row.id)
    for (const { rows } of this.queries.values()) {
      let keep = 0
      for (const row of rows) if (!this.retired.has(row)) rows[keep++] = row
      rows.length = keep
    }
    this.retired.clear()
  }

  remove(rows: readonly Entity[]) {
    for (const row of rows) this.destroy(row)
    this.flush()
  }

  get size() {
    return this.entries.size
  }
}
