import { hurt, opposed } from '../combat.ts'
import { ecs, type PropRow } from '../ecs/world.ts'
import { isBoss } from '../enemies.ts'
import { knock, meeting } from './rolling.ts'
import { covers, REACH } from '../footprint.ts'
import { distance, obstacle } from '../collision.ts'
import { layout, tileAtXY } from '../terrain.ts'
import { RECIPES, type Combatant, type Field, type Game, type Hazard, type Point } from '../model.ts'
import { placeOf, type Place, type Run as Stage } from './tower.ts'
import { mods } from './cards.ts'

// What each Horde stage does to a spell once it has landed. A climate never changes what two elements make. It acts on fields and impacts, so a
// boss, a prop and a fighter all meet the same weather. Both sides derive it
// from the wave, so none of it travels.
export type Climate =
  | 'flood'
  | 'freeze'
  | 'overgrowth'
  | 'float'
  | 'lane'
  | 'furnace'
  | 'echo'
  | 'wind'
  | 'vivid'
  | 'storm'
  | 'calm'
  | 'lean'
  | 'loose'
  | 'dark'
export const CLIMATES: Readonly<Record<Place, Climate>> = {
  Floodgate: 'flood',
  Spillway: 'freeze',
  Glasshouse: 'overgrowth',
  'Skittle Alley': 'lane',
  'Drowned Quarter': 'float',
  'Type Foundry': 'furnace',
  'Choir Loft': 'echo',
  'High Court': 'wind',
  'Color Kitchen': 'vivid',
  'Crown Press': 'storm',
  // Mana has to be earned. See coins.ts.
  'Counting House': 'lean',
  Bindery: 'loose',
  // The page itself is the trouble from here on. See crown.ts.
  'Loose Leaf': 'calm',
  'High Water': 'flood',
  'Clean Sheet': 'calm',
  'Final Proof': 'calm',
  'Lamp House': 'dark',
}

// Parts of the music Hush can give back before it falls.
const VOICES = 3

export const WEATHER = {
  // Water runs wide and stays. Flames on wet stone gutter out.
  flood: { spread: 1.35, water: 1.7, fire: 0.6 },
  // Seconds a dry monster is frozen by Water, and how well boots hold on ice.
  freeze: { seconds: 0.85, grip: 0.13 },
  // Every `every` seconds a patch puts out a smaller one, until they are too
  // small to root or the court holds `limit` of them. Vines drag at a foe.
  overgrowth: { every: 1.1, shoots: 3, shrink: 0.76, least: 0.85, limit: 18, drag: 0.62 },
  // Whatever a spell shoves harder than `least` slides for `seconds`. It bowls
  // over a monster it meets faster than `strike`, which slides on in turn.
  lane: { least: 3.6, seconds: 1.15, drag: 1.5, strike: 3.5, power: 1.6, stun: 0.6, bounce: 0.55 },
  // A monster thrown off its feet hangs in the water and sinks slowly. It can't
  // act until it lands. `gravity` is its own, and `rise` its least throw.
  float: { seconds: 2.4, gravity: 6, rise: 3.6, drag: 1.1 },
  // Fire keeps. Water boils off early in a cloud of steam.
  furnace: { fire: 1.7, water: 0.42 },
  // A blast of radius `least` or more is heard again on the same spot. `r` and
  // `power` are shares of the first. `apart` keeps a barrage to one echo a spot.
  echo: { delay: 0.6, r: 0.75, power: 0.35, least: 1.8, apart: 1.6, push: 5 },
  // Metres a second the air carries whatever lies on the floor, and how much
  // faster when the floor itself is tipped as far as it goes. `slide` is for people.
  wind: { speed: 1.15, tipped: 3.2, slide: 3.1 },
  // Color never dries. A mark stays on a monster until something reacts with it.
  // Rivals carry no marks, so between them it is the patches that keep.
  vivid: { mark: 60, patch: 1.9 },
  // The sky answers a Spark on the spot it struck.
  storm: { delay: 0.62, r: 1.7, power: 0.6, apart: 2.4 },
  // Every shove carries a monster this much farther, and off an edge.
  loose: { shove: 1.4 },
  // A monster that light falls on takes this share of a hit. See lamps.ts.
  dark: { lit: 1.3 },
}

