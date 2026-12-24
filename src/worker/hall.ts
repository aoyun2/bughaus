import { DurableObject } from 'cloudflare:workers'
import { makeCode, type ClientMessage, type ListedRoom, type LobbyMessage, type ServerMessage, type WatchMessage } from '../shared/protocol'
import { Room, type RoomHost, type RoomOptions, type SavedRoom } from '../shared/room'
import type { Env } from './env'

const MESSAGE_MAX = 4096
/** Messages a socket may send in any ten seconds. */
const RATE = 120
/** Changed rooms are stored together this long after the first change, so a busy game costs few writes. */
const SAVE_AFTER = 15_000
/** People on the front page hear about changes to the list at most this often. */
const TELL_AFTER = 800
/** A quick pairing keeps a seat for whoever was sent there, until they arrive or this much time passes. */
const RESERVED = 10_000
/** A finished game stays on the home page this long before the next one takes its place. */
const SHOWN_AFTER = 6000

/** A socket that has been silent this long is asked for an answer, and after twice as long it counts as dead. */
const SILENT = 13_000

/** What a socket belongs to: a person in a room, or nobody yet. The front page's sockets have no room. */
interface Ticket { room: string | null; person: string | null }

/** One room, with everything the hall does for it. */
class Table implements RoomHost {
  readonly room: Room
  row: ListedRoom | null = null
  /** When each seat promised by quick pairing lapses. */
  promised: number[] = []
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(readonly code: string, readonly saved: SavedRoom, private hall: Hall) { this.room = new Room(saved, this) }

  now() { return Date.now() }
  send(person: string, message: ServerMessage) { this.hall.deliver(this.code, person, message) }
  save() { this.hall.changed(this.code) }
  list(row: ListedRoom | null) {
    if (JSON.stringify(row) === JSON.stringify(this.row)) return
    this.row = row
    this.hall.listChanged()
  }
  show(message: WatchMessage) { this.hall.show(this, message) }
  wake(at: number | null) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = at === null ? null : setTimeout(() => this.hall.tick(this.code), Math.max(0, at - Date.now()) + 5)
  }
  close() { this.wake(null) }

  get isPlaying() { return this.row !== null && this.room.state.phase === 'playing' }

  /** Seats nobody has or has been promised. */
  get free() {
    const now = Date.now()
    this.promised = this.promised.filter(until => until > now)
    return 4 - this.room.state.people.filter(p => p.seat !== null).length - this.promised.length
  }
}

/**
 * Every room and the public list, in one object. Cloudflare bills an object for the time it is awake, whatever it
 * holds, so one busy object for all rooms stays inside the free allowance where one object per room would not.
 */
