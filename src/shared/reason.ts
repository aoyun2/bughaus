import { BughouseBoard, opposite, type Role, type Square } from './board'
import type { MoveEvent } from './match'

/** Bughouse values: every piece comes back as a drop, so the range is narrower than in chess. */
export const VALUE: Record<Role, number> = { pawn: 1, knight: 2.2, bishop: 2.2, rook: 2.6, queen: 4.6, king: 100 }

/** What can be seen on the board about why a move is strong. It says nothing about what to play next. */
export interface Reason {
  /** The square of the piece that moved. */
  at: Square
  /** Enemy pieces that could take it: what the move gives up. */
  takers: Square[]
  /** Attacks the move makes or uncovers, the most valuable target first. */
  hits: { from: Square; to: Square }[]
  /** The squares a mated king cannot go to. */
  net: Square[]
}

const MOST = 3

/** The board after a move. */
export function boardAfter(event: MoveEvent): BughouseBoard {
  const after = BughouseBoard.fromFen(event.fenBefore)
  after.play(BughouseBoard.parseMove(BughouseBoard.formatMove(event.move))!, { mate: 'now', demote: true, dropCheck: true, dropMate: true, pawnRank: 7, supplied: false })
  return after
}

export function reasonFor(event: MoveEvent, mate = false): Reason {
  const after = boardAfter(event), before = BughouseBoard.fromFen(event.fenBefore), at = event.castle ? event.castle.kingTo : event.move.to
  const { color } = after.piece(at)!, enemy = opposite(color), king = after.kingOf(enemy)
  const takers = mate ? [] : [...after.pieces()].filter(([square, piece]) => piece.color === enemy && after.dests(square).includes(at)).map(([square]) => square)

  const known = new Set(before.attacksOn(color).map(({ from, to }) => `${from} ${to}`))
  const worth = ({ to }: { to: Square }) => VALUE[after.piece(to)!.role]
  const hits = after.attacksOn(color).filter(({ from, to }) => {
    const target = after.piece(to)!
    // The mover's own attacks count, and those of a piece whose line it opened.
    if (target.role === 'pawn' || (from !== at && known.has(`${from} ${to}`))) return false
    return target.role === 'king' || VALUE[target.role] > VALUE[after.piece(from)!.role] + .3 || !after.isDefended(to, enemy)
  }).sort((a, b) => worth(b) - worth(a)).slice(0, MOST)

  // A quiet move is often strong for the squares it takes away from the king.
  if (!hits.length && king !== undefined) for (const to of after.around(king)) if (hits.length < 2 && after.attacks(at).includes(to)) hits.push({ from: at, to })
  return { at, takers, hits, net: mate && king !== undefined ? after.around(king).filter(square => square !== at && after.piece(square)?.color !== enemy) : [] }
}
