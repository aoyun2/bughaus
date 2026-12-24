import { batch, computed, signal } from '@preact/signals'
import { boardOf, colorOf, partnerOf, SEATS, type BoardIndex, type Seat } from '../shared/seats'
import { Match, type MoveEvent, type MoveRequest } from '../shared/match'
import type { Call, ChatLine, ClientMessage, ErrorCode, Person, RoomState, ServerMessage } from '../shared/protocol'
import { chooseMove, thinkingTime } from './engine/bots'
import { Engine } from './engine/Engine'
import { gradeMove, type Grade } from './engine/grade'
import type { Link, LinkStatus } from './net/link'
import { settings } from './settings'

export interface SessionEvents {
  /** A move was played here or arrived. `own` moves are already where the player put them. */
  move: { event: MoveEvent; own: boolean }
  /** The position changed without a move to animate. */
  reset: undefined
  start: undefined
  /** The countdown has ended and the clocks run. */
  begin: undefined
  over: undefined
  grade: { event: MoveEvent; grade: Grade }
  chat: ChatLine
  call: { from: Seat; call: Call }
  error: ErrorCode
}

/** Nodes for rating a move. Fixed, with a cleared hash, so every device reaches the same rating. */
const GRADE_NODES = 40_000
/** Ratings are dropped rather than shown late when this many are waiting. */
const GRADE_QUEUE = 3

/** What is still worth sending after a lost connection returns. */
const KEPT: ClientMessage['t'][] = ['chat', 'emote', 'resign', 'name', 'seat', 'line', 'config', 'listed']

type Handler<K extends keyof SessionEvents> = (detail: SessionEvents[K]) => void

/**
 * One visit to a room. It keeps a live copy of the match, plays the user's own moves immediately and lets the
 * server confirm or correct them, runs bots when this device is asked to, and rates moves.
 */
export class Session {
  readonly room = signal<RoomState | null>(null)
  readonly me = signal('')
  readonly status = signal<LinkStatus>('connecting')
  readonly chat = signal<ChatLine[]>([])
  readonly unread = signal(0)
  /** Counts match changes; reading it subscribes to the reserves, turns and results in `match`. */
  readonly version = signal(0)
  readonly grades = signal<Record<Seat, Record<Grade, number>>>(noGrades())
  /** The board in front. */
  readonly focus = signal<BoardIndex>(0)
  match: Match | null = null

  readonly seat = computed<Seat | null>(() => this.person(this.me.value)?.seat ?? null)
  readonly isHost = computed(() => this.room.value?.host === this.me.value)

  private link: Link | null = null
  private handlers = new Map<string, Set<Handler<never>>>()
  private offset = 0
  private bestTrip = Infinity
  private trip = 0
  private pinger = 0
  private pending: { seat: Seat; ply: number; move: MoveRequest } | null = null
  private judge = new Engine()
  private botEngine = new Engine()
  private thinking = new Set<Seat>()
  /** The last bot move sent for each seat, so a move on its way is not sent twice. */
  private botSent = new Map<Seat, string>()
  private outbox: { message: ClientMessage; game: number | undefined }[] = []
  private closed = false

  connect(link: Link) {
    this.link = link
    this.pinger = window.setInterval(() => this.ping(), 8000)
  }

  close() {
    this.closed = true
    clearInterval(this.pinger)
    this.send({ t: 'leave' })
    this.link?.close()
    this.judge.stop()
    this.botEngine.stop()
    this.handlers.clear()
  }

  on<K extends keyof SessionEvents>(type: K, handler: Handler<K>) {
    const set = this.handlers.get(type) ?? new Set()
    this.handlers.set(type, set)
    set.add(handler as Handler<never>)
    return () => { set.delete(handler as Handler<never>) }
  }

  emit<K extends keyof SessionEvents>(type: K, detail: SessionEvents[K]) {
    for (const handler of this.handlers.get(type) ?? []) (handler as Handler<K>)(detail)
  }

  /** Sends a message, or keeps it for when the connection is back if it would still make sense then. */
  send(message: ClientMessage) {
    if (this.link?.send(message) || !KEPT.includes(message.t) || this.outbox.length >= 20) return
    this.outbox.push({ message, game: this.match?.state.startsAt })
  }

