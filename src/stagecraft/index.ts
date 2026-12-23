// Which entrance and death each boss has, and the one stage they share.
import type { BossKind } from '../enemies'
import type { Staging } from './stage'
import { gutter } from './gutter'
import { bellows } from './bellows'
import { dollop } from './dollop'
import { hellbox } from './hellbox'
import { hush } from './hush'
import { kingpin } from './kingpin'
import { lampblack } from './lampblack'
import { maker } from './maker'
import { monolith } from './monolith'
import { piggy } from './piggy'
import { thicket } from './thicket'
import { undertow } from './undertow'
import { verdict } from './verdict'

export { Stage, type Act, type Body } from './stage'
export type { Cue } from './cues'
export const STAGINGS: Record<BossKind, Staging> = {
  monolith,
  undertow,
  thicket,
  kingpin,
  hellbox,
  hush,
  verdict,
  gutter,
  dollop,
  lampblack,
  maker,
  bellows,
  piggy,
}
