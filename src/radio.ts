import {
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  Scene,
  Vector4,
  type WebGLRenderer,
} from 'three'
import { Hero } from './hero'
import { isBoss, type BossKind } from './enemies'
import { Guardian } from './guardian'
import { FOUR_BOOST, PAIR_BOOST, REACTION_BOOST, SUMMON_DAMAGE } from './combat'
import { chapterOf, chapters, defenses } from './tutorial'
import type { Game } from './model'

const crew = {
  Rook: { role: 'warrior', skin: 1, avatar: 1, face: 1, gear: 1, accessory: 1 },
  Pulse: { role: 'mage', skin: 0, avatar: 0, face: 0, gear: 0, accessory: 0 },
  Jinx: { role: 'ranger', skin: 2, avatar: 2, face: 0, gear: 2, accessory: 1 },
}
type Speaker = keyof typeof crew
const portraits = new Map<Speaker | BossKind, string>()

// Capture each shipped model once, just before the arena draws over it.
export function radioPortraits(renderer: WebGLRenderer) {
  for (const name of Object.keys(crew) as Speaker[]) portrait(renderer, name)
}

export function portrait(renderer: WebGLRenderer, name: Speaker | BossKind) {
  const cached = portraits.get(name)
  if (cached) return cached
  const boss = isBoss(name)
  const scene = new Scene()
  const r = boss ? 1.45 : 0.72
  const camera = new OrthographicCamera(-r, r, r, -r, 0.1, 10)
  camera.position.set(0, boss ? 1.15 : 1.37, 4)
  const key = new DirectionalLight(0xfff8ed, 2.3)
  key.position.set(-3, 5, 5)
  scene.add(key, new HemisphereLight(0xffffff, 0xe8dbe6, 1.6))
  const canvas = document.createElement('canvas')
  const size =
    (canvas.width =
    canvas.height =
      Math.min(boss ? 960 : 256, renderer.domElement.width, renderer.domElement.height))
  const old = renderer.getViewport(new Vector4())
  renderer.setViewport(0, 0, size / renderer.getPixelRatio(), size / renderer.getPixelRatio())
  const hero = boss ? new Guardian(name) : new Hero(crew[name])
  try {
    if (hero instanceof Guardian) hero.portrait()
    else {
      hero.root.rotation.y = name === 'Pulse' ? -0.26 : 0.34
      hero.animate(0.05, { menu: true })
    }
    scene.add(hero.root)
    renderer.render(scene, camera)
    canvas
      .getContext('2d')!
      .drawImage(renderer.domElement, 0, renderer.domElement.height - size, size, size, 0, 0, size, size)
    const url = canvas.toDataURL()
    portraits.set(name, url)
    return url
  } finally {
    hero.dispose()
    renderer.setViewport(old)
  }
}

