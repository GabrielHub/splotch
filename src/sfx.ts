import { RECIPES, type Actor, type Element, type GameEvent, type Spell } from './model'
import type { Play } from './synth'
import { reagent } from './alchemy'
import { steams } from './footprint'
import type { Footfall } from './footfalls'
import { isBoss } from './enemies'
import { STAGES } from './systems/stages.ts'
import { FLOORS, floorOf, isBossWave, waveInFloor } from './systems/tower.ts'

export function footfall(play: Play, { surface, kind }: Footfall) {
  const land = kind === 'land'
  const pitch = 0.94 + Math.random() * 0.12
  if (land) play('triangle', 132, 43, 0.23, 0.15)
  if (surface === 'water') {
    play('noise', 630 * pitch, 5600, 0.115, 0.074)
    play('noise', 4300, 530, kind === 'step' ? 0.14 : 0.29, 0.062, 0.035, 0.018)
    play('sine', 295 * pitch, 790 * pitch, 0.07, 0.026, 0.021)
  } else if (surface === 'growth') {
    play('noise', 4900 * pitch, 720, 0.14, 0.049, 0, 0.016)
    play('noise', 2300 * pitch, 380, 0.1, 0.036, 0.033)
  } else {
    play('noise', 2350 * pitch, 240, 0.064, land ? 0.13 : 0.065)
    play('triangle', 178 * pitch, 69, 0.093, 0.053, 0.009)
  }
}

// Each color has a note. Repeat the actual recipe as a quick arpeggio
// on release, with a separate texture for the resulting school.
const notes = { x: 330, b: 415, y: 622, a: 495 }
export function mix(play: Play, color: Element) {
  const f = notes[color]
  play('keys', f * 0.62, f, 0.17, 0.15)
  play('triangle', f * 1.9, f * 2, 0.23, 0.05, 0.036)
  if (color === 'x') play('sine', 530, 1240, 0.09, 0.09)
  if (color === 'b') play('noise', 4700, 430, 0.13, 0.17)
  if (color === 'y') play('buzz', 1750, 420, 0.066, 0.08)
  if (color === 'a') play('reed', 190, 135, 0.076, 0.12)
}

// The press comes down: a plate falling, a frame taking the weight.
function impression(play: Play, level: number) {
  play('triangle', 74, 26, 1.1, level * 1.5)
  play('buzz', 52, 31, 0.34, level * 0.6)
  play('noise', 420, 60, 0.7, level)
  play('noise', 2600, 500, 0.12, level * 0.4, 0.05)
}

export function chime(play: Play, pitches: number[], delay = 0, spacing = 0.085) {
  pitches.forEach((f, i) =>
    play('keys', f, f, i === pitches.length - 1 ? 0.65 : 0.36, 0.12, delay + spacing * i),
  )
}

// The lift: a jolt, the winch running up and down, the rack clicking past
// and a bell as the deck docks.
export function hoist(play: Play, seconds: number) {
  play('triangle', 96, 30, 0.7, 0.3)
  play('noise', 1900, 120, 0.5, 0.26, 0.05)
  play('buzz', 34, 88, seconds * 0.55, 0.1, 0.45, 0.4)
  play('buzz', 88, 36, seconds * 0.45, 0.1, 0.45 + seconds * 0.5, 0.2)
  play('noise', 240, 1500, seconds * 0.8, 0.12, 0.5, 0.9)
  for (let t = 0.8, i = 0; t < seconds - 0.4; i++) {
    play('reed', i % 2 ? 210 : 176, 88, 0.07, 0.07, t)
    // Quickest halfway up.
    t += 0.13 + 0.3 * Math.abs(t / seconds - 0.5) * 2
  }
  play('keys', 196, 194, 1.6, 0.13, seconds)
  play('keys', 392, 389, 1.3, 0.07, seconds + 0.02)
}

