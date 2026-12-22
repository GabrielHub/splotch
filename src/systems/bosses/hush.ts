// Hush took the sound out of the tower. It writes a bar of music across the
// court, gives the team time to read it, then plays it, and every note lands
// where it was written. Between bars three stolen notes hang in the air. Ring
// each with its own color and the chord breaks the silence. Each quarter of
// its health gives one part of the music back.
import { reagent } from '../../alchemy.ts'
import { radius } from '../../collision.ts'
import { crack, emit } from '../../combat.ts'
import { ecs, type PropRow } from '../../ecs/world.ts'
import { enemies } from '../../enemies.ts'
import type { Element, Game, Point, Reagent, Spell } from '../../model.ts'
import { clampTarget } from '../../terrain.ts'
import { look } from '../motion.ts'
import { nearest } from '../swarm.ts'
import {
  attach,
  batter,
  propSpots,
  propsOf,
  spawnProp,
  type Boss,
  type BossModule,
  type BotPlan,
  type PropKind,
} from './kit.ts'
import {
  BEAT,
  OPEN,
  PLAYING,
  RESTING,
  STAFF,
  TEMPO,
  WRITING,
  backwards,
  barBeats,
  noteX,
  noteZ,
  playhead,
  written,
} from './staff.ts'

export const HUSH = {
  damage: 14,
  push: 6,
  // Share of a hit that gets through the silence.
  muffled: 0.12,
  // Notes in a chord, and parts of the music.
  chord: 3,
  parts: 4,
  // How far the middle of the staff follows its prey, and where Hush stands.
  sway: 3,
  stand: 11.6,
}
export const NOTES = ['tidenote', 'embernote', 'sparknote', 'rootnote'] as const satisfies readonly PropKind[]
export type NoteKind = (typeof NOTES)[number]
export const isNote = (kind: string): kind is NoteKind => NOTES.includes(kind as NoteKind)
export const voiceOf = (kind: NoteKind): Reagent => enemies[kind].note
export const RUNE = { water: 'x', fire: 'b', spark: 'y', growth: 'a' } as const satisfies Record<
  Reagent,
  Element
>

// Whether a hit carries the note's own color, alone or in a reaction.
export const inTune = (kind: NoteKind, spell: Spell, reaction?: string) =>
  reagent(spell) === voiceOf(kind) || !!reaction?.includes(RUNE[voiceOf(kind)])

function enter(boss: Boss<'hush'>, state: number, beats: number) {
  const h = boss.hush
  h.state = state
  // Whatever is left of the beat belongs to the state before it.
  h.left += beats * BEAT
}

// Three of the four colors, a different three each time.
function hang(game: Game, boss: Boss<'hush'>) {
  const h = boss.hush
  h.rung = 0
  const spots = propSpots(game, HUSH.chord, 3, 8.2, 2)
  for (const [i, p] of spots.entries()) spawnProp(game, boss, NOTES[(h.set + i) % NOTES.length], p, 100)
  h.set++
}

function resolve(game: Game, boss: Boss<'hush'>) {
  const h = boss.hush
  h.rung = 0
  // Finish on the beat, so the chord and the opening share a downbeat.
  h.left = BEAT - (h.song % BEAT)
  enter(boss, OPEN, TEMPO[game.difficulty].open)
  crack(game, boss.lastHit || boss.id, boss, 'ink', 0, 0)
  boss.stun = boss.exposed = h.left
  emit(game, 'chord', boss.id, boss, 'ink', { r: 3, y: boss.scale, value: h.voices })
}

function strike(game: Game, boss: Boss<'hush'>, from: number, to: number) {
  for (const n of written(boss.hush)) {
    if (n.at < from) continue
    if (n.at >= to) break
    const x = noteX(n),
      z = noteZ(n, boss.hush.z)
    for (const p of ecs(game).team) {
      const dx = p.x - x,
        dz = p.z - z
      if (Math.hypot(dx, dz) <= STAFF.r + radius(p))
        batter(game, boss, p, HUSH.damage, 'ink', dx, dz, HUSH.push)
    }
  }
}

// Whether a note lands on a spot within the next `ahead` seconds.
function sung(game: Game, boss: Boss<'hush'>, p: Point, ahead: number) {
  const now = playhead(game, boss.hush)
  if (now === -Infinity) return false
  for (const n of written(boss.hush)) {
    if (n.at < now || n.at > now + ahead) continue
    if (Math.hypot(p.x - noteX(n), p.z - noteZ(n, boss.hush.z)) < STAFF.r + 0.75) return true
  }
  return false
}

