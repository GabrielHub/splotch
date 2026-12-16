import { createGame, step, actor } from './sim.ts'
import { emit } from './combat.ts'
import { distance, ground } from './collision.ts'
import { ELEMENTS, RECIPES, recipe, type Game, type Input, type Player } from './model.ts'

export const lessons = ['move', 'dash', 'water', 'steam', 'storm', 'meteor', 'backfire', 'duel'] as const
type Lesson = (typeof lessons)[number]
export const drills = { water: 'x', steam: 'xb', storm: 'xy', meteor: 'bby' } as const
type Drill = keyof typeof drills
export type Tutorial = {
  stage: Lesson
  hits: Partial<Record<Drill, number>>
  feedback?: 'miss' | 'short' | 'wrong' | 'dud'
  pending?: boolean
  walked: number
}

export function available(stage: Lesson) {
  if (stage === 'move' || stage === 'dash') return 0
  if (stage === 'water') return 1
  if (stage === 'steam') return 2
  if (stage === 'storm' || stage === 'meteor') return 3
  return 4
}

export function createTutorial(player: Player, seed = 1) {
  const g = createGame('training', [player], seed, 'easy')
  g.tutorial = { stage: 'move', hits: {}, walked: 0 }
  // Borrow the central target's respawn point. One clear silhouette keeps
  // assisted aim and damage comparisons consistent across all three classes.
  g.actors = [
    g.actors[0],
    actor({ id: 'dummy-0', name: 'Sentinel', role: 'warrior', skin: 0 }, g.actors[1], 'brute', 320),
  ]
  return g
}

function startDuel(g: Game) {
  // Leave the stains from the lesson, but no lingering attacks that can
  // finish the encounter before the player is in control.
  g.projectiles = []
  g.hazards = []
  g.fields = []
  const me = g.actors[0]
  const point = { x: 0, z: me.z >= 0 ? -3 : 3 }
  const foe = actor({ id: 'mob-trial', name: 'Pouncer', role: 'warrior', skin: 0 }, point, 'pouncer', 72)
  foe.y = ground(g, foe)
  foe.cooldown = 2.5
  g.wave = 1
  g.actors = [me, foe]
  emit(g, 'spawn', foe.id, foe, 'ink', { target: foe.id, r: foe.scale })
}

// Only the current lesson advances per sample, even when several events
// arrive together on a slow frame.
export function stepTutorial(g: Game, input: Input, dt: number) {
  const t = g.tutorial!
  const { stage } = t
  const [me, foe] = g.actors
  const wasDud = RECIPES[recipe(me.queue)].dud
  const colors = available(stage)
  const start = { x: me.x, z: me.z }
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
    dt,
  )
  const events = g.events.filter((e) => e.owner === me.id)
  if (stage === 'duel') {
    if (foe.hp <= 0) {
      g.phase = 'over'
      g.winner = me.id
    }
    return
  }
  if (stage === 'move') {
    if (input.mx || input.mz) t.walked += distance(start, me)
    if (t.walked >= 1.1) t.stage = 'dash'
    return
  }
  if (stage === 'dash') {
    if (events.some((e) => e.kind === 'dash')) t.stage = 'water'
    return
  }
  if (input.clear || input.press.length) t.feedback = undefined
  if (events.some((e) => e.kind === 'dud')) t.feedback = 'dud'
  if (stage === 'backfire') {
    if (wasDud && input.clear) {
      t.stage = 'duel'
      startDuel(g)
    }
    return
  }
  const spell = drills[stage]
  const meteor = stage === 'meteor'
  for (const e of events) {
    if (e.kind === 'cast') {
      if (e.spell !== spell || !!e.heavy !== meteor) t.feedback = 'wrong'
      else if (meteor && e.charge !== 1) t.feedback = 'short'
      else t.pending = true
    }
    // A primer, wall slam or reaction from a different recipe never counts.
    if (e.kind !== 'hit' || e.target !== foe.id || e.castSpell !== spell || !!e.heavy !== meteor) continue
    if (meteor && (e.hazard !== 'meteor' || e.charge !== 1)) continue
    t.hits[stage] = Math.round(e.value!)
    t.pending = false
    t.feedback = undefined
    t.stage = lessons[lessons.indexOf(stage) + 1]
    return
  }
  if (t.pending && !g.projectiles.length && !g.hazards.length) {
    t.pending = false
    t.feedback = 'miss'
  }
}
