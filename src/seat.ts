import type { RoomMode } from './protocol.ts'

// The way back to a seat in an online room, for a page that is reloading.
// `until` is when the room gives the seat away.
export type Seat = { code: string; token: string; mode: RoomMode; match: boolean; until: number }

const KEY = 'splotch-seat'

// Written only as the page goes away. A duplicated tab copies this storage,
// and a pass left there during play would let the copy take the seat.
export function keepSeat(seat?: Seat) {
  try {
    if (seat) sessionStorage.setItem(KEY, JSON.stringify(seat))
    else sessionStorage.removeItem(KEY)
  } catch {
    // Without storage a reload starts from the menu.
  }
}

export function takeSeat(): Seat | undefined {
  try {
    const saved = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    const seat = saved && JSON.parse(saved)
    if (seat && typeof seat.code === 'string' && typeof seat.token === 'string' && seat.until > Date.now())
      return seat
  } catch {
    // Unreadable storage is the same as no seat.
  }
}
