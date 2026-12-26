import { describeChanges } from './ui/changes'
import { canGrade } from '../shared/config'
import { batch, computed, signal } from '@preact/signals'
import type { PocketRole } from '../shared/board'
import { boardOf, colorOf, seatOf, teamOf, type BoardCount, type BoardIndex, type Seat } from '../shared/seats'
import { Match, type MoveEvent, type MoveRequest } from '../shared/match'
import type { Call, ChatLine, ClientMessage, ErrorCode, Person, RoomState, ServerMessage } from '../shared/protocol'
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
  /** Someone plays on for this player, who was gone for too long. */
  covered: Person | undefined
  grade: { event: MoveEvent; grade: Grade }
  chat: ChatLine
  call: { from: Seat; call: Call }
  error: ErrorCode
}

/** Nodes for rating a move. Fixed, with a cleared hash, so every device reaches the same rating. */
const GRADE_NODES = 40_000
/** Ratings are dropped rather than shown late when this many are waiting. */
const GRADE_QUEUE = 3

/** More than any message takes, in ms. */
const STRAY = 20_000

/** What is still worth sending after a lost connection returns. */
const KEPT: ClientMessage['t'][] = ['chat', 'emote', 'resign', 'ready', 'name', 'seat', 'line', 'config', 'listed']

type Handler<K extends keyof SessionEvents> = (detail: SessionEvents[K]) => void

/**
 * One visit to a room. It keeps a live copy of the match, plays the user's own moves immediately and lets the
 * server confirm or correct them, and rates moves.
 */
export class Session {
  readonly room = signal<RoomState | null>(null)
  readonly me = signal('')
  readonly status = signal<LinkStatus>('connecting')
  readonly chat = signal<ChatLine[]>([])
  /** Lines the browser adds itself count down from zero, so that they never share a number with the server's. */
  private notes = 0
  /** The last line about the rules, and what they were before it. */
  private changed: { id: number; from: RoomState } | null = null
  readonly unread = signal(0)
  /** Counts match changes; reading it subscribes to the reserves, turns and results in `match`. */
  readonly version = signal(0)
  readonly grades = signal<Record<Seat, Record<Grade, number>>>(noGrades())
  /** What each teammate has picked up from the hand they share with this player. */
  readonly reaching = signal<Partial<Record<Seat, PocketRole | null>>>({})
  /** The board in front. */
  readonly focus = signal<BoardIndex>(0)
  match: Match | null = null

  readonly seat = computed<Seat | null>(() => this.person(this.me.value)?.seat ?? null)
  readonly isHost = computed(() => this.room.value?.host === this.me.value)

  private link: Link | null = null
  private handlers = new Map<string, Set<Handler<never>>>()
  private offset = -Infinity
  private trip = 0
  private pinger = 0
  private pending: { seat: Seat; ply: number; move: MoveRequest } | null = null
  private judge = new Engine()
  private outbox: { message: ClientMessage; game: number | undefined }[] = []
  private closed = false

  connect(link: Link) {
    this.link = link
    this.pinger = window.setInterval(() => this.ping(), 8000)
  }

  /** Gives up the seat, too. */
  leave() { this.send({ t: 'leave' }) }

  /** Ends the visit. A player who goes back a page during a game keeps their seat for as long as after a lost connection. */
  close() {
    if (this.room.value?.phase !== 'playing' || this.seat.value === null) this.leave()
    this.closed = true
    clearInterval(this.pinger)
    this.link?.close()
    this.judge.stop()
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
    // A resignation applies only to the game it was sent in, and being ready only to the one that follows.
    for (const { message, game } of this.outbox.splice(0)) if (!['resign', 'ready'].includes(message.t) || game === this.match?.state.startsAt) this.send(message)
  }

  /** The server's clock, as closely as the pings can tell. */
  now() { return Date.now() + (this.offset === -Infinity ? 0 : this.offset) }

  person(id: string): Person | undefined { return this.room.value?.people.find(p => p.id === id) }
  at(seat: Seat): Person | undefined { return this.room.value?.people.find(p => p.seat === seat) }

  /** Who plays in this seat, or after a game who played in it, even if they have gone since. */
  player(seat: Seat): Person | undefined {
    const room = this.room.value, played = room?.phase === 'over' ? room.played.find(p => p.seat === seat) : undefined
    if (!played) return this.at(seat)
    return { ...this.person(played.id) ?? { ...played, online: false, away: null }, seat }
  }

  get boards(): BoardCount { return this.match?.config.boards ?? this.room.value?.config.boards ?? 2 }

