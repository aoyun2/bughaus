import { Crazyhouse } from 'chessops/variant'
import { parseFen } from 'chessops/fen'
import { makeSan } from 'chessops/san'
import { isDrop, parseUci } from 'chessops'
import type { MatchState } from '../shared/match'
import type { BoardIndex } from '../shared/seats'
import { startFen } from '../shared/start'

/** One board's moves as they are written down. Pieces to drop come from the other board, so the reserve is filled as needed. */
export function sanMoves(match: MatchState, board: BoardIndex): string[] {
  const pos = parseFen(startFen(match.opening)).chain(setup => Crazyhouse.fromSetup(setup)).unwrap(), { moves, outcome, given } = match.boards[board]
  return moves.map(({ uci, donor }, i) => {
    for (const { square, ply } of given) if (ply === i) pos.board.take(square)
    const move = parseUci(uci)!
    if (isDrop(move)) pos.pockets![pos.turn][move.role as 'pawn']++
    // A dropped piece may still block, so only the match knows whether a check was mate.
    const san = makeSan(pos, move).replace('#', '+'), mate = outcome?.reason === 'mate' && i === moves.length - 1
    pos.play(move)
    return (mate ? san.replace(/\+?$/, '#') : san) + (donor ? ` (${donor})` : '')
  })
}
