import {
  between, isDrop, makeSquare, makeUci, opposite, parseSquare, parseUci, SquareSet, squareFile, squareRank,
  type Color, type Move, type NormalMove, type Piece, type Role, type Square,
} from 'chessops'
import { attacks, kingAttacks } from 'chessops/attacks'
import { castlingSide, normalizeMove } from 'chessops/chess'
import { makeFen, parseFen } from 'chessops/fen'
import { Crazyhouse } from 'chessops/variant'
import type { MatchConfig } from './config'

export type PocketRole = Exclude<Role, 'king'>
export const POCKET_ROLES: readonly PocketRole[] = ['pawn', 'knight', 'bishop', 'rook', 'queen']
export const PROMOTIONS: readonly PocketRole[] = ['queen', 'knight', 'rook', 'bishop']

/** The room's rules as one board sees them. `supplied` is false once the partner's board has finished. */
export type BoardRules = Pick<MatchConfig, 'mate' | 'demote' | 'dropCheck' | 'dropMate' | 'pawnRank'> & { supplied: boolean }

export interface Played {
  move: Move
  piece: Piece
  /** The piece that leaves this board for the partner's reserve. */
  captured: { role: PocketRole; color: Color; square: Square } | null
  check: boolean
  castle: { rookFrom: Square; rookTo: Square; kingTo: Square } | null
}

/**
 * One bughouse board. Movement, checks and drops come from chessops' Crazyhouse; this class sends captures to
 * the caller instead of the capturer's own reserve and applies the room's house rules.
 */
export class BughouseBoard {
  private constructor(private pos: Crazyhouse) {}

  static fromFen(fen: string): BughouseBoard {
    const pos = parseFen(fen).chain(setup => Crazyhouse.fromSetup(setup)).unwrap()
    return new BughouseBoard(pos)
  }

  clone() { return new BughouseBoard(this.pos.clone()) }

  get fen() { return makeFen(this.pos.toSetup()) }
  get turn(): Color { return this.pos.turn }
  get inCheck() { return this.pos.isCheck() }
  /** Identifies a position for repetition: everything in the FEN except the move counters. */
  get key() { return this.fen.split(' ').slice(0, 4).join(' ') }

  piece(square: Square) { return this.pos.board.get(square) }
  pieces(): Iterable<[Square, Piece]> { return this.pos.board }
  kingOf(color: Color) { return this.pos.board.kingOf(color) }
  reserve(color: Color, role: PocketRole) { return this.pos.pockets![color][role] }
  addReserve(color: Color, role: PocketRole) { this.pos.pockets![color][role]++ }

  /** Whether another piece of `color` covers a square. */
  isDefended(square: Square, color: Color) {
    return this.pos.kingAttackers(square, color, this.pos.board.occupied).nonEmpty()
  }

  /** The squares the piece on a square attacks. */
  attacks(square: Square): Square[] {
    const piece = this.pos.board.get(square)
    return piece ? [...attacks(piece, square, this.pos.board.occupied)] : []
  }

  /** Every attack by a piece of `color` on an enemy piece. */
  attacksOn(color: Color): { from: Square; to: Square }[] {
    return [...this.pos.board[color]].flatMap(from => this.attacks(from).filter(to => this.pos.board[opposite(color)].has(to)).map(to => ({ from, to })))
  }

  /** The squares next to a square. */
  around(square: Square): Square[] { return [...kingAttacks(square)] }

  /** Destinations for a piece on the board; castling is offered on the king's landing square and on the rook. */
  dests(from: Square): Square[] {
    const squares = new Set<Square>(this.pos.dests(from))
    const piece = this.pos.board.get(from)
    if (piece?.role === 'king') for (const side of ['a', 'h'] as const) {
      const rook = this.pos.castles.rook[piece.color][side]
      if (rook === undefined || !squares.has(rook)) continue
      const landing = side === 'a' ? 2 : 6, to = landing + (piece.color === 'white' ? 0 : 56)
      // In Chess960 the landing square can be next to the king, where it means an ordinary step.
      if (Math.abs(squareFile(from) - landing) > 1) squares.add(to)
    }
    return [...squares]
  }

  /** Where the king can still castle to, by landing square and by rook, whether or not it may right now. */
  castlingSquares(color: Color): Square[] {
    const home = color === 'white' ? 0 : 56, { a, h } = this.pos.castles.rook[color]
    return [...(a === undefined ? [] : [a, home + 2]), ...(h === undefined ? [] : [h, home + 6])]
  }

  drops(role: PocketRole, rules: BoardRules): Square[] {
    if (this.reserve(this.turn, role) <= 0) return []
    return [...this.dropSquares(role, rules)]
  }

  private dropSquares(role: PocketRole, rules: BoardRules): SquareSet {
    let squares = this.pos.dropDests()
    if (role === 'pawn') {
      const ranks = SquareSet.backranks().complement()
      squares = squares.intersect(ranks)
      for (const square of squares) {
        const rank = this.turn === 'white' ? squareRank(square) + 1 : 8 - squareRank(square)
        if (rank > rules.pawnRank) squares = squares.without(square)
      }
    }
    if (!rules.dropCheck || !rules.dropMate) {
      for (const to of squares) {
        const after = this.pos.clone()
        after.play({ role, to })
        if (!after.isCheck()) continue
        if (!rules.dropCheck || new BughouseBoard(after).isMate(rules)) squares = squares.without(to)
      }
    }
    return squares
  }

