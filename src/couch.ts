import { keys, movement } from './bindings'
import type { Device, Nav } from './controls'
import { PARTS, armory, lookOf, nextPart, price, swap, worn, type Look, type Part } from './closet/parts'
import { player, roles, costs, data } from './profile'
import type { Player } from './model'
import { AVATARS, GEAR } from './wardrobe.ts'

export const tags = ['#ffe000', '#29dbff', '#ff669f', '#91f760']
export const deviceName = (d: Device) =>
  d === 'keys' ? movement() + ' + mouse' : d === 'arrows' ? 'Keyboard 2' : 'Pad ' + (Number(d.slice(3)) + 1)
// The part a seat is dressing stays with it. Everyone edits at once.
export type Seat = { device: Device; fighter: Player & Look; part: Part; ready: boolean }
// Two people can share the keyboard while dressing. Each uses the keys they
// move with in a match, and Enter belongs to whoever has the arrows.
export function seatKey(code: string, guest: boolean): [Nav, Device] | undefined {
  for (const k of ['up', 'down', 'left', 'right'] as const) if (code === keys[k]) return [k, 'keys']
  if (code === 'Space') return ['ok', 'keys']
  const arrow = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const)[code]
  if (arrow) return [arrow, guest ? 'arrows' : 'keys']
  if (code === 'Enter') return ['ok', guest ? 'arrows' : 'keys']
  if (code === 'Backspace' && guest) return ['back', 'arrows']
  return undefined
}
export class Couch {
  seats: Seat[] = []
  mode: 'horde' | 'pvp' = 'horde'
  find(device: Device) {
    return this.seats.findIndex((s) => s.device === device)
  }
  join(device: Device) {
    if (this.find(device) !== -1 || this.seats.length === 4) return false
    const n = this.seats.length
    const base = player()
    const fighter = { ...base, ...lookOf(data) }
    if (n) {
      fighter.role = roles[(roles.indexOf(data.role) + n) % roles.length]
      fighter.avatar = (data.avatar + n) % AVATARS.length
      fighter.skin = (data.skin + n) % costs.filter((v) => v <= data.xp).length
      fighter.gear = (data.gear + n) % GEAR.length
      fighter.accessory = n
    }
    this.seats.push({ device, fighter, part: 'weapon', ready: false })
    return true
  }
  remove(index: number) {
    if (index < 0 || this.seats.length <= 1) return
    this.seats.splice(index, 1)
  }
  // Dress one seat: `part` moves to another place, `swap` puts on the next
  // piece the profile owns and `class` steps through the classes.
  dress(index: number, what: 'part' | 'swap' | 'class', step: number) {
    const seat = this.seats[index]
    if (!seat) return
    seat.ready = false
    if (what === 'part') seat.part = nextPart(seat.part, step)
    else if (what === 'class') {
      seat.part = 'weapon'
      Object.assign(seat.fighter, swap(seat.fighter, 'weapon', step * armory))
    } else
      do Object.assign(seat.fighter, swap(seat.fighter, seat.part, step))
      while (price(seat.part, worn(seat.fighter, seat.part)) > data.xp)
  }
  focus(index: number, part: Part) {
    const seat = this.seats[index]
    if (!seat || !PARTS.includes(part)) return
    seat.part = part
    seat.ready = false
  }
  get allReady() {
    return this.seats.every((seat) => seat.ready)
  }
  roster(): Player[] {
    return this.seats.map(({ fighter }, i) => ({ ...fighter, id: 'p' + (i + 1), name: 'P' + (i + 1) }))
  }
}
