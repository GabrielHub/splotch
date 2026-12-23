import { Group } from 'three'
import type { Carved } from './carved'
import { enemies } from './enemies'
import type { Game } from './model'
import { carved } from './puppets'
import { climb } from './systems/tower'
import { STAGES } from './systems/stages'
import { IN_PERSON } from './systems/bosses/maker'

// The keepers of the floors below, back for the last act. The Maker made them to
// clear the page and the team set them free of it, so each one takes a hand and
// sits on it. Only a picture: the match knows that the hands are held.
const HEIGHT = 2.5
const TAU = Math.PI * 2

export class Holders {
  readonly root = new Group()
  private cast: Carved[] = []
  private kinds: string[] = []
  private seed = -1
  private age = -1

  // Build them before they are wanted, while the page is still being turned.
  private gather(runSeed: number) {
    if (this.seed === runSeed) return
    this.clear()
    this.seed = runSeed
    // The four hardest won, which came last.
    this.kinds = climb(runSeed)
      .slice(2, 6)
      .map((place) => STAGES[place].boss)
    for (const kind of this.kinds) {
      const body = carved(kind)
      if (!body) continue
      body.standOut()
      body.root.scale.setScalar(this.size(kind))
      body.root.visible = false
      this.cast.push(body)
      this.root.add(body.root)
    }
  }
  private size(kind: string) {
    return Math.min(1.5, (HEIGHT / 2.4) * (0.8 + 0.12 * enemies[kind as keyof typeof enemies].scale))
  }

  update(dt: number, game: Game, act: number | undefined, wanted: boolean, free = 0) {
    if (wanted) this.gather(game.runSeed)
    if (act === IN_PERSON) this.age = Math.max(0, this.age) + dt
    else if (act !== undefined || !wanted) this.age = -1
    this.cast.forEach((body, i) => {
      const { root } = body
      const t = this.age - 0.25 - i * 0.28
      root.visible = this.age >= 0 && t > 0
      if (!root.visible) return
      const drop = Math.min(1, t / 0.42)
      const settle = Math.max(0, t - 0.42)
      // Down out of the dark, a bounce, and then the hand bucks under them.
      const y = 16 * (1 - drop * drop) + 1.1 * Math.abs(Math.sin(settle * 6)) * Math.exp(-settle * 3)
      const buck = 0.1 * Math.abs(Math.sin(this.age * 5.5 + i * 1.7))
      // Once the hands are gone they are left standing on the page, and jump for joy.
      const loose = Math.max(0, free - 0.5 - i * 0.12)
      const down = Math.min(1, loose / 0.5)
      const jump = down * 1.3 * Math.abs(Math.sin(loose * 5 + i * 0.9))
      root.position.set(
        (i - 1.5) * 6,
        0.95 * (1 - down * down) + y + buck * (1 - down) + jump,
        -13.1 + 3 * down,
      )
      root.rotation.set(
        0,
        0.16 * Math.sin(this.age * 1.4 + i),
        0.05 * Math.sin(this.age * 5.5 + i * TAU * 0.3),
      )
      body.animate(dt)
    })
  }

  // Late joiners and a restarted fight begin again.
  clear() {
    for (const body of this.cast) {
      this.root.remove(body.root)
      body.dispose()
    }
    this.cast = []
    this.seed = this.age = -1
  }
}
