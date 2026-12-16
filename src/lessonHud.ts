import { PAIR_BOOST, SUMMON_DAMAGE } from './combat'
import { distance } from './collision'
import { ball } from './menu'
import { RECIPES, recipe, type Element, type Game } from './model'
import { drills, lessons } from './tutorial'

export function lessonMarkup(g: Game, pad: boolean, touch: boolean) {
  const { stage, hits, feedback, pending } = g.tutorial!
  const [me, foe] = g.actors
  const warrior = me.role === 'warrior'
  const move = touch ? 'Drag the left stick' : pad ? 'Move with the left stick' : 'Move with WASD'
  const light = touch ? 'Light' : pad ? 'LT' : 'left click'
  const heavy = touch ? 'Heavy' : pad ? 'RT' : 'right click'
  const clear = touch ? 'Clear' : pad ? 'LB' : 'Shift'
  const dash = touch ? 'Dash' : pad ? 'RB' : 'Space'
  const aim = touch ? 'Tap for auto-aim' : pad ? 'Release RS for auto-aim' : 'Point at its feet'
  const mix = recipe(me.queue)
  const dud = RECIPES[mix].dud
  const [base, bonus] = SUMMON_DAMAGE[me.role].heavy
  const pair = Math.round((PAIR_BOOST - 1) * 100)
  function strip(title: string, task: string, hint: string, code = '', warning = false) {
    const keys = Array.from(code, (k) => ball(k as Element, pad)).join('')
    return `<div class="brief${warning ? ' warning' : ''}" data-stage="${stage}"><div class="objective">
      <b class="index">${lessons.indexOf(stage) + 1} / ${lessons.length}</b>
      <strong>${title}</strong>${keys ? `<span class="keys">${keys}</span>` : ''}
      <span class="task">${task}</span></div><div class="hint">${hint}</div></div>`
  }
  if (stage === 'move')
    return strip(
      'First Whiteout',
      move,
      '<b>Rook</b> “The Waterworks went white. Get to the gate. Stay behind me.”',
    )
  if (stage === 'dash')
    return strip(
      'Dash',
      `Move sideways + ${dash}`,
      'Dodge through danger. The blue bar refills in 1.4 seconds.',
    )
  if (dud)
    return strip(
      'Backfire',
      `${clear} to clear before casting`,
      'Two pairs? Clear! Any order backfires. In battle, expect 5–8 HP loss, recoil and a stun.',
      mix,
      true,
    )
  if (stage === 'duel') {
    const danger = me.dashCd > 0 ? 'Run out of the circle' : `Dash sideways · ${dash}`
    const warning = foe.windup > 0
    return strip(
      'Pouncer',
      warning ? danger : 'Defeat it with any mix',
      warning
        ? 'Leave the landing circle. Charge Meteor once it lands.'
        : foe.casts === 0
          ? '<b>Rook</b> “You take the lead. I’ll get the others out.”'
          : `Tap Storm ${ball('x', pad)}${ball('y', pad)} for speed. Charge Meteor ${ball('b', pad)}${ball('b', pad)}${ball('y', pad)} for power.`,
      '',
      warning,
    )
  }
  const trap = stage === 'backfire'
  const code = trap ? 'xxbb' : drills[stage]
  const remaining = code.split('')
  const wrong = me.queue.some((k) => {
    const index = remaining.indexOf(k)
    if (index < 0) return true
    remaining.splice(index, 1)
    return false
  })
  const title = trap ? 'Spot the trap' : RECIPES[code].name
  const power = stage === 'meteor'
  let task = trap
    ? 'Load two pairs. Don’t cast!'
    : {
        water: 'Load Water',
        steam: 'Mix Water + Fire',
        storm: 'Mix Water + Spark',
        meteor: 'Mix Fire + Fire + Spark',
      }[stage]
  let hint = {
    water: '<b>Pulse</b> “My Water still works. Let me try the Sentinel.”',
    steam: `Water hit for ${hits.water}. Two inputs give Steam +${pair}% base damage and a wider hit. Any order.`,
    storm: `<b>Rook</b> “Steam? Nobody can hold two colors!” · ${hits.steam} damage`,
    meteor: `Storm hit for ${hits.storm}. Three inputs add a delayed hit. Charge heavy for power · ${base} → ${base + bonus} base.`,
    backfire: `<b>Jinx</b> “${hits.meteor} on the drop! Two pairs on the old lab wall. Well, half a wall.”`,
  }[stage]
  if (wrong) task = `${clear} to clear · try again`
  else if (trap) {
    if (me.attack) task = `${clear} to cancel the charge`
    else if (me.queue.length) hint = 'Two pairs? Clear! After a double, stop at three or add a third color.'
  } else if (!remaining.length) {
    const far = distance(me, foe) > (warrior ? (power ? 3.2 : 2.9) : 11)
    if (me.attack && me.attack !== (power ? 'heavy' : 'light'))
      task = `${clear} to cancel · use ${power ? heavy : light}`
    else if (far) task = 'Move closer to the Sentinel'
    else if (power) task = me.charge === 1 ? `Release ${heavy} now` : `Hold ${heavy} until full`
    else task = me.attack ? `Release ${light}` : `Hit the Sentinel · tap ${light}`
    hint = {
      water: `${aim}. Water pushes and slows.`,
      steam: `${aim}. Compare this hit with Water’s ${hits.water}. Charge and distance affect damage.`,
      storm: `Keep moving. A quick ${warrior ? 'sweep' : 'beam'} stuns. Tap instead of holding to stay mobile.`,
      meteor: warrior
        ? 'Spin beside it. The rock lands where you release.'
        : `${aim}. ${me.role === 'ranger' ? 'The volley hits first, then the rock.' : 'Aim for the center. The edges deal less.'}`,
    }[stage]
  }
  if (feedback === 'dud') hint = 'That kick is Backfire. Two pairs? Clear!'
  if (feedback === 'short') hint = 'Too early. Hold until the charge bar fills, then release.'
  if (feedback === 'wrong') hint = `Try ${title} with ${power ? heavy : light}. Casting empties your mix.`
  if (feedback === 'miss')
    hint = warrior
      ? 'Missed. Get right beside the Sentinel before releasing.'
      : `Missed. ${aim}. Keep a clear line to the Sentinel.`
  if (!trap && pending && !me.queue.length) task = power ? 'Watch the landing circle' : 'Watch the hit'
  if (!trap && foe.hp <= 0) task = 'Sentinel reforming…'
  return strip(title, task, hint, code)
}
