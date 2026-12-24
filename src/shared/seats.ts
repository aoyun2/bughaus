import type { Color } from 'chessops'

/** Seats, in order: board 1 white, board 1 black, board 2 white, board 2 black. */
export type Seat = 0 | 1 | 2 | 3
export type BoardIndex = 0 | 1
export type Team = 0 | 1

export const SEATS: readonly Seat[] = [0, 1, 2, 3]

export const boardOf = (seat: Seat): BoardIndex => (seat < 2 ? 0 : 1)
export const colorOf = (seat: Seat): Color => (seat % 2 === 0 ? 'white' : 'black')
export const seatAt = (board: BoardIndex, color: Color): Seat => (board * 2 + (color === 'white' ? 0 : 1)) as Seat
/** Partners sit side by side on different boards with opposite colours. */
export const partnerOf = (seat: Seat): Seat => (3 - seat) as Seat
export const opponentOf = (seat: Seat): Seat => (seat ^ 1) as Seat
export const teamOf = (seat: Seat): Team => (seat === 0 || seat === 3 ? 0 : 1)
export const seatsOf = (team: Team): [Seat, Seat] => (team === 0 ? [0, 3] : [1, 2])
export const otherBoard = (board: BoardIndex): BoardIndex => (1 - board) as BoardIndex
