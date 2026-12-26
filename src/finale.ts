import { CREW_NAMES, goal, teamed, victor } from './crews.ts'
import { seatColor } from './splotch'
import { cardOf, chapter } from './floorCards'
import { FACES, SKINS } from './hero'
import { costs, data, faceCosts, type reward } from './profile'
import { RECIPES, type Actor, type Element, type Game, type Player, type Spell } from './model'
import { deckList } from './draft'
import { ending, progress, reached, standings, type Recap, type Series } from './results'
import { FLOOR_WAVES, RUN_WAVES, floorOf, isBossWave, placeOf, waveInFloor } from './systems/tower'
import type { Standee } from './world'

const css = (color: number) => '#' + color.toString(16).padStart(6, '0')
export const hue = (p: Pick<Player, 'skin'>) => {
  const { primary, secondary } = SKINS[p.skin] ?? SKINS[0]
  // Eclipse leads with charcoal, which would swallow the fighter in front of it.
  return p.skin === 5 ? [css(secondary), '#8d35ff'] : [css(primary), css(secondary)]
}
const names = { ko: 'K.O.', time: 'Time!', forfeit: 'Forfeit', wipe: 'Wiped out', clear: 'Cleared!' }
const tower = (g: Game) => g.mode === 'horde' && !g.practiceBoss

// The calls that open and close each wave of a climb.
export function waveCall(g: Game) {
  const step = 'Wave ' + waveInFloor(g.wave) + '/' + FLOOR_WAVES
  if (g.practiceBoss) return { title: 'Boss practice', note: '', seconds: 1.5 }
  return { title: step, note: chapter(g).name, seconds: 1.25 }
}
// The calls that open a round of Versus. The first names the stage and its one rule.
export function roundCalls(g: Game, round: number) {
  const seconds = g.phase === 'intro' ? Math.max(0.6, g.timer) : 0.6
  const stage = cardOf(placeOf(g))
  const opening = stage
    ? {
        title: stage.name,
        note: `Round ${round} · ${stage.rule}`,
        seconds,
        tone: 'arrival round' as const,
        color: stage.color,
      }
    : { title: 'Round ' + round, seconds }
  return [opening, { title: 'Fight!', seconds: 0.75 }]
}
// The pause screen says it again, for whoever missed it or came in late.
export function stageRule(g: Game) {
  const stage = g.mode === 'pvp' ? cardOf(placeOf(g)) : undefined
  return stage ? `<p class="hint"><b>${stage.name}</b> ${stage.rule}</p>` : ''
}
export function restCall(g: Game) {
  const report = waveInFloor(g.wave) === 2
  return {
    title: 'Wave ' + waveInFloor(g.wave) + '/' + FLOOR_WAVES + ' clear',
    note: report ? chapter(g).reply : isBossWave(g.wave + 1) ? 'Boss approaching' : '',
    seconds: report ? 3.1 : 1.8,
  }
}

// The call that lands over the arena on the last blow.
export function finishCall(g: Game, recap: Recap) {
  const how = ending(g)
  const blow = recap.finisher(g)
  const winner = g.actors.find((a) => a.id === g.winner)
  const faller = g.actors.find((a) => a.id === blow?.target)
  return {
    title: names[how],
    note:
      how === 'clear' && tower(g)
        ? 'All floors cleared'
        : blow && how !== 'wipe'
          ? RECIPES[blow.spell].name
          : how === 'wipe' && tower(g)
            ? reached(g.wave)
            : '',
    color: hue(winner ?? faller ?? { skin: 0 })[0],
    focus: faller ?? winner,
  }
}

export type Finale = {
  game: Game
  self: string
  couch: boolean
  recap: Recap
  series: Series
  result: ReturnType<typeof reward>
}
export function staging({ game: g, self, couch, result }: Finale) {
  const order = standings(g)
  const pvp = g.mode === 'pvp'
  const draw = pvp && !g.winner
  const won = !!g.winner || result.record
  const lost = pvp ? !draw && !couch && !victor(g, self) : !won
  const fighters = draw ? order.slice(0, 2) : order
  const rank = ({ player }: Standee) => (player.id === order[0].id ? 0 : player.id === self ? 1 : 2)
  const cast: Standee[] = fighters.map((a) => ({
    player: a,
    mood: draw ? undefined : (pvp ? victor(g, a.id) : won) ? 'win' : 'lose',
  }))
  // Keep the local fighter in clear view beside the winner.
  if (!couch) cast.sort((a, b) => rank(a) - rank(b))
  const [paint, accent] = hue(order[0])
  // A team wins in its own color.
  const splash = teamed(g) ? seatColor(g, order[0].id) : paint
  return { cast, together: draw || !pvp, lost, splash, accent }
}

const drops = (spell: Spell) =>
  spell === 'ink'
    ? ''
    : `<i class="drops">${Array.from(spell, (k) => `<i style="--color:${RECIPES[k as Element].color}"></i>`).join('')}</i>`

