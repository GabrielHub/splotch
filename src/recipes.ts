// Button order matters on the input bar. Only the lookup key is sorted.
export const ELEMENTS = ['x', 'b', 'y', 'a'] as const
export type Element = (typeof ELEMENTS)[number]
export const MAX_MIX = 4

type School = 'force' | 'tide' | 'flame' | 'bolt' | 'vine' | 'meteor' | 'vortex' | 'quake' | 'prism' | 'frost'
export type HazardKind =
  | 'meteor'
  | 'bolt'
  | 'quake'
  | 'vortex'
  | 'bloom'
  | 'frost'
  | 'nova'
  | 'work'
  | 'echo'
  | 'cask'
  | 'press'
  | 'wash'
  | 'rub'
  | 'coin'
// No recipe marks the floor with these: works play their own blows, and the
// Choir Loft makes its own echoes. A cask is a prop on the move, and a
// coin only lies there. See coins.ts. A press, a wash and a rub are what the top
// floor does to the page. See crown.ts.
type Summoned = Exclude<HazardKind, 'work' | 'echo' | 'cask' | 'press' | 'wash' | 'rub' | 'coin'>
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
  summon?: { kind: Summoned; pattern: Pattern }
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
  kind: Summoned,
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
  xxx: summon('Tsunami', '#008BFF', 'A wall of water carries foes off', 'quake', 'line', undefined, 'tide'),
  xxb: summon('Geyser', '#876CFF', 'One vent erupts again and again', 'quake', 'echo'),
  xxy: summon('Storm surge', '#4FD8FF', 'Flood a lane, then shock it', 'bolt', 'line'),
  xxa: summon('Healing rain', '#3FF5C0', 'A cloud follows you and heals', 'bloom', 'line', 'heal'),
  bbb: summon('Firewall', '#FF3817', 'A wall of flame that stands', 'quake', 'line', 'burn', 'flame'),
  xbb: summon('Steam bomb', '#C77BFF', 'Swells, then blows foes away', 'meteor', 'burst'),
  bby: summon('Meteor', '#FF7034', 'Call down an exploding rock', 'meteor', 'burst', 'burn'),
  bba: summon('Cinderbloom', '#FF6243', 'Seeds that burst when stepped on', 'bloom', 'fan', 'burn'),
  yyy: summon('Tempest', '#FFEF2B', 'A whirlwind of sparks tosses foes', 'bolt', 'ring'),
  xyy: summon('Thunderhead', '#73AAFF', 'A cloud drifts on, soaks and strikes', 'bolt', 'hunt'),
  byy: summon('Plasma', '#FFB41B', 'A slow ball zaps, then explodes', 'bolt', 'echo'),
  yya: summon('Lightning rod', '#CB7FFF', 'Drag foes in, then strike', 'vortex', 'burst'),
  aaa: summon('Briarwood', '#3CEC38', 'A ring of thorns pens foes in', 'bloom', 'ring'),
  xaa: summon('Oasis', '#00F794', 'A tree that heals your team', 'bloom', 'echo', 'heal'),
  baa: summon('Firethorn', '#F76C59', 'Vines catch three foes, then burn', 'bloom', 'hunt'),
  yaa: summon('Electric hedge', '#B3F221', 'A live hedge splits the field', 'bloom', 'line'),
  xby: short(),
  xba: damp(),
  xya: grounded(),
  bya: overheat(),

  xxxx: summon(
    'Maelstrom',
    '#00A2FF',
    'A whirlpool spins foes, then erupts',
    'quake',
    'ring',
    undefined,
    'tide',
  ),
  xxxb: summon('Geyser field', '#7559FF', 'Geysers erupt under each foe', 'quake', 'ring'),
  xxxy: summon('Electric eels', '#3FC4FF', 'Three eels swim out and shock', 'bolt', 'ring'),
  xxxa: summon('Healing tide', '#38F0D0', 'Push foes out, heal on return', 'bloom', 'ring', 'heal'),
  bbbb: summon('Eruption', '#FF2812', 'A volcano that spits rocks', 'meteor', 'ring', 'burn'),
  xbbb: summon('Steam barrage', '#B469FF', 'A boulder skips ahead, venting', 'meteor', 'rain'),
  bbby: summon('Meteor shower', '#FF8735', 'Rain of exploding meteors', 'meteor', 'rain', 'burn'),
  bbba: summon('Dragonfire', '#FF6B38', 'Sweep fire from side to side', 'meteor', 'fan', 'burn'),
  yyyy: summon('Thunderclap', '#FFFF46', 'One huge bolt stuns everyone near', 'bolt', 'burst'),
  xyyy: summon('Chain storm', '#B1F9FF', 'One bolt leaps foe to foe', 'bolt', 'line'),
  byyy: summon('Sunburst', '#FFCE28', 'Two burning beams turn', 'bolt', 'cross'),
  yyya: summon('Lightning fence', '#B188FF', 'Three rods shock what is between', 'vortex', 'ring'),
  aaaa: summon('World tree', '#4DFF27', 'Root a crowd and heal the team', 'bloom', 'burst'),
  xaaa: summon('Elder grove', '#27F575', 'Four trees shove foes and heal', 'bloom', 'cross', 'heal'),
  baaa: summon('Burning oak', '#FF527F', 'A tree roots, burns and falls', 'bloom', 'echo'),
  yaaa: summon('Snapping vines', '#97F42E', 'Three vines reel foes to you', 'bloom', 'fan'),
  xxbb: summon('Steam cloud', '#A78BFF', 'Scalding fog rolls ahead', 'quake', 'line'),
  xxyy: summon('Thunderstorm', '#56D8FF', 'Soak a wide area, then lightning', 'bolt', 'rain'),
  xxaa: summon('Full bloom', '#17EFA6', 'A flower opens, heals and shoves', 'bloom', 'rain', 'heal'),
  bbyy: summon('Chain explosion', '#FF9A1F', 'Blasts leap foe to foe', 'meteor', 'line', 'burn'),
  bbaa: summon('Forest fire', '#FF5A5F', 'Fire spreads out in a ring', 'bloom', 'ring', 'burn'),
  yyaa: summon('Live net', '#C6FF4A', 'A net tugs foes in three times', 'vortex', 'echo'),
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
