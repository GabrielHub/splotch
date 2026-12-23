// Lab entries for the chests: open them now, or take a card straight away.
import { CARD_IDS, type CardId } from '../systems/cards.ts'
import { openDraft } from '../systems/chests.ts'
import { takeCard } from '../systems/match.ts'
import { RUN_WAVES, isBossWave } from '../systems/tower.ts'
import { registerLab } from './registry.ts'
import { bossWaveOf, jump } from './sim.ts'

const modes = ['horde'] as const

registerLab(
  {
    id: 'cards.draft',
    group: 'Cards',
    label: 'Open this floor’s chests',
    modes,
    run: (lab) =>
      lab.act((game) => {
        if (bossWaveOf(game.wave) >= RUN_WAVES) throw new Error('The top floor has no chests')
        // Stand on the cleared boss wave, so the climb leads to the next floor.
        const wave = isBossWave(game.wave) ? game.wave : bossWaveOf(game.wave)
        jump(game, wave)
        game.wave = wave
        openDraft(game)
      }),
  },
  {
    id: 'cards.take',
    group: 'Cards',
    label: 'Take card',
    modes,
    args: [{ type: 'choice', label: 'card', options: () => CARD_IDS }],
    run: (lab, [card]) =>
      lab.act((game) => {
        if (!CARD_IDS.includes(card as CardId)) throw new Error('Unknown card: ' + card)
        takeCard(game, card as CardId)
      }),
  },
)
