import { enemies } from './enemies.ts'
import { ecs } from './ecs/world.ts'
import { FIELD_SECONDS } from './alchemy.ts'
import { actor, createGame, step } from './sim.ts'
import { emit, pouring } from './combat.ts'
import { confine, distance, ground, obstacle } from './collision.ts'
import {
  ELEMENTS,
  RECIPES,
  recipe,
  type Actor,
  type Game,
  type Input,
  type Player,
  type Spell,
} from './model.ts'

export const chapters = [
  { title: 'First Whiteout', stages: ['move', 'dash', 'water'], colors: 1 },
  { title: 'The broken pump', stages: ['steam', 'boil'], colors: 2 },
  { title: 'Hold the crossing', stages: ['crossing'], colors: 2 },
  { title: 'Live wires', stages: ['storm', 'conduct'], colors: 3 },
  { title: 'Roots in the stone', stages: ['bloom', 'wildfire'], colors: 4 },
  { title: 'The rescue', stages: ['rescue'], colors: 4 },
  { title: 'After the leap', stages: ['meteor', 'dodge', 'counter'], colors: 4 },
  { title: 'The forbidden palette', stages: ['backfire', 'nova'], colors: 4 },
  { title: 'The last gate', stages: ['duel'], colors: 4 },
] as const

type Lesson = (typeof chapters)[number]['stages'][number]
export const lessons: Lesson[] = chapters.flatMap((c) => [...c.stages])
export const chapterOf = (stage: Lesson) => chapters.findIndex((c) => c.stages.some((s) => s === stage))
export const defenses = { crossing: 30, rescue: 35, duel: 50 } as const
export const drills = {
  water: 'x',
  steam: 'xb',
  storm: 'xy',
  meteor: 'bby',
  bloom: 'xa',
} as const
export const chains = {
  boil: ['x', 'b', 'xb'],
  conduct: ['x', 'y', 'xy'],
  wildfire: ['aa', 'b', 'ba'],
  nova: ['x', 'b', 'xb'],
} as const
type Chain = keyof typeof chains
export const isChain = (stage: Lesson): stage is Chain => stage in chains
export const isDefense = (stage: Lesson): stage is keyof typeof defenses => stage in defenses
export type Tutorial = {
  stage: Lesson
  briefing: boolean
  route: 'crowd' | 'brutes'
  hits: Partial<Record<'water' | 'steam' | 'storm' | 'meteor', number>>
  feedback?: 'miss' | 'short' | 'wrong' | 'dud' | 'dry' | 'again' | 'late'
  pending?: boolean
  count: number
  completeFor?: number
  primedUntil: number
  dodging: boolean
  elapsed: number
  spawnAt: number
  spawned: number
}
export function available(stage: Lesson) {
  if (stage === 'move' || stage === 'dash' || stage === 'dodge') return 0
  return chapters[chapterOf(stage)].colors
}

export function requestedSpell(t: Tutorial): Spell | undefined {
  const s = t.stage
  // Show the two colors to load. The earned cast itself is Supernova.
  if (s === 'nova' && t.count) return 'ya'
  if (isChain(s)) return chains[s][t.primedUntil ? 1 : 0]
  if (s in drills) return drills[s as keyof typeof drills]
}

export function createTutorial(player: Player, seed = 1) {
  const g = createGame('training', [player], seed, 'easy')
  g.wave = 1
  g.tutorial = {
    stage: 'move',
    briefing: true,
    route: 'crowd',
    hits: {},
    count: 0,
    primedUntil: 0,
    dodging: false,
    elapsed: 0,
    spawnAt: 0,
    spawned: 0,
  }
  prepare(g, 'move')
  return g
}

type Enemy = 'grunt' | 'brute' | 'gunner' | 'pouncer'

