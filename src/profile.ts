import { victor } from './crews.ts'
import { keys, restoreKeys } from './bindings'
import type { Player, Role, Game, Difficulty } from './model'
import { cleanName } from './roomMeta'
import { tracks, type Track } from './trackMeta'
import { STRENGTHS, type Strength } from './motors'
import { QUALITIES, type Quality } from './resolution'
import { ACCESSORIES, AVATARS, GEAR, KIT, KIT_KEYS, faceCosts } from './wardrobe.ts'
import { RUN_WAVES } from './systems/tower.ts'
export { faceCosts }

export const roles: Role[] = ['mage', 'ranger', 'warrior']
export const abilities = {
  mage: ['Arc bolt', 'Mortar', 'Arc a charged blast over cover.'],
  ranger: ['Arc dart', 'Fan shot', 'Charge the spread for five darts.'],
  warrior: ['Slash', 'Spin', 'Sweep close foes and deflect shots.'],
}
export const costs = [0, 0, 100, 275, 550, 1000]
export type Profile = Omit<Player, 'id' | 'bot'> & {
  face: number
  avatar: number
  gear: number
  accessory: number
  weapon: number
  tint: number
  finish: number
  charm: number
  xp: number
  // The highest Horde wave reached, and how many times the tower fell.
  best: number
  cleared: number
  numbers: boolean
  difficulty: Difficulty
  sound: boolean
  track: Track
  musicVolume: number
  effectsVolume: number
  // Sound from all the way round, for one listener. Off, because a couch shares its speakers.
  headphones: boolean
  shake: boolean
  vibration: Strength
  quality: Quality
}
export const data: Profile = {
  name: 'Rookie',
  role: 'mage',
  skin: 0,
  face: 0,
  avatar: 0,
  gear: 0,
  accessory: 0,
  weapon: 0,
  tint: 0,
  finish: 0,
  charm: 0,
  xp: 0,
  best: 0,
  cleared: 0,
  numbers: true,
  difficulty: 'easy',
  sound: true,
  track: 'shuffle',
  musicVolume: 70,
  effectsVolume: 90,
  headphones: false,
  shake: true,
  vibration: 'full',
  quality: 'auto',
}
// A first visit gets a name and a look of its own, so two new players in a
// room can tell who is who. Everything here is free from the start.
const NAMES = [
  'Dapple',
  'Stencil',
  'Doodle',
  'Inkwell',
  'Scribble',
  'Splat',
  'Blotch',
  'Marble',
  'Fresco',
  'Crayon',
  'Pigment',
  'Gouache',
]
function introduce() {
  const pick = (n: number) => Math.floor(Math.random() * n)
  data.name = NAMES[pick(NAMES.length)]
  // The head stays Pulse's, who speaks for the player in the tutorial.
  data.gear = pick(GEAR.length)
  data.accessory = pick(ACCESSORIES.length)
  data.skin = pick(costs.filter((xp) => !xp).length)
}
try {
  const saved = JSON.parse(localStorage.getItem('splotch.v1') ?? 'null')
  if (saved) {
    restoreKeys(saved.keys)
    data.name = cleanName(String(saved.name))
    // Legacy accessories were hats. Preserve the old wrap's sewn-in scarf.
    if (!saved.wardrobe) saved.accessory = saved.gear === 1 ? 1 : 0
    const options = { avatar: AVATARS, gear: GEAR, accessory: ACCESSORIES }
    for (const k of ['avatar', 'gear', 'accessory'] as const)
      if (Number.isInteger(saved[k]) && options[k][saved[k]]) data[k] = saved[k]
    for (const k of KIT_KEYS)
      if (Number.isInteger(saved[k]) && saved[k] >= 0 && saved[k] < KIT[k]) data[k] = saved[k]
    if (roles.includes(saved.role)) data.role = saved.role
    data.xp = Math.max(0, Number(saved.xp) || 0)
    data.best = Math.max(0, Number(saved.best) || 0)
    data.cleared = Math.max(0, Math.floor(Number(saved.cleared)) || 0)
    if (faceCosts[saved.face] <= data.xp && Number.isInteger(saved.face)) data.face = saved.face
    if (costs[saved.skin] <= data.xp && Number.isInteger(saved.skin)) data.skin = saved.skin
    if (['easy', 'normal', 'hard'].includes(saved.difficulty)) data.difficulty = saved.difficulty
    for (const k of ['numbers', 'sound', 'shake'] as const) data[k] = saved[k] !== false
    data.headphones = saved.headphones === true
    if (STRENGTHS.includes(saved.vibration)) data.vibration = saved.vibration
    if (tracks.includes(saved.track)) data.track = saved.track
    if (saved.music === false) data.musicVolume = 0
    for (const key of ['musicVolume', 'effectsVolume'] as const) {
      if (Number.isInteger(saved[key]) && saved[key] >= 0 && saved[key] <= 100) data[key] = saved[key]
    }
    // Earlier versions stored a switch between Low and High.
    if (saved.quality === false) data.quality = 'low'
    else if (QUALITIES.includes(saved.quality)) data.quality = saved.quality
  } else {
    introduce()
    save()
  }
} catch {}
export function save() {
  try {
    localStorage.setItem('splotch.v1', JSON.stringify({ ...data, wardrobe: 2, keys }))
  } catch {}
}
export function player(): Player {
  return {
    id: 'p1',
    name: data.name,
    role: data.role,
    skin: data.skin,
    face: data.face,
    avatar: data.avatar,
    gear: data.gear,
    accessory: data.accessory,
    weapon: data.weapon,
    tint: data.tint,
    finish: data.finish,
    charm: data.charm,
  }
}
export function reward(g: Game, id: string, couch = false) {
  const me = g.actors.find((a) => a.id === id)
  if (!me || g.mode === 'training' || g.practiceBoss) return { xp: 0, unlocks: [], faces: [], record: false }
  const before = data.xp
  const waves = g.mode === 'horde' ? Math.max(0, g.wave - 1) : 0
  const cleared = g.mode === 'horde' && !!g.winner
  const xp =
    waves * 12 +
    (couch ? g.actors.filter((a) => a.kind === 'player' && !a.bot) : [me]).reduce(
      (sum, a) =>
        sum +
        (a.kills - (a.swarmKills ?? 0)) * 9 +
        Math.floor(a.damage / 25) +
        // A tower clear is the whole team's win.
        ((cleared || victor(g, a.id)) && a.damage > 0 ? 45 : 0),
      0,
    ) +
    (cleared ? 100 : 0)
  // Endless runs could pass the top floor, so an old best only counts up to it.
  const record = cleared ? !data.cleared : g.wave > Math.min(data.best, RUN_WAVES)
  data.xp += xp
  data.best = Math.max(g.wave, data.best)
  if (cleared) data.cleared++
  save()
  return {
    xp,
    record,
    faces: faceCosts.flatMap((n, i) => (n > before && n <= data.xp ? [i] : [])),
    unlocks: costs.flatMap((n, i) => (n > before && n <= data.xp ? [i] : [])),
  }
}
