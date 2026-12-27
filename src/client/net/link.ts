import type { BoardCount } from '../../shared/seats'
import type { MatchConfig } from '../../shared/config'
import type { ClientMessage, Hello, LobbyMessage, ServerMessage } from '../../shared/protocol'
import { BEAT, BEAT_EVERY } from '../../shared/protocol'
import { checkVersion } from './version'

/** `replaced`: the same player has connected from another tab. */
export type LinkStatus = 'connecting' | 'open' | 'lost' | 'replaced'

interface Events { message(message: ServerMessage): void; status(status: LinkStatus): void }

/** Waits before each new attempt. Each is varied, so that everyone does not return at the same moment after a restart. */
const RETRY = [200, 800, 1500, 3000, 5000]
/** Close codes after which reconnecting would only fail again. */
const REPLACED = 4001, FINAL = [REPLACED, 4002, 4003, 4004]
/** A connection may take this long to open, stay silent this long, or this long to answer a ping. */
const OPENING = 8000, SILENCE = 20_000, PROOF = 2500

/** A WebSocket that reconnects by itself and sends `hello` again each time. */
export class Link {
  private socket: WebSocket | null = null
  private attempts = 0
  private timer = 0
  private closed = false
  private watchdog = 0
  private status: LinkStatus | null = null

  constructor(private code: string, private hello: () => ClientMessage, private events: Events) {
    this.connect()
    addEventListener('online', this.check)
    addEventListener('pageshow', this.check)
    addEventListener('offline', this.offline)
    document.addEventListener('visibilitychange', this.check)
  }

  /** Returns whether there was a connection to send on. */
  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false
    this.socket.send(JSON.stringify(message))
    return true
  }

  close() {
    this.closed = true
    clearTimeout(this.timer); clearTimeout(this.watchdog)
    removeEventListener('online', this.check)
    removeEventListener('pageshow', this.check)
    removeEventListener('offline', this.offline)
    document.removeEventListener('visibilitychange', this.check)
    this.socket?.close(1000)
  }

  private connect() {
    this.show(this.attempts || this.status ? 'lost' : 'connecting')
    this.expect(OPENING)
    const url = new URL(`${import.meta.env.BASE_URL}api/rooms/${this.code}`, location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    const socket = this.socket = new WebSocket(url)
    socket.onopen = () => {
      void checkVersion()
      socket.send(JSON.stringify(this.hello()))
      this.expect(OPENING)
    }
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data) as ServerMessage
      this.attempts = 0
      this.expect(SILENCE)
      this.show('open')
      if (message.t === 'hey') this.send({ t: 'here' })
      else this.events.message(message)
    }
    socket.onclose = ({ code }) => {
      if (this.socket !== socket || this.closed) return
      clearTimeout(this.watchdog)
      if (FINAL.includes(code)) { this.close(); if (code === REPLACED) this.show('replaced'); return }
      this.show('lost')
      this.timer = window.setTimeout(() => this.connect(), RETRY[Math.min(this.attempts++, RETRY.length - 1)] * (.7 + Math.random() * .6))
    }
  }

  private show(status: LinkStatus) {
    if (status === this.status) return
    this.status = status
    this.events.status(status)
  }

  /** Starts over unless something arrives in time. The session pings every few seconds, so a connection with no messages has failed. */
  private expect(within: number) {
    clearTimeout(this.watchdog)
    this.watchdog = window.setTimeout(() => this.restart(), within)
  }

  private restart() {
    const socket = this.socket
    this.socket = null
    clearTimeout(this.timer)
    if (socket) { socket.onopen = socket.onmessage = socket.onclose = null; socket.close() }
    if (!this.closed) this.connect()
  }

  /** After the device was locked or changed networks, a connection can look open when it no longer works. */
  private check = () => {
    if (document.hidden || this.closed) return
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.send({ t: 'ping', at: performance.now() })
      this.expect(PROOF)
    } else if (this.socket?.readyState !== WebSocket.CONNECTING) this.restart()
  }

  private offline = () => { if (!this.closed) this.show('lost') }
}

const api = (path: string, init?: RequestInit) => fetch(`${import.meta.env.BASE_URL}api/${path}`, { ...init, signal: AbortSignal.timeout(8000) })

/** A refusal with a message for the player. */
export class Refused extends Error {}

async function code(response: Promise<Response>): Promise<string> {
  const answer = await response
  if (answer.status === 503) throw new Refused('The server is full, try again in a few minutes')
  if (answer.status === 429) throw new Refused('Too many tries, wait a minute')
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
  return ((await answer.json()) as { code: string }).code
}

export const hostRoom = (options: { listed: boolean; config: Partial<MatchConfig> }) => code(api('rooms', { method: 'POST', body: JSON.stringify(options) }))
/** Rooms quick join should not lead back to. The latest are kept, as many as the server reads. */
let avoided: string[] = []
export const avoid = (code: string) => { avoided = [...avoided.filter(other => other !== code), code].slice(-20) }
/** Joins an open public room with this clock and size of team, or opens one. */
export const quickRoom = (time: number, increment: number, boards: BoardCount) => code(api('quick', { method: 'POST', body: JSON.stringify({ time, increment, boards, skip: avoided }) }))
export const findRoom = async (id: string) => (await (await api(`rooms/${id}`)).json()) as { exists?: boolean; playing?: boolean }
/** A hidden home page stays connected this long, in ms. */
const AWAY_AFTER = 5000

/** Follows the home page's server, and tells it who is here. */
export function watchLobby(onMessage: (message: LobbyMessage) => void, me: () => Omit<Hello, 't'>) {
  let socket: WebSocket | null = null, timer = 0, ended = false
  const introduce = () => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: 'me', ...me() } satisfies Hello)) }
  const connect = () => {
    const url = new URL(`${import.meta.env.BASE_URL}api/lobby`, location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    socket = new WebSocket(url)
    socket.onmessage = ({ data }) => { 
      if (data === BEAT) return
      const message = JSON.parse(data) as LobbyMessage
      onMessage(message)
    }
    socket.onopen = () => { introduce(); void checkVersion() }
    socket.onclose = () => { if (!ended) timer = window.setTimeout(connect, 3000 + Math.random() * 3000) }
  }
  const drop = () => { clearTimeout(timer); if (socket) { socket.onclose = null; socket.close() } socket = null }
  // Someone who looks at another page is not here any more. A phone may stop this page before the time is up, and then the server notices that it is silent.
  let leaving = 0
  const wake = () => {
    clearTimeout(leaving)
    if (document.hidden) leaving = window.setTimeout(drop, AWAY_AFTER)
    else if (socket?.readyState !== WebSocket.OPEN) { drop(); connect() }
  }
  const beat = setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send(BEAT) }, BEAT_EVERY)
  addEventListener('pagehide', drop)
  addEventListener('pageshow', wake)
  document.addEventListener('visibilitychange', wake)
  connect()
  return { introduce, stop() { ended = true; clearTimeout(leaving); clearInterval(beat); removeEventListener('pagehide', drop); removeEventListener('pageshow', wake); document.removeEventListener('visibilitychange', wake); drop() } }
}
