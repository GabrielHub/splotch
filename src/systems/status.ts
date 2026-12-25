import { ecs } from '../ecs/world.ts'
import { blasts, prepareFields, tickPaintPrepared } from '../combat.ts'
import { syncSubsidence } from '../collision.ts'
import { layout } from '../terrain.ts'
import type { Game, Actor, Combatant, Health, Conditions } from '../model.ts'
import { lean, LEAN } from './coins.ts'
import { MANA } from './rules.ts'

export function tickDash(a: Combatant, dt: number) {
  if (a.dash <= 0) return
  if (a.dash <= dt) {
    a.vx *= 0.28
    a.vz *= 0.28
    a.dash = 0
  } else a.dash -= dt
}

export function tickConditions(a: Health & Conditions, dt: number) {
  if (a.invuln > 0) a.invuln = a.invuln > dt ? a.invuln - dt : 0
  if (a.root > 0) a.root = a.root > dt ? a.root - dt : 0
  if (a.stun > 0) a.stun = a.stun > dt ? a.stun - dt : 0
  if (a.slow > 0) a.slow = a.slow > dt ? a.slow - dt : 0
  if (a.burn > 0) a.burn = a.burn > dt ? a.burn - dt : 0
}

// Marks fade, an opening closes and the boss grows its plating back.
export function tickWard(a: Health & Conditions, dt: number) {
  if (a.markTime! > 0 && (a.markTime! -= dt) <= 0) {
    a.markTime = 0
    a.mark = undefined
  }
  if (a.exposed! > 0) a.exposed = a.exposed! > dt ? a.exposed! - dt : 0
  if (a.rearm! > 0 && (a.rearm! -= dt) <= 0) {
    a.rearm = 0
    a.armor = a.maxArmor
  }
}

// `poor`: this stage gives nothing away. See coins.ts.
export function tickCooldowns(a: Actor, dt: number, poor = false) {
  // Recover between casts, including time spent charging the next one.
  // Waiting out a long spell's own cooldown shouldn't make it free to spam.
  if (a.cooldown > 0) a.cooldown = a.cooldown > dt ? a.cooldown - dt : 0
  else if (a.kind === 'player' && a.hp > 0) {
    const most = poor ? LEAN.floor : MANA.max
    if (a.mana < most) a.mana = Math.min(most, a.mana + dt * (poor ? LEAN.perSecond : MANA.perSecond))
  }
  if (a.dashCd > 0) a.dashCd = a.dashCd > dt ? a.dashCd - dt : 0
  if (a.aimHold > 0) a.aimHold = a.aimHold > dt ? a.aimHold - dt : 0
}

export function statuses(game: Game, dt: number) {
  const world = ecs(game)
  const bodies = world.bodies
  const affected = world.affected
  const actors = world.actors
  const prepared = game.fields.length ? prepareFields(game, world) : undefined
  const map = prepared ? layout(game) : undefined
  const sub = map ? syncSubsidence(game, map) : undefined
  const playerHasFields = prepared ? prepared.playerCount > 0 : false
  const mobHasFields = prepared ? prepared.mobCount > 0 : false

  if (bodies.length === affected.length) {
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]
      if (a.hp > 0) {
        const hasFields = a.kind === 'player' ? playerHasFields : mobHasFields
        if (hasFields || a.burn > 0 || a.fieldHeat !== undefined)
          tickPaintPrepared(game, world, a, dt, prepared, map, sub)
        if (a.dash > 0) tickDash(a, dt)
      }
      tickConditions(a, dt)
    }
  } else {
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]
      if (a.hp <= 0) continue
      const hasFields = a.kind === 'player' ? playerHasFields : mobHasFields
      if (hasFields || a.burn > 0 || a.fieldHeat !== undefined)
        tickPaintPrepared(game, world, a, dt, prepared, map, sub)
      if (a.dash > 0) tickDash(a, dt)
    }
    for (let i = 0; i < affected.length; i++) tickConditions(affected[i], dt)
  }
  // A Wick that burned down goes off once the ground has ticked everyone.
  blasts()
  const poor = lean(game)
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i]
    tickCooldowns(a, dt, poor)
    if (a.comboUntil !== undefined && game.time >= a.comboUntil) {
      a.combo = a.comboUntil = undefined
    }
  }
  if (game.mode === 'horde') {
    const monsters = world.monsters
    for (let i = 0; i < monsters.length; i++) tickWard(monsters[i], dt)
    const props = world.props
    for (let i = 0; i < props.length; i++) tickWard(props[i], dt)
  }
}
