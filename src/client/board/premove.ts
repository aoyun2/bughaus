import { bishopAttacks, kingAttacks, knightAttacks, queenAttacks, rookAttacks, SquareSet } from 'chessops'
import type { BughouseBoard, PocketRole, Square } from '../../shared/board'

/**
 * Squares a piece could reach if the board changed in its favour, for queueing a move during the opponent's turn.
 * The queued move is checked against the real position when the turn comes.
 */
export function premoveDests(board: BughouseBoard, from: Square): Square[] {
  const piece = board.piece(from)
  if (!piece) return []
  const none = SquareSet.empty()
  switch (piece.role) {
    case 'knight': return [...knightAttacks(from)]
    case 'bishop': return [...bishopAttacks(from, none)]
    case 'rook': return [...rookAttacks(from, none)]
    case 'queen': return [...queenAttacks(from, none)]
    case 'king': {
      const home = piece.color === 'white' ? 0 : 56
      const castling = from >> 3 === home >> 3 ? board.castlingSquares(piece.color) : []
      return [...new Set([...kingAttacks(from), ...castling])]
    }
    case 'pawn': {
      const step = piece.color === 'white' ? 8 : -8, file = from & 7, start = piece.color === 'white' ? 1 : 6
      const squares = [from + step]
      if (from >> 3 === start) squares.push(from + step * 2)
      if (file > 0) squares.push(from + step - 1)
      if (file < 7) squares.push(from + step + 1)
      return squares.filter(square => square >= 0 && square < 64)
    }
  }
}

export function predropSquares(role: PocketRole, color: 'white' | 'black', highestRank: number): Square[] {
  return Array.from({ length: 64 }, (_, square) => square).filter(square => {
    if (role !== 'pawn') return true
    const rank = color === 'white' ? (square >> 3) + 1 : 8 - (square >> 3)
    return rank >= 2 && rank <= highestRank
  })
}