  private sendKept() {
    // A resignation applies only to the game it was sent in.
    for (const { message, game } of this.outbox.splice(0)) if (message.t !== 'resign' || game === this.match?.state.startsAt) this.send(message)
  }

  /** The server's clock, as closely as the pings can tell. */
  now() { return Date.now() + this.offset }

  person(id: string): Person | undefined { return this.room.value?.people.find(p => p.id === id) }
  at(seat: Seat): Person | undefined { return this.room.value?.people.find(p => p.seat === seat) }

  /** The seat at the bottom of a board, seen from this player's side of the table. */
  bottomSeat(board: BoardIndex): Seat {
    const seat = this.seat.value
    if (seat === null) return board === 0 ? 0 : 3
    return boardOf(seat) === board ? seat : partnerOf(seat)
  }

  // Playing

  /** Plays the user's own move at once and sends it. Returns false when it is not legal. */
  play(move: MoveRequest): boolean {
    const seat = this.seat.value
    if (seat === null || !this.match) return false
    const ply = this.match.state.boards[boardOf(seat)].moves.length
    const event = this.match.play(seat, move, this.now())
    if (!event) return false
    this.pending = { seat, ply, move }
    this.send({ t: 'move', seat, ply, lag: this.trip, move })
    this.applied(event, true)
    return true
  }

  private applied(event: MoveEvent, own: boolean) {
    this.version.value++
    this.emit('move', { event, own })
    void this.rate(event)
    this.runBots()
  }

  receive(message: ServerMessage) {
    if (this.closed) return
    switch (message.t) {
      case 'room': return this.adopt(message)
      case 'move': return this.arrive(message)
      case 'chat':
        this.chat.value = [...this.chat.value, message.line].slice(-80)
        if (message.line.from !== this.me.value) this.unread.value++
        this.emit('chat', message.line)
        return
      case 'call': this.emit('call', message); return
      case 'pong': return this.measure(message.at, message.now)
      case 'error': this.emit('error', message.code); return
    }
  }

  private adopt({ room, you, now, chat, refused }: Extract<ServerMessage, { t: 'room' }>) {
    const before = this.room.value, was = this.match?.state
    if (this.bestTrip === Infinity) this.offset = now - Date.now()
    this.match = room.match ? new Match(room.match) : null
    if (refused !== undefined) this.botSent.delete(refused)
    if (chat) this.botSent.clear()
    if (this.pending) {
      // Unless the server refused this move, the room was sent before the move reached it, so put the move back.
      const { seat, ply, move } = this.pending, moves = this.match?.state.boards[boardOf(seat)].moves
      const waiting = refused !== seat && moves?.length === ply && room.phase === 'playing'
      if (waiting) {
        this.match!.play(seat, move, this.now())
        // Chat comes with a fresh join, so the move may have been lost with the old connection. A repeat is ignored.
        if (chat) this.send({ t: 'move', seat, ply, lag: 0, move })
      }
      else this.pending = null
    }
    const started = room.phase === 'playing' && (before?.phase !== 'playing' || was?.startsAt !== room.match?.startsAt)
    const over = room.phase === 'over' && before?.phase === 'playing'
    batch(() => {
      this.room.value = room
      this.me.value = you
      if (chat) this.chat.value = chat
      if (started) {
        this.grades.value = noGrades()
        this.focus.value = this.seat.value === null ? this.focus.value : boardOf(this.seat.value)
      }
      this.version.value++
    })
    if (started) this.thinking.clear()
    this.emit('reset', undefined)
    if (started) {
      this.emit('start', undefined)
      const game = room.match!.startsAt
      setTimeout(() => {
        if (this.closed || this.match?.state.startsAt !== game) return
        this.version.value++
        this.emit('begin', undefined)
      }, Math.max(0, game - this.now()) + 5)
    }
    if (over) this.emit('over', undefined)
    if (chat) this.sendKept()
    this.runBots()
  }

