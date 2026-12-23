import type { WebGLRenderer } from 'three'
import { floorCards, chapter } from './floorCards'
import { chapterMotion } from './chapterMotion'
import typeFoundry from './chapters/type-foundry.avif'
import choirLoft from './chapters/choir-loft.avif'
import crownPress from './chapters/crown-press.avif'
import floodgate from './chapters/floodgate.avif'
import glasshouse from './chapters/glasshouse.avif'
import spillway from './chapters/spillway.avif'
import type { Game } from './model'
import { face } from './portraits'
import { FLOOR_WAVES, climb, FEET } from './systems/tower'

// Keep the action inside the torn edge when the frame crops a print.
const scenes = {
  Floodgate: { src: floodgate, x: 50, y: 0, portrait: 56 },
  Spillway: { src: spillway, x: 24, y: 17, portrait: 55 },
  Glasshouse: { src: glasshouse, x: 49, y: 52, portrait: 34 },
  'Type Foundry': { src: typeFoundry, x: 56, y: 47, portrait: 48 },
  'Choir Loft': { src: choirLoft, x: 50, y: 34, portrait: 48 },
  'Crown Press': { src: crownPress, x: 52, y: 0, portrait: 51 },
}

type Stage = (typeof floorCards)[keyof typeof floorCards]
const printed = (stage: Stage): stage is Stage & { name: keyof typeof scenes } => stage.name in scenes

// Fetch the opening print while the player is choosing a mode. In a lobby the
// server has yet to roll the run, so fetch each one it could open on.
const fetched = new Set<string>()
export function preloadChapter(runSeed?: number) {
  for (const place of runSeed === undefined ? FEET : climb(runSeed).slice(0, 1)) {
    const stage: Stage = floorCards[place]
    if (!printed(stage) || fetched.has(place)) continue
    fetched.add(place)
    const image = new Image()
    image.fetchPriority = 'low'
    image.src = scenes[stage.name].src
  }
}

// Only the first floor of a run opens on its print. Skittle Alley and the
// Color Kitchen have none.
function landscape(stage: Stage) {
  if (!printed(stage)) return ''
  const { src, x, y, portrait } = scenes[stage.name]
  return `<div class="chapter-scene" aria-hidden="true">
    <svg viewBox="0 0 24 24"><path d="${stage.seal}"/></svg>
    <div class="chapter-print" style="--x:${x}%;--y:${y}%;--portrait:${portrait}%">
      <img src="${src}" alt="" fetchpriority="high">
      ${chapterMotion(stage.name)}
    </div>
  </div>`
}

function spread(stage: Stage, art: string, voice = '') {
  return `<div class="chapter-art" style="--signal:${stage.color}">
    <div class="illustration">${art}</div>
    <div class="chapter-copy">
      <div class="series-name">Horde · ${FLOOR_WAVES} waves</div>
      <div class="chapter-label">Floor 01</div>
      <b class="chapter-title" style="--letters:${Math.max(stage.name.length, 7)}">${stage.name}</b>
      <div class="transcript">${voice}<div><strong>${stage.voice}</strong>${stage.line}</div></div>
    </div>
    <div class="reveal-time"></div>
  </div>`
}

// Browsers build the shaders for a page's masks, cuts and outlines when they
// first draw them. Show the opening page too faintly to see, long enough for
// its entrance to play, so the real one doesn't stall.
let rehearsed = false
export function rehearseSpread() {
  if (rehearsed) return
  rehearsed = true
  const root = document.createElement('div')
  root.ariaHidden = 'true'
  root.className = 'rehearsal'
  const stage = floorCards[FEET[0]]
  root.innerHTML = spread(stage, landscape(stage))
  document.body.append(root)
  setTimeout(() => root.remove(), 600)
}

// The page a run opens on. The higher floors are walked into.
export function introduce(root: HTMLElement, g: Game, renderer: WebGLRenderer) {
  const stage = chapter(g)
  root.innerHTML = spread(stage, landscape(stage), `<img src="${face(renderer, stage.voice)}" alt="">`)
}
