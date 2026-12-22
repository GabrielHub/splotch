import type { Player } from '../model.ts'
import { costs, faceCosts, roles } from '../profile.ts'
import { ACCESSORIES, AVATARS, CHARMS, FACES, FINISHES, GEAR, SKINS, TINTS, WEAPONS } from '../wardrobe.ts'

// The places on a fighter that can be changed, from the top down.
export const PARTS = [
  'avatar',
  'face',
  'weapon',
  'tint',
  'finish',
  'charm',
  'gear',
  'accessory',
  'skin',
] as const
export type Part = (typeof PARTS)[number]
export type Look = Pick<Player, 'role' | 'skin'> & Record<Exclude<Part, 'skin'>, number>

// Every class's weapons share one row. Taking one also sets the class.
const arms = roles.flatMap((role) => WEAPONS[role].map(({ name }, weapon) => ({ role, weapon, name })))
export const armory = WEAPONS.mage.length
// The places on the weapon itself, in the order that tapping it steps through.
export const WEAPON_PARTS: readonly Part[] = ['weapon', 'tint', 'finish', 'charm']
const rack: Record<Part, { label: string; names: readonly string[]; costs?: readonly number[] }> = {
  avatar: { label: 'Head', names: AVATARS },
  face: { label: 'Eyes', names: FACES, costs: faceCosts },
  weapon: { label: 'Weapon', names: arms.map(({ name }) => name) },
  tint: { label: 'Weapon paint', names: TINTS.map(({ name }) => name) },
  finish: { label: 'Finish', names: FINISHES },
  charm: { label: 'Charm', names: CHARMS },
  gear: { label: 'Outfit', names: GEAR },
  accessory: { label: 'Back', names: ACCESSORIES },
  skin: { label: 'Paint', names: SKINS.map((skin) => skin.name), costs },
}
export const label = (part: Part) => rack[part].label
export const count = (part: Part) => rack[part].names.length
export const nameOf = (part: Part, i: number) => rack[part].names[i]
export const price = (part: Part, i: number) => rack[part].costs?.[i] ?? 0
export const worn = (look: Look, part: Part) =>
  part === 'weapon' ? roles.indexOf(look.role) * armory + look.weapon : look[part]

export const lookOf = ({
  role,
  skin,
  avatar,
  face,
  gear,
  accessory,
  weapon,
  tint,
  finish,
  charm,
}: Look): Look => ({
  role,
  skin,
  avatar,
  face,
  gear,
  accessory,
  weapon,
  tint,
  finish,
  charm,
})
export function wear(look: Look, part: Part, i: number): Look {
  if (part !== 'weapon') return { ...look, [part]: i }
  const { role, weapon } = arms[i]
  return { ...look, role, weapon }
}
const wrap = (i: number, n: number) => ((i % n) + n) % n
export function swap(look: Look, part: Part, step: number) {
  return wear(look, part, wrap(worn(look, part) + step, count(part)))
}
export const nextPart = (part: Part, step: number) => PARTS[wrap(PARTS.indexOf(part) + step, PARTS.length)]
// What a player in a lineup can do: `part` moves to another place, `swap` puts
// on the next piece they have earned and `class` steps through the classes.
export type Change = 'part' | 'swap' | 'class'
export function change(look: Look, part: Part, what: Change, step: number, xp: number): [Look, Part] {
  if (what === 'part') return [look, nextPart(part, step)]
  if (what === 'class') return [swap(look, 'weapon', step * armory), 'weapon']
  do look = swap(look, part, step)
  while (price(part, worn(look, part)) > xp)
  return [look, part]
}
// How far a choice hangs from the one being worn, the short way around.
export function hang(i: number, current: number, n: number) {
  const ahead = wrap(i - current, n)
  return ahead > n / 2 ? ahead - n : ahead
}
