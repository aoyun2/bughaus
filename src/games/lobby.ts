import { DurableObject } from 'cloudflare:workers'
import { Match } from '../shared/match'
import { gather, tagOf, type Visitor } from '../shared/crowd'
import { BEAT, BEAT_EVERY, cleanName, HALLS, hallOf, isFace, isKey, type Hello, type LobbyMessage, type RoomState, type WatchMessage } from '../shared/protocol'
import type { RoomOptions } from '../shared/room'
import type { BoardCount } from '../shared/seats'
import type { Env } from './env'
import { clockKey, deployed, inOrder, type HallReport } from './hall'

/** A finished game stays on the home page this long before the next one takes its place. */
const SHOWN_AFTER = 6000

/** The home page gets news at most this often, plus this long for each person on it, in ms. */
const NEWS_AFTER = 1200, NEWS_EACH = 4
/** A page that has not been heard from for this long is gone, in ms. */
const SILENT = BEAT_EVERY * 2.25
/** A name and a character take less than this many characters, and nobody changes theirs this often in one visit. */
const HELLO_MAX = 300, HELLOS = 60

const NOTHING: HallReport = { rows: [], waiting: [], game: null, people: [], full: false, empty: false }

/** What is kept with the connection of someone on the home page. */
interface Card extends Visitor { said: number }

const parse = (text: string): Partial<Hello> | null => { try { return JSON.parse(text) as Partial<Hello> } catch { return null } }

/**
 * The home page's server. It knows what every hall reports, sends people to a hall with space, and shows the public
 * list and one public game. No room depends on it, so a crowd on the home page does not slow down games.
 */
