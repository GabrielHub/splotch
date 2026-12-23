import { RECIPES, type Actor, type Element, type GameEvent, type Spell } from './model'
import { hz } from './band'
import { climbed, rush } from './ascent'
import type { Foley } from './foley'
import type { Play } from './synth'
import type { Sole } from './ambience'
import { reagent } from './alchemy'
import { NO_CARD } from './systems/cards.ts'
import { steams } from './footprint'
import { POUR } from './systems/rules'
import type { Footfall } from './footfalls'
import { isBoss } from './enemies'
import { pitch } from './hushScore'
import { LOOSE, REST } from './pages.ts'
import type { Cue } from './stagecraft/cues'
import { FLOORS, floorOf, isBossWave, RIDE, waveInFloor, type Place } from './systems/tower.ts'

// A contact, the weight behind it, and sometimes a trail. Let each
// one-shot decay on its own. The synth varies playback slightly per hit.
function touch(play: Play, material: Foley, gain: number, rate = 1, delay = 0) {
  play(material, rate, rate, 0.63 / rate, gain, delay, 0.001, 0, 0.48 / rate)
}

function weight(play: Play, gain: number, pitch = 124, duration = 0.23, delay = 0) {
  play('sine', pitch, pitch * 0.39, duration, gain, delay, 0.006)
}

// The press comes down: a plate falling, a frame taking the weight.
function impression(play: Play, level: number) {
  weight(play, level * 1.2, 74, 1.1)
  touch(play, 'rubble', level * 0.8, 0.5)
  touch(play, 'slap', level * 0.6, 0.55, 0.04)
}

// The interface and charge ladder share the band's F minor pentatonic
// palette. No instrument download is needed to hear a button or result.
export function tone(play: Play, midi: number, gain: number, delay = 0, length = 0.25) {
  const f = hz(midi)
  play('keys', f, f, length, gain, delay, 0.005)
}

export function chime(play: Play, notes: number[], delay = 0, spacing = 0.092) {
  notes.forEach((midi, i) =>
    tone(play, midi, 0.088, delay + spacing * i, i === notes.length - 1 ? 0.76 : 0.38),
  )
}

export function menuCue(
  play: Play,
  action: 'tick' | 'back' | 'equip' | 'locked' | 'start' | 'confirm' | 'clear' | 'slam',
) {
  switch (action) {
    case 'tick':
      return touch(play, 'wood', 0.068, 1.46)
    case 'back':
    case 'clear':
      touch(play, 'brush', 0.085, 1.76)
      return tone(play, 53, 0.076, 0.012)
    case 'locked':
      touch(play, 'wood', 0.11, 0.75)
      return touch(play, 'wood', 0.1, 0.61, 0.085)
    case 'equip':
      touch(play, 'leaves', 0.1, 1.5)
      return chime(play, [65, 72], 0.02, 0.065)
    case 'confirm':
      touch(play, 'wood', 0.08, 1.21)
      return tone(play, 68, 0.068, 0.018, 0.35)
    case 'start':
      touch(play, 'brush', 0.16, 0.73)
      touch(play, 'splash', 0.12, 0.93, 0.08)
      return chime(play, [53, 60, 63, 68], 0.06, 0.045)
    case 'slam':
      touch(play, 'slap', 0.23, 0.73)
      touch(play, 'splash', 0.18, 0.74, 0.035)
      return weight(play, 0.23, 93, 0.7)
  }
}

// A fighter arrives, stamps or catches a weapon on the menu stage.
export function stageCue(play: Play, kind: 'land' | 'step' | 'catch') {
  if (kind === 'catch') {
    touch(play, 'wood', 0.1, 1.32)
    return tone(play, 72, 0.05, 0.01, 0.3)
  }
  if (kind === 'step') return touch(play, 'slap', 0.075, 1.25)
  weight(play, 0.16, 104, 0.42)
  touch(play, 'slap', 0.15, 0.82)
  touch(play, 'splash', 0.12, 1.05, 0.03)
}

// Follow the same clock as the deck. Never queue the bell ahead of a
// pause or play a backlog of teeth after a slow room update.
export function hoist(play: Play, previous: number | undefined, elapsed: number) {
  if (previous === undefined) {
    if (elapsed < 0.25) {
      touch(play, 'slap', 0.19, 0.67)
      weight(play, 0.21, 93, 0.54)
    }
    return
  }
  if (elapsed <= previous || previous >= RIDE) return
  if (elapsed >= RIDE) {
    touch(play, 'slap', 0.16, 0.69)
    tone(play, 65, 0.116, 0.035, 1.42)
    return tone(play, 77, 0.061, 0.051, 0.93)
  }
  const tooth = Math.floor(climbed(elapsed) / 5)
  if (tooth === Math.floor(climbed(previous) / 5)) return
  touch(play, 'wood', tooth % 2 ? 0.068 : 0.087, tooth % 2 ? 0.53 : 0.47)
  const speed = rush(elapsed)
  const hum = 40 + 34 * speed
  const interval = 0.36 - 0.23 * speed
  play('triangle', hum, hum * 0.93, interval + 0.18, 0.068, 0, 0.044, 0, interval - 0.07)
}