function board(f: Finale, order: Actor[]) {
  const pvp = f.game.mode === 'pvp'
  const enough = goal(f.game)
  const row = (a: Actor, i: number) => {
    const color = f.couch || pvp ? seatColor(f.game, a.id) : hue(a)[0]
    const pips = Array.from(
      { length: enough },
      (_, n) => `<i class="${n < a.kills ? 'on' : ''}" style="--n:${n}"></i>`,
    )
    const lead = pvp ? victor(f.game, a.id) : i === 0
    return `<tr class="${lead ? 'lead' : ''}" style="--tint:${color};--i:${i}">
      <th scope="row"><b>${a.name}</b><small>${!f.couch && a.id === f.self ? 'You · ' : !pvp && lead && a.damage ? 'MVP · ' : ''}${a.role}</small></th>
      <td class="kos">${pvp ? `<span class="pips" aria-hidden="true">${pips.join('')}</span>` : ''}<b>${a.kills}</b></td>
      <td>${a.deaths}</td><td><span data-count>${Math.round(a.damage)}</span></td>${pvp ? `<td class="won">${f.series.won(a.id)}</td>` : ''}</tr>`
  }
  return `<table class="board"><thead><tr><th scope="col">Fighter</th><th scope="col">KOs</th><th scope="col">Falls</th><th scope="col">Damage</th>${pvp ? '<th scope="col">Rounds</th>' : ''}</tr></thead>
    <tbody>${order.map(row).join('')}</tbody></table>`
}
function tally(a: Actor, recap: Recap) {
  const cells = [
    ['KOs', a.kills],
    ['Damage', Math.round(a.damage)],
    ['Biggest hit', recap.best?.value ?? 0],
  ]
  return `<dl class="tally">${cells.map(([k, v], i) => `<div style="--i:${i}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`
}
function experience({ xp, unlocks, faces }: Finale['result']) {
  const rewards = [...costs, ...faceCosts]
  const { next, fill } = progress(data.xp, rewards)
  const before = progress(data.xp - xp, rewards)
  const goal = next && (SKINS[costs.indexOf(next)]?.name ?? FACES[faceCosts.indexOf(next)] + ' eyes')
  const unlocked = [...unlocks.map((i) => SKINS[i].name), ...faces.map((i) => FACES[i] + ' eyes')]
  return `<div class="xp"><b>+${xp} XP</b><div class="track"><i style="--from:${before.next === next ? before.fill : 0};--to:${fill}"></i></div><small>${goal ? `${data.xp} / ${next} · ${goal}` : data.xp + ' XP · All unlocked'}</small></div>${
    unlocked.length ? `<p class="unlock"><b>Unlocked</b> ${unlocked.join(' · ')}</p>` : ''
  }`
}
function plate({ game: g, recap }: Finale) {
  const blow = recap.finisher(g)
  if (!blow) return ''
  const { name, color } = RECIPES[blow.spell]
  const who = (id: string) => recap.roster.find((p) => p.id === id)?.name
  const foe =
    g.actors.find((a) => a.id === blow.owner && a.kind !== 'player')?.name ??
    (g.swarm.some((a) => a.id === blow.owner) ? 'The swarm' : undefined)
  return `<div class="plate" style="--color:${color}"><small>${who(blow.owner) && blow.owner !== blow.target ? 'Final blow' : 'Knocked out by'}</small>
    <b>${foe ?? name}</b>${foe ? '' : drops(blow.spell)}</div>`
}

export function report(f: Finale, actions: string) {
  const { game: g, recap, series, self, couch, result } = f
  const order = standings(g)
  const pvp = g.mode === 'pvp'
  const how = ending(g)
  const winner = order.find((a) => a.id === g.winner)
  const practice = !!g.practiceBoss
  const [lead, tail] = pvp
    ? winner
      ? teamed(g)
        ? [CREW_NAMES[winner.crew ?? 0], 'wins']
        : [winner.name, 'wins']
      : ['Draw', '']
    : practice
      ? winner
        ? ['Swarm', 'cleared']
        : ['Overrun', '']
      : winner
        ? ['Tower', 'cleared']
        : ['Floor ' + floorOf(g.wave), 'Wave ' + waveInFloor(g.wave) + '/' + FLOOR_WAVES]
  const verdict = pvp
    ? winner && !couch
      ? victor(g, self)
        ? 'Victory'
        : 'Defeat'
      : how === 'time'
        ? 'Time up'
        : winner
          ? 'Winner'
          : 'Level'
    : practice
      ? winner
        ? 'Victory'
        : 'Defeat'
      : winner
        ? result.record
          ? 'First clear'
          : 'Victory'
        : result.record
          ? 'New best'
          : names.wipe
  const best = recap.best
  const striker = recap.roster.find((p) => p.id === best?.owner)
  return `<section${order.length > 2 ? ' class="crowd"' : ''}>
    <p class="kicker"><span>${pvp ? 'Round ' + series.round + (g.venue ? ' · ' + g.venue : '') : (practice ? 'Practice · ' : 'Horde · ') + g.difficulty}</span><b>${verdict}</b></p>
    <h1 style="--len:${Math.max(5, lead.length, tail.length)}"><span>${lead}</span> ${tail ? `<em>${tail}</em>` : ''}</h1>
    ${pvp || order.length > 1 ? board(f, order) : tally(order[0], recap)}
    ${
      tower(g) && winner
        ? '<p class="best"><b>Rook</b> · The street’s back. Even my tomatoes. Come on home.</p>'
        : how === 'forfeit'
          ? '<p class="best">Your rivals left the match.</p>'
          : best && striker && (pvp || order.length > 1)
            ? `<p class="best">Biggest hit ${drops(best.spell)} <b>${RECIPES[best.spell].name} ${best.value}</b> ${striker.name}</p>`
            : !pvp && !practice && !result.record
              ? `<p class="best">${data.cleared ? `Tower cleared <b>${data.cleared}×</b>` : `Your best is <b>${reached(Math.min(data.best, RUN_WAVES))}</b>`}</p>`
              : ''
    }
    ${deckList(g)}
    ${practice ? '' : experience(result)}
    <nav>${actions}</nav></section>${plate(f)}`
}
