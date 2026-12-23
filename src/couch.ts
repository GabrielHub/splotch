import { keys, movement } from './bindings'
import type { Device, Nav } from './controls'
import { CREWS } from './crews.ts'
import { PARTS, change, lookOf, type Change, type Look, type Part } from './closet/parts'
import { player, roles, costs, data } from './profile'
import type { Player } from './model'
import { AVATARS, GEAR } from './wardrobe.ts'

export const tags = ['#ffe000', '#29dbff', '#ff669f', '#91f760']
export const deviceName = (d: Device) =>
  d === 'keys' ? movement() + ' + mouse' : d === 'arrows' ? 'Keyboard 2' : 'Pad ' + (Number(d.slice(3)) + 1)
// The part a seat is dressing stays with it. Everyone edits at once.
export type Seat = { device: Device; fighter: Player & Look; part: Part; ready: boolean } & Dye
// In Versus a fighter's color sits above the parts of their outfit, and comes first.
export type Dye = { crew: number; dye: boolean }
export function changeCrew(at: Dye & { part: Part }, what: Change, step: number) {
  if (what === 'class') at.dye = false
  else if (what === 'swap' && at.dye) {
    at.crew = (at.crew + step + CREWS) % CREWS
    return true
  } else if (what === 'part' && (at.dye || at.part === PARTS.at(step > 0 ? -1 : 0))) {
    at.dye = !at.dye
    if (!at.dye) at.part = PARTS.at(step > 0 ? 0 : -1)!
    return true
  }
  return false
}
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
    const crew = [0, 1, 2, 3].find((c) => this.seats.every((s) => s.crew !== c)) ?? 0
    this.seats.push({ device, fighter, part: 'weapon', ready: false, crew, dye: true })
    return true
  }
  remove(index: number) {
    if (index < 0 || this.seats.length <= 1) return
    this.seats.splice(index, 1)
  }
  dress(index: number, what: Change, step: number) {
    const seat = this.seats[index]
    if (!seat) return
    seat.ready = false
    if (this.mode === 'pvp' && changeCrew(seat, what, step)) return
    const [look, part] = change(lookOf(seat.fighter), seat.part, what, step, data.xp)
    Object.assign(seat.fighter, look)
    seat.part = part
  }
  focus(index: number, part: Part) {
    const seat = this.seats[index]
    if (!seat || !PARTS.includes(part)) return
    seat.part = part
    seat.dye = seat.ready = false
  }
  paint(index: number, crew: number) {
    const seat = this.seats[index]
    if (!seat || !(crew in tags)) return
    seat.crew = crew
    seat.dye = true
    seat.ready = false
  }
  // The color each seat goes by.
  hue(index: number) {
    return tags[this.mode === 'pvp' ? (this.seats[index]?.crew ?? index) : index]
  }
  get allReady() {
    return this.seats.every((seat) => seat.ready)
  }
  roster(): Player[] {
    return this.seats.map(({ fighter, crew }, i) => ({
      ...fighter,
      id: 'p' + (i + 1),
      name: 'P' + (i + 1),
      ...(this.mode === 'pvp' && { crew }),
    }))
  }
}
