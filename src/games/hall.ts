import { DurableObject } from 'cloudflare:workers'
import { isCustom } from '../shared/config'
import { tagOf, type Present } from '../shared/crowd'
import { isKey, makeCode, ROWS_MAX, type ClientMessage, type ListedRoom, type RoomCard, type ServerMessage, type WatchMessage } from '../shared/protocol'
import { Room, type RoomHost, type RoomOptions, type SavedRoom } from '../shared/room'
import type { BoardCount } from '../shared/seats'
import type { Env } from './env'

const MESSAGE_MAX = 4096
/** Messages to players do not wait for a room to be written to storage. */
const UNHURRIED = { allowUnconfirmed: true }
/** What a socket may send in ten seconds. A move costs one. A message that makes the server send the whole room to everyone costs more. */
const RATE = 120, ROOM_COST = 3
const CHEAP = ['move', 'ping', 'here', 'chat', 'emote', 'call', 'reach']
/**
 * Changed rooms are stored together this long after the first change, in ms, and a little later for each room. A server can stop at any time, as it does
 * after every update. The players then send the moves that were not stored again, so this only has to be short enough that they are few.
 */
const SAVE_AFTER = 4000, SAVE_EACH = 100, SAVE_MOST = 15_000
/** The lobby hears about changes at most this often. */
const REPORT_AFTER = 800
/** How soon a full hall, or one that could not reach the lobby, reports again. */
const REPORT_AGAIN = 10_000
/** A quick join keeps a seat for whoever was sent there, until they arrive or this much time passes. */
const RESERVED = 10_000
/** A hall with this many people opens no more rooms. Rooms it has can still fill up, so this is below what a hall can carry. */
const PEOPLE_MAX = 1000
/** A hall keeps at most this many rooms, which bounds its memory when many are opened and left empty. */
const ROOMS_MAX = 2000
/** A room that was just opened or left counts as a full table this long, because its people may be on their way. */
const EXPECTED = 60_000

/** A socket that has been silent this long is asked for an answer, and after twice as long it counts as dead. */
const SILENT = 13_000

/** What a socket belongs to: a person in a room, or nobody yet. The lobby's own sockets only watch. */
interface Ticket { room: string; person: string | null; watching?: true }

/** What the lobby needs to know about a hall. */
export interface HallReport {
  /** The rooms to show in the public list. */
  rows: ListedRoom[]
  /** The clocks for which quick join may find a seat here, each under its `clockKey`. */
  waiting: string[]
  /** The public game on two boards with the most people in it, for the home page. */
  game: { code: string; seated: number } | null
  /** Everyone in a room here, private ones included. */
  people: Present[]
  full: boolean
  empty: boolean
}

/** When the code that is running was deployed. */
export const deployed = (env: Env) => Date.parse(env.VERSION?.timestamp ?? '') || 0

export const clockKey = (time: number, increment: number, boards: BoardCount, custom = false) => `${time}+${increment} on ${boards}${custom ? ', custom rules' : ''}`
/** Whether someone can still join this room and play. */
const isFree = ({ open, seated, boards }: ListedRoom) => open && seated < boards * 2
/** Rooms to join first, fullest first, then games to watch. */
export const inOrder = (rows: ListedRoom[]) =>
  rows.sort((a, b) => Number(isFree(b)) - Number(isFree(a)) || b.seated - a.seated).slice(0, ROWS_MAX)

/** One room, with everything the hall does for it. */
class Table implements RoomHost {
  readonly room: Room
  row: ListedRoom | null = null
  /** When each seat promised by quick join lapses. */
  promised: number[] = []
  /** The people the lobby knows of. */
  private told = ''
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(readonly code: string, readonly saved: SavedRoom, private hall: Hall) { this.room = new Room(saved, this) }

