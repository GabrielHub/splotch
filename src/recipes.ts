// Button order matters on the input bar. Only the lookup key is sorted.
export const ELEMENTS = ['x', 'b', 'y', 'a'] as const
export type Element = (typeof ELEMENTS)[number]
export const MAX_MIX = 4

type School = 'force' | 'tide' | 'flame' | 'bolt' | 'vine' | 'meteor' | 'vortex' | 'quake' | 'prism' | 'frost'
export type HazardKind = 'meteor' | 'bolt' | 'quake' | 'vortex' | 'bloom' | 'frost' | 'nova' | 'echo'
// The Choir Loft makes echoes. No recipe does.
type Summoned = Exclude<HazardKind, 'echo'>
type Pattern = 'burst' | 'line' | 'fan' | 'echo' | 'hunt' | 'rain' | 'ring' | 'spiral' | 'cross'
type Field = 'burn' | 'heal'
type Recipe = {
  name: string
  color: string
  effect: string
  school: School
  field?: Field
  dud?: boolean
  summon?: { kind: Summoned; pattern: Pattern }
}

function backfire(): Recipe {
  return { name: 'Backfire', color: '#FF6D96', effect: 'Two pairs clash. Clear!', school: 'force', dud: true }
}

function mix(name: string, color: string, effect: string, school: School, field?: Field): Recipe {
  return { name, color, effect, school, field }
}
function summon(
  name: string,
  color: string,
  effect: string,
  kind: Summoned,
  pattern: Pattern,
  field?: Field,
): Recipe {
  const school = kind === 'bloom' ? 'vine' : kind === 'nova' ? 'prism' : kind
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
  by: mix('Flare', '#FF8122', 'Explode and burn', 'flame'),
  ba: mix('Wildfire', '#FF487D', 'Root and burn', 'flame'),
  ya: mix('Magnet', '#CEFF35', 'Pull foes together', 'vortex'),

  xxx: summon('Tsunami', '#008BFF', 'Launch in a rolling wave', 'quake', 'line'),
  xxb: summon('Geyser', '#876CFF', 'Repeated steam eruptions', 'quake', 'echo'),
  xxy: summon('Glacier', '#78EFFF', 'Freeze in a straight line', 'frost', 'line'),
  xxa: summon('Snowdrop', '#5FFFF8', 'Freeze and heal allies', 'frost', 'burst', 'heal'),
  xbb: summon('Boil', '#FF5083', 'Scalding whirlpool', 'vortex', 'burst', 'burn'),
  xby: summon('Thunderhead', '#73AAFF', 'Chain bolts between foes', 'bolt', 'hunt'),
  xba: summon('Hot spring', '#FFC38B', 'Healing steam eruptions', 'quake', 'fan', 'heal'),
  xyy: summon('Ball lightning', '#00E7FF', 'Pull in and electrify', 'vortex', 'echo'),
  xya: summon('Aurora', '#43FFBE', 'Healing arc of ice', 'frost', 'fan', 'heal'),
  xaa: summon('Oasis', '#00F794', 'Root and heal in waves', 'bloom', 'echo', 'heal'),
  bbb: summon('Firestorm', '#FF3817', 'Scorch a path', 'quake', 'line', 'burn'),
  bby: summon('Meteor', '#FF7034', 'Call down a burning rock', 'meteor', 'burst', 'burn'),
  bba: summon('Cinderbloom', '#FF6243', 'Drain in a burning arc', 'bloom', 'fan', 'burn'),
  byy: summon('Plasma', '#FFB41B', 'Repeated searing bolts', 'bolt', 'echo'),
  bya: summon('Solar wind', '#FFC44A', 'Pull into a burning line', 'vortex', 'line'),
  baa: summon('Firethorn', '#F76C59', 'Snare and burn nearby foes', 'bloom', 'hunt'),
  yyy: summon('Tempest', '#FFEF2B', 'Strike a ring of lightning', 'bolt', 'ring'),
  yya: summon('Singularity', '#CB7FFF', 'Crush foes at the center', 'vortex', 'burst'),
  yaa: summon('Stormvine', '#B3F221', 'Chain through a root wall', 'bloom', 'line'),
  aaa: summon('Briarwood', '#3CEC38', 'Snare and drain a circle', 'bloom', 'ring'),

  xxxx: summon('Ice age', '#00C7FF', 'Freeze in widening rings', 'frost', 'ring'),
  xxxb: summon('Maelstrom', '#7559FF', 'Spiral of steam wells', 'vortex', 'spiral'),
  xxxy: summon('Blizzard', '#62CFFF', 'Track foes with ice blasts', 'frost', 'hunt'),
  xxxa: summon('Permafrost', '#44FFFF', 'Pulses of healing ice', 'frost', 'echo', 'heal'),
  xxbb: backfire(),
  xxby: summon('Hailstorm', '#9CC4FF', 'Rain of frozen comets', 'frost', 'rain'),
  xxba: summon('Twin springs', '#38E9C3', 'Healing gravity wells', 'vortex', 'fan', 'heal'),
  xxyy: backfire(),
  xxya: summon('Polar star', '#80FFD9', 'Healing cross of ice', 'frost', 'cross', 'heal'),
  xxaa: backfire(),
  xbbb: summon('Magma', '#FF462B', 'Trail of molten boulders', 'meteor', 'line', 'burn'),
  xbby: summon('Cataclysm', '#FFA05D', 'Cross of explosive rocks', 'meteor', 'cross', 'burn'),
  xbba: summon('Fertile ash', '#FF8D90', 'Healing spiral of thorns', 'bloom', 'spiral', 'heal'),
  xbyy: summon('Ion storm', '#A986FF', 'Spiraling lightning', 'bolt', 'spiral'),
  xbya: summon('Supernova', '#FFF1B0', 'Draw in, then detonate', 'nova', 'burst'),
  xbaa: summon('Equinox', '#E5F87A', 'Healing pull and burst', 'nova', 'echo', 'heal'),
  xyyy: summon('Chain storm', '#B1F9FF', 'Lightning down a line', 'bolt', 'line'),
  xyya: summon('Sky garden', '#7EFE94', 'Healing rain of bolts', 'bolt', 'rain', 'heal'),
  xyaa: summon('Heartwood', '#59FF94', 'Healing snares on foes', 'bloom', 'hunt', 'heal'),
  xaaa: summon('Elder grove', '#27F575', 'Healing thorn cross', 'bloom', 'cross', 'heal'),
  bbbb: summon('Eruption', '#FF2812', 'Volcanic meteor ring', 'meteor', 'ring', 'burn'),
  bbby: summon('Meteor shower', '#FF8735', 'Rain of blazing meteors', 'meteor', 'rain', 'burn'),
  bbba: summon('Dragonfire', '#FF6B38', 'Burning meteor fan', 'meteor', 'fan', 'burn'),
  bbyy: backfire(),
  bbya: summon('Solar flare', '#FFBB41', 'Burning stellar ring', 'nova', 'ring', 'burn'),
  bbaa: backfire(),
  byyy: summon('Sunburst', '#FFCE28', 'Cross of searing bolts', 'bolt', 'cross'),
  byya: summon('Fire whirl', '#FF9551', 'Pull foes into flame', 'vortex', 'hunt'),
  byaa: summon('Firebreak', '#FF765A', 'Burning fault cross', 'quake', 'cross'),
  baaa: summon('Ashwood', '#FF527F', 'Repeated burning snares', 'bloom', 'echo'),
  yyyy: summon('Thunderclap', '#FFFF46', 'Massive chain lightning', 'bolt', 'burst'),
  yyya: summon('Gravity storm', '#B188FF', 'Ring of crushing wells', 'vortex', 'ring'),
  yyaa: backfire(),
  yaaa: summon('Verdant arc', '#97F42E', 'Fork of electric roots', 'bloom', 'fan'),
  aaaa: summon('World tree', '#4DFF27', 'Mass root and drain', 'bloom', 'burst'),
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
