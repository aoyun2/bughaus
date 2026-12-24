import type { Person, RoomState } from './protocol'
import { SEATS, seatsOf, teamOf, type Seat } from './seats'

/** Who changes places before the next game: each pair gives a seat to someone from the line. */
export interface Swap { seat: Seat; out: Person | null; in: Person }

/**
 * Who comes in from the line after a game, first in line first. They replace, in this order, empty seats, people who
 * have left, bots, and then players: the losing pair when winners stay, or whoever has played the most games in a row
 * when everyone takes turns.
 */
export function swaps(room: RoomState): Swap[] {
  const line = room.line.flatMap(id => room.people.find(p => p.id === id && p.online) ?? [])
  if (!line.length || room.config.turns === 'off') return []
  const at = (seat: Seat) => room.people.find(p => p.seat === seat) ?? null, winner = room.match?.outcome?.winner ?? null
  const lost = (seat: Seat) => winner !== null && teamOf(seat) !== winner, streak = (seat: Seat) => room.streaks[at(seat)?.id ?? ''] ?? 0
  const spare = SEATS.filter(seat => { const p = at(seat); return !p || !p.online || p.bot })
  const rest = SEATS.filter(seat => !spare.includes(seat))
  const longest = [...rest].sort((a, b) => streak(b) - streak(a) || Number(lost(b)) - Number(lost(a)))
  // After a draw, the pair that has played more games in a row goes out.
  const pair = seatsOf(winner === null ? (streak(1) + streak(2) > streak(0) + streak(3) ? 1 : 0) : winner === 0 ? 1 : 0)
  const leaving = [...spare, ...(room.config.turns === 'winners' ? longest.filter(seat => pair.includes(seat)) : longest)]
  return leaving.slice(0, line.length).map((seat, i) => ({ seat, out: at(seat), in: line[i] }))
}
