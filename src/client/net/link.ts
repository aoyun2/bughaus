import { Room, type RoomHost } from '../../shared/room'
import { makeCode, type ClientMessage, type ListedRoom, type ServerMessage } from '../../shared/protocol'

export type LinkStatus = 'connecting' | 'open' | 'lost'

/** A connection to a room, wherever the room runs. */
export interface Link {
  readonly practice: boolean
  send(message: ClientMessage): void
  close(): void
}

interface Events { message(message: ServerMessage): void; status(status: LinkStatus): void }

const RETRY = [300, 800, 1500, 3000, 5000]
/** Close codes after which reconnecting would only fail again. */
const FINAL = [4001, 4002, 4003, 4004]

/** A WebSocket that reconnects by itself and says hello again each time. */
export class OnlineLink implements Link {
  readonly practice = false
  private socket: WebSocket | null = null
  private attempts = 0
  private timer = 0
  private closed = false
  private watchdog = 0

  constructor(private code: string, private hello: () => ClientMessage, private events: Events) {
    this.connect()
    addEventListener('online', this.retryNow)
    document.addEventListener('visibilitychange', this.retryNow)
  }

  send(message: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  close() {
    this.closed = true
    clearTimeout(this.timer); clearTimeout(this.watchdog)
    removeEventListener('online', this.retryNow)
    document.removeEventListener('visibilitychange', this.retryNow)
    this.socket?.close(1000)
  }

  private connect() {
    this.events.status(this.attempts ? 'lost' : 'connecting')
    const url = new URL(`${import.meta.env.BASE_URL}api/rooms/${this.code}`, location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    const socket = this.socket = new WebSocket(url)
    socket.onopen = () => {
      this.attempts = 0
      socket.send(JSON.stringify(this.hello()))
      this.events.status('open')
      this.heard()
    }
    socket.onmessage = ({ data }) => {
      this.heard()
      this.events.message(JSON.parse(data))
    }
    socket.onclose = ({ code }) => {
      if (this.socket !== socket || this.closed) return
      clearTimeout(this.watchdog)
      if (FINAL.includes(code)) { this.closed = true; return }
      this.events.status('lost')
      this.timer = window.setTimeout(() => this.connect(), RETRY[Math.min(this.attempts++, RETRY.length - 1)])
    }
  }

  /** The session pings every few seconds, so a longer silence means the connection has died without closing. */
  private heard() {
    clearTimeout(this.watchdog)
    this.watchdog = window.setTimeout(() => { this.socket?.close(); this.drop() }, 12_000)
  }

  private drop() {
    const socket = this.socket
    this.socket = null
    if (socket) { socket.onclose = null; socket.onmessage = null }
    if (!this.closed) this.connect()
  }

  private retryNow = () => {
    if (document.hidden || this.closed || !this.socket || this.socket.readyState <= WebSocket.OPEN) return
    clearTimeout(this.timer)
    this.connect()
  }
}

/** A room that runs in this page, for playing with bots. It is the same Room the server runs. */
export class PracticeLink implements Link {
  readonly practice = true
  private room: Room
  private id: string | null = null
  private timer = 0
  private closed = false

  constructor(name: string, private events: Events) {
    const host: RoomHost = {
      now: () => Date.now(),
      // Messages are copied and delivered later, as they are over a network, so both kinds of room behave the same.
      send: (_person, message) => {
        const copy = structuredClone(message)
        queueMicrotask(() => { if (!this.closed) this.events.message(copy) })
      },
      save: () => {},
      wake: at => {
        clearTimeout(this.timer)
        if (at !== null) this.timer = window.setTimeout(() => this.room.tick(), Math.max(0, at - Date.now()) + 5)
      },
    }
    this.room = new Room(Room.blank(makeCode(), false, Date.now()), host)
    queueMicrotask(() => {
      if (this.closed) return
      events.status('open')
      this.id = this.room.join('practice', name)
      for (const seat of [1, 2, 3] as const) this.send({ t: 'bot', seat, level: 3 })
    })
  }

  send(message: ClientMessage) { if (this.id) this.room.receive(this.id, structuredClone(message)) }
  close() { this.closed = true; clearTimeout(this.timer) }
}

const api = (path: string, init?: RequestInit) => fetch(`${import.meta.env.BASE_URL}api/${path}`, { ...init, signal: AbortSignal.timeout(8000) })

async function code(response: Promise<Response>): Promise<string> {
  const answer = await response
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
  return ((await answer.json()) as { code: string }).code
}

export const hostRoom = (listed: boolean) => code(api('rooms', { method: 'POST', body: JSON.stringify({ listed }) }))
export const quickRoom = () => code(api('quick', { method: 'POST' }))
export const roomExists = async (id: string) => ((await (await api(`rooms/${id}`)).json()) as { exists: boolean }).exists
export async function listRooms(): Promise<ListedRoom[]> {
  const answer = await api('rooms')
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
  return answer.json()
}
