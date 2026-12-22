import type { Player } from '../model.ts'
import { costs, faceCosts, roles } from '../profile.ts'
import { ACCESSORIES, AVATARS, FACES, GEAR, SKINS } from '../wardrobe.ts'

// The places on a fighter that can be changed, from the top down.
export const PARTS = ['avatar', 'face', 'role', 'gear', 'accessory', 'skin'] as const
export type Part = (typeof PARTS)[number]
export type Look = Pick<Player, 'role' | 'skin'> & Record<'avatar' | 'face' | 'gear' | 'accessory', number>

// What a class carries. The weapon on the fighter picks the class.
const arms = { mage: 'Gloves', ranger: 'Paint rail', warrior: 'Brushblade' }
const rack: Record<Part, { label: string; names: readonly string[]; costs?: readonly number[] }> = {
  avatar: { label: 'Head', names: AVATARS },
  face: { label: 'Eyes', names: FACES, costs: faceCosts },
  role: { label: 'Weapon', names: roles.map((role) => arms[role]) },
  gear: { label: 'Outfit', names: GEAR },
  accessory: { label: 'Back', names: ACCESSORIES },
  skin: { label: 'Paint', names: SKINS.map((skin) => skin.name), costs },
}
export const label = (part: Part) => rack[part].label
export const count = (part: Part) => rack[part].names.length
export const nameOf = (part: Part, i: number) => rack[part].names[i]
export const price = (part: Part, i: number) => rack[part].costs?.[i] ?? 0
export const worn = (look: Look, part: Part) => (part === 'role' ? roles.indexOf(look.role) : look[part])

export const lookOf = ({ role, skin, avatar, face, gear, accessory }: Look): Look => ({
  role,
  skin,
  avatar,
  face,
  gear,
  accessory,
})
export function wear(look: Look, part: Part, i: number): Look {
  return part === 'role' ? { ...look, role: roles[i] } : { ...look, [part]: i }
}
const wrap = (i: number, n: number) => ((i % n) + n) % n
export function swap(look: Look, part: Part, step: number) {
  return wear(look, part, wrap(worn(look, part) + step, count(part)))
}
export const nextPart = (part: Part, step: number) => PARTS[wrap(PARTS.indexOf(part) + step, PARTS.length)]
// How far a choice hangs from the one being worn, the short way around.
export function hang(i: number, current: number, n: number) {
  const ahead = wrap(i - current, n)
  return ahead > n / 2 ? ahead - n : ahead
}