function spawn(g: Game, kind: Enemy, trial = false) {
  const t = g.tutorial!
  const { name, role, tutorialHp } = enemies[kind]
  const lane = t.spawned++ % 4
  // Stay in the open axial lanes. Avoid dropping reinforcements on the player.
  const p = trial
    ? { x: 0, z: -2 }
    : [
        { x: 0, z: -6 },
        { x: -6, z: 0 },
        { x: 6, z: 0 },
        { x: 0, z: 6 },
      ][lane]
  if (!trial && distance(g.actors[0], p) < 3) {
    p.x *= -1
    p.z *= -1
  }
  const foe = actor(
    { id: 'mob-' + ++g.seq, name, role, skin: 0, bot: true },
    p,
    kind,
    trial ? 130 : tutorialHp,
  )
  foe.y = ground(g, p)
  foe.cooldown = trial ? 1.6 : 0.9
  ecs(g).spawnFighter(foe)
  emit(g, 'spawn', foe.id, foe, 'ink', { target: foe.id, r: foe.scale })
}

// How far each lesson's cast carries. The Mage's light streams, cones and
// vines are much shorter than everything else thrown at range.
export function lessonReach(role: Actor['role'], stage: Lesson, finisher = false) {
  if (role === 'warrior') return 3
  return role === 'mage' && !finisher && (stage === 'water' || isChain(stage)) ? 5.5 : 11
}

// Bring a stranded Sentinel to the player, with nothing standing between them.
function approach(g: Game, foe: Actor) {
  const me = g.actors[0]
  const clear = () => !obstacle(g, me, foe)
  if (distance(me, foe) <= lessonReach(me.role, g.tutorial!.stage) && clear()) return
  const gap = me.role === 'warrior' ? 2.1 : 3.6
  const heading = Math.atan2(foe.x - me.x, foe.z - me.z)
  for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.4, -2.4, Math.PI]) {
    foe.x = me.x + Math.sin(heading + turn) * gap
    foe.z = me.z + Math.cos(heading + turn) * gap
    confine(g, foe)
    if (distance(me, foe) > gap - 0.5 && clear()) break
  }
  foe.y = ground(g, foe)
  emit(g, 'spawn', foe.id, foe, 'ink', { target: foe.id, r: foe.scale })
}

function targets(g: Game) {
  const stage = g.tutorial!.stage
  const spots = [{ x: 0, z: -1.6 }]
  if (stage === 'storm' || stage === 'nova') spots.push({ x: -2.6, z: -2.4 }, { x: 2.6, z: -2.4 })
  ecs(g).remove(g.actors.slice(1))
  for (const [i, p] of spots.entries()) {
    const foe = actor(
      { id: 'dummy-' + i, name: i ? 'Echo' : 'Sentinel', role: 'warrior', skin: 0 },
      p,
      'brute',
      320,
    )
    foe.y = ground(g, p)
    ecs(g).spawnFighter(foe)
    if (spots.length === 1) approach(g, foe)
  }
}

function prepare(g: Game, stage: Lesson) {
  const t = g.tutorial!
  const briefing = stage === chapters[chapterOf(stage)].stages[0]
  Object.assign(t, {
    stage,
    briefing,
    completeFor: undefined,
    feedback: undefined,
    pending: false,
    count: 0,
    primedUntil: 0,
    dodging: false,
    elapsed: 0,
    spawnAt: 0,
    spawned: 0,
  })
  // Keep the same arena and stains. Clear committed spells between exercises
  // so an old volley cannot complete a fresh objective.
  ecs(g).clearSpells(stage === 'wildfire' ? (f) => f.kind === 'heal' : undefined)
  const me = g.actors[0]
  me.queue = []
  me.combo = me.comboUntil = undefined
  me.attack = null
  me.charge = 0
  if (stage === 'counter' || stage === 'dash') return
  ecs(g).remove(g.actors.slice(1))
  if (briefing || stage === 'dodge') {
    const { id, name, role, skin, avatar, gear, accessory, face, kills, damage, casts } = me
    const { weapon, tint, finish, charm } = me
    Object.assign(
      me,
      actor(
        { id, name, role, skin, avatar, gear, accessory, face, weapon, tint, finish, charm },
        { x: 0, z: role === 'warrior' ? 0.5 : 3.1 },
      ),
      { kills, damage, casts, launch: undefined, range: undefined, lock: undefined },
    )
    me.y = ground(g, me)
  }
  // Wait for the radio choice before spawning the first wave.
  if (isDefense(stage)) return
  if (stage === 'dodge') spawn(g, 'pouncer', true)
  else if (stage === 'bloom') me.hp = Math.floor(me.maxHp * 0.55)
  else if (stage !== 'backfire') targets(g)
}