export class Lobby extends DurableObject<Env> {
  private halls = new Map<number, HallReport>()
  /** When the code of each hall was deployed, as far as they have said. */
  private versions = new Map<number, number>()
  /** The game on the home page, and the connection its moves arrive on. */
  private live: { feed: WebSocket; room: RoomState | null; match: Match | null } | null = null
  /** The code of the room whose game is on the home page, for as long as it is there. */
  private shown: string | null = null
  /** Whether a finished game is still being shown, or the next one is being connected. */
  private busy = false
  private gathering = false
  private told = { rows: '', here: '' }
  /** The hall that last opened a room for quick join, by clock. */
  private opened = new Map<string, number>()
  /** Quick join takes one person at a time for each clock, so that people who arrive together share a room. */
  private turns = new Map<string, Promise<unknown>>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(BEAT, BEAT))
    void ctx.blockConcurrencyWhile(async () => {
      const known = await ctx.storage.get<number[]>('halls') ?? []
      const reports = await Promise.all(known.map(hall => this.hall(hall).report().catch(() => NOTHING)))
      known.forEach((hall, i) => this.halls.set(hall, reports[i]))
    })
    void this.showNext()
  }

  private hall(number: number) { return this.env.HALL.getByName(String(number)) }

  // Finding rooms. Each returns null when every hall is full or out of reach.

  /** Opens a room in the first hall with space. Halls that keep older code until their games are over come last. */
  async open(options: RoomOptions): Promise<string | null> {
    const behind = (hall: number) => (this.versions.get(hall) ?? Infinity) < deployed(this.env)
    for (const hall of Array.from({ length: HALLS }, (_, i) => i).sort((a, b) => Number(behind(a)) - Number(behind(b)))) {
      if (this.halls.get(hall)?.full) continue
      if (!this.halls.has(hall)) this.know(hall, NOTHING)
      const ask = () => this.hall(hall).open(options, deployed(this.env)), code = await ask().catch(ask).catch(() => null)
      if (code) return code
      this.halls.set(hall, { ...this.halls.get(hall) ?? NOTHING, full: true })
    }
    return null
  }

  /** A seat in a public room with this clock, one with the usual rules if there is any, or a new room. `skip` has the codes of rooms not to go to. */
  quick(time: number, increment: number, boards: BoardCount, skip: string[] = []): Promise<string | null> {
    const clock = clockKey(time, increment, boards)
    const turn = (this.turns.get(clock) ?? Promise.resolve()).then(() => this.pair(clock, time, increment, boards, skip))
    const settled = turn.catch(() => {}).then(() => { if (this.turns.get(clock) === settled) this.turns.delete(clock) })
    this.turns.set(clock, settled)
    return turn
  }

  private async pair(clock: string, time: number, increment: number, boards: BoardCount, skip: string[]) {
    const last = this.opened.get(clock)
    for (const custom of [false, true]) {
      const key = clockKey(time, increment, boards, custom), waiting = [...this.halls].filter(([, report]) => report.waiting.includes(key)).map(([hall]) => hall)
      // The hall that opened the last room may not have reported it yet.
      for (const hall of new Set(last === undefined ? waiting : [last, ...waiting])) {
        const code = await this.hall(hall).reserve(time, increment, boards, custom, skip).catch(() => null)
        if (code) return code
      }
    }
    const code = await this.open({ listed: true, auto: true, config: { time, increment, boards } })
    if (code) this.opened.set(clock, hallOf(code))
    return code
  }

  // What halls report

  /** Takes a hall's report, and answers with when this lobby was deployed. Whichever of the two is older restarts. */
  hear(hall: number, report: HallReport, version = 0) {
    if (version > deployed(this.env)) setTimeout(() => this.ctx.abort('A newer version was deployed'), 50)
    this.versions.set(hall, version)
    this.know(hall, report)
    this.newsSoon()
    void this.showNext()
    return deployed(this.env)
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

  /** The only thing someone here may say is who they are. */
  webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    const { said = 0, since } = (socket.deserializeAttachment() ?? {}) as Partial<Card>, hello = typeof data === 'string' && data.length < HELLO_MAX && said < HELLOS ? parse(data) : null
    if (hello?.t !== 'me' || typeof hello.name !== 'string' || typeof hello.key !== 'string' || !isKey(hello.key) || !isFace(hello.face)) return socket.close(1008, 'refused')
    socket.serializeAttachment({ who: tagOf(hello.key), name: cleanName(hello.name), face: hello.face, said: said + 1, since: since ?? Date.now() } satisfies Card)
    // Whoever has just come or changed their name sees themselves at once. The others are told with the next news.
    socket.send(this.here())
    this.newsSoon()
    void this.ctx.storage.getAlarm().then(at => (at === null ? this.ctx.storage.setAlarm(Date.now() + SILENT) : undefined))
  }
  webSocketClose(socket: WebSocket) { this.gone(socket) }
  webSocketError(socket: WebSocket) { this.gone(socket) }

  /** Nobody is left to watch, so the game's moves are no longer needed. */
  private gone(socket: WebSocket) {
    this.newsSoon()
    if (this.ctx.getWebSockets().some(other => other !== socket && other.readyState === WebSocket.OPEN)) return
    this.live?.feed.close(1000)
    this.live = null
  }

  private tell(text: string) {
    for (const socket of this.ctx.getWebSockets()) try { socket.send(text) } catch { /* Closing. */ }
  }

  /** Who is on the site. */
  private here() {
    const visitors = this.ctx.getWebSockets().flatMap(socket => (socket.readyState === WebSocket.OPEN && socket.deserializeAttachment() as Card | null) || [])
    // A hall that still has older code does not say who is there.
    return JSON.stringify(gather(visitors, [...this.halls.values()].flatMap(({ people }) => people ?? []), this.shown))
  }

  /** Lets go of pages that have gone silent, such as those on a phone that went to sleep. */
  override async alarm() {
    const now = Date.now()
    let left = 0
    for (const socket of this.ctx.getWebSockets()) {
      const heard = Math.max(this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0, (socket.deserializeAttachment() as Card | null)?.since ?? 0)
      if (now - heard < SILENT) left++
      else { socket.serializeAttachment(null); socket.close(4005, 'silent') }
    }
    this.newsSoon()
    if (left) await this.ctx.storage.setAlarm(now + SILENT)
  }

  /** Sends the list and who is here, if they changed. What changes in the meantime goes out together, and the more people there are, the longer that takes. */
  private newsSoon() {
    if (this.gathering) return
    this.gathering = true
    setTimeout(() => {
      this.gathering = false
      for (const news of ['rows', 'here'] as const) {
        const now = this[news]()
        if (now === this.told[news]) continue
        this.told[news] = now
        this.tell(now)
      }
    }, Math.max(NEWS_AFTER, this.ctx.getWebSockets().length * NEWS_EACH))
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
    this.shown = best.code
    this.newsSoon()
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
      void this.showNext().then(() => {
        if (this.live) return
        this.shown = null
        this.tell(JSON.stringify(this.picture()))
        this.newsSoon()
      })
    }, SHOWN_AFTER)
  }
}
