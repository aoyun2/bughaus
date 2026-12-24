import { BughouseBoard, isDrop, opposite, parseSquare, type BoardRules, type Color, type Move, type Played, type PocketRole } from './board'
import { startingClock, type MatchConfig } from './config'
import { boardOf, colorOf, otherBoard, seatAt, teamOf, type BoardIndex, type Seat, type Team } from './seats'
import { startFen } from './start'

export type EndReason = 'mate' | 'time' | 'resign' | 'draw' | 'repetition' | 'abandon'

/** How one board or the whole match ended. A null winner is a draw. */
export interface Outcome { winner: Team | null; reason: EndReason; board: BoardIndex | null }

export interface MoveRecord {
  uci: string
  /** Donated piece's square on the partner's board, when promotion takes from there. */
  donor?: string
  /** Mover's remaining time after the move, in ms. */
  clock: number
}

export interface BoardState {
  fen: string
  /** Remaining ms for white and black as of `since`. */
  clocks: [number, number]
  /** Server time the side to move's clock started, or null while the board is not running. */
  since: number | null
  moves: MoveRecord[]
  /** Position key to number of occurrences, for repetition. */
  seen: Record<string, number>
  outcome: Outcome | null
}

export interface MatchState {
  config: MatchConfig
  /** Position 0-959. */
  start: number
  startsAt: number
  boards: [BoardState, BoardState]
  /** Seats that have offered a draw and not moved since. */
  draws: Seat[]
  outcome: Outcome | null
}

export interface MoveRequest { uci: string; donor?: string }

/** What one accepted move changed, for animation, sound and grading. */
export interface MoveEvent extends Played {
  board: BoardIndex
  seat: Seat
  ply: number
  fenBefore: string
  /** The reserve that received the captured piece. */
  to: { seat: Seat; role: PocketRole } | null
  donated: { board: BoardIndex; square: number; role: PocketRole } | null
}

const COLORS = ['white', 'black'] as const
const index = (color: Color) => (color === 'white' ? 0 : 1)

/** The most lag, in ms, that a move can win back. */
export const MAX_LAG_CREDIT = 150

/**
 * The whole match: two boards, four clocks and the reserves that connect them. It has no timers or I/O and is given
 * the time on every call, so the server and every client run the same code.
 */
export class Match {
  readonly config: MatchConfig
  readonly boards: [BughouseBoard, BughouseBoard]

  constructor(readonly state: MatchState) {
    this.config = state.config
    this.boards = [BughouseBoard.fromFen(state.boards[0].fen), BughouseBoard.fromFen(state.boards[1].fen)]
  }

  static create(config: MatchConfig, startsAt: number, random: () => number = Math.random): Match {
    const start = config.start === 'chess960' ? Math.floor(random() * 960) : 518
    const board = (index: BoardIndex): BoardState => {
      const parsed = BughouseBoard.fromFen(startFen(start))
      return {
        fen: parsed.fen, since: startsAt, moves: [], seen: { [parsed.key]: 1 }, outcome: null,
        clocks: [startingClock(config, seatAt(index, 'white')), startingClock(config, seatAt(index, 'black'))],
      }
    }
    return new Match({ config, start, startsAt, boards: [board(0), board(1)], draws: [], outcome: null })
  }

  get outcome() { return this.state.outcome }

  rules(board: BoardIndex): BoardRules {
    return { ...this.config, supplied: this.state.boards[otherBoard(board)].outcome === null }
  }

  isRunning(board: BoardIndex) { return !this.state.outcome && !this.state.boards[board].outcome }
  canMove(seat: Seat, now: number) {
    const board = boardOf(seat)
    return now >= this.state.startsAt && this.isRunning(board) && this.boards[board].turn === colorOf(seat)
  }

  /** Remaining ms for a seat at `now`. */
  clock(seat: Seat, now: number): number {
    const board = this.state.boards[boardOf(seat)], color = colorOf(seat), left = board.clocks[index(color)]
    if (board.since === null || !this.isRunning(boardOf(seat)) || this.boards[boardOf(seat)].turn !== color) return left
    return Math.max(0, left - this.spent(now - board.since))
  }

  private spent(elapsed: number) { return Math.max(0, elapsed - this.config.delay * 1000) }

  /** When the next flag falls if nobody moves, or null when no clock is running. */
  nextFlag(): number | null {
    const flags = ([0, 1] as const).flatMap(board => {
      const { since, clocks } = this.state.boards[board]
      if (since === null || !this.isRunning(board)) return []
      return [since + clocks[index(this.boards[board].turn)] + this.config.delay * 1000]
    })
    return flags.length ? Math.min(...flags) : null
  }

  /** Ends every board whose side to move has run out of time. Returns whether anything ended. */
  checkFlags(now: number): boolean {
    let ended = false
    for (const board of [0, 1] as const) {
      if (!this.isRunning(board)) continue
      const color = this.boards[board].turn, seat = seatAt(board, color)
      if (this.state.boards[board].since === null || this.clock(seat, now) > 0) continue
      this.state.boards[board].clocks[index(color)] = 0
      this.finishBoard(board, { winner: (1 - teamOf(seat)) as Team, reason: 'time', board }, now)
      ended = true
    }
    return ended
  }

  parse(seat: Seat, request: MoveRequest): { move: Move; donor: number | null } | null {
    const move = BughouseBoard.parseMove(request.uci)
    if (!move) return null
    const board = this.boards[boardOf(seat)]
    if (!board.isLegal(move, this.rules(boardOf(seat)))) return null
    if (isDrop(move) || !move.promotion || this.config.promotion === 'free') return { move, donor: null }
    const donor = request.donor === undefined ? undefined : parseSquare(request.donor)
    const match = this.donors(seat).find(d => d.square === donor && d.role === move.promotion)
    return match ? { move, donor: match.square } : null
  }

