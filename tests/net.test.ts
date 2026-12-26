import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Link, LinkStatus } from '../src/client/net/link'
import { choose } from '../src/client/play'
import { Session } from '../src/client/session'
import type { ClientMessage, ServerMessage } from '../src/shared/protocol'
import { Room, type RoomHost, type SavedRoom } from '../src/shared/room'
import { boardOf, seatsFor, type Seat } from '../src/shared/seats'

/*
 * Whole games between real clients and a real room, over a network that is slow, uneven and sometimes gone, with a server that sometimes stops.
 * All of it runs on a pretend clock, so a game takes a second and a failure can be repeated. For more: VITE_FUZZ=300 VITE_SEED=1 npx vitest run tests/net.test.ts
 */
vi.mock('../src/client/engine/Engine', () => ({ Engine: class { busy = 0; search() { return Promise.resolve([]) } stop() {} } }))

const RUNS = Number(import.meta.env.VITE_FUZZ ?? 8), SEED = Number(import.meta.env.VITE_SEED ?? 1)
/** The server's clock and each player's own are set differently. */
const SKEW = 7_300_000

function numbers(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Weather { delay: number; jitter: number; /** Chance of a lost connection, for each player and second. */ drops: number; /** Times the server stops. */ stops: number }

class Server implements RoomHost {
  room: Room
  private stored = ''
  private saving = false
  private timer: ReturnType<typeof setTimeout> | undefined
  readonly lines = new Map<string, Wire>()

  constructor(readonly saveAfter: number) { this.room = new Room(Room.blank('BCDF', this.now(), { config: { time: 60, increment: 0 } }), this) }
  now() { return Date.now() + SKEW }
  send(to: string, message: ServerMessage) { this.lines.get(to)?.down(message) }
  wake(at: number | null) { clearTimeout(this.timer); if (at !== null) this.timer = setTimeout(() => this.room.tick(), Math.max(0, at - this.now())) }
  save(saved: SavedRoom) {
    if (this.saving) return
    this.saving = true
    setTimeout(() => { if (this.saving) this.stored = JSON.stringify(saved); this.saving = false }, this.saveAfter)
  }
  /** Loses what was not stored, and every connection. */
  stop() {
    if (!this.stored) return
    this.saving = false
    clearTimeout(this.timer)
    this.room = new Room(JSON.parse(this.stored), this)
    const lines = [...this.lines.values()]
    this.lines.clear()
    for (const person of [...this.room.state.people]) if (person.online) this.room.leave(person.id)
    for (const line of lines) line.lose()
    this.room.tick()
  }
}

/** One player's connection. Messages keep their order, as they do on a WebSocket, and those on their way are lost with it. */
class Wire {
  private life = 0
  private open = false
  private id = ''
  private last = { up: 0, down: 0 }
  constructor(readonly server: Server, readonly key: string, readonly session: Session, readonly weather: Weather, readonly random: () => number) {
    session.connect(this as unknown as Link)
    this.join()
  }
  private carry(way: 'up' | 'down', act: () => void) {
    const { life, weather } = this, at = this.last[way] = Math.max(this.last[way], Date.now() + weather.delay * (.8 + this.random() * .4) + (this.random() < .08 ? weather.jitter * this.random() : 0))
    setTimeout(() => { if (life === this.life) act() }, at - Date.now())
  }
  private show(status: LinkStatus) { this.session.status.value = status }
  private join() {
    this.open = true
    this.carry('up', () => {
      const { room, lines } = this.server
      const id = room.join(this.key, this.key.slice(0, 3), 1, person => { this.id = person; lines.set(person, this) })
      expect(id).not.toBeNull()
    })
  }
  send(message: ClientMessage) {
    if (!this.open) return false
    const text = JSON.stringify(message)
    this.carry('up', () => this.server.room.receive(this.id, JSON.parse(text)))
    return true
  }
  down(message: ServerMessage) {
    const text = JSON.stringify(message)
    this.carry('down', () => { this.show('open'); this.session.receive(JSON.parse(text)) })
  }
  lose() {
    if (!this.open) return
    this.open = false
    this.life++
    this.last = { up: 0, down: 0 }
    this.show('lost')
    const { server, id } = this
    if (server.lines.get(id) === this) setTimeout(() => { if (server.lines.get(id) === this && !this.open) { server.lines.delete(id); server.room.leave(id) } }, 400)
    setTimeout(() => this.join(), 300 + this.random() * 2500)
  }
  close() {}
}

interface Seen { left: number; at: number; moves: number }

/** Plays one game to its end and returns everything a player would call a glitch. */
async function game(seed: number, weather: Weather) {
  const random = numbers(seed), server = new Server(4000), faults: string[] = [], started = Date.now()
  vi.spyOn(Math, 'random').mockImplementation(random)
  const players = ['Ann', 'Ben', 'Cid', 'Dot'].map(name => { const session = new Session(); return { session, wire: new Wire(server, name.padEnd(20, 'x'), session, weather, random), due: 0, seen: new Map<Seat, Seen>(), shaken: 0, length: 0 } })
  const stops = Array.from({ length: weather.stops }, () => 12_000 + random() * 60_000)
  await vi.advanceTimersByTimeAsync(3000)
  for (const { session } of players) session.send({ t: 'ready', ready: true })
  let over = 0
  while (Date.now() - started < 400_000 && !over) {
    await vi.advanceTimersByTimeAsync(40)
    if (stops.length && Date.now() - started > stops[0]) {
      const known = seatsFor(2).map(seat => Math.max(...players.map(({ session }) => session.match?.state.boards[boardOf(seat)].moves.length ?? 0)))
      const had = seatsFor(2).map(seat => server.room.state.phase === 'playing' ? server.room['match']!.clock(seat, server.now()) : 0), at = Date.now()
      stops.shift(); server.stop()
      for (const p of players) p.shaken = Date.now()
      const { startsAt } = server.room.state.match ?? {}
      setTimeout(() => { const { match } = server.room.state; if (match?.startsAt === startsAt && match && !match.outcome) seatsFor(2).forEach(seat => {
        if (match.boards[boardOf(seat)].moves.length < known[seat]) faults.push(`the moves on board ${boardOf(seat)} did not come back`)
        const lost = had[seat] - server.room['match']!.clock(seat, server.now()) - (Date.now() - at)
        if (lost > 4000) faults.push(`seat ${seat} lost ${Math.round(lost)} ms to a restart`)
      }) }, 7000)
    }
    for (const p of players) {
      const { session, seen } = p, { match } = session, seat = session.seat.value, now = session.now()
      if (random() < weather.drops * .04) { p.wire.lose(); p.shaken = Date.now() }
      if (!match || seat === null || session.room.value?.phase !== 'playing' || now < match.state.startsAt) { seen.clear(); continue }
      for (const other of seatsFor(2)) {
        const left = session.clock(other), before = seen.get(other), moves = match.state.boards[boardOf(other)].moves.length
        if (before) {
          const passed = Date.now() - before.at, name = `${Math.round((Date.now() - started) / 100) / 10}s ${session.at(seat)?.name} sees ${session.at(other)?.name}`
          // Someone who was gone or whose server stopped is put right afterwards.
          const shaken = Date.now() - p.shaken < 8000, slack = weather.jitter * 2 + 100
          if (!shaken && left > before.left + 1) faults.push(`${name}'s clock go back up by ${Math.round(left - before.left)}`)
          if (!shaken && before.left - left > passed + slack) faults.push(`${name}'s clock jump down by ${Math.round(before.left - left - passed)}`)
          if (moves < before.moves && !shaken) faults.push(`${name}: a move is taken back`)
        }
        seen.set(other, { left, at: Date.now(), moves })
      }
      if (match.outcome || !match.canMove(seat, now)) { p.due = 0; continue }
      // Someone whose game has just come back looks at it first.
      if (session.status.value !== 'open' || Date.now() - p.shaken < 5000 && weather.stops) { p.due = 0; continue }
      p.due ||= Date.now() + 150 + random() ** 2 * 1800
      if (Date.now() < p.due) continue
      p.due = 0
      const uci = choose(session, seat)
      if (uci) session.play({ uci })
    }
    if (server.room.state.phase === 'over') over = 1
  }
  await vi.advanceTimersByTimeAsync(9000)
  const truth = server.room.state.match
  for (const { session } of players) {
    const mine = session.match?.state
    if (session.status.value !== 'open' || !truth) continue
    expect(mine?.boards.map(b => b.fen), 'boards differ at the end').toEqual(truth.boards.map(b => b.fen))
    expect(mine?.outcome).toEqual(truth.outcome)
  }
  expect(over, 'the game never ended').toBe(1)
  for (const { session } of players) session.close()
  return faults
}

const WEATHERS: Record<string, Weather> = {
  'a good network': { delay: 25, jitter: 0, drops: 0, stops: 0 },
  'a phone far away': { delay: 160, jitter: 300, drops: 0, stops: 0 },
  'connections that drop': { delay: 60, jitter: 200, drops: .02, stops: 0 },
  'a server that stops': { delay: 40, jitter: 100, drops: 0, stops: 2 },
}

describe('games over a bad network', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_700_000_000_000, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('document', { hidden: true })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })
  for (const [name, weather] of Object.entries(WEATHERS)) it(`shows no glitch on ${name}`, async () => {
    const all: string[] = []
    for (let i = 0; i < RUNS; i++) for (const fault of await game(SEED + i, weather)) all.push(`game ${SEED + i}: ${fault}`)
    expect(all.slice(0, 25), `${all.length} glitches`).toEqual([])
  }, 600_000)
})
