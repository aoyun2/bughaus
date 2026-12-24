import { DurableObject } from 'cloudflare:workers'
import type { ClientMessage, ListedRoom, ServerMessage } from '../shared/protocol'
import { Room, type RoomHost, type RoomOptions, type SavedRoom } from '../shared/room'
import type { Env } from './env'

const MESSAGE_MAX = 4096
/** Messages a socket may send in any ten seconds. */
const RATE = 120

/** Hosts one room: identifies sockets, stores the room after each change and wakes it for flags and closing. */
export class RoomObject extends DurableObject<Env> implements RoomHost {
  private room: Room | null = null
  private listed = ''
  private alarmAt: number | null = null
  private rate = new WeakMap<WebSocket, { count: number; from: number }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<SavedRoom>('room')
      if (saved) this.room = new Room(saved, this)
      this.alarmAt = await ctx.storage.getAlarm()
    })
  }

  async open(code: string, options: RoomOptions) {
    if (this.room) return false
    const saved = Room.blank(code, Date.now(), options)
    this.room = new Room(saved, this)
    this.save(saved)
    this.room.tick()
    return true
  }

  async exists() { return this.room !== null }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    if (!this.room) {
      server.send(JSON.stringify({ t: 'error', code: 'missing' } satisfies ServerMessage))
      server.close(4004, 'missing')
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    if (!this.room || typeof data !== 'string' || data.length > MESSAGE_MAX || !this.underRate(socket)) return socket.close(1008, 'refused')
    let message: ClientMessage
    try { message = JSON.parse(data) } catch { return socket.close(1007, 'refused') }
    if (typeof message !== 'object' || message === null) return
    const id = this.idOf(socket)
    if (message.t === 'hello') { if (!id) this.hello(socket, message) }
    else if (id) this.room.receive(id, message)
  }

  webSocketClose(socket: WebSocket) { this.gone(socket) }
  webSocketError(socket: WebSocket) { this.gone(socket) }

  async alarm() {
    this.alarmAt = null
    if (!this.room) return
    if (this.room.isExpired) {
      this.room = null
      await this.env.LOBBY.getByName('main').update(this.ctx.id.name ?? '', null)
      await this.ctx.storage.deleteAll()
      return
    }
    this.room.tick()
  }

  private hello(socket: WebSocket, message: Extract<ClientMessage, { t: 'hello' }>) {
    if (typeof message.key !== 'string' || message.key.length < 16 || message.key.length > 64) return socket.close(1008, 'refused')
    // The id is attached before joining, so the room's first message reaches this socket.
    const id = this.room!.join(message.key, message.name, known => this.replace(socket, known))
    if (!id) { socket.send(JSON.stringify({ t: 'error', code: 'full' } satisfies ServerMessage)); socket.close(4003, 'full') }
  }

  /** Binds a socket to a person and closes any older one, as when a phone reconnects before the old link times out. */
  private replace(socket: WebSocket, id: string) {
    const older = this.socketsOf(id)
    socket.serializeAttachment(id)
    for (const other of older) { other.serializeAttachment(null); other.close(4001, 'replaced') }
  }

  private gone(socket: WebSocket) {
    const id = this.idOf(socket)
    if (!id) return
    socket.serializeAttachment(null)
    if (!this.socketsOf(id).length) this.room?.leave(id)
  }

  private idOf(socket: WebSocket) { return socket.deserializeAttachment() as string | null }
  private socketsOf(id: string) { return this.ctx.getWebSockets().filter(s => this.idOf(s) === id) }

  private underRate(socket: WebSocket) {
    const now = Date.now(), entry = this.rate.get(socket)
    if (!entry || now - entry.from > 10_000) { this.rate.set(socket, { count: 1, from: now }); return true }
    return ++entry.count <= RATE
  }

  // RoomHost

  now() { return Date.now() }

  send(person: string, message: ServerMessage) {
    const text = JSON.stringify(message)
    for (const socket of this.socketsOf(person)) {
      try { socket.send(text) } catch { /* The socket is closing; its close event follows. */ }
      if (message.t === 'error' && message.code === 'kicked') socket.close(4002, 'kicked')
    }
  }

  save(room: SavedRoom) { void this.ctx.storage.put('room', room) }

  wake(at: number | null) {
    if (at === this.alarmAt) return
    this.alarmAt = at
    void (at === null ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(at))
  }

  list(row: ListedRoom | null) {
    const text = JSON.stringify(row)
    if (text === this.listed) return
    this.listed = text
    const code = this.room?.state.code
    if (code) this.ctx.waitUntil(this.env.LOBBY.getByName('main').update(code, row))
  }
}