// What the weather does to a fighter in Versus. In Horde it only throws
// monsters about, but rivals throw each other. They keep the stick, so
// it bends their steps instead of taking them away.
export const DUEL = {
  // On wax a shove carries a rival for `seconds`, with this much of their
  // footing. Whoever they run into goes down with them.
  lane: { seconds: 0.9, grip: 0.22, stun: 0.3, power: 1.1 },
  // Off their feet under water a fighter swims at this share of their pace. A
  // dash gets them down at once. `top` keeps them over the court, not over the map.
  float: { seconds: 1.1, rise: 3.6, top: 5, pace: 0.6 },
  // Nothing breaks up a round of Versus, so the wind comes round by the clock.
  wind: { every: 30 },
}

export function climateOf(game: Stage): Climate | undefined {
  const place = placeOf(game)
  return place && CLIMATES[place]
}

// A card can bring one stage's weather along to every other.
type Run = Stage & Pick<Game, 'cards'>
export const freezing = (game: Run) => climateOf(game) === 'freeze' || mods(game).ice
export const slippery = (game: Run) => climateOf(game) === 'lane' || mods(game).slide

// A field as it settles on this stage.
export function settle(game: Game, field: Field) {
  const climate = climateOf(game)
  let life = 1
  if (climate === 'flood') {
    if (field.kind === 'water') {
      field.r *= WEATHER.flood.spread
      life = WEATHER.flood.water
    } else if (field.kind === 'fire') life = WEATHER.flood.fire
  } else if (climate === 'furnace') {
    if (field.kind === 'fire') life = WEATHER.furnace.fire
    else if (field.kind === 'water') life = WEATHER.furnace.water
  } else if (climate === 'vivid' && game.mode === 'pvp') {
    // Only what waits for a second element. Nothing heals or shocks for longer.
    if (field.kind === 'water' || field.kind === 'fire' || field.kind === 'growth') life = WEATHER.vivid.patch
  }
  field.life *= life
  field.duration *= life
  return field
}

// How the ground under a body takes its steps. Roaches have the legs for it.
const SURE = { grip: 1, pace: 1 }
const ICE = { grip: WEATHER.freeze.grip, pace: 1 }
const VINES = { grip: 1, pace: WEATHER.overgrowth.drag }
export function footing(game: Game, a: Combatant) {
  const fields = game.fields
  if (!fields.length || a.kind === 'roach' || a.y > 0.6) return SURE
  const ice = freezing(game),
    vines = climateOf(game) === 'overgrowth'
  if (!ice && !vines) return SURE
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]
    if (!(f.kind === 'water' ? ice : vines && f.kind === 'growth')) continue
    if (game.time - f.time >= f.duration || !covers(f, a)) continue
    if (f.kind === 'water') return ICE
    // Vines know their gardener's side. A slain monster's patch stays hostile.
    if (opposed(game, f.owner, a)) return VINES
  }
  return SURE
}

// The bolt that follows a Spark down. One at a time for each spot, so a fan
// or a held spell calls a single bolt.
export function answer(game: Game, at: Point, owner: string, power: number, dx: number, dz: number) {
  if (climateOf(game) !== 'storm') return
  const { delay, r, apart, power: share } = WEATHER.storm
  for (const h of game.hazards)
    if (isAnswer(h) && h.owner === owner && h.life > 0 && distance(h, at) < apart) return
  ecs(game).spawnMark({
    x: at.x,
    z: at.z,
    id: ++game.seq,
    owner,
    spell: 'y',
    kind: 'bolt',
    color: RECIPES.y.color,
    dx,
    dz,
    heavy: false,
    charge: 0.4,
    duration: delay,
    life: delay,
    r,
    power: power * share,
  })
}
// Every summoned bolt comes from a mix of three or more, so a plain Spark
// falling from the sky can only be the storm.
export const isAnswer = (h: Pick<Hazard, 'kind' | 'spell'>) => h.kind === 'bolt' && h.spell === 'y'