export function retryChapter(g: Game) {
  const t = g.tutorial!
  const first = chapters[chapterOf(t.stage)].stages[0]
  if (first === 'move') delete t.hits.water
  if (first === 'steam' || first === 'storm' || first === 'meteor') delete t.hits[first]
  prepare(g, first)
}

function next(g: Game) {
  const after = lessons[lessons.indexOf(g.tutorial!.stage) + 1]
  // Give the player time to see the decisive hit and its damage before
  // the next conversation covers the court.
  if (after && chapterOf(after) !== chapterOf(g.tutorial!.stage) && g.tutorial!.completeFor === undefined) {
    g.tutorial!.completeFor = 1.5
    return
  }
  if (after) prepare(g, after)
  else {
    g.phase = 'over'
    g.winner = g.actors[0].id
  }
}

function defend(g: Game, stage: keyof typeof defenses) {
  const t = g.tutorial!
  ecs(g).remove(g.actors.filter((a) => a.hp <= 0))
  const left = g.actors.length - 1
  t.count += g.events.filter((e) => e.kind === 'death').length
  if (t.elapsed >= defenses[stage]) {
    if (!left) next(g)
    return
  }
  if (left >= 3 || (left && t.elapsed < t.spawnAt)) return
  const pack: Enemy[] =
    stage === 'crossing'
      ? ['grunt', 'grunt', 'brute']
      : stage === 'rescue'
        ? ['grunt', 'gunner', 'grunt', 'pouncer']
        : t.route === 'crowd'
          ? ['grunt', 'grunt', 'pouncer', 'gunner']
          : ['brute', 'pouncer', 'brute', 'grunt']
  spawn(g, pack[t.spawned % pack.length])
  t.spawnAt = t.elapsed + (t.spawned === 1 ? 2 : stage === 'crossing' ? 4 : stage === 'rescue' ? 3.5 : 2.7)
}

// The first link gets extra thinking time. Keep real hit detection, field
// lifetime and cooldowns in the same simulation clock, then repeat at 1×.
export function tutorialSpeed(t: Tutorial) {
  return t.primedUntil && !t.count ? 0.4 : 1
}

