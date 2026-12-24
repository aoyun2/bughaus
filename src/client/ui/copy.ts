import type { PocketRole } from '../../shared/board'
import type { Call } from '../../shared/protocol'
import type { EndReason } from '../../shared/match'

export const PIECE_NAMES: Record<PocketRole, string> = { pawn: 'pawn', knight: 'knight', bishop: 'bishop', rook: 'rook', queen: 'queen' }

export const CALL_NAMES: Record<Exclude<Call, PocketRole>, string> = {
  go: 'Move fast', sit: 'Wait', trade: 'Trade', hold: 'No trades', mating: 'I can mate', danger: 'I’m in trouble',
}

export const END_NAMES: Record<EndReason, string> = {
  mate: 'Checkmate', time: 'Out of time', resign: 'Resigned', draw: 'Draw agreed', repetition: 'Repetition', stalemate: 'Stalemate', length: 'Move limit reached', left: 'Left',
}

/** How the line works, by the room's setting. */
export const TURNS = { even: 'Everyone takes turns.', winners: 'Winners stay on. The losers go to the back.', off: 'Seats don’t change between games.' } as const

export const LEVEL_NAMES = ['', 'Beginner', 'Casual', 'Club', 'Strong', 'Master'] as const