function cast(play: Play, spell: Spell, heavy: boolean, owner?: Actor) {
  if (owner && isBoss(owner.kind)) {
    play('buzz', 87, 32, 0.63, 0.24)
    play('noise', 280, 5200, 0.45, 0.32, 0, 0.13)
  } else if (owner?.role === 'warrior') {
    play('noise', 760, 6100, 0.28, 0.34, 0, 0.056)
    play('triangle', 185, 46, 0.22, 0.16, 0.04)
    if (heavy) play('noise', 5200, 230, 0.31, 0.3, 0.13)
  } else if (owner?.role === 'ranger') {
    play('reed', 720, 136, 0.115, 0.165)
    play('noise', 9700, 1300, 0.09, 0.19)
    if (heavy) play('reed', 640, 190, 0.125, 0.11, 0.043)
  } else {
    play('sine', 150, heavy ? 720 : 425, 0.24, 0.17)
    play('noise', 400, 3800, 0.21, 0.17)
  }
  if (heavy) play('triangle', 142, 45, 0.37, 0.175)
  if (spell === 'ink') return
  for (let i = 0; i < spell.length; i++) {
    const f = notes[spell[i] as Element] * (heavy ? 0.75 : 1)
    play('keys', f, f * 1.02, 0.22, 0.09, i * 0.057)
  }
  const { school, summon } = RECIPES[spell]
  if (summon) {
    const length = summon.kind === 'nova' || summon.kind === 'meteor' ? 0.56 : 0.32
    play('noise', 320, 7200, length, 0.2, 0.04, length * 0.7)
  }
  if (school === 'tide') play('sine', 260, 1270, 0.17, 0.13)
  if (school === 'flame') play('noise', 7400, 240, 0.38, 0.29)
  if (school === 'vine') play('reed', 230, 510, 0.23, 0.11)
  if (school === 'vortex') play('buzz', 520, 78, 0.45, 0.1)
  if (school === 'frost') play('sine', 1760, 1760, 0.48, 0.06, 0.08)
  if (school === 'bolt') play('buzz', 1180, 270, 0.14, 0.095)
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
  play('sine', big ? 135 : 205, big ? 32 : 68, big ? 0.51 : 0.21, big ? 0.29 : 0.18)
  // The telegraphed hazard determines the physical impact even when
  // elemental reactions recolor the hit.
  switch (hazard ?? school) {
    case 'force':
      if (steams(spell)) play('noise', 1200, 8600, 0.51, 0.29, 0, 0.08)
      else {
        play('noise', 3900, 170, 0.18, 0.21)
        play('sine', 390, 87, 0.1, 0.125, 0.03)
      }
      break
    case 'tide':
      play('noise', 2500, 480, spell === 'xx' ? 0.55 : 0.28, 0.27)
      for (let i = 0; i < 4; i++) play('sine', 220 + i * 55, 670 + i * 97, 0.09, 0.085, i * 0.038)
      break
    case 'flame':
      play('noise', 5100, 110, spell === 'bb' ? 0.78 : 0.42, 0.36)
      if (spell === 'by') play('buzz', 810, 55, 0.22, 0.14)
      for (const d of [0.035, 0.09, 0.22]) play('noise', 8000, 620, 0.065, 0.18, d)
      break
    case 'bolt':
      play('buzz', 920, 74, 0.24, 0.13)
      for (let i = 0; i < (hazard ? 5 : 2); i++) play('noise', 9100, 320, 0.096, 0.24, i * 0.047)
      if (hazard) play('noise', 930, 85, 0.91, 0.42, 0.09)
      break
    case 'bloom':
    case 'vine':
      for (const [i, f] of [346, 252, 480].entries()) play('reed', f, f * 0.35, 0.132, 0.14, i * 0.064)
      play('noise', 4700, 940, hazard ? 0.62 : 0.23, 0.2)
      break
    case 'frost':
      play('noise', 9600, 2400, 0.21, 0.24)
      for (const [i, f] of [1568, 1175, 2093, 988].entries()) play('sine', f, f * 0.99, 0.46, 0.07, i * 0.05)
      break
    case 'quake':
      for (let i = 0; i < 3; i++) {
        play('noise', 1300, 78, 0.42, 0.35, i * 0.081)
        play('triangle', 89 - i * 11, 31, 0.31, 0.16, i * 0.081)
      }
      break
    case 'vortex':
      play('noise', 340, 6200, 0.54, 0.27, 0, 0.19)
      play('reed', 570, 53, 0.61, 0.145)
      play('sine', 120, 690, 0.4, 0.105, 0.07)
      break
    case 'meteor':
      play('noise', 5500, 86, 0.68, 0.46)
      play('triangle', 66, 28, 1.05, 0.23, 0.064)
      play('noise', 1480, 105, 0.8, 0.32, 0.12)
      break
    case 'nova':
    case 'prism':
      play('noise', 9400, 150, 1.1, 0.34)
      for (const f of [392, 587, 784]) play('sine', f, f * 2, 0.94, 0.077, 0.03, 0.1)
      play('sine', 82, 32, 1.2, 0.23, 0.1)
      break
  }
  if (field === 'heal') play('keys', 523, 784, 0.45, 0.09, 0.07)
  if (field === 'burn' && hazard) play('noise', 6000, 150, 0.57, 0.23, 0.1)
}