export function stepTutorial(g: Game, input: Input, dt: number) {
  const t = g.tutorial!
  if (t.briefing || g.phase === 'over') {
    g.events = []
    return
  }
  if (t.completeFor !== undefined) {
    g.events = []
    t.completeFor -= dt
    if (t.completeFor <= 0) next(g)
    return
  }
  const { stage } = t
  const [me, foe] = g.actors
  const wasDud = RECIPES[recipe(me.queue)].dud
  const colors = available(stage)
  const start = { x: me.x, z: me.z }
  const seconds = dt * tutorialSpeed(t)
  t.elapsed += seconds
  step(
    g,
    {
      [me.id]: {
        ...input,
        press: input.press.filter((k) => ELEMENTS.indexOf(k) < colors),
        light: colors > 0 && input.light,
        heavy: colors > 0 && input.heavy,
        dash: stage !== 'move' && input.dash,
      },
    },
    seconds,
  )
  if (isDefense(stage)) return defend(g, stage)
  const events = g.events.filter((e) => e.owner === me.id)
  if (stage === 'move') {
    if (input.mx || input.mz) t.count += distance(start, me)
    if (t.count >= 12) next(g)
    return
  }
  if (stage === 'dash') {
    if (events.some((e) => e.kind === 'dash')) t.count++
    // Let the last dash finish, so the Sentinel steps up to where it ends.
    if (t.count >= 2 && me.dash <= 0) next(g)
    return
  }
  if (stage === 'dodge') {
    const landing = g.events.some((e) => e.kind === 'cast' && e.owner === foe.id)
    if (events.some((e) => e.kind === 'dash') && (foe.windup > 0 || landing)) t.dodging = true
    if (landing) {
      const safe = !g.events.some((e) => e.kind === 'hit' && e.target === me.id)
      t.feedback = t.dodging && safe ? 'again' : 'late'
      t.dodging = false
      if (t.feedback === 'again' && ++t.count >= 2) next(g)
    }
    return
  }
  if (stage === 'counter') {
    if (foe.hp <= 0) next(g)
    return
  }
  if (input.clear || input.press.length) t.feedback = undefined
  if (events.some((e) => e.kind === 'dud')) t.feedback = 'dud'
  if (stage === 'backfire') {
    if (wasDud && input.clear) next(g)
    return
  }
  const finish = stage === 'nova' && t.count > 0
  const heavy = stage === 'meteor' || finish
  const expected = finish ? 'xbya' : requestedSpell(t)!
  for (const e of events) {
    if (e.kind === 'cast') {
      if (e.spell !== expected || !!e.heavy !== heavy) t.feedback = 'wrong'
      else if (stage === 'meteor' && e.charge !== 1) t.feedback = 'short'
      else t.pending = true
    }
    if (stage === 'bloom') {
      if (e.kind === 'heal' && e.castSpell === 'xa') return next(g)
      continue
    }
    if (e.kind !== 'hit' || e.castSpell !== expected || !!e.heavy !== heavy) continue
    // A held stream lands many beats. Each cast is still one try.
    if (stage === 'water' && !t.pending) continue
    if (stage === 'meteor' && (e.hazard !== 'meteor' || e.charge !== 1)) continue
    if (finish) {
      if (e.hazard === 'nova' && t.pending) return next(g)
      continue
    }
    if (isChain(stage)) {
      if (!t.primedUntil) {
        if (e.spell !== expected) continue
        t.primedUntil = g.time + FIELD_SECONDS
        t.pending = false
        t.feedback = undefined
        return
      }
      // A direct mixed spell, dry follow-up or unrelated lingering hit
      // cannot substitute for the second single-element cast.
      if (e.spell !== chains[stage][2]) continue
    }
    if (stage === 'water' || stage === 'steam' || stage === 'storm' || stage === 'meteor')
      t.hits[stage] ??= Math.round(e.value!)
    t.pending = false
    t.primedUntil = 0
    if (++t.count >= 2) return next(g)
    if (stage === 'nova') {
      // Keep the cluster and the actual window the Steam hit opened.
      t.feedback = undefined
      return
    }
    t.feedback = 'again'
    if (isChain(stage) || heavy) {
      ecs(g).remove(g.fields)
      targets(g)
    }
    return
  }
  if (stage === 'bloom' && me.hp === me.maxHp) me.hp -= 1
  if (t.pending && !pouring(me) && !g.projectiles.length && !g.hazards.length) {
    t.pending = false
    t.feedback = 'miss'
  }
  // The combo is spent on release. Give its delayed blast time to land.
  const expired = finish && !t.pending && me.combo !== 'xb'
  if (
    isChain(stage) &&
    (expired || foe.hp <= 0 || (t.primedUntil && g.time >= t.primedUntil) || t.feedback === 'miss')
  ) {
    if (stage === 'nova') {
      t.count = 0
      me.combo = me.comboUntil = undefined
    }
    t.pending = false
    t.primedUntil = 0
    t.feedback = 'dry'
    ecs(g).clearSpells()
    targets(g)
  }
}
