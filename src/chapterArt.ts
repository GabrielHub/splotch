import type { WebGLRenderer } from 'three'
import { floorCards, chapter, guardians } from './floorCards'
import { chapterMotion } from './chapterMotion'
import typeFoundry from './chapters/type-foundry.avif'
import choirLoft from './chapters/choir-loft.avif'
import crownPress from './chapters/crown-press.avif'
import floodgate from './chapters/floodgate.avif'
import glasshouse from './chapters/glasshouse.avif'
import spillway from './chapters/spillway.avif'
import { enemies, isBoss } from './enemies'
import { icon } from './icons'
import type { Game } from './model'
import { face, portrait } from './portraits'
import { FLOORS, FLOOR_WAVES, floorOf, isBossWave, climb, FEET } from './systems/tower'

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
    const stage = floorCards[place]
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

// Cut radial slivers out of the boss's splash, at varying lengths.
function burst() {
  const points = Array.from({ length: 54 }, (_, i) => {
    const angle = (i * Math.PI) / 27
    const radius = i % 2 ? 203 + 55 * Math.sin(i * 10) : 427 + 147 * Math.cos(i * 7.4)
    return Math.round(radius * Math.cos(angle)) + ',' + Math.round(radius * Math.sin(angle))
  })
  return `<svg class="cut" viewBox="-400 -400 800 800" aria-hidden="true"><polygon points="${points.join(' ')}"/></svg>`
}

// Leave a paper edge around the boss, as if cut out with scissors. A CSS
// filter would redraw it on every frame of the entrance.
function cutOut(drawing: HTMLCanvasElement) {
  const { width } = drawing
  const shown = Math.min(innerWidth * 0.54, innerHeight * 0.88)
  const vmin = (Math.min(innerWidth, innerHeight) / 100) * (width / shown)
  for (const [x, y] of [
    [0.55, 0.7],
    [-0.3, -0.3],
  ]) {
    const sheet = document.createElement('canvas')
    sheet.width = sheet.height = width
    const ctx = sheet.getContext('2d')!
    ctx.shadowColor = '#fffaf0'
    ctx.shadowOffsetX = x * vmin
    ctx.shadowOffsetY = y * vmin
    ctx.drawImage(drawing, 0, 0)
    drawing = sheet
  }
  return drawing
}

function spread(o: {
  boss: boolean
  color: string
  kicker: string
  label: string
  title: string
  art: string
  words: string
}) {
  return `<div class="chapter-art ${o.boss ? 'showdown' : ''}" style="--signal:${o.color}">
    <div class="illustration">${o.art}</div>
    <div class="chapter-copy">
      <div class="series-name">${o.kicker}</div>
      <div class="chapter-label">${o.boss ? icon('horde') : ''}${o.label}</div>
      <b class="chapter-title" style="--letters:${Math.max(o.title.length, 7)}">${o.title}</b>
      <div class="transcript">${o.words}</div>
    </div>
    <div class="reveal-time"></div>
  </div>`
}

const splash = () => burst() + '<canvas class="guardian"></canvas>'

// Browsers build the shaders for a page's masks, cuts and outlines when they
// first draw them. Show a boss spread too faintly to see, long enough for its
// entrance to play, so the first real one doesn't stall.
let rehearsed = false
export function rehearseSpread() {
  if (rehearsed) return
  rehearsed = true
  const root = document.createElement('div')
  root.ariaHidden = 'true'
  root.className = 'rehearsal'
  root.innerHTML = spread({
    boss: true,
    color: guardians.monolith.color,
    kicker: 'Floor 1',
    label: 'Boss battle',
    title: enemies.monolith.name,
    art: splash(),
    words: guardians.monolith.tip,
  })
  // An untouched canvas has nothing to draw.
  root.querySelector('canvas')!.getContext('2d')!.fillRect(0, 0, 99, 99)
  document.body.append(root)
  setTimeout(() => root.remove(), 600)
}

export function introduce(root: HTMLElement, g: Game, renderer: WebGLRenderer) {
  const floor = floorOf(g.wave)
  const stage = chapter(g)
  const kind = g.actors.find((a) => isBoss(a.kind))?.kind
  const boss = kind && isBoss(kind) && isBossWave(g.wave) ? kind : undefined
  const title = boss ? enemies[boss].name : stage.name
  const color = boss ? guardians[boss].color : stage.color
  const label = boss ? (floor === FLOORS ? 'Final boss' : 'Boss battle') : 'Floor 0' + floor
  const kicker = boss ? 'Floor ' + floor + ' · ' + stage.name : 'Horde · ' + FLOOR_WAVES + ' waves'
  root.innerHTML = spread({
    boss: !!boss,
    color,
    kicker,
    label,
    title,
    art: boss ? splash() : landscape(stage),
    words: boss
      ? guardians[boss].tip
      : `<img src="${face(renderer, stage.voice)}" alt=""><div><strong>${stage.voice}</strong>${stage.line}</div>`,
  })
  if (!boss) return
  // Show the drawing itself. Encoding it as an image would stall the entrance.
  const drawing = cutOut(portrait(renderer, boss))
  drawing.className = 'guardian'
  root.querySelector('.guardian')!.replaceWith(drawing)
}