type Exchange = { lines: [Speaker, string][]; tip: string }
function exchange(g: Game): Exchange {
  const t = g.tutorial!
  const [base, bonus] = SUMMON_DAMAGE[g.actors[0].role].heavy
  const pair = Math.round(100 * (PAIR_BOOST - 1))
  const fourth = Math.round(100 * (FOUR_BOOST - 1))
  switch (chapters[chapterOf(t.stage)].stages[0]) {
    case 'move':
      return {
        lines: [
          [
            'Rook',
            'Pulse? The river just turned white. I can hear people pounding on the other side of the floodgate. Stay behind me.',
          ],
          ['Pulse', 'You’re on the wrong side of the gate, Rook. Talk me through it. I’ve still got Water.'],
        ],
        tip: 'Start by moving around the Sentinel. Practice two dashes, then land two light Water hits. The Sentinel won’t fight back.',
      }
    case 'steam':
      return {
        lines: [
          [
            'Pulse',
            `Water hit for ${t.hits.water}. The pump’s still cold. Hang on. Why is my other hand glowing red?`,
          ],
          [
            'Rook',
            'That’s Fire. Nobody gets two colors. Try them together. If the pump rattles, stand clear.',
          ],
        ],
        tip: `Mix Water and Fire before casting for wide Steam. Two slots give this hit +${pair}% base damage. Then cast Water and Fire separately to boil a wet target.`,
      }
    case 'crossing':
      return {
        lines: [
          [
            'Rook',
            `Steam hit for ${t.hits.steam}. You got the pump turning! The footbridge needs ${defenses.crossing} seconds to rise.`,
          ],
          ['Pulse', 'I’ll keep the Smudges busy. You get those people onto the bridge.'],
        ],
        tip: `When two rush together, use Steam. Against one, push it away with Water, then tap Fire while it’s wet. Reactions add ${Math.round(100 * (REACTION_BOOST - 1))}% to the second hit. Clear the survivors after the clock runs out.`,
      }
    case 'storm':
      return {
        lines: [
          [
            'Jinx',
            'You boiled the river. Nice. Any chance you could switch the lights on too? I found a Spark relay under the bridge.',
          ],
          ['Pulse', 'Jinx? Rook said the lab was empty. How long have you been down there?'],
          ['Jinx', 'Long enough to know a wet boot conducts beautifully. Try it on the three Sentinels.'],
        ],
        tip: 'For speed, circle a pack and tap light Storm (Water + Spark). It stuns and can jump between enemies. For a longer chain, hit with Water first and cast Spark into the pool. Your first follow-up runs in slow motion.',
      }
    case 'bloom':
      return {
        lines: [
          ['Rook', 'You’re hurt. Take my Growth seed. I was saving it for the kitchen garden.'],
          ['Pulse', 'You hate gardening.'],
          ['Rook', 'I like having people around to complain about it. Plant it at your feet.'],
        ],
        tip: 'Heal with Water + Growth. Stay in Bloom for more health. Then root a pursuer with double Growth and follow with Fire for Wildfire. You can practice this on the Sentinel.',
      }
    case 'rescue':
      return {
        lines: [
          ['Jinx', 'The lift is coming up with the last crew. I can see a Pouncer clinging to the cables.'],
          ['Rook', 'They freeze when it jumps. Give them a way through. I’ll meet the lift.'],
        ],
        tip: `Hold for ${defenses.rescue} seconds. Storm stops a pack. Bramble interrupts a Pouncer’s leap. When hurt, dodge clear and use Bloom. Practice one choice at a time.`,
      }
    case 'meteor':
      return {
        lines: [
          ['Pulse', 'I can’t get three buttons in while that thing’s in the air.'],
          [
            'Rook',
            'Then load them before it jumps. Watch the mark, dash out, and charge while it catches its breath.',
          ],
        ],
        tip: `For power, load Fire + Fire + Spark for Meteor. A full heavy charge raises your rock’s base damage from ${base} to ${base + bonus}. Edges hit softer.${g.actors[0].role === 'warrior' ? '' : ' In regular battles, stay clear of your own blast.'} Practice twice, dodge two leaps, then fight back.`,
      }
    case 'backfire':
      return {
        lines: [
          [
            'Jinx',
            'Found a warning on the lab wall. “Two pairs? Clear!” Someone tried two Fire and two Spark.',
          ],
          ['Pulse', 'How do you know?'],
          ['Jinx', 'That’s where the wall ends. Try loading it here. Just keep your finger off the trigger.'],
        ],
        tip: `Two pairs spoil each other: Water douses Fire, Spark shocks wet hands, Fire and Spark blow up. Three colors make Mud. Pick one main color and add one other. Only all four together work: Supernova pulls a pack in. Four slots add ${fourth}% base summon power and a longer cooldown.`,
      }
    case 'duel':
      return {
        lines: [
          [
            'Rook',
            'Last time I shut the gate at the bell. I still hear the knocking. I’m keeping it open this time.',
          ],
          ['Pulse', 'I’ll take one side. You take the other. We count everyone through together.'],
          ['Rook', 'Your call, Pulse. Which side do you want?'],
        ],
        tip: `Hold for ${defenses.duel} seconds and clear the gate. The bridge draws packs. The pump draws heavy Blots. You can use every spell on either side.`,
      }
  }
}

export function radio(g: Game) {
  const t = g.tutorial!
  const index = chapterOf(t.stage)
  const scene = exchange(g)
  return `<div class="transmission">
    <header>Waterworks · ${index + 1} / ${chapters.length}</header>
    <h2>${chapters[index].title}</h2>
    ${scene.lines.map(([name, line]) => `<div class="voice ${name}"><img src="${portraits.get(name)}" alt=""><p><b>${name}</b>${line}</p></div>`).join('')}
    <p class="field-tip">${scene.tip}</p>
    </div>`
}
