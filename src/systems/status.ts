import { ecs } from '../ecs/world.ts'
import { tickPaint } from '../combat.ts'
import type { Game, Actor, Combatant, Health, Conditions } from '../model.ts'

export function tickDash(a: Combatant, dt: number) {
  if (a.dash > 0 && a.dash <= dt) {
    a.vx *= 0.28
    a.vz *= 0.28
  }
  a.dash = Math.max(0, a.dash - dt)
}

export function tickConditions(a: Health & Conditions, dt: number) {
  if (a.invuln > 0) a.invuln = Math.max(0, a.invuln - dt)
  if (a.root > 0) a.root = Math.max(0, a.root - dt)
  if (a.stun > 0) a.stun = Math.max(0, a.stun - dt)
  if (a.slow > 0) a.slow = Math.max(0, a.slow - dt)
  if (a.burn > 0) a.burn = Math.max(0, a.burn - dt)
}

export function tickCooldowns(a: Actor, dt: number) {
  for (const k of ['cooldown', 'dashCd', 'aimHold'] as const) a[k] = Math.max(0, a[k] - dt)
}

export function statuses(game: Game, dt: number) {
  const world = ecs(game)
  for (const a of world.bodies) {
    if (a.hp <= 0) continue
    if (game.fields.length || a.burn > 0 || a.fieldHeat) tickPaint(game, a, dt)
    tickDash(a, dt)
  }
  for (const a of world.affected) tickConditions(a, dt)
  for (const a of world.actors) tickCooldowns(a, dt)
}
