import type { Role } from 'chessops/types'
import { isDrop } from 'chessops/types'
import { BughouseBoard, POCKET_ROLES } from '../shared/board'
import { boardOf, colorOf, type Seat } from '../shared/seats'
import type { Session } from './session'

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 }

/** A move a casual player might make: it looks one move ahead, takes what is free and does not see much else. */
export function choose(session: Session, seat: Seat): string | null {
  const match = session.match!, at = boardOf(seat), board = match.boards[at], rules = match.rules(at), us = colorOf(seat), them = us === 'white' ? 'black' : 'white', promotes = match.canPromote(seat) && match.config.promotion === 'free'
  const king = board.kingOf(them)!, moves = [
    ...[...board.pieces()].filter(([, piece]) => piece.color === us).flatMap(([from]) => board.dests(from).filter(to => promotes || !board.isPromotion(from, to)).map(to => ({ from, to, ...(board.isPromotion(from, to) ? { promotion: 'queen' as const } : {}) }))),
    ...POCKET_ROLES.flatMap(role => board.drops(role, rules).map(to => ({ role, to }))),
  ]
  let best: string | null = null, most = -Infinity
  for (const move of moves) {
    const after = board.clone(), played = after.play(move, rules), far = Math.max(Math.abs((move.to & 7) - (king & 7)), Math.abs((move.to >> 3) - (king >> 3)))
    if (after.isMate(match.rules(at))) return BughouseBoard.formatMove(move)
    let score = Math.random() * 2.2 + (played.captured ? VALUE[played.captured.role] * 1.1 : 0) + (played.check ? 1.2 : 0) + (played.castle ? 2 : 0) + ('promotion' in move ? 8 : 0)
    if (after.isDefended(move.to, them)) score -= VALUE[played.piece.role] * (after.isDefended(move.to, us) ? .6 : 1)
    if (isDrop(move)) score += far < 3 ? 1.1 : -.4
    else {
      if (board.isDefended(move.from, them) && !board.isDefended(move.from, us)) score += VALUE[played.piece.role] * .7
      if (played.piece.role === 'king' && !played.castle) score -= 1.5
      if (['knight', 'bishop'].includes(played.piece.role) && [0, 7].includes(move.from >> 3)) score += .7
      if (played.piece.role === 'pawn') score += .3
    }
    if (score > most) { most = score; best = BughouseBoard.formatMove(move) }
  }
  return best
}