export function effect(play: Play, e: GameEvent, owner: Actor | undefined, mine: boolean, incoming: boolean) {
  switch (e.kind) {
    case 'cast':
      return cast(play, e.spell, !!e.heavy, owner)
    case 'impact':
      return impact(play, e)
    case 'wash': {
      const kind = reagent(e.spell)
      if (kind === 'water') {
        play(
          'noise',
          e.heavy ? 520 : 2100,
          e.heavy ? 3900 : 1500,
          e.heavy ? 0.62 : 0.2,
          e.heavy ? 0.36 : 0.09,
        )
        if (e.heavy) play('sine', 120, 46, 0.5, 0.24)
      } else if (kind === 'fire') {
        play('noise', 900, 5200, e.heavy ? 0.6 : 0.36, e.heavy ? 0.4 : 0.28, 0, 0.05)
        play('triangle', 120, 48, 0.3, 0.15)
      } else {
        for (const [i, f] of [210, 170, 260].entries()) play('reed', f, f * 0.5, 0.15, 0.13, i * 0.05)
        play('noise', 3900, 700, 0.2, e.heavy ? 0.24 : 0.16)
      }
      return
    }
    case 'beam':
      play('buzz', e.spell === 'yy' ? 1470 : 984, 88, 0.28, 0.12)
      play('noise', 6700, 650, 0.41, 0.22)
      if (e.spell === 'xy') play('sine', 390, 45, 0.35, 0.18, 0.041)
      return
    case 'chain':
      play('buzz', 1660, 160, 0.17, 0.095)
      play('noise', 8100, 670, 0.09, 0.14)
      return
    case 'reaction':
      switch (e.spell) {
        case 'xb':
          play('noise', 1100, 8200, 0.48, 0.25, 0, 0.12)
          play('noise', 7800, 520, 0.86, 0.23, 0.17)
          return
        case 'xy':
          for (let i = 0; i < 4; i++) play('buzz', 710 + i * 200, 140, 0.12, 0.099, i * 0.06)
          return
        case 'xa':
          return chime(play, [392, 494, 784])
        case 'ba':
          for (let i = 0; i < 5; i++) play('noise', 7200, 91, 0.26, 0.26, i * 0.075)
          return
        case 'by':
          play('triangle', 106, 25, 0.54, 0.25)
          play('buzz', 240, 920, 0.26, 0.11)
          return
        case 'ya':
          play('sine', 1260, 120, 0.47, 0.11)
          play('sine', 140, 1260, 0.47, 0.11)
          return
      }
      return
    case 'hit':
      if (incoming) {
        play('triangle', 150, 32, 0.26, 0.26)
        play('noise', 4900, 150, 0.22, 0.32)
      } else play('reed', e.shock ? 720 : 420, 94, 0.098, 0.125)
      if (e.friendly) chime(play, [370, 349], 0.05)
      // A hit on a weakness rings a little above the ordinary thud.
      if (e.weak) play('keys', 988, 1480, 0.16, 0.07, 0.02)
      // A resisted hit lands with a dull clank instead.
      if (e.resist) {
        play('keys', 196, 147, 0.13, 0.13, 0.01)
        play('noise', 1300, 380, 0.08, 0.12)
      }
      return
    case 'crack':
      // Plating snaps, the shards scatter and the body underneath rings.
      play('noise', 7400, 260, 0.17, 0.34)
      play('triangle', 208, 46, 0.46, 0.27)
      for (const [i, f] of [1865, 1397, 1047].entries())
        play('keys', f, f * 0.96, 0.34, 0.1, 0.05 + i * 0.055)
      play('noise', 9800, 2600, 0.3, 0.13, 0.09)
      return
    case 'death':
      if (e.heavy) {
        play('buzz', 96, 26, 0.88, 0.13)
        play('triangle', 72, 28, 1.25, 0.31, 0.22)
        play('noise', 1900, 94, 0.86, 0.28, 0.31)
        chime(play, [330, 494, 659, 988], 0.24, 0.13)
      }
      play('noise', 2250, 116, 0.37, 0.34)
      play('sine', 104, 24, 0.44, 0.29)
      if (incoming) chime(play, [311, 233, 155], 0.04, 0.14)
      else if (mine && !e.friendly) chime(play, [440, 660], 0.05)
      return
    case 'break':
      play('noise', 3900, 110, 0.43, 0.36)
      for (let i = 0; i < 4; i++) play('reed', 235 - i * 37, 42, 0.124, 0.15, i * 0.065)
      return
    case 'spawn':
      if (owner && isBoss(owner.kind)) {
        play('buzz', 55, 83, 1.2, 0.23, 0, 0.18)
        play('buzz', 82, 123, 1.1, 0.19, 0.06, 0.18)
      } else if (owner?.kind === 'player') chime(play, [330, 495, 660])
      else play('sine', 96, 320, 0.26, 0.15)
      return
    case 'dud':
      // Damp wood only splutters. The rest bite back.
      if (RECIPES[e.spell].dud === 'fizzle') {
        play('noise', 2600, 300, 0.24, 0.17)
        play('sine', 240, 90, 0.2, 0.12, 0.05)
        return
      }
      play('reed', 281, 87, 0.18, 0.15)
      play('reed', 146, 38, 0.36, 0.15, 0.12)
      play('noise', 3100, 90, 0.29, 0.19, 0.07)
      return
    case 'dash':
      play('noise', 5500, 150, 0.28, 0.23, 0, 0.036)
      play('sine', 140, 50, 0.22, 0.14)
      return
    case 'heal':
      return chime(play, [523, 659, 784], 0, 0.055)
    case 'wave':
      // Where the other bosses are drummed in, the air goes out of the room.
      if (isBossWave(e.value ?? 0) && STAGES[floorOf(e.value!) - 1]?.boss === 'hush') {
        play('noise', 7800, 70, 1.9, 0.24, 0, 0.5)
        play('sine', 220, 30, 1.7, 0.16, 0.1, 0.3)
        return
      }
      if (isBossWave(e.value ?? 0)) {
        play('noise', 140, 4200, 0.75, 0.22, 0, 0.17)
        for (const t of [0, 0.26, 0.74]) {
          play('sine', 160, 38, 0.55, 0.36, t)
          play('buzz', 98, t ? 49 : 73, t > 0.5 ? 1.2 : 0.28, 0.18, t)
        }
        return
      }
      // Somewhere above, the press comes down once as each floor opens.
      // In the Choir Loft nothing carries, and the last is the press.
      if (waveInFloor(e.value ?? 0) === 1 && (e.value ?? 0) > 1) {
        const near = floorOf(e.value!)
        if (near < FLOORS - 1) impression(play, 0.05 + 0.05 * near)
      }
      play('triangle', 82, 55, 0.66, 0.21)
      return chime(play, [220, 330, 440], 0, 0.14)
    // A card slaps down and rings.
    case 'draft':
      play('noise', 5200, 210, 0.2, 0.3)
      play('triangle', 150, 52, 0.36, 0.24)
      return chime(play, [392, 587, 784, 1175], 0.05, 0.12)
    // Boss moments, one voice each from the existing palette.
    case 'quench':
      // Water on hot metal: a long hiss, a dull thunk and the metal ringing as it splits.
      play('noise', 9400, 700, 1.3, 0.32, 0, 0.04)
      play('triangle', 160, 40, 0.42, 0.26)
      for (const [i, f] of [2349, 1760, 2637, 1397].entries())
        play('keys', f, f * 0.94, 0.3, 0.07, 0.08 + i * 0.045)
      play('sine', 880, 220, 0.6, 0.09, 0.05)
      return
    case 'fury':
      play('triangle', 116, 31, 1.1, 0.37)
      play('buzz', 49, 122, 0.48, 0.14, 0, 0.23)
      play('noise', 970, 84, 0.88, 0.33, 0.15)
      return
    case 'rake':
      play('noise', 7800, 170, 0.45, 0.13)
      play('triangle', 150, 35, 0.27, 0.14, 0.04)
      return
    // A crate of loose type lands. The load jumps and rattles down after it.
    case 'stamp':
      play('triangle', e.heavy ? 104 : 138, 27, 0.62, 0.38)
      play('noise', 1900, 80, 0.42, 0.32)
      play('buzz', 61, 34, 0.3, 0.16)
      for (let i = 0; i < 7; i++) {
        const f = 1150 + 260 * ((i * 5) % 7)
        play('keys', f, f * 0.96, 0.07, 0.055 - i * 0.005, 0.09 + i * 0.047)
      }
      return
    // A vine catches somebody: a whip crack over a wet slap.
    case 'lash':
      play('noise', 900, 9200, 0.07, 0.26)
      play('noise', 3200, 240, 0.2, 0.24, 0.06)
      play('reed', 260, 88, 0.16, 0.13, 0.06)
      return
    // A stretch of the serpent bursts into ink.
    case 'shed':
      play('sine', 620, 90, 0.34, 0.22)
      play('noise', 5200, 320, 0.4, 0.28)
      play('buzz', 210, 58, 0.5, 0.15, 0.05)
      return
    // It comes up through the floor under a column of water.
    case 'erupt':
      play('triangle', 96, 24, 0.9, 0.38)
      play('noise', 420, 6800, 0.28, 0.3, 0, 0.12)
      play('noise', 6800, 210, 0.9, 0.32, 0.14)
      return
    // A palm the size of a cart comes down.
    case 'slam':
      play('triangle', 132, 22, 0.85, 0.42)
      play('noise', 3100, 70, 0.55, 0.38)
      for (let i = 0; i < 3; i++) play('reed', 190 - i * 33, 44, 0.12, 0.12, 0.08 + i * 0.07)
      return
    // Four spikes go home, then a latch.
    case 'pin':
      for (let i = 0; i < 4; i++) play('buzz', 720 - i * 60, 180, 0.07, 0.13, i * 0.045)
      return chime(play, [392, 523, 784], 0.2, 0.07)
    // A stolen note struck in its own color. Its pitch is its element's.
    case 'ring': {
      const f = notes[e.spell as Element] ?? 440
      for (const [partial, level, seconds] of [
        [1, 0.2, 1.5],
        [2, 0.11, 1],
        [3, 0.05, 0.6],
      ])
        play('sine', f * partial, f * partial, seconds, level)
      play('keys', f, f, 0.8, 0.14)
      play('noise', 9000, 2400, 0.09, 0.12)
      return
    }
    // All of them at once, and the silence splits.
    case 'chord':
      play('triangle', 82.4, 82.4, 1.6, 0.26)
      for (const [i, f] of Object.values(notes)
        .sort((a, b) => a - b)
        .entries()) {
        play('keys', f, f, 1.3, 0.12, i * 0.045)
        play('sine', f * 2, f * 2, 1.6, 0.06, i * 0.045)
      }
      play('noise', 8200, 300, 0.7, 0.22)
      return
    // A part of the music comes home: a rush of air, then its note over the fifth.
    case 'voice':
      play('noise', 260, 9000, 0.9, 0.2, 0, 0.6)
      for (const f of [165, 247, 330, (e.value ?? 1) > 2 ? 415 : 392])
        play('reed', f, f, 1.5, 0.07, 0.25, 0.2)
      return
    // Wood on ink, ink on ink. Harder is brighter and louder.
    case 'bowl': {
      const hard = 0.3 + 0.7 * (e.charge ?? 0.5)
      const wood = (e.value ?? 9) < 6
      play('triangle', wood ? 720 : 330, wood ? 240 : 95, 0.09, 0.3 * hard)
      play('noise', wood ? 5200 : 2300, 400, 0.06, 0.26 * hard)
      if (wood) play('reed', 940, 380, 0.08, 0.12 * hard, 0.035)
      else play('sine', 120, 44, 0.24, 0.24 * hard)
      return
    }
    // The whole rack goes over. A clean strike gets the fanfare.
    case 'strike':
      play('triangle', 128, 24, 0.9, 0.42)
      play('noise', 4200, 90, 0.6, 0.36)
      for (let i = 0; i < 6; i++) play('reed', 860 - i * 70, 240, 0.07, 0.12, 0.05 + i * 0.055)
      if (e.heavy) chime(play, [523, 659, 784, 1047], 0.25, 0.08)
      return
    // A pod bursts: a woody pop, a rush of leaves and reeds swelling open.
    case 'bloom':
      play('triangle', 120, 310, 0.24, 0.22)
      play('noise', 4700, 940, 0.42, 0.2, 0.03)
      for (const [i, f] of [294, 370, 440, 587].entries())
        play('reed', f * 0.62, f, 0.5, 0.1, 0.05 + i * 0.06)
      return
  }
}
