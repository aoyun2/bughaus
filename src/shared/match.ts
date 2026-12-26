import { BughouseBoard, isDrop, opposite, parseSquare, type BoardRules, type Color, type Move, type Played, type PocketRole } from './board'
import { CHECKS_TO_WIN, startingClock, type MatchConfig } from './config'
import { boardOf, boardsFor, colorOf, nextTo, seatAt, sharedWith, teamOf, type BoardCount, type BoardIndex, type Seat, type Team } from './seats'
import { openingFor, startFen, type Opening } from './start'

export type EndReason = 'mate' | 'hill' | 'checks' | 'time' | 'resign' | 'draw' | 'repetition' | 'stalemate' | 'length' | 'left'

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
  /** Checks given by white and by black. */
  checks: [number, number]
  outcome: Outcome | null
}

export interface MatchState {
  config: MatchConfig
  opening: Opening
  startsAt: number
  boards: BoardState[]
  /** Seats that have offered a draw and not moved since. */
  draws: Seat[]
  /** The board of each move so far, a digit each. The boards share pieces, so the game can only be played again in this order. */
  order: string
  outcome: Outcome | null
}

export interface MoveRequest { uci: string; donor?: string }

/** What one accepted move changed, for animation, sound and grading. */
export interface MoveEvent extends Played {
  board: BoardIndex
  seat: Seat
  ply: number
  fenBefore: string
  /** The hand that received the captured piece, by the seats that play from it. */
  to: { seats: Seat[]; role: PocketRole } | null
  donated: { board: BoardIndex; square: number; role: PocketRole } | null
}

/** The squares d4, e4, d5 and e5. */
export const HILL = [27, 28, 35, 36]

const COLORS = ['white', 'black'] as const
const index = (color: Color) => (color === 'white' ? 0 : 1)

/** A board is drawn after this many moves by both players together, so that no game can grow without end. */
export const MOVES_MAX = 1000

/**
 * The most time, in ms, that every move can get back for its way over the network, and how much more a player gets back in a whole game for messages that were
 * slower than usual. A server that stopped during the game kept everyone waiting, so then it is much more.
 */
export const MAX_LAG_CREDIT = 250, LAG_BANK = 1000, STOP_BANK = 10_000

/**
 * The whole match: the boards, their clocks and the reserves that connect them. A captured piece goes to the boards next to
 * the one it was taken on. With three boards both outer ones are next to the middle one, so they hold the same pieces, and
 * each piece is for whoever drops it first. It has no timers or I/O and is given
 * the time on every call, so the server and every client run the same code.
 */
export class Match {
  readonly config: MatchConfig
  readonly boards: BughouseBoard[]
  private readonly count: BoardCount

  constructor(readonly state: MatchState) {
    this.config = state.config
    this.count = state.boards.length as BoardCount
    this.boards = state.boards.map(({ fen }) => BughouseBoard.fromFen(fen))
  }

  static create(config: MatchConfig, startsAt: number, random: () => number = Math.random, opening: Opening = openingFor(config.variant, random)): Match {
    const board = (): BoardState => {
      const parsed = BughouseBoard.fromFen(startFen(opening))
      return {
        fen: parsed.fen, since: startsAt, moves: [], seen: { [parsed.key]: 1 }, given: [], checks: [0, 0], outcome: null,
        clocks: [startingClock(config), startingClock(config)],
      }
    }
    return new Match({ config, opening, startsAt, boards: boardsFor(config.boards).map(board), draws: [], order: '', outcome: null })
  }

  get outcome() { return this.state.outcome }
  private get all() { return boardsFor(this.count) }

  rules(board: BoardIndex): BoardRules {
    // A piece taken from the partner's board is a real one, and the pawn it replaced is already in a reserve.
    return { ...this.config, demote: this.config.demote && this.config.promotion === 'free', supplied: nextTo(board, this.count).some(other => this.state.boards[other].outcome === null) }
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
    const flags = this.all.flatMap(board => this.flagAt(board) ?? [])
    return flags.length ? Math.min(...flags) : null
  }

  private flagAt(board: BoardIndex): number | null {
    const { since, clocks } = this.state.boards[board]
    return since === null || !this.isRunning(board) ? null : since + clocks[index(this.boards[board].turn)] + this.config.delay * 1000
  }

