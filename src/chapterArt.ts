import type { WebGLRenderer } from 'three'
import { floorCards, chapter, guardians } from './floorCards'
import { chapterMotion } from './chapterMotion'
import typeFoundry from './chapters/type-foundry.avif'
import crownPress from './chapters/crown-press.avif'
import floodgate from './chapters/floodgate.avif'
import glasshouse from './chapters/glasshouse.avif'
import spillway from './chapters/spillway.avif'
import { enemies, isBoss } from './enemies'
import { icon } from './icons'
import type { Game } from './model'
import { face, portrait } from './portraits'
import { FLOORS, FLOOR_WAVES, floorOf, isBossWave } from './systems/tower'

// Keep the action inside the torn edge when the frame crops a print.
const scenes = {
  Floodgate: { src: floodgate, x: 50, y: 0, portrait: 56 },
  Spillway: { src: spillway, x: 24, y: 17, portrait: 55 },
  Glasshouse: { src: glasshouse, x: 49, y: 52, portrait: 34 },
  'Type Foundry': { src: typeFoundry, x: 56, y: 47, portrait: 48 },
  'Crown Press': { src: crownPress, x: 52, y: 0, portrait: 51 },
}

// Fetch the opening print while the player is choosing a mode.
export function preloadChapter(floor: number) {
  const image = new Image()
  image.fetchPriority = 'low'
  image.src = scenes[floorCards[floor - 1].name].src
}

function landscape(stage: (typeof floorCards)[number]) {
  const { src, x, y, portrait } = scenes[stage.name]
  return `<div class="chapter-scene" aria-hidden="true">
    <svg viewBox="0 0 24 24"><path d="${stage.seal}"/></svg>
    <div class="chapter-print" style="--x:${x}%;--y:${y}%;--portrait:${portrait}%">
      <img src="${src}" alt="" fetchpriority="high">
      ${chapterMotion(stage.name)}
    </div>
  </div>`
}

// Cut radial slivers out of the boss's splash, at varying lengths.
function burst() {
  const points = Array.from({ length: 54 }, (_, i) => {
    const angle = (i * Math.PI) / 27
    const radius = i % 2 ? 203 + 55 * Math.sin(i * 10) : 427 + 147 * Math.cos(i * 7.4)
    return Math.round(radius * Math.cos(angle)) + ',' + Math.round(radius * Math.sin(angle))
  })
  return `<svg class="cut" viewBox="-400 -400 800 800" aria-hidden="true"><polygon points="${points.join(' ')}"/></svg>`
}

export function introduce(root: HTMLElement, g: Game, renderer: WebGLRenderer) {
  const floor = floorOf(g.wave)
  const stage = chapter(g.wave)
  const kind = g.actors.find((a) => isBoss(a.kind))?.kind
  const boss = kind && isBoss(kind) && isBossWave(g.wave) ? kind : undefined
  const title = boss ? enemies[boss].name : stage.name
  const color = boss ? guardians[boss].color : stage.color
  const label = boss ? (floor === FLOORS ? 'Final boss' : 'Boss battle') : 'Floor 0' + floor
  const kicker = boss ? 'Floor ' + floor + ' · ' + stage.name : 'Horde · ' + FLOOR_WAVES + ' waves'
  root.innerHTML = `<div class="chapter-art ${boss ? 'showdown' : ''}" style="--signal:${color}">
    <div class="illustration">${
      boss ? burst() + '<canvas class="guardian"></canvas>' : landscape(stage)
    }</div>
    <div class="chapter-copy">
      <div class="series-name">${kicker}</div>
      <div class="chapter-label">${boss ? icon('horde') : ''}${label}</div>
      <b class="chapter-title" style="--letters:${Math.max(title.length, 7)}">${title}</b>
      <div class="transcript">${
        boss
          ? guardians[boss].tip
          : `<img src="${face(renderer, stage.voice)}" alt=""><div><strong>${stage.voice}</strong>${stage.line}</div>`
      }</div>
    </div>
    <div class="reveal-time"></div>
  </div>`
  if (!boss) return
  // Show the drawing itself. Encoding it as an image would stall the entrance.
  const drawing = portrait(renderer, boss)
  drawing.className = 'guardian'
  root.querySelector('.guardian')!.replaceWith(drawing)
}