// Every variation of the theme, over and over. Fits the wire's count.
const BARS = 240
const plan: BotPlan = {}
const spot = { x: 0, z: 0 }
export const hush: BossModule<'hush'> = {
  equip(game, boss) {
    const h = attach(game, boss, 'hush')
    h.left = 2 * BEAT
    // The next bar is the first of the tune.
    h.bar = BARS - 1
    h.set = game.runSeed % NOTES.length
    Object.assign(boss, clampTarget(game, { x: -HUSH.stand, z: 0 }), { dx: 1, dz: 0 })
  },
  tick(game, boss, dt) {
    const h = boss.hush
    const pace = TEMPO[game.difficulty]
    boss.vx = boss.vz = 0
    h.song += dt
    for (const note of propsOf(game, boss)) note.hp = note.maxHp
    const back = Math.min(HUSH.parts - 1, Math.floor((1 - boss.hp / boss.maxHp) * HUSH.parts + 1e-6))
    if (back > h.voices) {
      h.voices = back
      emit(game, 'voice', boss.id, boss, 'ink', { r: 4, y: boss.scale, value: back })
    }
    if (h.rung >= HUSH.chord) resolve(game, boss)
    const before = playhead(game, h)
    h.left -= dt
    if (h.state === PLAYING) strike(game, boss, before, before + dt)
    if (h.state !== OPEN) {
      // It waits where the bar begins and turns to face down the staff.
      const side = h.state !== RESTING && backwards(h) ? 1 : -1
      const home = clampTarget(game, { x: side * HUSH.stand, z: h.z })
      const k = 1 - Math.exp(-4.5 * dt)
      boss.x += (home.x - boss.x) * k
      boss.z += (home.z - boss.z) * k
      look(boss, -side, 0.35)
    }
    if (h.left > 1e-6) return
    if (h.state === WRITING) enter(boss, PLAYING, barBeats(h))
    else if (h.state === PLAYING) {
      if (!propsOf(game, boss).length) hang(game, boss)
      enter(boss, RESTING, h.fury ? pace.late : pace.rest)
    } else {
      h.bar = (h.bar + 1) % BARS
      const prey = nearest(ecs(game).team, boss)
      h.z = Math.max(-HUSH.sway, Math.min(HUSH.sway, prey?.z ?? 0))
      enter(boss, WRITING, pace.write)
    }
  },
  busy: () => true,
  ward(_game, boss, target, hit) {
    const h = boss.hush
    if (target === boss) {
      if (h.state !== OPEN) hit.power *= HUSH.muffled
      return
    }
    const note = target as PropRow
    hit.power = 0.5
    if (!hit.direct || !isNote(note.kind) || !inTune(note.kind, hit.spell, hit.reaction)) return
    hit.power = note.hp
    h.rung++
    emit(_game, 'ring', boss.id, note, RUNE[voiceOf(note.kind)], {
      target: note.id,
      r: 1.6,
      y: 1.2,
      value: h.rung,
    })
  },
  // No mark holds in the silence, and a note only answers to its own color.
  sealed: (boss, target) => target !== boss || boss.hush.state !== OPEN,
  bot(game, boss, a, target) {
    plan.target = plan.rune = plan.move = undefined
    if (sung(game, boss, a, 1.1)) {
      search: for (const r of [2, 3.4, 5])
        for (let i = 0; i < 12; i++) {
          const turn = (i * Math.PI) / 6
          spot.x = a.x + r * Math.sin(turn)
          spot.z = a.z + r * Math.cos(turn)
          const p = clampTarget(game, spot)
          if (Math.hypot(p.x - spot.x, p.z - spot.z) > 0.1 || sung(game, boss, p, 1.5)) continue
          plan.move = spot
          break search
        }
    }
    let gap = Infinity
    if (boss.hush.state === OPEN) plan.target = boss
    else
      for (const note of propsOf(game, boss)) {
        const d = Math.hypot(note.x - a.x, note.z - a.z)
        if (d >= gap) continue
        gap = d
        plan.target = note
        plan.rune = RUNE[voiceOf(note.kind as NoteKind)]
      }
    plan.target ??= target
    return plan.target || plan.move ? plan : undefined
  },
}
