import { BughouseBoard, isDrop, opposite, parseSquare, type BoardRules, type Color, type Move, type Played, type PocketRole } from './board'
import { startingClock, type MatchConfig } from './config'
import { boardOf, colorOf, otherBoard, partnerOf, seatAt, teamOf, type BoardIndex, type Seat, type Team } from './seats'
import { startFen } from './start'

export type EndReason = 'mate' | 'time' | 'resign' | 'draw' | 'repetition' | 'stalemate' | 'length' | 'left'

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
  /** Pieces given to a partner's pawn: the square, and how many moves this board had seen. */
  given: { square: number; ply: number }[]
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

/** A board is drawn after this many moves by both players together, so that no game can grow without end. */
export const MOVES_MAX = 1000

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
        fen: parsed.fen, since: startsAt, moves: [], seen: { [parsed.key]: 1 }, given: [], outcome: null,
        clocks: [startingClock(config, seatAt(index, 'white')), startingClock(config, seatAt(index, 'black'))],
      }
    }
    return new Match({ config, start, startsAt, boards: [board(0), board(1)], draws: [], outcome: null })
  }

  get outcome() { return this.state.outcome }

  rules(board: BoardIndex): BoardRules {
    // A piece taken from the partner's board is a real one, and the pawn it replaced is already in a reserve.
    return { ...this.config, demote: this.config.demote && this.config.promotion === 'free', supplied: this.state.boards[otherBoard(board)].outcome === null }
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
      this.state.boards[other].given.push({ square: parsed.donor, ply: this.state.boards[other].moves.length })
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
    state.moves.push({ uci: request.uci, donor: parsed.donor === null ? undefined : request.donor, clock: state.clocks[mover] })
    state.seen[board.key] = (state.seen[board.key] ?? 0) + 1
    // Moving takes back an offer of one's own and turns down the other team's.
    this.state.draws = this.state.draws.filter(s => s === partnerOf(seat))

    if (this.config.repetition && state.seen[board.key] >= 3 && !board.isMate(this.rules(at))) this.finishBoard(at, { winner: null, reason: 'repetition', board: at }, now)
    else this.settle(at, now)
    if (state.moves.length >= MOVES_MAX && this.isRunning(at)) this.finishBoard(at, { winner: null, reason: 'length', board: at }, now)
    // Losing a piece to a partner's promotion can leave the other board mated.
    if (donated && this.isRunning(other)) this.settle(other, now)

    return { ...played, board: at, seat, ply: state.moves.length, fenBefore, to, donated }
  }

  /** Ends a board whose side to move is mated, or has no move left and no piece that could still arrive. */
  private settle(at: BoardIndex, now: number) {
    const board = this.boards[at], rules = this.rules(at)
    if (board.isMate(rules)) this.finishBoard(at, { winner: teamOf(seatAt(at, opposite(board.turn))), reason: 'mate', board: at }, now)
    else if (!rules.supplied && !board.inCheck && !board.hasLegalMove(rules)) this.finishBoard(at, { winner: null, reason: 'stalemate', board: at }, now)
  }

  /** Gives up a board, by choice or by leaving. */
  resign(seat: Seat, now: number, reason: 'resign' | 'left' = 'resign') {
    if (!this.isRunning(boardOf(seat))) return false
    this.finishBoard(boardOf(seat), { winner: (1 - teamOf(seat)) as Team, reason, board: boardOf(seat) }, now)
    return true
  }

  /** Offers a draw. Every board still in play is drawn once one player on each team has offered. */
  offerDraw(seat: Seat, now: number) {
    if (!this.isRunning(boardOf(seat)) || this.state.draws.includes(seat)) return false
    this.state.draws.push(seat)
    if (new Set(this.state.draws.map(teamOf)).size === 2) {
      for (const board of [0, 1] as const) if (this.isRunning(board)) this.stop(board, { winner: null, reason: 'draw', board: null }, now)
      const [a, b] = this.config.ends === 'both' ? this.score() : [0, 0]
      this.state.outcome = { winner: a === b ? null : a > b ? 0 : 1, reason: 'draw', board: null }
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
    // No more pieces will arrive on the other board, so its player may now be mated or out of moves.
    this.settle(other, now)
  }

  /** `clock` without the running check, for freezing a board as the match ends. */
  private clockAt(seat: Seat, now: number) {
    const board = boardOf(seat), state = this.state.boards[board], left = state.clocks[index(colorOf(seat))]
    if (state.since === null || this.boards[board].turn !== colorOf(seat)) return left
    return Math.max(0, left - this.spent(now - state.since))
  }
}