  now() { return Date.now() }
  send(person: string, message: ServerMessage) { this.hall.deliver(this.code, person, message) }
  save() { this.hall.changed(this.code) }
  list(row: ListedRoom | null) {
    const present = JSON.stringify(this.present)
    if (JSON.stringify(row) === JSON.stringify(this.row) && present === this.told) return
    this.row = row
    this.told = present
    this.hall.reportSoon()
  }
  show(message: WatchMessage) { this.hall.show(this, message) }
  wake(at: number | null) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = at === null ? null : setTimeout(() => this.hall.tick(this.code), Math.max(0, at - Date.now()) + 5)
  }
  close() { this.wake(null) }

  /** What quick join looks for this room by. */
  get key() { const { config } = this.room.state; return clockKey(config.time, config.increment, config.boards, isCustom(config)) }

  private get places() { return this.room.state.config.boards * 2 }

  /** Everyone here. */
  get present(): Present[] {
    const { state, keys } = this.saved, tags = new Map(Object.entries(keys).map(([key, id]) => [id, tagOf(key)]))
    return state.people.filter(p => p.online).map(({ id, face, seat }) => ({ who: tags.get(id)!, face, ...(state.listed && seat !== null ? { at: this.code } : {}) }))
  }

  /** People here, or a full table while they are expected. */
  get people() {
    const { emptySince } = this.saved, { people } = this.room.state
    return emptySince !== null && Date.now() - emptySince > EXPECTED ? 0 : Math.max(this.places, people.filter(p => p.online).length)
  }

  /** Whether quick join may bring people here: a public room with a free seat that is not in a game. */
  get isWaiting() {
    const { row, promised, room: { state } } = this
    return state.people.filter(p => p.seat !== null).length < this.places && (row ? row.open : state.listed && state.phase === 'lobby' && promised.length > 0)
  }

  get isPlaying() { return this.row !== null && this.room.state.phase === 'playing' }

  /** Seats nobody has or has been promised. */
  get free() {
    const now = Date.now()
    this.promised = this.promised.filter(until => until > now)
    return this.places - this.room.state.people.filter(p => p.seat !== null).length - this.promised.length
  }
}

/**
 * A server for many rooms: their games, clocks and connections. Cloudflare bills an object for the time it is awake,
 * whatever it holds, so the lobby fills one hall before it uses the next.
 */
