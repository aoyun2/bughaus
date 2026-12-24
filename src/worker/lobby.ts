import { DurableObject } from 'cloudflare:workers'
import { Match } from '../shared/match'
import { HALLS, hallOf, type LobbyMessage, type RoomState, type WatchMessage } from '../shared/protocol'
import type { RoomOptions } from '../shared/room'
import type { Env } from './env'
import { clockKey, inOrder, type HallReport } from './hall'

/** A finished game stays on the home page this long before the next one takes its place. */
const SHOWN_AFTER = 6000

const NOTHING: HallReport = { rows: [], waiting: [], game: null, full: false, empty: false }

/**
 * The home page's server. It knows what every hall reports, sends people to a hall with space, and shows the public
 * list and one public game. No room depends on it, so a crowd on the home page does not slow down games.
 */
export class Lobby extends DurableObject<Env> {
  private halls = new Map<number, HallReport>()
  /** The game on the home page, and the connection its moves arrive on. */
  private live: { feed: WebSocket; room: RoomState | null; match: Match | null } | null = null
  /** Whether a finished game is still being shown, or the next one is being connected. */
  private busy = false
  /** The hall that last opened a room for quick pairing, by clock. */
  private opened = new Map<string, number>()
  /** Quick pairing takes one person at a time for each clock, so that people who arrive together share a room. */
  private turns = new Map<string, Promise<unknown>>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => {
      const known = await ctx.storage.get<number[]>('halls') ?? []
      const reports = await Promise.all(known.map(hall => this.hall(hall).report().catch(() => NOTHING)))
      known.forEach((hall, i) => this.halls.set(hall, reports[i]))
    })
    void this.showNext()
  }

  private hall(number: number) { return this.env.HALL.getByName(String(number)) }

  // Finding rooms. Each returns null when every hall is full or out of reach.

  /** Opens a room in the first hall with space. */
  async open(options: RoomOptions): Promise<string | null> {
    for (let hall = 0; hall < HALLS; hall++) {
      if (this.halls.get(hall)?.full) continue
      if (!this.halls.has(hall)) this.know(hall, NOTHING)
      const code = await this.hall(hall).open(options).catch(() => null)
      if (code) return code
      this.halls.set(hall, { ...this.halls.get(hall) ?? NOTHING, full: true })
    }
    return null
  }

  /** A seat in a public room with this clock and the usual rules, or a new room. */
  quick(time: number, increment: number): Promise<string | null> {
    const clock = clockKey(time, increment)
    const turn = (this.turns.get(clock) ?? Promise.resolve()).then(() => this.pair(clock, time, increment))
    const settled = turn.catch(() => {}).then(() => { if (this.turns.get(clock) === settled) this.turns.delete(clock) })
    this.turns.set(clock, settled)
    return turn
  }

  private async pair(clock: string, time: number, increment: number) {
    const last = this.opened.get(clock), waiting = [...this.halls].filter(([, report]) => report.waiting.includes(clock)).map(([hall]) => hall)
    for (const hall of new Set(last === undefined ? waiting : [last, ...waiting])) {
      const code = await this.hall(hall).reserve(time, increment).catch(() => null)
      if (code) return code
    }
    const code = await this.open({ listed: true, auto: true, config: { time, increment } })
    if (code) this.opened.set(clock, hallOf(code))
    return code
  }

  // What halls report

  hear(hall: number, report: HallReport) {
    const before = this.rows()
    this.know(hall, report)
    if (before !== this.rows()) this.tell(this.rows())
    void this.showNext()
  }

  /** Halls with rooms are remembered, so that the lobby can ask them for reports after a restart. */
  private know(hall: number, report: HallReport) {
    const known = this.halls.has(hall)
    if (report.empty) this.halls.delete(hall)
    else this.halls.set(hall, report)
    if (known === report.empty) void this.ctx.storage.put('halls', [...this.halls.keys()])
  }

  private rows() { return JSON.stringify({ t: 'rooms', rooms: inOrder([...this.halls.values()].flatMap(({ rows }) => rows)) } satisfies LobbyMessage) }

  // People on the home page

  fetch() {
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.send(this.rows())
    server.send(JSON.stringify(this.picture()))
    void this.showNext()
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket: WebSocket) { socket.close(1008, 'refused') }
  webSocketClose(socket: WebSocket) { this.gone(socket) }
  webSocketError(socket: WebSocket) { this.gone(socket) }

  /** Nobody is left to watch, so the game's moves are no longer needed. */
  private gone(socket: WebSocket) {
    if (this.ctx.getWebSockets().some(other => other !== socket && other.readyState === WebSocket.OPEN)) return
    this.live?.feed.close(1000)
    this.live = null
  }

  private tell(text: string) {
    for (const socket of this.ctx.getWebSockets()) try { socket.send(text) } catch { /* Closing. */ }
  }

  // The game on the home page

  private picture(): LobbyMessage {
    return { t: 'live', message: this.live?.room ? { t: 'room', you: '', room: this.live.room, now: Date.now() } : null }
  }

  /** Connects to the public game with the most people in it, unless a game is being shown or nobody is here to see one. */
  private async showNext() {
    if (this.live || this.busy || !this.ctx.getWebSockets().length) return
    const [best] = [...this.halls].flatMap(([hall, { game }]) => (game ? { hall, ...game } : [])).sort((a, b) => b.seated - a.seated)
    if (!best) return
    this.busy = true
    const feed = await this.hall(best.hall).fetch(`https://hall/api/watch/${best.code}`, { headers: { upgrade: 'websocket' } }).then(answer => answer.webSocket, () => null)
    this.busy = false
    if (!feed) return
    feed.accept()
    if (!this.ctx.getWebSockets().length) return feed.close(1000)
    const live = this.live = { feed, room: null, match: null }
    feed.addEventListener('message', ({ data }) => { if (this.live === live) this.follow(JSON.parse(data as string)) })
    feed.addEventListener('close', () => { if (this.live === live) this.rest() })
    feed.addEventListener('error', () => { if (this.live === live) this.rest() })
  }

  /** Keeps the position up to date for people who arrive later, and passes on what happened. */
  private follow(message: WatchMessage) {
    const { live } = this
    if (!live) return
    if (message.t === 'room') {
      live.room = message.room
      live.match = message.room.match ? new Match(message.room.match) : null
    } else live.match?.play(message.seat, message.move, message.at, message.credit)
    this.tell(JSON.stringify({ t: 'live', message } satisfies LobbyMessage))
  }

  private rest() {
    this.live = null
    this.busy = true
    setTimeout(() => {
      this.busy = false
      void this.showNext().then(() => { if (!this.live) this.tell(JSON.stringify(this.picture())) })
    }, SHOWN_AFTER)
  }
}