// The beats of a boss's entrance and death. `pitch` makes the thing bigger or
// smaller, so a few materials cover seven very different bodies.
export function staged(play: Play, { sound, pitch: k = 1, gain: g = 1 }: Cue) {
  switch (sound) {
    case 'thud':
      weight(play, 0.22 * g, 104 * k, 0.6)
      return touch(play, 'slap', 0.18 * g, 0.62 * k)
    case 'boom':
      weight(play, 0.27 * g, 86 * k, 1.1)
      touch(play, 'rubble', 0.22 * g, 0.55 * k)
      touch(play, 'slap', 0.16 * g, 0.5 * k, 0.02)
      return play('noise', 420 * k, 70, 0.9, 0.12 * g, 0.03, 0.02)
    case 'tock':
      touch(play, 'wood', 0.17 * g, 1.1 * k)
      return weight(play, 0.09 * g, 190 * k, 0.12)
    case 'claw':
      touch(play, 'slap', 0.15 * g, 0.9 * k)
      touch(play, 'rubble', 0.2 * g, 0.85 * k, 0.02)
      return play('noise', 2600 * k, 900 * k, 0.3, 0.06 * g, 0.05, 0.02)
    // Hundreds of feet on stone.
    case 'skitter':
      for (let i = 0; i < 16; i++)
        touch(
          play,
          i % 3 ? 'wood' : 'leaves',
          0.045 * g * Math.sin((Math.PI * (i + 1)) / 17),
          (2 + 0.5 * Math.sin(i * 7.7)) * k,
          i * 0.075 + 0.02 * Math.sin(i * 5.1),
        )
      return
    case 'roar':
      for (const [i, f] of [58, 73, 87].entries())
        play('reed', f * k * 1.15, f * k * 0.8, 1.05, 0.075 * g, i * 0.012, 0.09)
      play('noise', 900 * k, 260 * k, 1, 0.16 * g, 0, 0.11)
      return play('triangle', 112 * k, 49 * k, 0.95, 0.13 * g, 0, 0.07)
    case 'hiss':
      return play('noise', 5200 * k, 1100 * k, 1.1, 0.13 * g, 0, 0.09)
    case 'splash':
      touch(play, 'splash', 0.24 * g, k)
      play('noise', 1500 * k, 320 * k, 0.8, 0.1 * g, 0.03, 0.05)
      return weight(play, 0.14 * g, 105 * k + 20, 0.5)
    case 'swish':
      touch(play, 'brush', 0.2 * g, k)
      return play('noise', 380 * k + 60, 1900 * k + 100, 0.5, 0.08 * g, 0, 0.2)
    case 'creak':
      for (let i = 0; i < 6; i++) touch(play, 'wood', 0.075 * g, (0.52 + 0.035 * i) * k, i * i * 0.017)
      return play('reed', 82 * k, 104 * k, 0.6, 0.03 * g, 0, 0.12)
    case 'clank':
      touch(play, 'slap', 0.17 * g, 1.5 * k)
      play('triangle', 392 * k, 371 * k, 0.24, 0.05 * g)
      play('sine', 1085 * k, 1052 * k, 0.17, 0.028 * g)
      return weight(play, 0.12 * g, 122 * k, 0.24)
    // Loose type pouring over stone.
    case 'letters':
      for (let i = 0; i < 5; i++)
        touch(play, 'wood', 0.1 * g * (1 - i * 0.13), (1.6 + 0.22 * ((i * 3) % 5)) * k, i * 0.055)
      return touch(play, 'slap', 0.05 * g, 2.1 * k, 0.1)
    case 'leaves':
      touch(play, 'leaves', 0.19 * g, 0.85 * k)
      return touch(play, 'brush', 0.09 * g, 0.7 * k, 0.09)
    case 'bloom':
      touch(play, 'leaves', 0.21 * g, 0.6 * k)
      play('noise', 320, 3600 * k, 0.55, 0.08 * g, 0, 0.25)
      return chime(play, [60, 65, 72], 0.08, 0.06)
    case 'breath':
      return play('noise', 260 * k, 1250 * k, 1.35, 0.1 * g, 0, 0.6)
    case 'pages':
      for (let i = 0; i < 8; i++)
        touch(
          play,
          i % 2 ? 'leaves' : 'brush',
          0.085 * g * (1 - i * 0.08),
          1.5 + 0.3 * Math.sin(i * 4),
          i * 0.09,
        )
      return
    case 'pop':
      weight(play, 0.22 * g, 190 * k, 0.3)
      touch(play, 'slap', 0.2 * g, 1.1 * k)
      return touch(play, 'splash', 0.2 * g, 0.8 * k, 0.02)
    // Two voices a fifth apart, let out slowly.
    case 'song':
      for (const [midi, level] of [
        [53, 0.06],
        [60, 0.05],
        [68, 0.03],
      ])
        play('reed', hz(midi) * k, hz(midi) * k, 1.5, level * g, 0, 0.28)
      return
    case 'lid':
      touch(play, 'splash', 0.1 * g, 1.7 * k)
      return play('sine', 210 * k, 330 * k, 0.2, 0.07 * g, 0, 0.03)
    // The whole tower hums.
    case 'drone':
      for (const f of [41, 61.5, 82]) play('triangle', f * k, f * k * 0.97, 2.2, 0.11 * g, 0, 0.3)
      return touch(play, 'rubble', 0.13 * g, 0.42 * k)
  }
}

