import { BughouseBoard, isDrop, makeSquare, POCKET_ROLES, PROMOTIONS, type PocketRole } from '../../shared/board'
import type { Match, MoveRequest } from '../../shared/match'
import type { BotLevel } from '../../shared/protocol'
import { boardOf, colorOf, type Seat } from '../../shared/seats'
import type { Engine } from './Engine'
import { chance, type Line } from './grade'

/** `nodes` is how far a bot looks; `slack` is how much winning chance it may give away when choosing among moves. */
const LEVELS: Record<BotLevel, { nodes: number; lines: number; slack: number }> = {
  1: { nodes: 150, lines: 8, slack: .3 },
  2: { nodes: 700, lines: 6, slack: .16 },
  3: { nodes: 4_000, lines: 4, slack: .07 },
  4: { nodes: 25_000, lines: 2, slack: .02 },
  5: { nodes: 140_000, lines: 1, slack: 0 },
}

function pick(lines: Line[], slack: number): Line[] {
  if (!lines.length) return []
  const best = chance(lines[0].score), close = lines.filter(line => best - chance(line.score) <= slack)
  const chosen = close[Math.floor(Math.random() * close.length)]
  return [chosen, ...lines.filter(line => line !== chosen)]
}

/** Every legal move in this room, for when the engine's choices break a house rule or the engine cannot run. */
function* allMoves(match: Match, seat: Seat): Generator<MoveRequest> {
  const index = boardOf(seat), board = match.boards[index], rules = match.rules(index)
  const pieces = [...board.pieces()].filter(([, piece]) => piece.color === colorOf(seat)).sort(() => Math.random() - .5)
  for (const [from] of pieces) for (const to of board.dests(from)) {
    if (board.isPromotion(from, to)) { for (const role of PROMOTIONS) yield* promotions(match, seat, BughouseBoard.formatMove({ from, to, promotion: role }), role) }
    else yield { uci: BughouseBoard.formatMove({ from, to }) }
  }
  for (const role of POCKET_ROLES) for (const to of board.drops(role, rules)) yield { uci: BughouseBoard.formatMove({ role, to }) }
}

function* promotions(match: Match, seat: Seat, uci: string, role: PocketRole): Generator<MoveRequest> {
  if (match.config.promotion === 'free') yield { uci }
  else for (const donor of match.donors(seat)) if (donor.role === role) yield { uci, donor: makeSquare(donor.square) }
}

function firstLegal(match: Match, seat: Seat, requests: Iterable<MoveRequest>): MoveRequest | null {
  for (const request of requests) if (match.parse(seat, request)) return request
  return null
}

/** Chooses a bot's move, or null when it has none and must wait for a piece. */
export async function chooseMove(engine: Engine, match: Match, seat: Seat, level: BotLevel): Promise<MoveRequest | null> {
  const board = match.boards[boardOf(seat)]
  if (!board.hasLegalMove(match.rules(boardOf(seat)))) return null
  const { nodes, lines, slack } = LEVELS[level]
  const found = await engine.search({ fen: board.fen, chess960: match.config.start === 'chess960', nodes, lines, fresh: false })
  const wanted = pick(found, slack).flatMap(line => {
    const move = BughouseBoard.parseMove(line.move)
    return !move || isDrop(move) || !move.promotion ? [{ uci: line.move }] : [...promotions(match, seat, line.move, move.promotion as PocketRole)]
  })
  return firstLegal(match, seat, wanted) ?? firstLegal(match, seat, allMoves(match, seat))
}

/** Time a bot takes over a move, in ms: longer with more on its clock, and brisk when short. */
export function thinkingTime(clock: number, ply: number): number {
  const pace = clock > 60_000 ? 1500 : clock > 20_000 ? 800 : clock > 6_000 ? 350 : 120
  return pace * (.35 + Math.random() * 1.1) * (ply < 6 ? .6 : 1)
}