export class Hall extends DurableObject<Env> {
  private tables = new Map<string, Table>()
  private sockets = new Map<string, Set<WebSocket>>()
  private dirty = new Set<string>()
  private saving = false
  private reporting = false
  /** Whether something changed since the report being made. */
  private stale = false
  /** The last report the lobby has. */
  private reported = ''
  /** When each socket in a room last sent something. */
  private heard = new Map<WebSocket, number>()
  private listening = 0
  /** The last message sent, as text, because a move goes to everyone at the table. */
  private last: { message: ServerMessage; text: string } | null = null
  private rate = new WeakMap<WebSocket, { count: number; from: number }>()
  private readonly number = Number(this.ctx.id.name)

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => {
      for (const [key, saved] of await ctx.storage.list<SavedRoom>({ prefix: 'room:' })) {
        // A room saved by an older version may not load. The other rooms should.
        try { this.tables.set(key.slice(5), new Table(key.slice(5), saved, this)) } catch (error) { console.error('Could not load', key, error); void ctx.storage.delete(key) }
      }
      for (const socket of ctx.getWebSockets()) this.track(socket)
      // Anyone whose connection did not survive is treated as having dropped just now.
      for (const { code, room } of this.tables.values()) {
        for (const { id, online } of [...room.state.people]) if (online && !this.sockets.has(`${code}/${id}`)) room.leave(id)
        room.tick()
      }
      if (this.tables.size) this.reportSoon()
    })
  }

  // Opening and finding rooms

  /** Opens a room, or returns null when the hall is full. `version` is when the lobby was deployed. If that is later, this hall restarts instead, and the lobby asks again. */
  async open(options: RoomOptions, version = 0): Promise<string | null> {
    if (version > deployed(this.env)) await this.renew()
    if (this.isFull) return null
    let code = makeCode(this.number)
    while (this.tables.has(code)) code = makeCode(this.number)
    const table = new Table(code, Room.blank(code, Date.now(), options), this)
    this.tables.set(code, table)
    if (options.auto) table.promised.push(Date.now() + RESERVED)
    this.changed(code)
    table.room.tick()
    this.reportSoon()
    return code
  }

  /** Whether there is a room with this code, and whether a game is going on in it. */
  find(code: string) { return { exists: this.tables.has(code), playing: this.tables.get(code)?.room.state.phase === 'playing' } }

  /** What the link to a room shows where it is posted. */
  card(code: string): RoomCard | null {
    const state = this.tables.get(code)?.room.state, host = state?.people.find(person => person.id === state.host)
    return state && host ? { host: host.name, boards: state.config.boards, variant: state.config.variant, clock: { time: state.config.time, increment: state.config.increment, delay: state.config.delay } } : null
  }

  /**
   * Keeps a seat in the fullest waiting room with this clock and number of boards, or returns null when there is none.
   * `custom` asks for rooms with other rules than the usual ones, and `skip` has the codes of rooms not to go to.
   */
  reserve(time: number, increment: number, boards: BoardCount, custom = false, skip: string[] = []): string | null {
    const wanted = clockKey(time, increment, boards, custom)
    const table = [...this.tables.values()]
      .filter(table => table.isWaiting && table.free > 0 && table.key === wanted && !skip.includes(table.code))
      .sort((a, b) => a.free - b.free)[0]
    table?.promised.push(Date.now() + RESERVED)
    return table?.code ?? null
  }

  // Reports to the lobby

  report(): HallReport {
    const tables = [...this.tables.values()], game = tables.filter(table => table.isPlaying && table.row!.boards === 2).sort((a, b) => b.row!.seated - a.row!.seated)[0]
    return {
      rows: inOrder(tables.flatMap(({ row }) => row ?? [])),
      waiting: [...new Set(tables.filter(table => table.isWaiting).map(table => table.key))],
      game: game ? { code: game.code, seated: game.row!.seated } : null,
      people: tables.flatMap(table => table.present),
      full: this.isFull,
      empty: !tables.length,
    }
  }

  reportSoon(after = REPORT_AFTER) {
    this.stale = true
    if (this.reporting) return
    this.reporting = true
    setTimeout(async () => {
      this.stale = false
      const report = this.report(), text = JSON.stringify(report)
      let reached = true
      if (text !== this.reported) {
        try { const version = await this.env.LOBBY.getByName('lobby').hear(this.number, report, deployed(this.env)); this.reported = text; if (version > deployed(this.env)) await this.renew() } catch { reached = false }
      }
      this.reporting = false
      // Something may have changed while the lobby was answering. A full hall has to notice when people have gone.
      if (!reached || report.full) this.reportSoon(REPORT_AGAIN)
      else if (this.stale) this.reportSoon()
    }, after)
  }

  /** Starts again with the code that was deployed last, once nobody is connected. Until then new rooms open in other halls, so nobody's game or result is interrupted. */
  private async renew() {
    if (this.ctx.getWebSockets().length) return
    for (const [code, { saved }] of this.tables) void this.ctx.storage.put(`room:${code}`, saved)
    await this.ctx.storage.sync()
    this.ctx.abort('A newer version was deployed')
  }

  private get isFull() {
    if (this.tables.size >= ROOMS_MAX) return true
    let people = 0
    for (const table of this.tables.values()) people += table.people
    return people >= PEOPLE_MAX
  }

  // Connections

  async fetch(request: Request) {
    const [, , resource, code] = new URL(request.url).pathname.split('/'), table = this.tables.get(code)
    if (resource === 'watch' && !table?.isPlaying) return new Response(null, { status: 404 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    if (!table) {
      server.send(JSON.stringify({ t: 'error', code: 'missing' } satisfies ServerMessage))
      server.close(4004, 'missing')
    } else if (resource === 'watch') {
      this.attach(server, { room: code, person: null, watching: true })
      server.send(JSON.stringify(table.room.view()))
    } else this.attach(server, { room: code, person: null })
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    if (this.heard.has(socket)) this.heard.set(socket, Date.now())
    const ticket = this.ticket(socket), table = ticket ? this.tables.get(ticket.room) : undefined
    if (!ticket || !table || typeof data !== 'string' || data.length > MESSAGE_MAX) return socket.close(1008, 'refused')
    let message: ClientMessage
    try { message = JSON.parse(data) } catch { return socket.close(1007, 'refused') }
    if (typeof message !== 'object' || message === null) return
    if (!this.underRate(socket, CHEAP.includes(message.t) ? 1 : ROOM_COST)) return socket.close(1008, 'too fast')
    try {
      if (message.t === 'hello') { if (!ticket.person) this.hello(socket, table, message) }
      else if (ticket.person) table.room.receive(ticket.person, message)
    } catch (error) {
      // The browser connects again and is sent the whole room, so both sides agree again.
      console.error('Failed on', message.t, 'in', table.code, error)
      socket.close(1011, 'failed')
    }
  }

  webSocketClose(socket: WebSocket) { this.gone(socket) }
  webSocketError(socket: WebSocket) { this.gone(socket) }

  private hello(socket: WebSocket, { code, room, promised }: Table, message: Extract<ClientMessage, { t: 'hello' }>) {
    if (typeof message.key !== 'string' || !isKey(message.key)) return socket.close(1008, 'refused')
    promised.shift()
    // The socket is attached before joining finishes, so the room's first message reaches it.
    const id = room.join(message.key, message.name, message.face, person => {
      // An older socket is replaced, as when a phone reconnects before the old link times out.
      for (const other of [...this.sockets.get(`${code}/${person}`) ?? []]) { this.detach(other); other.close(4001, 'replaced') }
      this.attach(socket, { room: code, person })
    })
    if (!id) {
      const removed = room.hasRemoved(message.key)
      socket.send(JSON.stringify({ t: 'error', code: removed ? 'kicked' : 'full' } satisfies ServerMessage))
      socket.close(removed ? 4002 : 4003)
    }
  }

  private gone(socket: WebSocket) {
    const ticket = this.ticket(socket)
    this.detach(socket)
    if (ticket?.person && !this.sockets.has(`${ticket.room}/${ticket.person}`)) this.tables.get(ticket.room)?.room.leave(ticket.person)
  }

  private ticket(socket: WebSocket) { return socket.deserializeAttachment() as Ticket | null }
  private keyOf({ room, person, watching }: Ticket) { return watching ? `${room}/watching` : person === null ? null : `${room}/${person}` }

  private attach(socket: WebSocket, ticket: Ticket) {
    socket.serializeAttachment(ticket)
    this.track(socket)
  }

  private track(socket: WebSocket) {
    const ticket = this.ticket(socket), key = ticket && this.keyOf(ticket)
    if (!ticket) return
    // A connection that never says who it is counts as silent, and is closed.
    if (!ticket.watching) {
      this.heard.set(socket, Date.now())
      this.listening ||= setInterval(() => this.listen(), SILENT / 2) as unknown as number
    }
    if (!key) return
    const set = this.sockets.get(key) ?? new Set()
    this.sockets.set(key, set)
    set.add(socket)
  }

  /** Finds connections that died without closing, as when a phone loses its signal, so that others are told. */
  private listen() {
    const now = Date.now()
    for (const [socket, at] of this.heard) {
      if (now - at >= SILENT * 2) { this.gone(socket); socket.close(4005, 'silent') }
      else if (now - at >= SILENT) try { socket.send('{"t":"hey"}') } catch { this.gone(socket) }
    }
    if (!this.heard.size) { clearInterval(this.listening); this.listening = 0 }
  }

  private detach(socket: WebSocket) {
    this.heard.delete(socket)
    const ticket = this.ticket(socket), key = ticket && this.keyOf(ticket), set = key ? this.sockets.get(key) : undefined
    if (key && set?.delete(socket) && !set.size) this.sockets.delete(key)
    socket.serializeAttachment(null)
  }

  private underRate(socket: WebSocket, cost: number) {
    const now = Date.now(), entry = this.rate.get(socket)
    if (!entry || now - entry.from > 10_000) { this.rate.set(socket, { count: cost, from: now }); return true }
    return (entry.count += cost) <= RATE
  }

  // What tables need

  deliver(code: string, person: string, message: ServerMessage) {
    if (this.last?.message !== message) this.last = { message, text: JSON.stringify(message) }
    const { text } = this.last
    for (const socket of [...this.sockets.get(`${code}/${person}`) ?? []]) {
      try { socket.send(text) } catch { /* The socket is closing; its close event follows. */ }
      if (message.t === 'error' && message.code === 'kicked') socket.close(4002, 'kicked')
    }
  }

  tick(code: string) {
    const table = this.tables.get(code)
    if (!table) return
    if (!table.room.isExpired) return table.room.tick()
    table.close()
    this.tables.delete(code)
    this.dirty.delete(code)
    void this.ctx.storage.delete(`room:${code}`, UNHURRIED)
    this.reportSoon()
  }

  changed(code: string) {
    this.dirty.add(code)
    if (this.saving) return
    this.saving = true
    setTimeout(() => {
      this.saving = false
      for (const dirty of this.dirty) void this.ctx.storage.put(`room:${dirty}`, this.tables.get(dirty)!.saved, UNHURRIED)
      this.dirty.clear()
    }, Math.min(SAVE_MOST, SAVE_AFTER + SAVE_EACH * this.tables.size))
  }

  /** Passes a move or a new state to the lobby while it shows this game, and stops when the game is over. */
  show({ code, isPlaying }: Table, message: WatchMessage) {
    const watching = this.sockets.get(`${code}/watching`)
    if (!watching) return
    const text = JSON.stringify(message)
    for (const socket of [...watching]) {
      try { socket.send(text) } catch { /* Closing. */ }
      if (!isPlaying) { this.detach(socket); socket.close(1000, 'over') }
    }
  }
}
