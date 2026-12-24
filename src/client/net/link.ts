import type { MatchConfig } from '../../shared/config'
import type { ClientMessage, LobbyMessage, ServerMessage } from '../../shared/protocol'

export type LinkStatus = 'connecting' | 'open' | 'lost'

interface Events { message(message: ServerMessage): void; status(status: LinkStatus): void }

const RETRY = [300, 800, 1500, 3000, 5000]
/** Close codes after which reconnecting would only fail again. */
const FINAL = [4001, 4002, 4003, 4004]

/** A WebSocket that reconnects by itself and says hello again each time. */
export class Link {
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
    this.watchdog = window.setTimeout(() => { this.socket?.close(); this.drop() }, 20_000)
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

const api = (path: string, init?: RequestInit) => fetch(`${import.meta.env.BASE_URL}api/${path}`, { ...init, signal: AbortSignal.timeout(8000) })

async function code(response: Promise<Response>): Promise<string> {
  const answer = await response
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
  return ((await answer.json()) as { code: string }).code
}

export const hostRoom = (options: { listed: boolean; config: Partial<MatchConfig> }) => code(api('rooms', { method: 'POST', body: JSON.stringify(options) }))
/** Joins an open public room with this clock, or opens one. */
export const quickRoom = (time: number, increment: number) => code(api('quick', { method: 'POST', body: JSON.stringify({ time, increment }) }))
export const roomExists = async (id: string) => ((await (await api(`rooms/${id}`)).json()) as { exists: boolean }).exists
/** Follows the public list and the game shown on the home page. Returns a function that stops. */
export function watchLobby(onMessage: (message: LobbyMessage) => void): () => void {
  let socket: WebSocket | null = null, timer = 0, ended = false
  const connect = () => {
    const url = new URL(`${import.meta.env.BASE_URL}api/lobby`, location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    socket = new WebSocket(url)
    socket.onmessage = ({ data }) => onMessage(JSON.parse(data))
    socket.onclose = () => { if (!ended) timer = window.setTimeout(connect, 3000 + Math.random() * 3000) }
  }
  connect()
  return () => { ended = true; clearTimeout(timer); socket?.close() }
}