export function footfall(play: Play, { surface, kind }: Footfall, sole: Sole = 'stone') {
  if (kind === 'land') weight(play, 0.095, 128, 0.17)
  if (surface === 'water')
    touch(play, 'splash', kind === 'dash' ? 0.18 : 0.083, kind === 'step' ? 1.62 : 1.06)
  else if (surface === 'growth') touch(play, 'leaves', 0.084, 1.6)
  else if (sole === 'metal') {
    touch(play, 'slap', 0.052, 1.9)
    // A plate over a gap: one short note that the boot stops.
    play('triangle', 410, 372, 0.075, 0.026)
    play('sine', 1130, 1090, 0.05, 0.011)
  } else if (sole === 'wood') {
    touch(play, 'wood', 0.045, 0.62)
    touch(play, 'slap', 0.042, 1.25)
  } else if (sole === 'snow') {
    touch(play, 'leaves', 0.05, 0.86)
    play('noise', 1700, 520, 0.09, 0.05, 0.012, 0.018)
  } else if (sole === 'tile') {
    touch(play, 'slap', 0.066, 2.15)
    play('sine', 1720, 1650, 0.028, 0.012)
  } else touch(play, 'slap', 0.083, 1.7)
}

// Close to a knockout the player hears their own pulse.
export function pulse(play: Play, danger: number) {
  const level = 0.09 + 0.09 * danger
  play('sine', 62, 41, 0.17, level, 0, 0.012)
  play('sine', 56, 38, 0.19, level * 0.7, 0.24, 0.014)
}

const colors: Record<Element, [midi: number, texture: Foley]> = {
  x: [65, 'splash'],
  b: [60, 'flame'],
  y: [72, 'arc'],
  a: [56, 'wood'],
}

export function mix(play: Play, color: Element) {
  const [key, material] = colors[color]
  touch(play, material, 0.067, 1.9)
  tone(play, key, 0.083, 0, 0.18)
}

function cast(play: Play, spell: Spell, heavy: boolean, owner?: Actor) {
  if (owner && isBoss(owner.kind)) {
    touch(play, 'brush', 0.18, 0.56)
    weight(play, 0.125, 96, 0.41)
  } else if (owner?.role === 'warrior') {
    touch(play, 'brush', 0.22, heavy ? 0.76 : 1.22)
    touch(play, 'slap', 0.11, 1.13, 0.064)
  } else if (owner?.role === 'ranger') {
    touch(play, 'wood', 0.15, 1.35)
    touch(play, 'brush', 0.13, 1.85)
  } else {
    touch(play, 'brush', 0.13, 1.34)
    if (spell === 'ink') touch(play, 'splash', 0.139, 1.53, 0.015)
  }
  if (heavy) weight(play, 0.138, 108, 0.29, 0.039)
  if (spell === 'ink') return
  // Build one composite stroke from the actual pigments. More of one
  // color deepens that material without retriggering its selection note.
  for (const color of new Set(spell)) {
    const count = spell.split(color).length - 1
    const gain = color === 'y' ? 0.167 : 0.115
    touch(play, colors[color as Element][1], gain + 0.02 * count, (heavy ? 1 : 1.32) - count * 0.115, 0.03)
  }
}