  /** Ends every board whose side to move has run out of time. Returns whether anything ended. */
  checkFlags(now: number): boolean {
    let ended = false
    // After a pause of the server several flags can be down. The first to fall counts first.
    for (const board of this.all.sort((a, b) => (this.flagAt(a) ?? 0) - (this.flagAt(b) ?? 0))) {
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
    const [other] = nextTo(boardOf(seat), this.count)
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

    const at = boardOf(seat), beside = nextTo(at, this.count), shared = sharedWith(at, this.count), color = colorOf(seat)
    const board = this.boards[at], state = this.state.boards[at]
    const fenBefore = state.fen, mover = index(color)

    const elapsed = Math.max(0, now - (state.since ?? now) - Math.min(Math.max(0, credit), MAX_LAG_CREDIT + STOP_BANK))
    const left = state.clocks[mover] - this.spent(elapsed)
    if (left <= 0) return null
    state.clocks[mover] = left + this.config.increment * 1000
    state.since = now

    const played = board.play(parsed.move, this.rules(at))
    // A dropped piece leaves every board that held it.
    if (isDrop(parsed.move)) for (const other of shared) { this.boards[other].takeReserve(color, parsed.move.role as PocketRole); this.keep(other) }
    let donated: MoveEvent['donated'] = null
    if (parsed.donor !== null) {
      const [other] = beside
      donated = { board: other, square: parsed.donor, role: (parsed.move as { promotion: PocketRole }).promotion }
      this.boards[other].donate(parsed.donor)
      this.state.boards[other].given.push({ square: parsed.donor, ply: this.state.boards[other].moves.length })
      this.keep(other)
    }

    let to: MoveEvent['to'] = null
    if (played.captured) {
      const { role, color: owner } = played.captured
      to = { seats: beside.map(other => seatAt(other, owner)), role }
      for (const other of beside) { this.boards[other].addReserve(owner, role); this.keep(other) }
    }

    state.fen = board.fen
    this.state.order += at
    state.moves.push({ uci: request.uci, donor: parsed.donor === null ? undefined : request.donor, clock: state.clocks[mover] })
    state.seen[board.key] = (state.seen[board.key] ?? 0) + 1
    if (played.check) state.checks[mover]++
    // Moving takes back an offer of one's own and turns down the other team's.
    this.state.draws = this.state.draws.filter(s => s !== seat && teamOf(s) === teamOf(seat))

    const won = this.config.variant === 'hill' && played.piece.role === 'king' && HILL.includes(board.kingOf(color)!) ? 'hill' : this.config.variant === 'checks' && state.checks[mover] >= CHECKS_TO_WIN ? 'checks' : null
    if (won) this.finishBoard(at, { winner: teamOf(seat), reason: won, board: at }, now)
    else if (this.config.repetition && state.seen[board.key] >= 3 && !board.isMate(this.rules(at))) this.finishBoard(at, { winner: null, reason: 'repetition', board: at }, now)
    else this.settle(at, now)
    if (state.moves.length >= MOVES_MAX && this.isRunning(at)) this.finishBoard(at, { winner: null, reason: 'length', board: at }, now)
    // Losing a piece to a partner's promotion, or from the hand, can leave another board mated.
    for (const other of [...donated ? beside : [], ...isDrop(parsed.move) ? shared : []]) if (this.isRunning(other)) this.settle(other, now)

    return { ...played, board: at, seat, ply: state.moves.length, fenBefore, to, donated }
  }

  private keep(board: BoardIndex) { this.state.boards[board].fen = this.boards[board].fen }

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
      for (const board of this.all) if (this.isRunning(board)) this.stop(board, { winner: null, reason: 'draw', board: null }, now)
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
    const rest = this.all.filter(other => other !== board && !this.state.boards[other].outcome)
    if (this.config.ends === 'first') {
      this.state.outcome = outcome
      for (const other of rest) {
        for (const color of COLORS) this.state.boards[other].clocks[index(color)] = this.clockAt(seatAt(other, color), now)
        this.state.boards[other].since = null
      }
      return
    }
    if (!rest.length) {
      const [a, b] = this.score()
      this.state.outcome = { winner: a === b ? null : a > b ? 0 : 1, reason: outcome.reason, board: null }
      return
    }
    // Fewer pieces will arrive on the others, so a player there may now be mated or out of moves.
    for (const other of rest) if (this.isRunning(other)) this.settle(other, now)
  }

  /** `clock` without the running check, for freezing a board as the match ends. */
  private clockAt(seat: Seat, now: number) {
    const board = boardOf(seat), state = this.state.boards[board], left = state.clocks[index(colorOf(seat))]
    if (state.since === null || this.boards[board].turn !== colorOf(seat)) return left
    return Math.max(0, left - this.spent(now - state.since))
  }
}