  /** The seat at the bottom of a board, seen from this player's side of the table. */
  bottomSeat(board: BoardIndex): Seat {
    return seatOf(this.seat.value === null ? 0 : teamOf(this.seat.value), board)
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
    if (this.reaching.value[event.seat]) this.reaching.value = { ...this.reaching.value, [event.seat]: null }
    this.version.value++
    this.emit('move', { event, own })
    void this.rate(event)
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
      case 'call': {
        const person = this.at(message.from)
        if (person) this.chat.value = [...this.chat.value, { id: --this.notes, from: person.id, name: person.name, face: person.face, scope: 'team' as const, team: teamOf(message.from), at: this.now(), call: message.call }].slice(-80)
        this.emit('call', message)
        return
      }
      case 'reach': this.reaching.value = { ...this.reaching.value, [message.from]: message.role }; return
      case 'pong': return this.measure(message.at, message.now)
      case 'error': this.emit('error', message.code); return
    }
  }

  private adopt({ room, you, now, chat, refused }: Extract<ServerMessage, { t: 'room' }>) {
    // A room that has been playing since before an update does not say who played.
    room.played ??= []
    const before = this.room.value, was = this.match?.state, had = this.seat.value
    this.agree(now)
    this.match = room.match ? new Match(room.match) : null
    if (this.pending) {
      // Unless the server refused this move, the room was sent before the move reached it, so put the move back.
      const { seat, ply, move } = this.pending, moves = this.match?.state.boards[boardOf(seat)].moves
      const waiting = refused !== seat && moves?.length === ply && room.phase === 'playing'
      if (waiting) {
        this.match!.play(seat, move, this.now())
        // After a fresh join, the move may have been lost with the old connection. A repeat is ignored.
        if (chat) this.send({ t: 'move', seat, ply, lag: 0, move })
      }
      else this.pending = null
    }
    const started = room.phase === 'playing' && (before?.phase !== 'playing' || was?.startsAt !== room.match?.startsAt)
    const over = room.phase === 'over' && before?.phase === 'playing'
    batch(() => {
      this.room.value = room
      this.reaching.value = {}
      this.me.value = you
      if (chat) this.chat.value = chat
      if (before && before.code === room.code) this.notice(before, room)
      if (started) {
        this.grades.value = noGrades()
      }
      if (this.focus.value >= room.config.boards) this.focus.value = 0
      // Before a game and at its start, a player has their own board in front.
      if ((started || room.phase === 'lobby' || this.seat.value !== had) && this.seat.value !== null) this.focus.value = boardOf(this.seat.value)
      this.version.value++
    })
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
    if (had !== null && this.seat.value === null && before?.phase === 'playing' && room.phase === 'playing') this.emit('covered', this.at(had))
    if (chat) { this.sendKept(); this.ping() }
  }

  /** Puts it in the chat when someone comes or goes, or when the host changes the rules. */
  private notice(before: RoomState, after: RoomState) {
    const line = (note: string) => ({ id, name, face }: Person): ChatLine => ({ id: --this.notes, from: id, name, face, scope: 'all', team: null, at: this.now(), note })
    const lines = [...after.people.filter(p => !before.people.some(q => q.id === p.id)).map(line('joined')), ...before.people.filter(p => !after.people.some(q => q.id === p.id)).map(line('left'))]
    if (lines.length) this.chat.value = [...this.chat.value, ...lines].slice(-80)
    const host = this.person(after.host)
    if (!host || !describeChanges(before, after)) return
    // Several changes in a row are one line, which says what is different in the end.
    const last = this.chat.value.at(-1), run = this.changed && last?.id === this.changed.id && last.from === host.id ? this.changed : null, from = run?.from ?? before, words = describeChanges(from, after), kept = run ? this.chat.value.slice(0, -1) : this.chat.value
    if (!words) { this.chat.value = kept; this.changed = null; return }
    const next = line(words)(host)
    this.changed = { id: next.id, from }
    this.chat.value = [...kept, next].slice(-80)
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
    this.agree(serverNow, this.trip)
  }

  /**
   * Moves the server's clock as we know it into the range that a message allows: the server wrote `serverNow` at least 0 and at most `trip` ms ago.
   * A slow message allows a wide range and changes nothing, so the clocks on the page never jump because of one.
   */
  private agree(serverNow: number, trip = Infinity) {
    const least = serverNow - Date.now(), most = least + trip
    // The device's own clock was set to another time.
    if (this.offset > least + STRAY) this.offset = least
    this.offset = Math.min(most, Math.max(least, this.offset))
  }

  // Engine

  private async rate(event: MoveEvent) {
    const match = this.match
    if (!match || !settings.value.grades || !match.config.grading || !canGrade(match.config.variant) || this.judge.busy >= GRADE_QUEUE || document.hidden) return
    const previous = match.state.boards[event.board].moves.at(-2)
    const lines = await this.judge.search({ fen: event.fenBefore, chess960: ['chess960', 'double960'].includes(match.config.variant), nodes: GRADE_NODES, lines: 2, fresh: true })
    if (this.closed || this.match?.state.startsAt !== match.state.startsAt) return
    const grade = gradeMove(event, lines, previous ? landing(previous.uci) : null)
    if (!grade) return
    const { [event.seat]: mine } = this.grades.value
    this.grades.value = { ...this.grades.value, [event.seat]: { ...mine, [grade]: mine[grade] + 1 } }
    this.emit('grade', { event, grade })
  }
}

/** The square a recorded move ended on. */
function landing(uci: string): number {
  const square = uci.slice(2, 4)
  return square.charCodeAt(0) - 97 + (square.charCodeAt(1) - 49) * 8
}

function noGrades(): Record<Seat, Record<Grade, number>> {
  const none = () => ({ great: 0, brilliant: 0 })
  return { 0: none(), 1: none(), 2: none(), 3: none(), 4: none(), 5: none() }
}
