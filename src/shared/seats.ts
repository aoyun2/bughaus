import type { Color } from 'chessops'

/** Seats, in order: board 1 white, board 1 black, board 2 white, and so on. */
export type Seat = 0 | 1 | 2 | 3 | 4 | 5
export type BoardIndex = 0 | 1 | 2
export type Team = 0 | 1
/** How many boards a match has. Each team has one player on every board. */
export type BoardCount = 2 | 3

const SEATS: readonly Seat[] = [0, 1, 2, 3, 4, 5], BOARDS: readonly BoardIndex[] = [0, 1, 2]
export const seatsFor = (boards: BoardCount) => SEATS.slice(0, boards * 2)
export const boardsFor = (boards: BoardCount) => BOARDS.slice(0, boards)

export const boardOf = (seat: Seat) => Math.floor(seat / 2) as BoardIndex
export const colorOf = (seat: Seat): Color => (seat % 2 === 0 ? 'white' : 'black')
export const seatAt = (board: BoardIndex, color: Color): Seat => (board * 2 + (color === 'white' ? 0 : 1)) as Seat
export const opponentOf = (seat: Seat): Seat => (seat ^ 1) as Seat
/** A team sits side by side, and its colours alternate from board to board. */
export const teamOf = (seat: Seat): Team => ((boardOf(seat) + seat) % 2) as Team
/** The seat of a team on a board. */
export const seatOf = (team: Team, board: BoardIndex): Seat => (board * 2 + (board + team) % 2) as Seat
export const seatsOf = (team: Team, boards: BoardCount) => boardsFor(boards).map(board => seatOf(team, board))
export const teammatesOf = (seat: Seat, boards: BoardCount) => seatsOf(teamOf(seat), boards).filter(other => other !== seat)
/**
 * Where captured pieces go with three boards. `circle`: to the next board, and from the last one to the first, so everyone gets as many.
 * `middle`: to the boards next to it, as with real sets, where a piece cannot change its colour. The middle player gets those of two boards, and the other two share those of one.
 */
export type Passing = 'circle' | 'middle'
/** The boards that get what is captured on a board. */
export const receiversOf = (board: BoardIndex, boards: BoardCount, passing: Passing) =>
  (boards === 3 && passing === 'circle' ? [(board + 1) % 3 as BoardIndex] : boardsFor(boards).filter(other => Math.abs(other - board) === 1))
/** The boards whose captures a board gets. */
export const suppliersOf = (board: BoardIndex, boards: BoardCount, passing: Passing) => boardsFor(boards).filter(other => receiversOf(other, boards, passing).includes(board))
/** The boards on which the same player's pieces are held. Where pieces go to the boards next to them, both outer ones have one hand between them. */
export const sharedWith = (board: BoardIndex, boards: BoardCount, passing: Passing) => (passing === 'circle' ? [] : boardsFor(boards).filter(other => other !== board && (other - board) % 2 === 0))
/** The teammate who plays from the same hand, or null. */
export const sharerOf = (seat: Seat, boards: BoardCount, passing: Passing): Seat | null => { const [board] = sharedWith(boardOf(seat), boards, passing); return board === undefined ? null : seatOf(teamOf(seat), board) }
/** The other boards as they are shown beside one, from left to right. In a circle the first is whoever its pieces come from, and the second whoever gets what is taken on it. */
export const othersFrom = (board: BoardIndex, boards: BoardCount) => (boards === 3 ? [(board + 2) % 3 as BoardIndex, (board + 1) % 3 as BoardIndex] : boardsFor(boards).filter(other => other !== board))