// How loud the room is, 0 to 1. Hush swallows every echo until the parts of
// the music it stole come back.
function resonance(game: Game) {
  if (climateOf(game) !== 'echo') return 0
  for (const a of game.actors) if (a.hush && a.hp > 0) return a.hush.voices / VOICES
  return 1
}

// The room gives a blast back. An echo only strikes: it leaves no patch, sets
// off no reaction and is never heard twice. See `resound` in combat.ts.
export function echo(
  game: Game,
  at: Point,
  blast: Pick<Hazard, 'owner' | 'spell' | 'power' | 'dx' | 'dz' | 'charge'>,
  r: number,
) {
  const loud = resonance(game)
  if (!loud || RECIPES[blast.spell].field === 'heal') return
  const { delay, r: size, power, apart } = WEATHER.echo
  for (const h of game.hazards)
    if (h.kind === 'echo' && h.owner === blast.owner && h.life > 0 && distance(h, at) < apart) return
  ecs(game).spawnMark({
    x: at.x,
    z: at.z,
    id: ++game.seq,
    owner: blast.owner,
    spell: blast.spell,
    kind: 'echo',
    color: RECIPES[blast.spell].color,
    dx: blast.dx,
    dz: blast.dz,
    heavy: false,
    charge: blast.charge,
    duration: delay,
    life: delay,
    r: r * size,
    power: blast.power * power * loud,
  })
}

// Nobody aims the weather, so neither of these touches the caster's team.
export const isWeather = (h: Pick<Hazard, 'kind' | 'spell'>) => h.kind === 'echo' || isAnswer(h)

// Which way the wind is blowing and how hard. It comes round between waves.
// While Verdict holds the court on its scales, everything runs downhill.
const air = { x: 0, z: 0 }
export function gale(game: Game) {
  const { speed, tipped } = WEATHER.wind
  if (game.actors.some((a) => a.verdict && a.hp > 0)) {
    air.x = slope(game) * tipped
    air.z = 0
    return air
  }
  const turned = game.mode === 'pvp' ? Math.floor(game.time / DUEL.wind.every) : game.wave
  let n = Math.imul(game.layout ^ Math.imul(turned, 0x9e3779b9), 0x21f0aaad)
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97)
  const turn = (((n ^ (n >>> 15)) >>> 0) / 4294967296) * Math.PI * 2
  air.x = Math.sin(turn) * speed
  air.z = Math.cos(turn) * speed
  return air
}

// How far the whole court leans to the east while its scales are uneven.
export function slope(game: Game) {
  if (game.mode !== 'horde') return 0
  for (const a of game.actors) if (a.verdict && a.hp > 0) return a.verdict.tilt
  return 0
}

// Water, fire and steam go where the air goes. Growth has roots. A replica
// runs this between snapshots, so a pool glides there as well.
export function drift(game: Game, dt: number) {
  if (climateOf(game) !== 'wind' || !game.fields.length) return
  const { x, z } = gale(game)
  if (!x && !z) return
  const map = layout(game)
  for (const f of game.fields) {
    if (f.kind === 'growth' || f.kind === 'heal') continue
    const nx = f.x + x * dt,
      nz = f.z + z * dt
    // It piles up at the rim instead of blowing out over nothing.
    if (tileAtXY(game, map, nx, f.z)) f.x = nx
    if (tileAtXY(game, map, f.x, nz)) f.z = nz
  }
}

// The slow half of the weather: shoots creep and warm pools boil away.
const GOLDEN = Math.PI * (3 - Math.sqrt(5))
export function climates(game: Game, dt: number) {
  const climate = climateOf(game)
  if (slippery(game)) bowl(game)
  if (climate === 'float') adrift(game)
  if (!game.fields.length) return
  if (climate === 'overgrowth') creep(game, dt)
  else if (climate === 'wind') drift(game, dt)
  else if (climate === 'furnace') boil(game, dt)
}

// In Horde only a monster loses its feet. A boss, its props and the balls it
// plays with have rules of their own. Rivals throw each other. See DUEL.
const loose = (game: Game, a: Combatant) =>
  a.kind === 'player'
    ? game.mode === 'pvp'
    : a.kind !== 'roach' && !isBoss(a.kind) && (a as Partial<PropRow>).prop === undefined
