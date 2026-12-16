import type { Game, Input, Mode, Player } from './model.ts'

export const ROOM_KEYS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export type RoomMode = Exclude<Mode, 'training'>
export type Lobby = { code: string; mode: RoomMode; host: string; players: Player[] }
export type ClientMessage =
  | { type: 'join'; mode: RoomMode; player: Player; code?: string }
  | { type: 'input'; data: Input }
  | { type: 'start' | 'lobby' }
export type ServerMessage =
  | { type: 'lobby'; data: Lobby; self: string }
  | { type: 'state'; data: Game; first: boolean }
  | { type: 'error'; reason: string }
export function cleanName(name: string) {
  return (
    name
      .replace(/[^\p{L}\p{N} _.-]/gu, '')
      .trim()
      .slice(0, 14) || 'Rookie'
  )
}
export function send(socket: Pick<WebSocket, 'send'>, message: ClientMessage) {
  socket.send(JSON.stringify(message))
}