  /** The partner-board pieces a seat's pawn may become. */
  donors(seat: Seat) {
    const other = otherBoard(boardOf(seat))
    return this.isRunning(other) ? this.boards[other].donors(colorOf(seat)) : []
  }

  /**
   * Whether a pawn may promote at all. When promotion takes from the partner's board and nothing there can be
   * taken, the pawn has to wait.
   */
  canPromote(seat: Seat) { return this.config.promotion === 'free' || this.donors(seat).length > 0 }

  /** Plays a move at `now`, or returns null when it is not legal. `credit` is lag compensation in ms. */
  play(seat: Seat, request: MoveRequest, now: number, credit = 0): MoveEvent | null {
    if (!this.canMove(seat, now)) return null
    const parsed = this.parse(seat, request)
    if (!parsed) return null

    const at = boardOf(seat), other = otherBoard(at), color = colorOf(seat)
    const board = this.boards[at], state = this.state.boards[at]
    const fenBefore = state.fen, mover = index(color)

    const elapsed = Math.max(0, now - (state.since ?? now) - Math.min(Math.max(0, credit), MAX_LAG_CREDIT))
    const left = state.clocks[mover] - this.spent(elapsed)
    if (left <= 0) return null
    state.clocks[mover] = left + this.config.increment * 1000
    state.since = now

    const played = board.play(parsed.move, this.rules(at))
    let donated: MoveEvent['donated'] = null
    if (parsed.donor !== null) {
      donated = { board: other, square: parsed.donor, role: (parsed.move as { promotion: PocketRole }).promotion }
      this.boards[other].donate(parsed.donor)
      this.state.boards[other].fen = this.boards[other].fen
    }

    let to: MoveEvent['to'] = null
    if (played.captured) {
      const { role, color: owner } = played.captured
      to = { seat: seatAt(other, owner), role }
      this.boards[other].addReserve(owner, role)
      this.state.boards[other].fen = this.boards[other].fen
    }

    state.fen = board.fen
    state.moves.push({ uci: request.uci, donor: request.donor, clock: state.clocks[mover] })
    state.seen[board.key] = (state.seen[board.key] ?? 0) + 1
    this.state.draws = this.state.draws.filter(s => s !== seat)

    if (board.isMate(this.rules(at))) this.finishBoard(at, { winner: teamOf(seat), reason: 'mate', board: at }, now)
    else if (this.config.repetition && state.seen[board.key] >= 3) this.finishBoard(at, { winner: null, reason: 'repetition', board: at }, now)

    return { ...played, board: at, seat, ply: state.moves.length, fenBefore, to, donated }
  }

  resign(seat: Seat, now: number, reason: 'resign' | 'abandon' = 'resign') {
    if (!this.isRunning(boardOf(seat))) return false
    this.finishBoard(boardOf(seat), { winner: (1 - teamOf(seat)) as Team, reason, board: boardOf(seat) }, now)
    return true
  }

  /** Offers a draw. The match is drawn once one player on each team has offered. */
  offerDraw(seat: Seat, now: number) {
    if (this.state.outcome || this.state.draws.includes(seat)) return false
    this.state.draws.push(seat)
    if (new Set(this.state.draws.map(teamOf)).size === 2) {
      for (const board of [0, 1] as const) if (this.isRunning(board)) this.stop(board, { winner: null, reason: 'draw', board: null }, now)
      this.state.outcome = { winner: null, reason: 'draw', board: null }
    }
    return true
  }

  /** Points per team over the finished boards. */
  score(): [number, number] {
    const score: [number, number] = [0, 0]
    for (const { outcome } of this.state.boards) {
      if (!outcome) continue
      if (outcome.winner === null) { score[0] += .5; score[1] += .5 } else score[outcome.winner]++
    }
    return score
  }

  private stop(board: BoardIndex, outcome: Outcome, now: number) {
    const state = this.state.boards[board]
    for (const color of COLORS) state.clocks[index(color)] = this.clock(seatAt(board, color), now)
    state.since = null
    state.outcome = outcome
  }

  private finishBoard(board: BoardIndex, outcome: Outcome, now: number) {
    this.stop(board, outcome, now)
    const other = otherBoard(board)
    if (this.config.ends === 'first') {
      this.state.outcome = outcome
      for (const color of COLORS) {
        const seat = seatAt(other, color)
        this.state.boards[other].clocks[index(color)] = this.clockAt(seat, now)
      }
      this.state.boards[other].since = null
      return
    }
    if (this.state.boards[other].outcome) {
      const [a, b] = this.score()
      this.state.outcome = { winner: a === b ? null : a > b ? 0 : 1, reason: outcome.reason, board: null }
      return
    }
    // No more pieces will arrive on the other board, so a check that was waiting for one may now be mate.
    const turn = this.boards[other].turn
    if (this.boards[other].isMate(this.rules(other))) {
      this.finishBoard(other, { winner: teamOf(seatAt(other, opposite(turn))), reason: 'mate', board: other }, now)
    }
  }

  /** `clock` without the running check, for freezing a board as the match ends. */
  private clockAt(seat: Seat, now: number) {
    const board = boardOf(seat), state = this.state.boards[board], left = state.clocks[index(colorOf(seat))]
    if (state.since === null || this.boards[board].turn !== colorOf(seat)) return left
    return Math.max(0, left - this.spent(now - state.since))
  }
}
