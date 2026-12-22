// Button order matters on the input bar. Only the lookup key is sorted.
export const ELEMENTS = ['x', 'b', 'y', 'a'] as const
export type Element = (typeof ELEMENTS)[number]
export const MAX_MIX = 4

type School = 'force' | 'tide' | 'flame' | 'bolt' | 'vine' | 'meteor' | 'vortex' | 'quake' | 'prism' | 'frost'
export type HazardKind = 'meteor' | 'bolt' | 'quake' | 'vortex' | 'bloom' | 'frost' | 'nova'
type Pattern = 'burst' | 'line' | 'fan' | 'echo' | 'hunt' | 'rain' | 'ring' | 'spiral' | 'cross'
type Field = 'burn' | 'heal'
export type Whiff = 'fizzle' | 'shock' | 'burst' | 'snare'
type Recipe = {
  name: string
  color: string
  effect: string
  school: School
  field?: Field
  // A whiff: the colors spoil each other, and this is what that does to the caster.
  dud?: Whiff
  summon?: { kind: HazardKind; pattern: Pattern }
}

// Any two colors blend, in any amounts. A third gets in the way, and the whiff
// is what those three would really do to each other.
function whiff(name: string, color: string, effect: string, dud: Whiff): Recipe {
  return { name, color, effect, school: 'force', dud }
}
const short = () => whiff('Short circuit', '#8FE4FF', 'Steam and sparks. You get the shock', 'shock')
const damp = () => whiff('Damp wood', '#9A7B62', 'Wet leaves will not burn', 'fizzle')
const grounded = () => whiff('Grounded', '#A7B55E', 'Wet roots soak up the spark and hold you', 'snare')
const overheat = () => whiff('Overheat', '#FF6D5E', 'Dry leaves catch. It blows up in your hands', 'burst')

function mix(name: string, color: string, effect: string, school: School, field?: Field): Recipe {
  return { name, color, effect, school, field }
}
function summon(
  name: string,
  color: string,
  effect: string,
  kind: HazardKind,
  pattern: Pattern,
  field?: Field,
  look?: School,
): Recipe {
  const school = look ?? (kind === 'bloom' ? 'vine' : kind === 'nova' ? 'prism' : kind)
  return { name, color, effect, school, field, summon: { kind, pattern } }
}

