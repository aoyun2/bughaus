import { BughouseBoard, opposite, type Color, type Role, type Square } from '../shared/board'
import type { MoveEvent } from '../shared/match'

/** Bughouse values: every piece comes back as a drop, so the range is narrower than in chess. */
export const VALUE: Record<Role, number> = { pawn: 1, knight: 2.2, bishop: 2.2, rook: 2.6, queen: 4.6, king: 100 }

/** One direction in which a piece attacks: the squares on the way, in order, and those among them that make the move strong. */
export interface Ray {
  from: Square
  path: Square[]
  targets: Square[]
}

/**
 * What can be seen on the board about why a move is strong: checks, forks, pins, skewers, attacks from behind the piece
 * that moved, and which pieces cover the squares next to a mated king. It does not use the engine's next
 * moves, which would help a player during a game.
 */
export interface Reason {
  /** The square of the piece that moved. */
  at: Square
  /** Every direction in which the piece that moved attacks, and the attacks it opened for others. */
  rays: Ray[]
}

const MOST = 3
const STRAIGHT = [[0, 1], [1, 0], [0, -1], [-1, 0]], DIAGONAL = [[1, 1], [1, -1], [-1, -1], [-1, 1]]
const LEAPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]
const SLIDES: Partial<Record<Role, number[][]>> = { bishop: DIAGONAL, rook: STRAIGHT, queen: [...STRAIGHT, ...DIAGONAL] }

/** The square some files and ranks away, or null past the edge. */
function step(square: Square, files: number, ranks: number): Square | null {
  const file = (square & 7) + files, rank = (square >> 3) + ranks
  return file < 0 || file > 7 || rank < 0 || rank > 7 ? null : rank * 8 + file
}

/** The board after a move. */
export function boardAfter(event: MoveEvent): BughouseBoard {
  const after = BughouseBoard.fromFen(event.fenBefore)
  after.play(BughouseBoard.parseMove(BughouseBoard.formatMove(event.move))!, { mate: 'now', demote: true, dropCheck: true, dropMate: true, pawnRank: 7, supplied: false })
  return after
}

/** Each line of squares a piece covers, to the edge of the board. A knight's goes two squares along and one across, and only its end is covered. */
function linesOf(board: BughouseBoard, from: Square): { squares: Square[]; leap: boolean }[] {
  const { role, color } = board.piece(from)!, slides = SLIDES[role]
  if (slides) return slides.map(([files, ranks]) => {
    const squares: Square[] = []
    for (let to = step(from, files, ranks); to !== null; to = step(to, files, ranks)) squares.push(to)
    return { squares, leap: false }
  })
  const single = (moves: number[][]) => moves.flatMap(([files, ranks]) => { const to = step(from, files, ranks); return to === null ? [] : [{ squares: [to], leap: false }] })
  if (role === 'king') return single([...STRAIGHT, ...DIAGONAL])
  if (role === 'pawn') return single([[-1, color === 'white' ? 1 : -1], [1, color === 'white' ? 1 : -1]])
  return LEAPS.flatMap(([files, ranks]) => {
    const to = step(from, files, ranks), long = Math.abs(files) > 1
    return to === null ? [] : [{ squares: [step(from, long ? files / 2 : 0, long ? 0 : ranks / 2)!, step(from, long ? files : 0, long ? 0 : ranks)!, to], leap: true }]
  })
}

/** A ray and how much it matters. */
interface Found extends Ray { worth: number }

/** The attacks by one side that matter, with those on a piece through another one. */
function attacksOf(board: BughouseBoard, color: Color): Found[] {
  const enemy = opposite(color), found: Found[] = []
  for (const [from, piece] of board.pieces()) if (piece.color === color) for (const { squares, leap } of linesOf(board, from)) {
    const pieces = squares.filter((square, i) => board.piece(square) && (!leap || i === 2)), [first, second] = pieces
    if (first === undefined) continue
    const front = board.piece(first)!, own = VALUE[piece.role]
    if (front.color !== enemy) continue
    const matters = (square: Square) => { const { role } = board.piece(square)!; return role !== 'pawn' && (VALUE[role] > own + .3 || !board.isDefended(square, enemy)) }
    const upTo = (square: Square) => squares.slice(0, squares.indexOf(square) + 1)
    const behind = second !== undefined && board.piece(second)!.color === enemy ? board.piece(second)! : null
    // A pin holds the front piece in place for the one behind it; in a skewer, the front piece has to move and the one behind it can be taken.
    if (behind && matters(second) && (front.role !== 'pawn' || behind.role === 'king')) {
      found.push({ from, path: upTo(second), targets: [first, second], worth: front.role === 'king' ? 200 : behind.role === 'king' ? 3 + VALUE[front.role] : Math.min(VALUE[front.role], VALUE[behind.role]) + 1 })
    } else if (matters(first)) found.push({ from, path: upTo(first), targets: [first], worth: VALUE[front.role] })
  }
  return found
}

/** For each square a mated king cannot go to, the way a piece covers it. The king does not block a line it stands on. */
function shutIn(board: BughouseBoard, king: Square, at: Square): Ray[] {
  const enemy = board.piece(king)!.color, rays: Ray[] = []
  const covers = (square: Square) => [...board.pieces()].filter(([, piece]) => piece.color !== enemy).flatMap(([from]) => linesOf(board, from).flatMap(({ squares, leap }) => {
    const end = squares.indexOf(square)
    return end < 0 || (leap && end < 2) || (!leap && squares.slice(0, end).some(s => s !== king && board.piece(s))) ? [] : [{ from, path: squares.slice(0, end + 1), targets: [square] }]
  }))
  for (const square of board.around(king)) {
    if (board.piece(square)?.color === enemy) continue
    const ways = covers(square), way = ways.find(({ from }) => from === at) ?? ways[0]
    if (way) rays.push(way)
  }
  return rays
}

export function reasonFor(event: MoveEvent, mate = false): Reason {
  const after = boardAfter(event), at = event.castle ? event.castle.kingTo : event.move.to, { color } = after.piece(at)!, king = after.kingOf(opposite(color))
  const name = ({ from, targets }: Ray) => [from, ...targets].join(), known = new Set(attacksOf(BughouseBoard.fromFen(event.fenBefore), color).map(name))
  // The piece that moved made all its attacks. Others count when the move opened their line.
  let strong: Ray[] = attacksOf(after, color).filter(ray => ray.from === at || !known.has(name(ray))).sort((a, b) => b.worth - a.worth).slice(0, MOST).map(({ from, path, targets }) => ({ from, path, targets }))
  if (mate && king !== undefined) strong = [...strong.filter(({ targets }) => targets.includes(king)), ...shutIn(after, king, at)]

  /** The rest of the directions the piece attacks in, as far as the first piece in the way. */
  const others = linesOf(after, at).map(({ squares, leap }): Ray => {
    const block = leap ? -1 : squares.findIndex(square => after.piece(square)), open = block < 0 ? squares : squares.slice(0, after.piece(squares[block])!.color === color ? block : block + 1)
    return { from: at, path: leap ? [squares[2]] : open, targets: [] }
  }).filter(({ path }) => path.length && !strong.some(ray => ray.from === at && ray.path.includes(path[0]) && !(path.length === 1 && ray.path.length === 3 && !ray.targets.includes(path[0]))))

  // A quiet move is often strong for the squares it takes away from the king.
  if (!strong.length && king !== undefined) {
    const near = new Set(after.around(king))
    for (const ray of others) ray.targets = ray.path.filter(square => near.has(square)).slice(0, 2)
  }
  return { at, rays: [...strong, ...others] }
}
