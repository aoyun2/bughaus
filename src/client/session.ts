import { describeChanges } from './ui/changes'
import { canGrade, isCustom } from '../shared/config'
import { batch, computed, signal } from '@preact/signals'
import type { PocketRole } from '../shared/board'
import { boardOf, colorOf, othersFrom, seatOf, teamOf, type BoardCount, type BoardIndex, type Passing, type Seat } from '../shared/seats'
import { Match, type BoardState, type MoveEvent, type MoveRequest } from '../shared/match'
import { randomFace, type Call, type ChatLine, type ClientMessage, type ErrorCode, type Person, type RoomState, type ServerMessage } from '../shared/protocol'
import { Engine } from './engine/Engine'
import { gradeMove, type Grade } from './engine/grade'
import { avoid, type Link, type LinkStatus } from './net/link'
import { settings } from './settings'

/** A line of the chat, with whoever else is in its emote. */
export type Line = ChatLine & { other?: number }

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
  chat: Line
  call: { from: Seat; call: Call }
  error: ErrorCode
}

/** Nodes for rating a move. Fixed, with a cleared hash, so every device reaches the same rating. */
const GRADE_NODES = 40_000
/** Ratings are dropped rather than shown late when this many are waiting. */
const GRADE_QUEUE = 3

/** More than any message takes, in ms. */
const STRAY = 20_000
/** A clock that is wrong by less than this waits for the time to catch up. An increment adds at least as much. */
const SLACK = 1000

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
  readonly chat = signal<Line[]>([])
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
  /** Whether someone who played looks at all the boards after the game. */
  readonly viewing = signal(false)
  /** Without a game of their own to play, someone sees every board at the same size. */
  readonly watching = computed(() => this.seat.value === null || this.viewing.value)
  readonly isHost = computed(() => this.room.value?.host === this.me.value)

  private link: Link | null = null
  private handlers = new Map<string, Set<Handler<never>>>()
  private offset = -Infinity
  /** How long the last messages to the server and back took, in ms. */
  private trips: number[] = []
  /** What each clock last showed. */
  private shown = new Map<Seat, number>()
  /** The turn this player has or had last, and when it began on this screen. */
  private turn = { of: '', at: 0 }
  /** What the last few moves of each seat got back for their way to the server. */
  private credits = new Map<Seat, number[]>()
  private pinger = 0
  private pending: { seat: Seat; ply: number; move: MoveRequest } | null = null
  /** The moves on this player's board before the connection was lost, while some may have to be sent again. */
  private lost: { game: number; moves: BoardState['moves'] } | null = null
  private judge = new Engine()
  private outbox: { message: ClientMessage; game: number | undefined }[] = []
  private closed = false

  connect(link: Link) {
    this.link = link
    this.pinger = window.setInterval(() => this.ping(), 8000)
  }

  /** Gives up the seat, too. Whoever leaves a room with unusual rules before a game does not want them, so quick join looks elsewhere. */
  leave() {
    const room = this.room.value
    if (room?.phase === 'lobby' && isCustom(room.config)) avoid(room.code)
    this.send({ t: 'leave' })
  }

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

  /** Puts someone on a seat at once, without waiting for the server, which answers with the room as it really is. Whoever was there gets the seat they had. */
  place({ id, seat: from }: Person, seat: Seat, message: ClientMessage) {
    this.send(message)
    const room = this.room.value!
    this.room.value = { ...room, people: room.people.map(p => p.id === id ? { ...p, seat } : p.seat === seat ? { ...p, seat: from } : p) }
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

  get passing(): Passing { return this.match?.config.passing ?? this.room.value?.config.passing ?? 'circle' }
  /** The boards beside one, in the order they are shown. */
  others(board: BoardIndex) { return othersFrom(board, this.boards, this.passing) }

  /** The seat at the bottom of a board, seen from this player's side of the table. */
  bottomSeat(board: BoardIndex): Seat {
    return seatOf(this.seat.value === null ? 0 : teamOf(this.seat.value), board)
  }

  // Playing

  /** Plays the user's own move at once and sends it. Returns false when it is not legal. */
  play(move: MoveRequest, spent = this.spent()): boolean {
    const seat = this.seat.value
    if (seat === null || !this.match) return false
    const ply = this.match.state.boards[boardOf(seat)].moves.length
    const event = this.match.play(seat, move, this.now(), this.late(seat, spent))
    if (!event) return false
    this.pending = { seat, ply, move }
    this.send({ t: 'move', seat, ply, spent, move })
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
        const line = this.cast(message.line)
        this.chat.value = [...this.chat.value, line].slice(-80)
        if (message.line.from !== this.me.value) this.unread.value++
        this.emit('chat', line)
        return
      case 'call': {
        const person = this.at(message.from)
        if (person) this.chat.value = [...this.chat.value, { id: --this.notes, from: person.id, name: person.name, face: person.face, scope: 'team' as const, team: teamOf(message.from), at: this.now(), call: message.call }].slice(-80)
        this.emit('call', message)
        return
      }
      case 'reach': this.reaching.value = { ...this.reaching.value, [message.from]: message.role }; return
      case 'pong': return this.measure(message.at, message.now)
      case 'error':
        if (message.code === 'kicked' && this.room.value) avoid(this.room.value.code)
        this.emit('error', message.code)
        return
    }
  }

  private adopt({ room, you, now, chat, refused }: Extract<ServerMessage, { t: 'room' }>) {
    // A room that has been playing since before an update does not say who played.
    room.played ??= []
    const before = this.room.value, was = this.match?.state, had = this.seat.value
    this.agree(now)
    this.match = room.match ? new Match(room.match) : null
    this.begin()
    if (this.pending) {
      // Unless the server refused this move, the room was sent before the move reached it, so put the move back.
      const { seat, ply, move } = this.pending, moves = this.match?.state.boards[boardOf(seat)].moves
      const waiting = refused !== seat && moves?.length === ply && room.phase === 'playing'
      if (waiting) {
        const spent = this.spent()
        this.match!.play(seat, move, this.now(), this.late(seat))
        // After a fresh join, the move may have been lost with the old connection. A repeat is ignored.
        if (chat) this.send({ t: 'move', seat, ply, spent, move })
      }
      else this.pending = null
    }
    const started = room.phase === 'playing' && (before?.phase !== 'playing' || was?.startsAt !== room.match?.startsAt)
    const over = room.phase === 'over' && before?.phase === 'playing'
    batch(() => {
      this.room.value = room
      this.reaching.value = {}
      this.me.value = you
      if (chat) this.chat.value = chat.map(line => this.chat.value.find(({ id, from }) => id === line.id && from === line.from) ?? this.cast(line))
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
    if (refused !== undefined) this.lost = null
    else if (was && room.match?.startsAt === was.startsAt && this.seat.value !== null) {
      const board = boardOf(this.seat.value), { moves } = was.boards[board]
      // A second loss can come before everything from the first has been sent again.
      if (moves.length > room.match.boards[board].moves.length && moves.length > (this.lost?.game === was.startsAt ? this.lost.moves.length : 0)) this.lost = { game: was.startsAt, moves }
    }
    this.recall()
  }

  /**
   * A server that stopped can have lost the last moves, but the players still have them. Each player sends their own again, one after the other as their
   * turns come up, and the server treats them like new ones. Something else played in the meantime ends this.
   */
  private recall() {
    const seat = this.seat.value, now = this.match?.state, { lost } = this
    if (!lost || seat === null || !now || this.pending) return
    const moves = now.boards[boardOf(seat)].moves, next = lost.moves[moves.length]
    if (now.startsAt !== lost.game || !next || moves.some(({ uci }, i) => uci !== lost.moves[i].uci)) { this.lost = null; return }
    if ((moves.length % 2 === 0) === (colorOf(seat) === 'white')) {
      // What the clock showed after the move says how long it took the first time.
      const { clocks } = now.boards[boardOf(seat)], { increment, delay } = now.config
      this.play({ uci: next.uci, donor: next.donor }, Math.max(0, clocks[moves.length % 2] + (increment + delay) * 1000 - next.clock))
    }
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

  /** Some emotes have somebody else in them. That is another player, or else someone who watches, or else a character made up for it. It follows from the number of the line, so everyone sees the same one. */
  other(from: string, id: number): number {
    const chance = (Math.imul(id ^ id >>> 15, 2654435761) >>> 0) / 2 ** 32, others = this.room.value?.people.filter(p => p.online && p.id !== from) ?? []
    const players = others.filter(p => p.seat !== null).sort((a, b) => a.seat! - b.seat!), pool = players.length ? players : others.sort((a, b) => a.id < b.id ? -1 : 1)
    return pool[Math.floor(chance * pool.length)]?.face ?? randomFace(() => chance)
  }

  private cast(line: ChatLine): Line { return line.emote ? { ...line, other: this.other(line.from, line.id) } : line }

  private hinted = false
  /** Puts something worth knowing in the chat, once for each visit to a room. */
  hint(note: string) {
    if (this.hinted) return
    this.hinted = true
    this.chat.value = [...this.chat.value, { id: --this.notes, from: '', name: '', face: 0, scope: 'all' as const, team: null, at: this.now(), note }].slice(-80)
  }

  private arrive({ seat, ply, move, at, credit, clock }: Extract<ServerMessage, { t: 'move' }>) {
    if (!this.match) return
    this.credits.set(seat, [credit, ...this.credits.get(seat) ?? []].slice(0, 4))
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
    this.begin(performance.now())
    this.applied(event, false)
    this.recall()
  }

  // Clock

  /** How long a message takes in one direction, in ms. */
  private get way() { return this.trips.length ? Math.min(...this.trips) / 2 : 0 }

  /** Notes when a turn of this player began here: now if the move before it has just arrived, and otherwise when it began for the server. */
  private begin(at?: number) {
    const { match } = this, seat = this.seat.value
    if (!match || seat === null) return
    const { moves, since } = match.state.boards[boardOf(seat)], of = `${match.state.startsAt}/${moves.length}`
    if (since !== null && of !== this.turn.of) this.turn = { of, at: at ?? performance.now() - (this.now() - since) }
  }

  /** How long this player has had the turn on their own screen, in ms. */
  private spent() { return Math.max(0, performance.now() - this.turn.at) }

  /** How much later than on this screen the turn ends for the server. */
  private late(seat: Seat, spent = this.spent()) { return Math.max(0, this.now() - (this.match!.state.boards[boardOf(seat)].since ?? 0) - spent) }

  /**
   * The time to show for a seat. News of a move is always late, and the server gives each player back what their move spends on the network, so a clock
   * that simply ran on would run too far during every move and then jump back. This one runs as far behind as the news. What is left of a jump, when
   * the network is uneven, is waited out: a clock never goes up by a little.
   */
  clock(seat: Seat): number {
    const { match } = this
    if (!match) return 0
    const left = match.clock(seat, this.now() - (seat === this.seat.value && match.canMove(seat, this.now()) ? this.late(seat) : this.way + Math.min(...this.credits.get(seat) ?? [0]))), before = this.shown.get(seat) ?? 0
    const steady = left > before && left - before < SLACK ? before : left
    this.shown.set(seat, steady)
    return steady
  }

  private ping() { this.send({ t: 'ping', at: performance.now() }) }

  private measure(sent: number, serverNow: number) {
    const trip = performance.now() - sent
    this.trips = [trip, ...this.trips].slice(0, 4)
    this.agree(serverNow, trip)
    this.send({ t: 'here', at: serverNow })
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
