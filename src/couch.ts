import { movement } from './bindings'
import type { Device } from './controls'
import { player, roles, costs, faceCosts, data } from './profile'
import type { Player } from './model'
import { ACCESSORIES, AVATARS, GEAR, KIT } from './wardrobe.ts'

export const tags = ['#ffe000', '#29dbff', '#ff669f', '#91f760']
export const deviceName = (d: Device) =>
  d === 'keys' ? movement() + ' + mouse' : d === 'arrows' ? 'Keyboard 2' : 'Pad ' + (Number(d.slice(3)) + 1)
type Seat = { device: Device; fighter: Player }
export type Field = 'role' | 'avatar' | 'gear' | 'accessory' | 'skin' | 'face' | 'weapon'
export function cycle(f: Pick<Player, Field>, field: Field, direction = 1) {
  if (field === 'role') f.role = roles[(roles.indexOf(f.role) + direction + roles.length) % roles.length]
  else {
    const size = {
      avatar: AVATARS,
      gear: GEAR,
      accessory: ACCESSORIES,
      skin: costs,
      face: faceCosts,
      weapon: { length: KIT.weapon },
    }[field].length
    const prices = field === 'face' ? faceCosts : field === 'skin' ? costs : undefined
    let next = f[field] ?? 0
    do {
      next = (next + size + direction) % size
    } while (prices && prices[next] > data.xp)
    f[field] = next
  }
}
export class Couch {
  seats: Seat[] = []
  mode: 'horde' | 'pvp' = 'horde'
  selected = 0
  get active() {
    return this.seats[this.selected]
  }
  find(device: Device) {
    return this.seats.findIndex((s) => s.device === device)
  }
  join(device: Device) {
    if (this.find(device) !== -1 || this.seats.length === 4) return false
    const n = this.seats.length
    const fighter = player()
    if (n) {
      fighter.role = roles[(roles.indexOf(data.role) + n) % roles.length]
      fighter.avatar = (data.avatar + n) % AVATARS.length
      fighter.skin = (data.skin + n) % costs.filter((v) => v <= data.xp).length
      fighter.gear = (data.gear + n) % GEAR.length
      fighter.accessory = n
    }
    this.seats.push({ device, fighter })
    this.selected = n
    return true
  }
  remove(index: number) {
    if (index < 0 || this.seats.length <= 1) return
    this.seats.splice(index, 1)
    this.selected = 0
  }
  roster() {
    return this.seats.map(({ fighter }, i) => ({ ...fighter, id: 'p' + (i + 1), name: 'P' + (i + 1) }))
  }
}