export const RECIPES = {
  ink: mix('Pulse', '#978AC6', 'Quick strike', 'force'),
  x: mix('Water', '#00C9FF', 'Soak and slow', 'tide'),
  b: mix('Fire', '#FF2368', 'Burn or boil water', 'flame'),
  y: mix('Spark', '#FFDA00', 'Electrify water', 'bolt'),
  a: mix('Growth', '#69E52C', 'Drain health', 'vine'),

  xx: mix('Tidal wave', '#009DFF', 'Launch foes into walls', 'tide'),
  bb: mix('Inferno', '#FF3040', 'Leave burning ground', 'flame', 'burn'),
  yy: mix('Lightning', '#FFEE11', 'Chain through the crowd', 'bolt'),
  aa: mix('Bramble', '#26D662', 'Root foes and drain health', 'vine'),
  xb: mix('Steam', '#C08AFF', 'Blast a wide area', 'force'),
  xy: mix('Storm', '#60F4ED', 'Chain and stun', 'bolt'),
  xa: mix('Bloom', '#00E9AA', 'Heal on hit and over time', 'vine', 'heal'),
  by: mix('Explosion', '#FF8122', 'Blow up on contact', 'flame'),
  ba: mix('Wildfire', '#FF487D', 'Root and burn', 'flame'),
  ya: mix('Live vines', '#CEFF35', 'Haul foes together', 'vortex'),

  // Three or four slots: the color you used most decides the shape and the
  // odd one out adds its trick. Water rolls, Fire falls and bursts, Spark
  // strikes and Growth springs up. Four of anything is the big version.
  xxx: summon('Tsunami', '#008BFF', 'A wave that rolls ahead', 'quake', 'line', undefined, 'tide'),
  xxb: summon('Geyser', '#876CFF', 'Water boils up again and again', 'quake', 'echo'),
  xxy: summon('Storm surge', '#4FD8FF', 'An electric wave rolls ahead', 'bolt', 'line'),
  xxa: summon('Healing wave', '#3FF5C0', 'A wave that heals the team', 'bloom', 'line', 'heal'),
  bbb: summon('Firestorm', '#FF3817', 'Fire erupts along a path', 'quake', 'line', 'burn', 'flame'),
  xbb: summon('Steam bomb', '#C77BFF', 'A hot rock bursts into steam', 'meteor', 'burst'),
  bby: summon('Meteor', '#FF7034', 'Call down an exploding rock', 'meteor', 'burst', 'burn'),
  bba: summon('Cinderbloom', '#FF6243', 'Burning thorns fan out', 'bloom', 'fan', 'burn'),
  yyy: summon('Tempest', '#FFEF2B', 'Strike a ring of lightning', 'bolt', 'ring'),
  xyy: summon('Thunderhead', '#73AAFF', 'Rain clouds strike each foe', 'bolt', 'hunt'),
  byy: summon('Plasma', '#FFB41B', 'Burning bolts hit one spot', 'bolt', 'echo'),
  yya: summon('Lightning rod', '#CB7FFF', 'Drag foes in, then strike', 'vortex', 'burst'),
  aaa: summon('Briarwood', '#3CEC38', 'Snare and drain a circle', 'bloom', 'ring'),
  xaa: summon('Oasis', '#00F794', 'Root foes and heal in waves', 'bloom', 'echo', 'heal'),
  baa: summon('Firethorn', '#F76C59', 'Burning thorns find each foe', 'bloom', 'hunt'),
  yaa: summon('Stormvine', '#B3F221', 'An electric wall of roots', 'bloom', 'line'),
  xby: short(),
  xba: damp(),
  xya: grounded(),
  bya: overheat(),

  xxxx: summon('Deluge', '#00A2FF', 'Waves crash in a wide ring', 'quake', 'ring', undefined, 'tide'),
  xxxb: summon('Geyser field', '#7559FF', 'A ring of steam eruptions', 'quake', 'ring'),
  xxxy: summon('Thunder tide', '#3FC4FF', 'Electric waves in a ring', 'bolt', 'ring'),
  xxxa: summon('Healing tide', '#38F0D0', 'Healing waves in a ring', 'bloom', 'ring', 'heal'),
  bbbb: summon('Eruption', '#FF2812', 'Volcanic meteor ring', 'meteor', 'ring', 'burn'),
  xbbb: summon('Steam barrage', '#B469FF', 'Hot rocks rain and burst', 'meteor', 'rain'),
  bbby: summon('Meteor shower', '#FF8735', 'Rain of exploding meteors', 'meteor', 'rain', 'burn'),
  bbba: summon('Dragonfire', '#FF6B38', 'Burning meteor fan', 'meteor', 'fan', 'burn'),
  yyyy: summon('Thunderclap', '#FFFF46', 'One massive bolt that chains', 'bolt', 'burst'),
  xyyy: summon('Chain storm', '#B1F9FF', 'Storm bolts down a line', 'bolt', 'line'),
  byyy: summon('Sunburst', '#FFCE28', 'Cross of burning bolts', 'bolt', 'cross'),
  yyya: summon('Lightning rods', '#B188FF', 'A ring of rods drags foes in', 'vortex', 'ring'),
  aaaa: summon('World tree', '#4DFF27', 'Mass root and drain', 'bloom', 'burst'),
  xaaa: summon('Elder grove', '#27F575', 'Healing thorn cross', 'bloom', 'cross', 'heal'),
  baaa: summon('Ashwood', '#FF527F', 'Burning snares again and again', 'bloom', 'echo'),
  yaaa: summon('Verdant arc', '#97F42E', 'Fork of electric roots', 'bloom', 'fan'),
  xxbb: summon('Steam wall', '#A78BFF', 'Steam bursts along a path', 'quake', 'line'),
  xxyy: summon('Thunderstorm', '#56D8FF', 'Lightning rains on a wide area', 'bolt', 'rain'),
  xxaa: summon('Full bloom', '#17EFA6', 'Healing flowers rain down', 'bloom', 'rain', 'heal'),
  bbyy: summon('Chain explosion', '#FF9A1F', 'Blasts run along a path', 'meteor', 'line', 'burn'),
  bbaa: summon('Forest fire', '#FF5A5F', 'Burning vines spread in a ring', 'bloom', 'ring', 'burn'),
  yyaa: summon('Live net', '#C6FF4A', 'Drag foes in again and again', 'vortex', 'echo'),
  xbya: summon('Supernova', '#FFF1B0', 'All four: draw in, detonate', 'nova', 'burst'),

  xxby: short(),
  xxba: damp(),
  xxya: grounded(),
  xbby: short(),
  xbba: damp(),
  xbyy: short(),
  xbaa: damp(),
  xyya: grounded(),
  xyaa: grounded(),
  bbya: overheat(),
  byya: overheat(),
  byaa: overheat(),
}
export type Spell = keyof typeof RECIPES
const RECIPE_TABLE: Spell[] = []
for (const key of Object.keys(RECIPES) as Spell[]) {
  if (key === 'ink') continue
  let x = 0,
    b = 0,
    y = 0,
    a = 0
  for (let i = 0; i < key.length; i++) {
    const ch = key[i]
    if (ch === 'x') x++
    else if (ch === 'b') b++
    else if (ch === 'y') y++
    else a++
  }
  RECIPE_TABLE[((x * 5 + b) * 5 + y) * 5 + a] = key
}
export function recipe(queue: readonly Element[]): Spell {
  const len = queue.length
  if (!len) return 'ink'
  if (len === 1) return queue[0]
  let x = 0,
    b = 0,
    y = 0,
    a = 0
  const start = len > MAX_MIX ? len - MAX_MIX : 0
  for (let i = start; i < len; i++) {
    const el = queue[i]
    if (el === 'x') x++
    else if (el === 'b') b++
    else if (el === 'y') y++
    else if (el === 'a') a++
  }
  return RECIPE_TABLE[((x * 5 + b) * 5 + y) * 5 + a] ?? 'ink'
}
export const school = (spell: Spell) => RECIPES[spell].school
export const pool = (spell: Spell) => RECIPES[spell].field