export const skids = (game: Game, a: Combatant) => slippery(game) && loose(game, a)
export const floats = (game: Game, a: Combatant) => climateOf(game) === 'float' && loose(game, a)
// A fighter off their feet under water can still swim.
export const swims = (game: Game, a: Combatant) =>
  a.kind === 'player' && !!a.launch && a.stun <= 0 && floats(game, a)

// Adrift, it can only wave its arms.
function adrift(game: Game) {
  for (const a of ecs(game).monsters)
    if (a.launch && a.hp > 0 && a.y > 0.4 && floats(game, a)) a.stun = Math.max(a.stun, 0.1)
}

// Anything on foot that a hard shove can put over an edge.
export const flung = (game: Game, a: Combatant) => climateOf(game) === 'loose' && loose(game, a)

function bowl(game: Game) {
  const { strike, power, stun, bounce } = WEATHER.lane
  const { monsters, team } = ecs(game)
  const duel = game.mode === 'pvp'
  for (const a of duel ? team : monsters) {
    if (!a.launch || a.hp <= 0 || !skids(game, a)) continue
    for (const b of duel ? team : monsters) {
      if (a === b || b.hp <= 0 || b.invuln > 0 || !skids(game, b)) continue
      const met = knock(a, b, a.scale, b.scale, bounce)
      // A rival who did the throwing only stops them.
      if (met < strike || (duel && b.id === a.launch.owner)) continue
      const { owner, spell } = a.launch
      b.launch = { owner, spell, until: game.time + (duel ? DUEL.lane : WEATHER.lane).seconds }
      b.stun = Math.max(b.stun, duel ? DUEL.lane.stun : stun)
      hurt(game, owner, b, met * (duel ? DUEL.lane.power : power), spell, meeting.x, meeting.z)
      if (!a.launch || a.hp <= 0) break
    }
  }
}

function creep(game: Game, dt: number) {
  const { every, shoots, shrink, least, limit } = WEATHER.overgrowth
  const world = ecs(game)
  const fields = world.fields
  const count = fields.length
  let grown = 0
  for (let i = 0; i < count; i++) if (fields[i].kind === 'growth') grown++
  // Shoots join the end of the view, so this pass never visits its own.
  for (let i = 0; i < count && grown < limit; i++) {
    const f = fields[i]
    const r = f.r * shrink
    if (f.kind !== 'growth' || r < least) continue
    const age = game.time - f.time
    const beat = Math.floor(age / every)
    if (beat < 1 || beat > shoots || Math.floor((age - dt) / every) === beat) continue
    const p = shoot(game, f, r, beat)
    if (!p) continue
    world.spawnField({
      ...f,
      ...p,
      id: ++game.seq,
      r,
      time: game.time,
      life: f.duration,
    })
    grown++
  }
}

// The nearest open ground at the edge of a patch, starting from a bearing
// of its own so a garden never grows in rows.
function shoot(game: Game, f: Field, r: number, beat: number): Point | undefined {
  const map = layout(game)
  const reach = f.r * 0.9 + r * 0.35
  for (let i = 0; i < 6; i++) {
    const angle = f.id * GOLDEN + beat * 2.1 + i * 1.05
    const p = { x: f.x + Math.sin(angle) * reach, z: f.z + Math.cos(angle) * reach }
    if (!tileAtXY(game, map, p.x, p.z) || obstacle(game, f, p, map)) continue
    if (game.fields.some((o) => o !== f && o.kind === 'growth' && distance(o, p) < o.r * REACH.min)) continue
    return p
  }
}

function boil(game: Game, dt: number) {
  const world = ecs(game)
  const fields = world.fields
  const count = fields.length
  for (let i = 0; i < count; i++) {
    const f = fields[i]
    const left = f.duration - (game.time - f.time)
    if (f.kind !== 'water' || left > 0 || left <= -dt) continue
    // Mist only. A reaction's steam douses fires, and this must not.
    world.spawnField({
      ...f,
      id: ++game.seq,
      spell: 'xb',
      color: RECIPES.xb.color,
      kind: 'steam',
      time: game.time,
      life: 0.95,
      duration: 0.95,
      spent: true,
    })
  }
}
