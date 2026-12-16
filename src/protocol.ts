import type { Game, Input, Mode, Player, Difficulty } from './model.ts'

export const ROOM_KEYS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export type RoomMode = Exclude<Mode, 'training'>
export type Lobby = { code: string; mode: RoomMode; difficulty: Difficulty; host: string; players: Player[] }
export type ClientMessage =
  | { type: 'join'; mode: RoomMode; difficulty?: Difficulty; player: Player; code?: string; token?: string }
  | { type: 'input'; data: Input; seq?: number }
  | { type: 'start' | 'lobby' }
export type ServerMessage =
  | { type: 'lobby'; data: Lobby; self: string; token: string }
  | { type: 'state'; data: Game; first: boolean; ack: Record<string, { seq: number; held: number }> }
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
