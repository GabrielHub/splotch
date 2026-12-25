import { movement, label } from './bindings'
import { distance } from './collision'
import { ball } from './menu'
import { RECIPES, loaded, type Element, type Game } from './model'
import {
  chapterOf,
  chapters,
  chains,
  defenses,
  isChain,
  isDefense,
  lessonReach,
  requestedSpell,
  tutorialSpeed,
} from './tutorial'

export function lessonMarkup(g: Game, pad: boolean, touch: boolean) {
  const t = g.tutorial!
  const { stage, feedback, pending, count } = t
  const [me, foe] = g.actors
  const warrior = me.role === 'warrior'
  const move = touch ? 'Drag the left stick' : pad ? 'Move with the left stick' : 'Move with ' + movement()
  const light = touch ? 'Light' : pad ? 'LT' : 'left click'
  const heavy = touch ? 'Heavy' : pad ? 'RT' : 'right click'
  const clear = touch ? 'Clear' : pad ? 'LB' : label('clear')
  const dash = touch ? 'Dash' : pad ? 'RB' : label('dash')
  const aim = touch ? 'Tap for auto-aim' : pad ? 'Release RS for auto-aim' : 'Point at its feet'
  const mix = loaded(me)
  const nova = stage === 'nova'
  const finish = nova && count > 0
  const link = finish ? 3 : t.primedUntil ? 2 : 1
  const chapter = chapterOf(stage)
  const keys = (code: string) => Array.from(code, (k) => ball(k as Element, pad)).join('')
  function strip(title: string, task: string, hint: string, code = '', warning = false) {
    return `<div class="brief${warning ? ' warning' : ''}" data-stage="${stage}" data-count="${Math.floor(count)}" data-link="${link}"><div class="objective">
      <b class="index">${chapter + 1} / ${chapters.length}</b>
      <strong>${title}</strong>${code ? `<span class="keys">${keys(code)}</span>` : ''}
      <span class="task">${task}</span></div><div class="hint">${hint}</div>${t.primedUntil ? '<div class="link-time"><i id="linkBar"></i></div>' : ''}</div>`
  }
  if (t.completeFor !== undefined) {
    const recap = isChain(stage)
      ? nova
        ? 'Supernova landed'
        : RECIPES[chains[stage][2]].name + ' chain landed'
      : isDefense(stage)
        ? count + ' KOs · All clear'
        : stage === 'water'
          ? 'Water · ' + t.hits.water + ' damage'
          : 'Pouncer down'
    return strip(chapters[chapter].title, 'Complete', recap)
  }
  if (stage === 'move')
    return strip(
      'Footwork',
      move + ` · ${Math.floor(count)} / 12 m`,
      'Circle the Sentinel. Change direction before you reach the edge.',
    )
  if (stage === 'dash')
    return strip(
      'Dash',
      me.dashCd > 0 ? 'Wait for the circle to fill' : `Move sideways + ${dash} · ${count} / 2`,
      count
        ? 'Change direction and dash again. Save this escape for a landing mark.'
        : 'Dash to dodge hits. The circle beside your HP turns yellow when you can dash again.',
    )
  if (RECIPES[mix].dud)
    return strip(
      RECIPES[mix].name,
      `${clear} to clear before casting`,
      RECIPES[mix].effect + '. Clear to keep your mana.',
      me.queue.join(''),
      true,
    )
  const leap = g.actors.some((a) => a.kind === 'pouncer' && a.windup > 0)
  const dodge = me.dashCd > 0 ? 'Run out of the mark' : `Dash sideways · ${dash}`
  if (stage === 'dodge')
    return strip(
      `Evade · ${count} / 2`,
      leap ? (t.dodging ? 'Keep running!' : dodge) : 'Wait for the landing mark',
      feedback === 'late'
        ? 'Still in reach. Hold a direction through the dash and keep running until it lands.'
        : t.dodging
          ? 'Keep moving away from the mark until it lands.'
          : 'Casting is off. Dash when the mark appears and keep steering until the Pouncer lands.',
      '',
      leap,
    )
  if (stage === 'counter')
    return strip(
      'Counter',
      leap ? dodge : 'Defeat the Pouncer',
      warrior
        ? `Close in after it lands. Spin with heavy Meteor ${keys('bby')} or tap Storm ${keys('xy')}.`
        : `Load Meteor ${keys('bby')} before the leap. Charge after it lands, or tap Storm ${keys('xy')}.`,
      '',
      leap,
    )
  if (isDefense(stage)) {
    const left = Math.ceil(defenses[stage] - t.elapsed)
    const title = left > 0 ? `Hold · ${left}s` : 'Clear the gate'
    const task = leap
      ? dodge
      : left > 0
        ? `Fight off the wave · ${count} KOs`
        : `Defeat the last ${g.actors.length - 1}`
    const hint =
      stage === 'crossing'
        ? `Push with Water ${keys('x')}, then cast Fire ${keys('b')}. Mix both for wide Steam.`
        : me.hp < me.maxHp * 0.45
          ? `Make space, then use Bloom ${keys('xa')} at your feet. Your last HP is safe here.`
          : stage === 'rescue'
            ? `Stun a pack with Storm ${keys('xy')}. Root a Pouncer with Bramble ${keys('aa')}.`
            : t.route === 'crowd'
              ? `Cast Water ${keys('x')}, then Fire ${keys('b')}. Follow Steam with ${keys('ya')} + ${heavy} for Supernova.`
              : `Load Meteor ${keys('bby')} early. Dodge a heavy swing, then charge while the Blot recovers.`
    return strip(title, task, hint, '', leap)
  }
  const trap = stage === 'backfire'
  const code = trap ? 'bya' : requestedSpell(t)!
  const remaining = code.split('')
  const wrong = me.queue.some((k) => {
    const i = remaining.indexOf(k)
    if (i < 0) return true
    remaining.splice(i, 1)
    return false
  })
  const heavyCast = stage === 'meteor' || finish
  const chain = isChain(stage)
  const repeat = stage !== 'bloom' && !trap
  const title = nova
    ? `Supernova · ${link}/3`
    : (trap ? 'Spot the trap' : chain ? RECIPES[chains[stage][2]].name + ' chain' : RECIPES[code].name) +
      (repeat ? ` · ${count}/2` : '')
  const far =
    stage !== 'bloom' &&
    !trap &&
    !g.actors.slice(1).some((a) => a.hp > 0 && distance(me, a) < lessonReach(me.role, stage, finish))
  let task = trap
    ? 'Load Fire, Spark and Growth. Don’t cast!'
    : `Load ${Array.from(code, (c) => RECIPES[c as Element].name).join(' + ')}`
  if (far && !me.attack && !pending) task = 'Move closer to the Sentinel'
  if (wrong) task = `${clear} to clear · try again`
  else if (trap && me.attack) task = `${clear} to cancel the charge`
  else if (!remaining.length) {
    if (me.attack && me.attack !== (heavyCast ? 'heavy' : 'light'))
      task = `${clear} to cancel · use ${heavyCast ? heavy : light}`
    else if (far) task = 'Move closer to the Sentinel'
    else if (finish) task = me.attack ? `Release ${heavy} now` : `Tap ${heavy} for Supernova`
    else if (heavyCast) task = me.charge === 1 ? `Release ${heavy} now` : `Hold ${heavy} until full`
    else
      task = me.attack
        ? `Release ${light}`
        : stage === 'bloom'
          ? `Tap ${light} to heal`
          : `Hit the target · tap ${light}`
  }
  let hint: string
  if (nova) {
    hint = finish
      ? `Steam opened a combo! Use ${heavy} with Spark + Growth on your next cast before time runs out.`
      : t.primedUntil
        ? 'Cast Fire on the wet target to trigger Steam. Then load the other two colors.'
        : `Tap ${light} with Water, then cast Fire separately on the same spot to start a combo.`
  } else if (chain) {
    const [first, second, result] = chains[stage]
    const speed = count ? 'Battle speed' : 'Slow practice'
    const effect = stage === 'wildfire' ? 'green patch' : 'wet target'
    hint = t.primedUntil
      ? `${tutorialSpeed(t) < 1 ? 'Slow motion' : 'Act now'} · Cast ${RECIPES[second].name} on the ${effect} for ${RECIPES[result].name}.`
      : `${speed} · Tap ${light} twice, once with ${RECIPES[first].name} ${keys(first)}, then with ${RECIPES[second].name} ${keys(second)}. Aim at the same target.`
  } else {
    hint = {
      water: count
        ? `Water hit for ${t.hits.water}. Load it again. The blue mana bar refills between casts.`
        : `${aim}. Water pushes and slows. ${warrior ? 'Get close for a sweep.' : 'Keep a clear line.'}`,
      steam: count
        ? `Steam hit for ${t.hits.steam}, Water for ${t.hits.water}. Charge and distance affect the numbers. Reverse the order if you like.`
        : `${aim}. Press both colors before casting. Steam pushes a wider area.`,
      storm: `Keep moving. A light ${warrior ? 'sweep' : 'beam'} stuns and jumps to nearby enemies. A long charge slows you down.`,
      bloom: warrior
        ? 'Cast beside yourself to heal. Stay in the green patch to recover more.'
        : touch || pad
          ? 'Use auto-aim to heal yourself. Stay on the green patch.'
          : 'Point at your own feet. Stay in the green patch for more healing.',
      meteor: warrior
        ? 'Spin beside the Sentinel. The rock falls where you release.'
        : `${aim}. ${me.role === 'ranger' ? 'The volley hits first. The rock must land too.' : 'Hit the center of the mark for maximum damage.'}`,
      backfire: 'Three colors spoil the mix. Clear it and start again. Four slots take one color only.',
    }[stage]
  }
  if (feedback === 'dud') hint = 'That mix failed. Use at most two colors, or just one in four slots.'
  if (feedback === 'short') hint = 'Too early. Hold until the charge bar fills, then release.'
  if (feedback === 'wrong')
    hint = `Cast ${finish ? 'Supernova' : RECIPES[code].name} with ${heavyCast ? heavy : light}. Each cast empties your mix.`
  if (feedback === 'dry')
    hint = nova
      ? `Start again with Water, then Fire. Use ${heavy} with Spark + Growth as soon as Steam erupts.`
      : 'The link broke. Start with the first cast again and follow up while the patch is fresh.'
  if (feedback === 'miss')
    hint =
      stage === 'bloom'
        ? 'Cast the green patch under your own feet.'
        : warrior
          ? 'Missed. Get beside the Sentinel before releasing.'
          : far
            ? 'Missed. The Sentinel is out of reach. Move closer.'
            : `Missed. ${aim}. Keep a clear line to the Sentinel.`
  if (pending && !me.queue.length) task = heavyCast ? 'Watch the landing mark' : 'Watch the hit'
  if (pending && finish) hint = 'Watch Supernova pull the cluster together before the blast.'
  if (foe && foe.hp <= 0 && g.actors.length === 2) task = 'Sentinel reforming…'
  return strip(title, task, hint, code)
}
