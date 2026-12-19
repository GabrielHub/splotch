import type { WebGLRenderer } from 'three'
import { floorCards, chapter, guardians } from './floorCards'
import { enemies, isBoss } from './enemies'
import { icon } from './icons'
import type { Game } from './model'
import { portrait } from './radio'
import { FLOORS, FLOOR_WAVES, floorOf, isBossWave } from './systems/tower'

// A cutaway of the tower. The lit storey moves up with the party, using
// the same enamel stamp as the paving in the next shot.
function tower(floor: number) {
  const storeys = floorCards
    .map(({ seal, color }, i) => {
      const current = i + 1 === floor
      const ink = i + 1 <= floor ? color : '#96949c'
      const windows = [-103, -73, 57, 87]
        .map(
          (x) =>
            `<path d="M${x} 58v-25q8-20 16 0v25z" fill="#16131c"/>
       <path d="M${x + 4} 55v-19l4-8v27z" fill="${ink}" stroke="none"/>`,
        )
        .join('')
      return `<g transform="translate(271 ${528 - i * 98}) scale(${1.08 - i * 0.063} 1)">
      <path d="M-126-20H118L164-37V57L120 90H-126Z" fill="#363340"/>
      <path d="M-128-13H119V91H-128Z" fill="${current ? color : '#eeeae1'}"/>
      <path d="M-126 3H116V66L-126 21Z" fill="url(#etch)" stroke="none"/>
      <path d="M133 23l16-9v30l-16 9zm-246-72h16v45h-16zm16 14h13v31h-13z" fill="${ink}"/>
      <path d="M-145-15H135L184-41H-92Z" fill="#fffaf1"/>
      <path d="M-145-15H135V3H-145ZM135-15L184-41V-23L135 3Z" fill="${current ? '#fffbef' : '#76737c'}"/>
      <path d="M-133-5H119M-116 72H95" stroke-width="3"/>${windows}
      <g transform="translate(0 34) scale(${current ? 1.33 : 0.92})">
        <path d="M0-45L45 0L0 45L-45 0Z" fill="${ink}" stroke-width="7"/>
        <path d="M0-35L35 0L0 35L-35 0Z" fill="#151319" stroke="none"/>
        <path d="${seal}" transform="scale(1.7) translate(-12 -12)" fill="none" stroke="${ink}" stroke-width="2.1"/>
      </g>
      ${current ? '<path d="M-240 4L-163 33L-240 63L-222 35Z" fill="#fffaf1" stroke-width="8"/>' : ''}
    </g>`
    })
    .reverse()
    .join('')
  return `<svg class="citadel" viewBox="0 0 560 700" aria-hidden="true" stroke="#151319" stroke-width="5" stroke-linejoin="round">
    <defs><pattern id="etch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(34)"><path d="M3 0V6" stroke-width="2"/></pattern></defs>
    <circle cx="265" cy="318" r="242" fill="var(--signal)" stroke-width="9"/>
    <path fill="url(#etch)" stroke="none" d="M56 433Q70 535 247 566L521 215L151 395Z"/>
    <path fill="#fffaf1" d="M-15 309L109 268L62 269L225 205L162 251L316 232ZM389 416L586 331L531 378L614 361Z"/>
    <g fill="#151319"><path d="M-12 714V480L22 473L27 443L43 481L108 505V410L147 397L465 453V535L493 504V477L522 471L536 517L580 523V714Z"/>
    <path d="M200 112V54L232 81L273 13L306 78L346 49L336 106ZM344 144V79H360V148Z"/>
    <path d="M-42 210Q54 295 197 174M-42 224Q54 340 197 174M337 266Q482 347 576 120M337 266Q511 354 576 120" fill="none" stroke-width="3"/></g>
    ${storeys}
    <path d="M38 637L200 628L85 660L457 605L368 648L555 612L505 719H45Z" fill="#151319"/>
  </svg>`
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

export function introduction(g: Game, renderer: WebGLRenderer) {
  const floor = floorOf(g.wave)
  const stage = chapter(g.wave)
  const kind = g.actors.find((a) => isBoss(a.kind))?.kind
  const boss = kind && isBoss(kind) && isBossWave(g.wave) ? kind : undefined
  const title = boss ? enemies[boss].name : stage.name
  const color = boss ? guardians[boss].color : stage.color
  const label = boss ? (floor === FLOORS ? 'Final boss' : 'Boss battle') : 'Floor 0' + floor
  const kicker = boss ? 'Floor ' + floor + ' · ' + stage.name : 'Horde · ' + FLOOR_WAVES + ' waves'
  return `<div class="chapter-art ${boss ? 'showdown' : ''}" style="--signal:${color}">
    <div class="illustration">${
      boss ? burst() + '<img class="guardian" src="' + portrait(renderer, boss) + '" alt="">' : tower(floor)
    }</div>
    <div class="chapter-copy">
      <div class="series-name">${kicker}</div>
      <div class="chapter-label">${boss ? icon('horde') : ''}${label}</div>
      <b class="chapter-title" style="--letters:${Math.max(title.length, 7)}">${title}</b>
      <div class="transcript">${
        boss
          ? guardians[boss].tip
          : `<img src="${portrait(renderer, stage.voice)}" alt=""><div><strong>${stage.voice}</strong>${stage.line}</div>`
      }</div>
    </div>
    <div class="reveal-time"></div>
  </div>`
}