  isPromotion(from: Square, to: Square) {
    return this.pos.board.get(from)?.role === 'pawn' && SquareSet.backranks().has(to)
  }

  /** A move with castling written as king takes own rook, whichever way it was made. */
  private normal(move: NormalMove): NormalMove {
    const king = this.pos.board.get(move.from)
    if (king?.role === 'king' && Math.abs(squareFile(move.from) - squareFile(move.to)) > 1 && this.pos.board.get(move.to)?.color !== king.color) {
      const rook = this.pos.castles.rook[king.color][squareFile(move.to) === 2 ? 'a' : 'h']
      if (rook !== undefined && [2, 6].includes(squareFile(move.to)) && squareRank(move.from) === squareRank(move.to)) return { from: move.from, to: rook }
    }
    return normalizeMove(this.pos, move) as NormalMove
  }

  isLegal(move: Move, rules: BoardRules): boolean {
    if (isDrop(move)) return move.role !== 'king' && this.drops(move.role, rules).includes(move.to)
    const normal = this.normal(move)
    if (this.isPromotion(move.from, move.to) !== Boolean(move.promotion)) return false
    if (move.promotion && !PROMOTIONS.includes(move.promotion as PocketRole)) return false
    return this.pos.dests(move.from).has(normal.to)
  }

  hasLegalMove(rules: BoardRules) {
    return this.canMovePiece() || POCKET_ROLES.some(role => this.drops(role, rules).length > 0)
  }

  private canMovePiece() {
    for (const [, dests] of this.pos.allDests()) if (dests.nonEmpty()) return true
    return false
  }

  /**
   * Whether the side to move is mated. While the partner can still send pieces and the room waits for them, a check
   * that any dropped piece could block is not mate.
   */
  isMate(rules: BoardRules): boolean {
    if (!this.inCheck || this.canMovePiece()) return false
    if (rules.mate === 'wait' && rules.supplied) return !this.isBlockable()
    return !this.hasLegalMove(rules)
  }

  /** Whether a piece dropped by the side to move could block the current check. */
  private isBlockable() {
    const { checkers, king } = this.pos.ctx()
    const checker = checkers.singleSquare()
    return checker !== undefined && king !== undefined && between(checker, king).nonEmpty()
  }

  /** Plays a move already known to be legal. */
  play(move: Move, rules: BoardRules): Played {
    const mover = this.pos.turn
    if (isDrop(move)) {
      this.pos.play(move)
      return { move, piece: { role: move.role, color: mover }, captured: null, check: this.pos.isCheck(), castle: null }
    }
    const normal = this.normal(move)
    const piece = { ...this.pos.board.get(normal.from)! }
    const side = castlingSide(this.pos, normal)
    const rank = squareRank(normal.from) * 8
    const castle = side ? { rookFrom: normal.to, rookTo: rank + (side === 'a' ? 3 : 5), kingTo: rank + (side === 'a' ? 2 : 6) } : null
    const target = castle ? undefined : this.pos.board.get(normal.to)
    const passed = !castle && piece.role === 'pawn' && normal.to === this.pos.epSquare
    const capturedSquare = passed ? normal.to + (mover === 'white' ? -8 : 8) : normal.to
    const taken = target ?? (passed ? this.pos.board.get(capturedSquare) : undefined)

    const pockets = this.pos.pockets!
    this.pos.pockets = pockets.clone()
    this.pos.play(normal)
    this.pos.pockets = pockets

    const captured = taken
      ? { role: (taken.promoted && rules.demote ? 'pawn' : taken.role) as PocketRole, color: taken.color, square: capturedSquare }
      : null
    return { move: normal, piece, captured, check: this.pos.isCheck(), castle }
  }

  /**
   * Pieces a partner's pawn of `color` could promote into: this board's pieces of that colour whose removal
   * leaves neither king in check that was not in check before.
   */
  donors(color: Color): { square: Square; role: PocketRole }[] {
    const donors: { square: Square; role: PocketRole }[] = []
    for (const [square, piece] of this.pos.board) {
      if (piece.color !== color || piece.role === 'king' || piece.role === 'pawn') continue
      const after = this.pos.clone()
      after.board.take(square)
      if (!this.exposes(after)) donors.push({ square, role: piece.role as PocketRole })
    }
    return donors
  }

  private exposes(after: Crazyhouse) {
    return (['white', 'black'] as const).some(color => {
      const attackers = (pos: Crazyhouse) => pos.kingAttackers(pos.board.kingOf(color)!, opposite(color), pos.board.occupied)
      return attackers(after).nonEmpty() && attackers(this.pos).isEmpty()
    })
  }

  /** Swaps a donated piece for a pawn in its owner's reserve. */
  donate(square: Square) {
    const piece = this.pos.board.take(square)!
    if (piece.role === 'rook') this.pos.castles.discardRook(square)
    this.addReserve(piece.color, 'pawn')
  }

  static parseMove(uci: string): Move | undefined { return parseUci(uci) }
  static formatMove(move: Move) { return makeUci(move) }
}

export { isDrop, makeSquare, opposite, parseSquare, squareFile, squareRank }
export type { Color, Move, Piece, Role, Square }
