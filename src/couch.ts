import { keys, movement } from './bindings'
import type { Device, Nav } from './controls'
import { CREWS } from './crews.ts'
import { PARTS, count, lookOf, price, type Look, type Part } from './closet/parts'
import { player, roles, costs, data } from './profile'
import type { Player } from './model'
import { AVATARS, GEAR, WEAPONS } from './wardrobe.ts'

export const tags = ['#ffe000', '#29dbff', '#ff669f', '#91f760']
export const deviceName = (d: Device) =>
  d === 'keys' ? movement() + ' + mouse' : d === 'arrows' ? 'Keyboard 2' : 'Pad ' + (Number(d.slice(3)) + 1)
// The same picker sits under each couch fighter and your own fighter in a room.
// Keep the last style visible when the player goes back to Class or Weapon.
export const STYLES = PARTS.filter((p) => p !== 'weapon')
export type Field = 'class' | 'team' | Part
export type Picker = {
  crew: number
  row: 'class' | 'team' | 'weapon' | 'style'
  style: (typeof STYLES)[number]
}
export type Seat = Picker & { device: Device; fighter: Player & Look; ready: boolean }
export const picker = (crew: number): Picker => ({ crew, row: 'class', style: 'avatar' })
export const selectedPart = ({ row, style }: Picker) =>
  row === 'style' ? style : row === 'weapon' ? 'weapon' : undefined
export function focus(at: Picker, field: Field) {
  if (field === 'team' || field === 'class' || field === 'weapon') at.row = field
  else if (STYLES.includes(field)) {
    at.row = 'style'
    at.style = field
  }
}
const fields: Field[] = ['class', 'weapon', ...STYLES]
const versusFields: Field[] = ['team', ...fields]
type Change = 'part' | 'swap' | 'class'
export function pickerInput(key: Nav): [Change, number] {
  const step = key === 'up' || key === 'left' || key === 'prev' ? -1 : 1
  if (key === 'up' || key === 'down') return ['part', step]
  if (key === 'prev' || key === 'next') return ['class', step]
  return ['swap', step]
}
export function adjust(at: Picker, fighter: Look, versus: boolean, what: Change, step: number) {
  const next = (i: number, n: number) => (i + n + step) % n
  if (what === 'part') {
    const list = versus ? versusFields : fields
    const current = at.row === 'style' ? at.style : at.row
    focus(at, list[next(list.indexOf(current), list.length)])
  } else if (what === 'class' || at.row === 'class') {
    // Each class has the same weapon slots. A bumper changes only the class.
    fighter.role = roles[next(roles.indexOf(fighter.role), roles.length)]
  } else if (at.row === 'team') {
    at.crew = next(at.crew, CREWS)
  } else if (at.row === 'weapon') {
    fighter.weapon = next(fighter.weapon, WEAPONS[fighter.role].length)
  } else {
    const part = at.style
    let choice = fighter[part]
    do choice = next(choice, count(part))
    while (price(part, choice) > data.xp)
    fighter[part] = choice
  }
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
  private versus = false
  get mode() {
    return this.versus ? 'pvp' : 'horde'
  }
  set mode(mode: 'horde' | 'pvp') {
    this.versus = mode === 'pvp'
    if (!this.versus) for (const seat of this.seats) if (seat.row === 'team') seat.row = 'class'
  }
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
    this.seats.push({ device, fighter, ready: false, ...picker(crew) })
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
    adjust(seat, seat.fighter, this.versus, what, step)
  }
  focus(index: number, field: Field) {
    const seat = this.seats[index]
    if (!seat || (field === 'team' && !this.versus)) return
    focus(seat, field)
    seat.ready = false
  }
  paint(index: number, crew: number) {
    const seat = this.seats[index]
    if (!seat || !this.versus || !(crew in tags)) return
    seat.crew = crew
    this.focus(index, 'team')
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