function impact(play: Play, e: GameEvent) {
  const { spell, hazard } = e
  const { school, field } = RECIPES[spell]
  if (hazard === 'echo') {
    // The same blow from the far end of a hall: no edge, only the tail.
    play('sine', 175, 58, 0.42, 0.12)
    play('noise', 620, 140, 0.6, 0.08, 0.02, 0.05)
    return
  }
  const big = !!hazard || e.heavy
  const material = hazard === 'work' ? school : (hazard ?? school)
  if (big) weight(play, 0.168, 114, 0.36)
  else touch(play, 'slap', 0.132, 1.23)
  switch (material) {
    case 'force':
      if (steams(spell)) play('noise', 1250, 5300, 0.32, 0.11, 0, 0.044)
      else touch(play, 'splash', 0.107, 1.32)
      break
    case 'tide':
      touch(play, 'splash', 0.216, spell === 'xx' ? 0.71 : 1)
      break
    case 'flame':
      touch(play, 'flame', 0.215, spell === 'bb' ? 0.72 : 1)
      break
    case 'bolt':
      touch(play, 'arc', 0.195)
      if (hazard) touch(play, 'rubble', 0.132, 0.74, 0.045)
      break
    case 'bloom':
    case 'vine':
      touch(play, 'wood', 0.153, 0.72)
      touch(play, 'leaves', 0.166, hazard ? 0.74 : 1.24, 0.018)
      break
    case 'frost':
      touch(play, 'glass', 0.099)
      touch(play, 'leaves', 0.114, 1.64)
      break
    case 'quake':
      touch(play, 'rubble', 0.224, 0.9)
      touch(play, 'slap', 0.123, 0.85, 0.086)
      break
    case 'vortex':
      touch(play, 'brush', 0.198, 0.58)
      play('noise', 370, 2400, 0.44, 0.102, 0, 0.13)
      break
    case 'meteor':
      touch(play, 'slap', 0.225, 0.74)
      touch(play, 'rubble', 0.213, 0.62, 0.026)
      break
    case 'nova':
    case 'prism':
      touch(play, 'glass', 0.125, 0.63)
      touch(play, 'brush', 0.207, 0.46, 0.065)
      break
  }
  if (field === 'burn' && hazard) touch(play, 'flame', 0.132, 0.82, 0.06)
  if (field === 'heal') touch(play, 'splash', 0.101, 1.3, 0.04)
}

// A chest comes down on the court and rattles as it settles.
export function chestLanding(play: Play, delay: number, light: boolean) {
  weight(play, light ? 0.1 : 0.2, light ? 150 : 104, 0.4, delay)
  touch(play, 'wood', light ? 0.12 : 0.22, light ? 1.1 : 0.66, delay)
  touch(play, 'wood', 0.09, 0.9, delay + 0.17)
}