export class Hall extends DurableObject<Env> {
  private tables = new Map<string, Table>()
  private sockets = new Map<string, Set<WebSocket>>()
  private dirty = new Set<string>()
  private saving = false
  private telling = false
  /** The game on the home page. */
  private live: Table | null = null
  /** Whether a finished game is still being shown. */
  private resting = false
  /** When each socket in a room last sent something. */
  private heard = new Map<WebSocket, number>()
  private listening = 0
  private rate = new WeakMap<WebSocket, { count: number; from: number }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => {
      for (const [key, saved] of await ctx.storage.list<SavedRoom>({ prefix: 'room:' })) this.tables.set(key.slice(5), new Table(key.slice(5), saved, this))
      for (const socket of ctx.getWebSockets()) this.track(socket)
      // Anyone whose connection did not survive is treated as having dropped just now.
      for (const { code, room } of this.tables.values()) {
        for (const { id, online, bot } of [...room.state.people]) if (online && !bot && !this.sockets.has(`${code}/${id}`)) room.leave(id)
        room.tick()
      }
    })
  }

  // Opening and finding rooms

  open(options: RoomOptions): string {
    let code = makeCode()
    while (this.tables.has(code)) code = makeCode()
    const table = new Table(code, Room.blank(code, Date.now(), options), this)
    this.tables.set(code, table)
    this.changed(code)
    table.room.tick()
    return code
  }

  exists(code: string) { return this.tables.has(code) }

  /** The fullest public room with this clock, the usual rules and a free seat, or a new one. */
  quick(time: number, increment: number): string {
    const fits = [...this.tables.values()].filter(({ row, promised, room, free }) => {
      const { config, listed, phase } = room.state
      if (!(row ? row.open && !row.custom : listed && phase === 'lobby' && promised.length)) return false
      return config.time === time && config.increment === increment && free > 0
    }).sort((a, b) => a.free - b.free)
    const code = fits[0]?.code ?? this.open({ listed: true, auto: true, config: { time, increment } })
    this.tables.get(code)!.promised.push(Date.now() + RESERVED)
    return code
  }

  // Connections

  async fetch(request: Request) {
    const [, , resource, code] = new URL(request.url).pathname.split('/'), { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    if (resource === 'lobby') {
      this.attach(server, { room: null, person: null })
      server.send(JSON.stringify({ t: 'rooms', rooms: this.rows() } satisfies LobbyMessage))
      if (!this.live && !this.resting) this.live = this.pick()
      server.send(JSON.stringify({ t: 'live', message: this.live?.room.view() ?? null } satisfies LobbyMessage))
    } else if (this.tables.has(code)) this.attach(server, { room: code, person: null })
    else {
      server.send(JSON.stringify({ t: 'error', code: 'missing' } satisfies ServerMessage))
      server.close(4004, 'missing')
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    if (this.heard.has(socket)) this.heard.set(socket, Date.now())
    const ticket = this.ticket(socket), table = ticket?.room ? this.tables.get(ticket.room) : undefined
    if (!ticket || !table || typeof data !== 'string' || data.length > MESSAGE_MAX || !this.underRate(socket)) return socket.close(1008, 'refused')
    let message: ClientMessage
    try { message = JSON.parse(data) } catch { return socket.close(1007, 'refused') }
    if (typeof message !== 'object' || message === null) return
    if (message.t === 'here') return
    if (message.t === 'hello') { if (!ticket.person) this.hello(socket, table, message) }
    else if (ticket.person) table.room.receive(ticket.person, message)
  }

  webSocketClose(socket: WebSocket) { this.gone(socket) }
  webSocketError(socket: WebSocket) { this.gone(socket) }

  private hello(socket: WebSocket, { code, room, promised }: Table, message: Extract<ClientMessage, { t: 'hello' }>) {
    if (typeof message.key !== 'string' || message.key.length < 16 || message.key.length > 64) return socket.close(1008, 'refused')
    promised.shift()
    // The socket is attached before joining finishes, so the room's first message reaches it.
    const id = room.join(message.key, message.name, person => {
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
    if (ticket?.room && ticket.person && !this.sockets.has(`${ticket.room}/${ticket.person}`)) this.tables.get(ticket.room)?.room.leave(ticket.person)
  }

  private ticket(socket: WebSocket) { return socket.deserializeAttachment() as Ticket | null }
  private keyOf({ room, person }: Ticket) { return room === null ? 'lobby' : person === null ? null : `${room}/${person}` }

  private attach(socket: WebSocket, ticket: Ticket) {
    socket.serializeAttachment(ticket)
    this.track(socket)
  }

  private track(socket: WebSocket) {
    const ticket = this.ticket(socket), key = ticket && this.keyOf(ticket)
    if (!key) return
    const set = this.sockets.get(key) ?? new Set()
    this.sockets.set(key, set)
    set.add(socket)
    if (key === 'lobby') return
    this.heard.set(socket, Date.now())
    this.listening ||= setInterval(() => this.listen(), SILENT / 2) as unknown as number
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

  private underRate(socket: WebSocket) {
    const now = Date.now(), entry = this.rate.get(socket)
    if (!entry || now - entry.from > 10_000) { this.rate.set(socket, { count: 1, from: now }); return true }
    return ++entry.count <= RATE
  }

  // What tables need

  deliver(code: string, person: string, message: ServerMessage) {
    const text = JSON.stringify(message)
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
    void this.ctx.storage.delete(`room:${code}`)
    this.listChanged()
    if (this.live === table) this.showNext()
  }

  changed(code: string) {
    this.dirty.add(code)
    if (this.saving) return
    this.saving = true
    setTimeout(() => {
      this.saving = false
      for (const dirty of this.dirty) void this.ctx.storage.put(`room:${dirty}`, this.tables.get(dirty)!.saved)
      this.dirty.clear()
    }, SAVE_AFTER)
  }

  listChanged() {
    if (this.telling) return
    this.telling = true
    setTimeout(() => {
      this.telling = false
      this.tellLobby({ t: 'rooms', rooms: this.rows() })
    }, TELL_AFTER)
  }

  private tellLobby(message: LobbyMessage) {
    const text = JSON.stringify(message)
    for (const socket of this.sockets.get('lobby') ?? []) try { socket.send(text) } catch { /* Closing. */ }
  }

  // The game on the home page

  /** Passes on what happens in the game being shown, and looks for another when it ends. */
  show(table: Table, message: WatchMessage) {
    if (!this.live && !this.resting && table.isPlaying) return this.showNext()
    if (this.live !== table) return
    this.tellLobby({ t: 'live', message })
    if (table.isPlaying) return
    this.live = null
    this.resting = true
    setTimeout(() => { this.resting = false; this.showNext() }, SHOWN_AFTER)
  }

  private showNext() {
    this.live = this.pick()
    this.tellLobby({ t: 'live', message: this.live?.room.view() ?? null })
  }

  /** The public game with the most people in it. */
  private pick(): Table | null {
    return [...this.tables.values()].filter(table => table.isPlaying).sort((a, b) => b.row!.seated - a.row!.seated)[0] ?? null
  }

  /** Rooms to join first, fullest first, then games to watch. */
  private rows(): ListedRoom[] {
    return [...this.tables.values()].flatMap(({ row }) => row ?? [])
      .sort((a, b) => Number(b.open && b.seated + b.bots < 4) - Number(a.open && a.seated + a.bots < 4) || b.seated - a.seated).slice(0, 40)
  }
}
