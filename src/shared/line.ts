import type { Person, RoomState } from './protocol'
import { seatsFor, seatsOf, teamOf, type Seat, type Team } from './seats'

/** Who changes places before the next game: each gives a seat to someone from the line. */
export interface Swap { seat: Seat; out: Person | null; in: Person }

/**
 * Who comes in from the line after a game, first in line first. They replace, in this order, empty seats, people who
 * have left, and then players: the losing team when winners stay, or whoever has played the most games in a row
 * when everyone takes turns.
 */
export function swaps(room: RoomState): Swap[] {
  const { boards } = room.config, line = room.line.flatMap(id => room.people.find(p => p.id === id && p.online) ?? [])
  if (!line.length || room.config.turns === 'off') return []
  const at = (seat: Seat) => room.people.find(p => p.seat === seat) ?? null, winner = room.match?.outcome?.winner ?? null
  const lost = (seat: Seat) => winner !== null && teamOf(seat) !== winner, streak = (seat: Seat) => room.streaks[at(seat)?.id ?? ''] ?? 0
  const spare = seatsFor(boards).filter(seat => { const p = at(seat); return !p?.online })
  const rest = seatsFor(boards).filter(seat => !spare.includes(seat))
  const longest = [...rest].sort((a, b) => streak(b) - streak(a) || Number(lost(b)) - Number(lost(a)))
  // After a draw, the team that has played more games in a row goes out.
  const played = (team: Team) => seatsOf(team, boards).reduce((sum: number, seat) => sum + streak(seat), 0)
  const losers = seatsOf(winner === null ? (played(1) > played(0) ? 1 : 0) : winner === 0 ? 1 : 0, boards)
  const leaving = [...spare, ...(room.config.turns === 'winners' ? longest.filter(seat => losers.includes(seat)) : longest)]
  return leaving.slice(0, line.length).map((seat, i) => ({ seat, out: at(seat), in: line[i] }))
}

/** Who plays in the next game, by seat before anyone changes places. A seat nobody can take is null. */
export function nextPlayers(room: RoomState): (Person | null)[] {
  const coming = room.phase === 'over' ? swaps(room) : []
  return seatsFor(room.config.boards).map(seat => coming.find(change => change.seat === seat)?.in ?? room.people.find(p => p.seat === seat && p.online) ?? null)
}
