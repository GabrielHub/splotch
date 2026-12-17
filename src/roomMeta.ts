// Lightweight room/profile helpers kept separate from protocol.ts so the home
// menu does not eagerly pull in binary codecs or simulation definitions.
export const ROOM_KEYS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function cleanName(name: string) {
  return (
    name
      .replace(/[^\p{L}\p{N} _.-]/gu, '')
      .trim()
      .slice(0, 14) || 'Rookie'
  )
}
