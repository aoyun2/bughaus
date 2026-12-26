import type { Match, EndReason, MoveRecord } from './match'
import type { MatchConfig } from './config'
import type { Opening } from './start'
import type { BoardIndex, Seat, Team } from './seats'

/** Keys that start like this belong to the players someone brings to try things out alone. Their games are not kept. */
export const TEST_KEY = '0'.repeat(12)
/** A game that ended before this many moves were made is not kept. */
const MOVES_MIN = 4

/** One move of a finished game. The boards share pieces, so the order across them matters. */
export type KeptMove = [board: BoardIndex, uci: string, clock: number, donor?: string]

/** Everything about a finished game. A room gives the `key` of each player, and it is stored as a hash. */
export interface GameRecord {
  started: number
  ended: number
  config: MatchConfig
  opening: Opening
  winner: Team | null
  reason: EndReason
  moves: KeptMove[]
  players: { seat: Seat; key: string; name: string; face: number }[]
}

/** The record of a finished match, or null when it is not worth keeping. */
export function recordOf({ state }: Match, players: GameRecord['players'], ended: number): GameRecord | null {
  const { config, opening, startsAt, outcome, boards, order } = state, next = boards.map(() => 0)
  // A game that was going on when moves got their order has none for the first of them.
  if (order.length !== boards.reduce((sum, { moves }) => sum + moves.length, 0)) return null
  if (!outcome || order.length < MOVES_MIN || players.some(({ key }) => key.startsWith(TEST_KEY))) return null
  const moves = [...order].map((digit): KeptMove => {
    const board = Number(digit) as BoardIndex, { uci, clock, donor }: MoveRecord = boards[board].moves[next[board]++]
    return donor ? [board, uci, clock, donor] : [board, uci, clock]
  })
  return { started: startsAt, ended, config, opening, winner: outcome.winner, reason: outcome.reason, moves, players }
}
