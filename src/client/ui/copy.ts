import type { PocketRole } from '../../shared/board'
import type { Call } from '../../shared/protocol'
import type { EndReason } from '../../shared/match'

export const PIECE_NAMES: Record<PocketRole, string> = { pawn: 'pawn', knight: 'knight', bishop: 'bishop', rook: 'rook', queen: 'queen' }

export const CALL_NAMES: Record<Exclude<Call, PocketRole>, string> = {
  go: 'Hurry', sit: 'Wait', trade: 'Trade', hold: 'No trades', mating: 'I can mate', danger: 'Help',
}

/** Why the game ended, where nobody in particular lost it. A draw that the players chose says it all in the title. */
export const END_NAMES: Record<EndReason, string> = {
  mate: 'Checkmate', hill: 'King in the middle', checks: '3 checks', time: 'Out of time', resign: 'Resigned', draw: '', repetition: 'Same position 3 times', stalemate: 'Stalemate', length: 'Too many moves', left: 'Left',
}