export function effect(
  play: Play,
  e: GameEvent,
  owner: Actor | undefined,
  mine: boolean,
  incoming: boolean,
  at?: Place,
) {
  switch (e.kind) {
    case 'cast':
      return cast(play, e.spell, !!e.heavy, owner)
    case 'impact':
      return impact(play, e)
    case 'wash': {
      const kind = reagent(e.spell)
      if (kind === 'water') {
        if (e.heavy) {
          touch(play, 'splash', 0.18, 0.63, 0.072)
          weight(play, 0.154, 105, 0.5)
        } else {
          // Crossfade successive pulses into one jet that opens with pressure.
          const cutoff = 1150 + (e.charge ?? 0) * 1400
          play('noise', cutoff, cutoff, POUR.beat + 0.23, 0.075, 0, 0.06, 0, POUR.beat - 0.06)
        }
      } else if (kind === 'fire') {
        play('noise', 880, 3400, e.heavy ? 0.59 : 0.38, e.heavy ? 0.17 : 0.124, 0, 0.073)
        weight(play, 0.118, 115, 0.35)
      } else {
        touch(play, 'leaves', 0.154, e.heavy ? 0.72 : 1.18)
        touch(play, 'wood', 0.112, 0.77, 0.073)
      }
      return
    }
    case 'beam':
      // The cast already supplies the snap. Leave a short trail behind it.
      return play('noise', e.spell === 'yy' ? 3900 : 2600, 670, 0.23, 0.085, 0.018, 0.035)
    case 'chain':
      return play('noise', 1350, 4600, 0.118, 0.071, 0.065, 0.031)
    case 'reaction':
      switch (e.spell) {
        case 'xb':
          touch(play, 'brush', 0.147, 0.7)
          return play('noise', 4500, 850, 0.47, 0.132, 0.04, 0.056)
        case 'xy':
          touch(play, 'splash', 0.118)
          return touch(play, 'arc', 0.151, 0.72, 0.026)
        case 'xa':
          touch(play, 'leaves', 0.112, 0.86)
          return tone(play, 72, 0.058, 0.04, 0.4)
        case 'ba':
          touch(play, 'leaves', 0.144, 1.32)
          return touch(play, 'flame', 0.145, 0.94, 0.035)
        case 'by':
          touch(play, 'flame', 0.172, 1.41)
          return weight(play, 0.133)
        case 'ya':
          return touch(play, 'brush', 0.167, 0.52)
      }
      return
    case 'hit':
      if (incoming) {
        touch(play, 'slap', 0.235, 0.89)
        weight(play, 0.191, 149, 0.255)
        if (e.friendly) tone(play, 53, 0.097, 0.068)
      } else touch(play, 'wood', 0.139, e.resist ? 0.56 : e.shock ? 1.53 : 1.09)
      if (e.weak) touch(play, 'glass', 0.086, 1.11, 0.014)
      if (e.resist) touch(play, 'slap', 0.12, 0.73)
      return
    case 'crack':
      touch(play, 'wood', 0.21, 0.86)
      touch(play, 'glass', 0.123, 0.83, 0.032)
      return weight(play, 0.17, 175, 0.26)
    case 'death':
      touch(play, 'slap', 0.156, 0.83)
      touch(play, 'splash', 0.162, 0.87, 0.013)
      if (incoming) return chime(play, [65, 60, 53], 0.04, 0.151)
      if (e.heavy) {
        weight(play, 0.235, 94, 0.86)
        touch(play, 'rubble', 0.2, 0.6, 0.08)
        return chime(play, [53, 60, 63, 68, 72], 0.19, 0.12)
      }
      if (mine && !e.friendly) tone(play, 68, 0.06, 0.045)
      return
    case 'break':
      return touch(play, 'rubble', 0.18, 1.38)
    case 'spawn':
      if (owner && isBoss(owner.kind)) {
        weight(play, 0.23, 105, 0.91)
        return touch(play, 'rubble', 0.215, 0.58)
      }
      if (owner?.kind === 'player' && e.heavy) {
        // They land with their whole weight, and the chord they were called on resolves.
        weight(play, 0.25, 104, 0.72)
        touch(play, 'splash', 0.22, 0.62, 0.012)
        touch(play, 'rubble', 0.12, 0.8, 0.05)
        return chime(play, [65, 72, 77, 84], 0.05, 0.115)
      }
      if (owner?.kind === 'player') return chime(play, [60, 65])
      return touch(play, 'brush', 0.15, 1.48)
    case 'dud':
      // Damp wood only splutters. The rest bite back.
      switch (RECIPES[e.spell].dud) {
        case 'fizzle':
          touch(play, 'splash', 0.127, 0.66)
          return play('noise', 2600, 300, 0.24, 0.098, 0.037)
        case 'shock':
          touch(play, 'arc', 0.18, 0.74)
          break
        case 'burst':
          touch(play, 'flame', 0.2, 0.71)
          break
        case 'snare':
          touch(play, 'leaves', 0.192, 0.65)
      }
      return menuCue(play, 'locked')
    case 'dash':
      return touch(play, 'brush', 0.218, 1.14)
    case 'heal':
      return chime(play, [68, 72], 0, 0.063)
    // The call goes up, and a whistle comes back down for as long as the fall lasts.
    case 'recall':
      if (e.small) return menuCue(play, 'locked')
      touch(play, 'brush', 0.19, 1.3)
      chime(play, [60, 65, 72], 0, 0.11)
      return play('sine', 1500, 330, 1.1, 0.05, 0.08, 0.25)
    case 'draft':
      touch(play, 'wood', 0.2, 0.62)
      // The lever goes over with a clunk. A lid creaks up, then the coin rings.
      if (e.value === NO_CARD) {
        touch(play, 'wood', 0.16, 1.5, 0.1)
        return weight(play, 0.16, 118, 0.3, 0.1)
      }
      touch(play, 'brush', 0.13, 0.7, 0.06)
      touch(play, 'glass', 0.1, 1.5, 0.2)
      return chime(play, [60, 65, 68, 75, 80], 0.2, 0.089)
    // Man-Eaters: teeth meet over a rustle.
    case 'bite':
      touch(play, 'leaves', 0.15, 1.4)
      return touch(play, 'wood', 0.17, 1.9, 0.05)
    case 'shard':
      return touch(play, 'glass', 0.11, 1.5)
    // Everything nearby goes in, with a thump as it arrives.
    case 'swallow':
      play('noise', 260, 2600, 0.36, 0.12, 0, 0.3)
      return weight(play, 0.2, 88, 0.5, 0.3)
    case 'wave':
      // Where the other bosses are drummed in, the air goes out of the room.
      if (isBossWave(e.value ?? 0) && at === 'Choir Loft') {
        play('noise', 7800, 70, 1.9, 0.17, 0, 0.5)
        play('sine', 220, 30, 1.7, 0.13, 0.1, 0.3)
        return
      }
      if (isBossWave(e.value ?? 0)) {
        touch(play, 'brush', 0.163, 0.44)
        for (const t of [0, 0.24, 0.68]) {
          touch(play, 'slap', 0.21, 0.7, t)
          weight(play, 0.2, 94, 0.64, t)
        }
        return
      }
      // Somewhere above, the press comes down once as each floor opens.
      // Nothing carries in Choir Loft, and the last floor is the press.
      if (waveInFloor(e.value ?? 0) === 1 && (e.value ?? 0) > 1) {
        const near = floorOf(e.value!)
        if (near < FLOORS && at !== 'Choir Loft') impression(play, 0.04 + 0.04 * near)
      }
      return chime(play, [53, 60, 65], 0, 0.117)
    case 'quench':
      play('noise', 5800, 700, 1.15, 0.215, 0, 0.044)
      touch(play, 'splash', 0.177, 0.8)
      return touch(play, 'glass', 0.171, 1.17, 0.12)
    // The top floor. A plate as big as the page meets it.
    case 'press':
      weight(play, 0.34, 66, 1.25)
      touch(play, 'slap', 0.24, 0.42)
      touch(play, 'rubble', 0.23, 0.46, 0.03)
      return touch(play, 'wood', 0.15, 0.6, 0.12)
    case 'sweep':
      if (e.spell === 'x') {
        play('noise', 380, 1500, 2.2, 0.21, 0, 0.7, 0, 0.9)
        touch(play, 'splash', 0.23, 0.46, 0.25)
        return touch(play, 'splash', 0.2, 0.62, 1.1)
      }
      for (let i = 0; i < 9; i++) touch(play, 'brush', 0.15, 0.7 + 0.12 * (i % 2), i * 0.17)
      return
    case 'tumble':
      play('triangle', 620, 130, 0.5, 0.12, 0, 0.02)
      return touch(play, 'leaves', 0.16, 0.8, 0.3)
    // The Maker thinks again: the page creaks, and comes up out of its clamps.
    case 'shift':
      weight(play, 0.26, 70, 1.4)
      touch(play, 'wood', 0.2, 0.42)
      touch(play, 'wood', 0.18, 0.36, 0.5)
      return touch(play, 'leaves', 0.2, 0.55, 0.9)
    case 'tint':
      weight(play, 0.2, 110, 0.9)
      touch(play, 'splash', 0.2, 0.7)
      return chime(play, [60, 65, 68, 72, 77].slice(0, 2 + (e.value ?? 1)), 0.05, 0.09)
    case 'fury':
      weight(play, 0.24, 115, 0.81)
      touch(play, 'rubble', 0.184, 0.69)
      return play('triangle', 49, 98, 0.52, 0.094, 0.035, 0.23)
    case 'rake':
      touch(play, 'leaves', 0.185)
      return touch(play, 'brush', 0.156, 0.74)
    // A crate of loose type lands. The load jumps and rattles down after it.
    case 'stamp':
      weight(play, 0.24, e.heavy ? 98 : 122, 0.62)
      touch(play, 'rubble', 0.205, 0.62)
      for (let i = 0; i < 4; i++)
        touch(play, 'wood', 0.12 - i * 0.02, 1.7 + 0.2 * ((i * 3) % 4), 0.09 + i * 0.06)
      return
    // A vine catches somebody: a whip crack over a wet slap.
    case 'lash':
      touch(play, 'slap', 0.2, 1.35)
      return touch(play, 'leaves', 0.18, 0.9, 0.05)
    // A stretch of the serpent bursts into ink.
    case 'shed':
      touch(play, 'splash', 0.215, 0.72)
      return weight(play, 0.16, 150, 0.36)
    // It comes up through the floor under a column of water.
    case 'erupt':
      weight(play, 0.24, 96, 0.9)
      touch(play, 'rubble', 0.19, 0.55)
      return touch(play, 'splash', 0.22, 0.5, 0.12)
    // A palm the size of a cart comes down.
    case 'slam':
      weight(play, 0.26, 108, 0.85)
      touch(play, 'slap', 0.23, 0.5)
      return touch(play, 'rubble', 0.165, 0.7, 0.07)
    // Four spikes go home, then a latch.
    case 'pin':
      for (let i = 0; i < 4; i++) touch(play, 'wood', 0.13, 1.5 - i * 0.1, i * 0.05)
      return chime(play, [60, 65, 72], 0.22, 0.07)
    // A stolen note struck in its own color, at the pitch that color mixes to.
    case 'ring': {
      const [key, material] = colors[e.spell as Element] ?? colors.x
      for (const [partial, level, seconds] of [
        [1, 0.17, 1.5],
        [2, 0.09, 1],
        [3, 0.04, 0.6],
      ])
        play('sine', hz(key) * partial, hz(key) * partial, seconds, level)
      tone(play, key, 0.13, 0, 0.8)
      return touch(play, material, 0.1, 1.6)
    }
    // All of them at once, and the silence splits.
    case 'chord':
      play('triangle', hz(41), hz(41), 1.6, 0.17)
      for (const [i, midi] of [56, 60, 65, 72].entries()) {
        tone(play, midi, 0.11, i * 0.045, 1.3)
        play('sine', hz(midi + 12), hz(midi + 12), 1.6, 0.05, i * 0.045)
      }
      return touch(play, 'glass', 0.16, 0.7)
    // A part of the music comes home: a rush of air, then the brighter chord.
    case 'voice':
      play('noise', 260, 7000, 0.9, 0.12, 0, 0.6)
      for (const step of [-7, 0, 2, 4]) {
        const f = hz(pitch(step, Math.min(4, e.value ?? 1)))
        play('reed', f, f, 1.5, 0.055, 0.25, 0.2)
      }
      return
    // Wood on ink, ink on ink. Harder is brighter and louder.
    case 'bowl': {
      const hard = 0.3 + 0.7 * (e.charge ?? 0.5)
      if ((e.value ?? 9) < 6) {
        touch(play, 'wood', 0.24 * hard, 1.5)
        return touch(play, 'wood', 0.12 * hard, 1.9, 0.04)
      }
      weight(play, 0.2 * hard, 132, 0.22)
      return touch(play, 'wood', 0.2 * hard, 0.72)
    }
    // The whole rack goes over. A clean strike gets the fanfare.
    case 'strike':
      weight(play, 0.27, 118, 0.85)
      touch(play, 'rubble', 0.17, 0.7)
      for (let i = 0; i < 6; i++) touch(play, 'wood', 0.15 - i * 0.012, 1.7 - i * 0.12, 0.05 + i * 0.055)
      if (e.heavy) chime(play, [72, 76, 79, 84], 0.25, 0.09)
      return
    // Coins knocked out of the slot, and one that somebody picks up.
    case 'mint':
      for (let i = 0, n = Math.min(3, e.value ?? 1); i < n; i++)
        touch(play, 'glass', 0.05, 2.3 + 0.24 * i, i * 0.05)
      return
    case 'coin':
      if (!incoming) return
      touch(play, 'glass', 0.055, 2.7)
      tone(play, 77, 0.045)
      return tone(play, 84, 0.05, 0.055, 0.4)
    // An empty purse: a dry scratch and a low knock.
    case 'broke':
      if (!mine) return
      touch(play, 'brush', 0.12, 1.9)
      return touch(play, 'wood', 0.12, 0.7, 0.06)
    case 'snort':
      return play('noise', 380, 2400, 1.1, 0.13, 0, 0.35)
    case 'sneeze':
      weight(play, 0.22, 140, 0.4)
      play('noise', 2600, 240, 0.4, 0.2, 0, 0.004)
      return touch(play, 'flame', 0.18, 0.8, 0.03)
    // China on stone, and then all of it at once.
    case 'jackpot':
      weight(play, 0.27, 104, 0.8)
      touch(play, 'glass', 0.2, 0.6)
      for (let i = 0; i < (e.heavy ? 12 : 7); i++)
        touch(play, 'glass', 0.09 - i * 0.005, 1.9 + 0.17 * ((i * 5) % 7), 0.08 + i * 0.06)
      return chime(play, [72, 77, 80, 84], 0.16, 0.07)
    // The pages of a loose floor: stone working free, thread running out, and
    // the thud as they meet again.
    case 'rift':
      if (e.value === LOOSE) {
        for (let i = 0; i < 5; i++) touch(play, 'rubble', 0.07 + i * 0.018, 0.8 - i * 0.06, i * 0.26)
        return play('triangle', 38, 52, 1.5, 0.13, 0, 0.5)
      }
      if (e.value === REST) {
        weight(play, 0.23, 92, 0.7)
        return touch(play, 'slap', 0.13, 0.6)
      }
      touch(play, 'brush', 0.15, 0.55)
      touch(play, 'rubble', 0.12, 0.5, 0.05)
      return play('noise', 240, 90, 1.4, 0.07, 0, 0.3)
    // Down between the pages: a falling whistle, thinning out.
    case 'plunge':
      play('sine', 620, 90, 0.7, 0.12, 0, 0.02)
      return touch(play, 'brush', 0.12, 0.6)
    // One of its hands lets go: the thread twangs and flies.
    case 'snap':
      play('triangle', 330, 82, 0.5, 0.17, 0, 0.002)
      touch(play, 'slap', 0.2, 1.6)
      return touch(play, 'leaves', 0.13, 1.4, 0.05)
    // Four pages shut on it at once.
    case 'clamp':
      weight(play, 0.29, 122, 1)
      touch(play, 'slap', 0.25, 0.45)
      touch(play, 'rubble', 0.2, 0.6, 0.04)
      return chime(play, [60, 67, 72], 0.24, 0.08)
    // A let-go balloon: a crack, then a long rude breath that sinks in pitch.
    case 'pop':
      weight(play, 0.24, 150, 0.4)
      touch(play, 'splash', 0.24, 0.7)
      for (let i = 0; i < 9; i++) touch(play, 'splash', 0.15 - i * 0.012, 2 - i * 0.13, 0.08 + i * 0.09)
      return chime(play, [79, 76, 72], 0.2, 0.08)
    // Quills leave all at once.
    case 'spines':
      for (let i = 0; i < 4; i++) touch(play, 'wood', 0.15 - i * 0.02, 2.2 - i * 0.2, i * 0.018)
      return touch(play, 'leaves', 0.16, 1.7)
    // Soft and heavy, the fuller the lower.
    case 'thud':
      weight(play, 0.16 + 0.14 * (e.charge ?? 0), 120 - 40 * (e.charge ?? 0), 0.5)
      return touch(play, 'splash', 0.12 + 0.1 * (e.charge ?? 0), 0.7)
    // Lead dropped in a brass bowl. A counted hit is only the rim of the bowl.
    case 'weigh': {
      if (!e.heavy) {
        const f = hz([72, 75, 79][Math.min(2, (e.value ?? 1) - 1)])
        play('sine', f, f, 0.5, 0.06, 0, 0.002)
        play('sine', f * 2.76, f * 2.76, 0.22, 0.022, 0, 0.002)
        return
      }
      weight(play, 0.3, 82, 0.9)
      touch(play, 'rubble', 0.13, 0.62)
      for (const [ratio, level] of [
        [1, 0.1],
        [2.76, 0.045],
        [5.4, 0.018],
      ])
        play('sine', hz(48) * ratio, hz(48) * ratio * 0.985, 2.1, level, 0.02, 0.003)
      return
    }
    // The beam comes to rest: one clear bell, then the light behind it.
    case 'poise':
      chime(play, [65, 72, 77, 84], 0.05, 0.1)
      play('noise', 900, 6400, 0.9, 0.07, 0.1, 0.4)
      return
    // A long blade through the air and into marble.
    case 'cleave':
      play('noise', 5200, 700, 0.22, 0.17, 0, 0.01)
      weight(play, 0.24, 104, 0.5, 0.05)
      touch(play, 'glass', 0.1, 0.6, 0.05)
      return touch(play, 'rubble', 0.12, 0.9, 0.08)
    case 'doom':
      weight(play, 0.36, 66, 1.5)
      touch(play, 'rubble', 0.22, 0.48)
      touch(play, 'slap', 0.18, 0.5, 0.03)
      return play('sine', hz(41), hz(41) * 0.98, 2.4, 0.1, 0.04, 0.004)
    // A ton of jelly comes down flat, then wobbles.
    case 'splat':
      weight(play, 0.27, 92, 0.7)
      touch(play, 'splash', 0.24, 0.42)
      play('sine', 150, 78, 0.3, 0.09, 0.1, 0.02)
      return play('sine', 190, 104, 0.24, 0.05, 0.28, 0.02)
    // A cork, then a slop for each one that flies out.
    case 'spit':
      play('sine', 120, 520, 0.13, 0.2, 0, 0.004)
      touch(play, 'splash', 0.2, 0.7, 0.04)
      for (let i = 0; i < Math.min(6, e.value ?? 3); i++)
        play('sine', 240 + 60 * i, 520 + 90 * i, 0.09, 0.07, 0.07 + i * 0.05, 0.003)
      return
    // A swallow: down, and a hiccup back up.
    case 'gulp':
      play('sine', 330, 84, 0.17, 0.17, 0, 0.004)
      return play('sine', 110, 250, 0.09, 0.09, 0.17, 0.004)
    // Oil catches: a soft thump of air, then a crackle.
    case 'kindle':
      play('noise', 260, 1500, 0.36, 0.1, 0, 0.05)
      weight(play, 0.085, 150, 0.24)
      return touch(play, 'leaves', 0.07, 1.8, 0.08)
    // A hiss on a wet thumb.
    case 'snuff':
      play('noise', 3400, 420, 0.42, 0.075, 0, 0.012)
      return weight(play, 0.06, 96, 0.3)
    // A rush of cloth out of the dark.
    case 'lunge':
      play('noise', 420, 2400, 0.34, 0.17, 0, 0.09)
      touch(play, 'brush', 0.2, 0.62)
      return weight(play, 0.16, 118, 0.4)
    // The lamp roars up, and it has been seen.
    case 'flare':
      play('noise', 300, 5200, 0.9, 0.2, 0, 0.05)
      weight(play, 0.24, 128, 0.8)
      touch(play, 'glass', 0.13, 0.9, 0.06)
      return chime(play, [60, 65, 68, 72], 0.12, 0.06)
    // A pod bursts: a woody pop, a rush of leaves, and the wet inside.
    case 'bloom':
      touch(play, 'wood', 0.165, 0.69)
      touch(play, 'leaves', 0.212, 0.61)
      return touch(play, 'splash', 0.143, 1.16, 0.065)
  }
}