  private arrive({ seat, ply, move, at, credit, clock }: Extract<ServerMessage, { t: 'move' }>) {
    if (!this.match) return
    const board = this.match.state.boards[boardOf(seat)]
    if (this.pending?.seat === seat && this.pending.ply === ply - 1) this.pending = null
    if (board.moves.length >= ply) {
      if (board.moves[ply - 1].uci !== move.uci) { this.send({ t: 'sync' }); return }
      // The user's own move, confirmed. The server's clock replaces the estimate made here.
      board.moves[ply - 1].clock = clock
      if (board.moves.length === ply && !board.outcome) {
        board.clocks[colorOf(seat) === 'white' ? 0 : 1] = clock
        board.since = at
      }
      return
    }
    const event = board.moves.length === ply - 1 ? this.match.play(seat, move, at, credit) : null
    if (!event) { this.send({ t: 'sync' }); return }
    this.applied(event, false)
  }

  // Clock

  private ping() { this.send({ t: 'ping', at: performance.now() }) }

  private measure(sent: number, serverNow: number) {
    this.trip = performance.now() - sent
    // The fastest replies give the most accurate time. The limit rises slowly, so that a slower network is accepted after a while.
    if (this.trip > this.bestTrip * 1.3 + 8) { this.bestTrip *= 1.15; return }
    this.bestTrip = Math.min(this.trip, this.bestTrip * 1.1)
    this.offset = serverNow + this.trip / 2 - Date.now()
  }

  // Engine

  private async rate(event: MoveEvent) {
    const match = this.match
    if (!match || !settings.value.grades || !match.config.grading || this.judge.busy >= GRADE_QUEUE || document.hidden) return
    const previous = match.state.boards[event.board].moves.at(-2)
    const lines = await this.judge.search({ fen: event.fenBefore, chess960: match.config.start === 'chess960', nodes: GRADE_NODES, lines: 2, fresh: true })
    if (this.closed || this.match?.state.startsAt !== match.state.startsAt) return
    const grade = gradeMove(event, lines, previous ? landing(previous.uci) : null)
    if (!grade) return
    const { [event.seat]: mine } = this.grades.value
    this.grades.value = { ...this.grades.value, [event.seat]: { ...mine, [grade]: mine[grade] + 1 } }
    this.emit('grade', { event, grade })
  }

  /** Starts a search for every bot whose turn it is, when this device runs the bots. */
  private runBots() {
    const room = this.room.value
    if (!room || room.phase !== 'playing' || room.driver !== this.me.value) return
    for (const seat of SEATS) if (this.at(seat)?.bot && !this.thinking.has(seat)) void this.runBot(seat)
  }

  private async runBot(seat: Seat) {
    const match = this.match, level = this.at(seat)?.bot
    if (!match || !level || match.outcome || match.boards[boardOf(seat)].turn !== colorOf(seat)) return
    const game = match.state.startsAt, board = match.state.boards[boardOf(seat)], ply = board.moves.length
    if (board.outcome || this.botSent.get(seat) === `${game}/${ply}`) return
    this.thinking.add(seat)
    const early = Math.max(0, game - this.now())
    const [move] = await Promise.all([
      wait(early).then(() => (this.closed ? null : chooseMove(this.botEngine, this.match ?? match, seat, level))),
      wait(early + thinkingTime(match.clock(seat, this.now()), ply)),
    ])
    if (this.closed || this.match?.state.startsAt !== game) return
    this.thinking.delete(seat)
    const now = this.match.state.boards[boardOf(seat)].moves.length
    if (move && now === ply && this.match.parse(seat, move)) {
      this.botSent.set(seat, `${game}/${ply}`)
      this.send({ t: 'move', seat, ply, lag: 0, move })
    }
    else if (move) this.runBots()
  }
}

const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

/** The square a recorded move ended on. */
function landing(uci: string): number {
  const square = uci.slice(2, 4)
  return square.charCodeAt(0) - 97 + (square.charCodeAt(1) - 49) * 8
}

function noGrades(): Record<Seat, Record<Grade, number>> {
  const none = () => ({ great: 0, brilliant: 0 })
  return { 0: none(), 1: none(), 2: none(), 3: none() }
}
