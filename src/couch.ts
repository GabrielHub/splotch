import { keys, movement } from './bindings'
import type { Device, Nav } from './controls'
import { CREWS } from './crews.ts'
import { count, lookOf, price, type Look, type Part } from './closet/parts'
import { player, roles, costs, data } from './profile'
import type { Player, Role } from './model'
import { AVATARS, GEAR, WEAPONS } from './wardrobe.ts'

export const tags = ['#ffe000', '#29dbff', '#ff669f', '#91f760']
export const deviceName = (d: Device) =>
  d === 'keys' ? movement() + ' + mouse' : d === 'arrows' ? 'Keyboard 2' : 'Pad ' + (Number(d.slice(3)) + 1)
// The same picker sits under each couch fighter and your own fighter in a room.
export type Field = 'class' | 'team' | Part
export type Picker = {
  crew: number
  field: Field
  weapons: Partial<Record<Role, number>>
}
export type Seat = Picker & { device: Device; fighter: Player & Look; ready: boolean }
export const picker = (crew: number): Picker => ({ crew, field: 'class', weapons: {} })
export const selectedPart = ({ field }: Picker) => (field === 'class' || field === 'team' ? undefined : field)
const fields: Field[] = [
  'class',
  'weapon',
  'gear',
  'avatar',
  'face',
  'accessory',
  'skin',
  'tint',
  'finish',
  'charm',
]
const versusFields: Field[] = ['team', ...fields]
export function nextField(field: Field, versus: boolean, step: number): Field {
  const list = versus ? versusFields : fields
  return list[(list.indexOf(field) + list.length + step) % list.length]
}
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
    at.field = nextField(at.field, versus, step)
  } else if (what === 'class' || at.field === 'class') {
    // The active choice lives on the fighter. Park it here while trying other classes.
    at.weapons[fighter.role] = fighter.weapon
    fighter.role = roles[next(roles.indexOf(fighter.role), roles.length)]
    fighter.weapon = at.weapons[fighter.role] ?? 0
  } else if (at.field === 'team') {
    at.crew = next(at.crew, CREWS)
  } else if (at.field === 'weapon') {
    fighter.weapon = next(fighter.weapon, WEAPONS[fighter.role].length)
  } else {
    const part = at.field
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
    if (!this.versus) for (const seat of this.seats) if (seat.field === 'team') seat.field = 'class'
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
      if (fighter.role !== data.role) fighter.weapon = 0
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
    if (!seat || seat.ready) return
    adjust(seat, seat.fighter, this.versus, what, step)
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
