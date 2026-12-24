import { BughouseBoard, opposite } from '../../shared/board'
import type { MoveEvent } from '../../shared/match'
import { boardAfter, VALUE } from '../../shared/reason'

export type Grade = 'great' | 'brilliant'

export interface Line { move: string; score: { cp: number } | { mate: number } }

/** Chance of winning, from 0 to 1. Bughouse scores swing widely, so the curve is flatter than for chess. */
export function chance(score: Line['score']): number {
  if ('mate' in score) return score.mate > 0 ? 1 : 0
  return 1 / (1 + Math.exp(-score.cp / 280))
}

/** Material the mover offers on the square moved to, after the cheapest recapture. */
export function offered(event: MoveEvent): number {
  const after = boardAfter(event)
  const to = event.castle ? event.castle.kingTo : event.move.to
  const moved = after.piece(to)
  if (!moved || moved.role === 'king') return 0
  let cheapest = Infinity
  for (const [square, piece] of after.pieces()) {
    if (piece.color === opposite(moved.color) && after.dests(square).includes(to)) cheapest = Math.min(cheapest, VALUE[piece.role])
  }
  if (cheapest === Infinity) return 0
  const gained = event.captured ? VALUE[event.captured.role] : 0
  return VALUE[moved.role] - gained - (after.isDefended(to, moved.color) ? cheapest : 0)
}

/**
 * Rates a move from the engine's two best lines before it was played. Only the engine's first choice counts, and
 * only when it was clearly better than anything else: a great move keeps the position from being lost or wins it, and a
 * brilliant move does the same while giving up material.
 */
export function gradeMove(event: MoveEvent, lines: Line[], previousTo: number | null): Grade | null {
  const [best, second] = lines
  if (!best || !second || best.move !== standardUci(event)) return null
  const first = chance(best.score), gap = first - chance(second.score)
  if (first < .45) return null
  const sacrifice = offered(event) >= 1.2
  const onlyMate = 'mate' in best.score && best.score.mate > 0 && !('mate' in second.score && second.score.mate > 0)
  if (sacrifice && (gap >= .06 || onlyMate)) return 'brilliant'
  // Taking back on the same square is expected, however large the gap.
  const recapture = event.captured !== null && event.move.to === previousTo
  if (recapture || event.captured?.role === 'queen') return null
  const quiet = event.captured === null
  return gap >= (quiet ? .2 : .3) ? 'great' : null
}

/** The move as the engine writes it: castling by the king's landing square. */
function standardUci(event: MoveEvent): string {
  if (!event.castle) return BughouseBoard.formatMove(event.move)
  const from = (event.move as { from: number }).from
  return BughouseBoard.formatMove({ from, to: event.castle.kingTo })
}

