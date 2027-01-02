import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG, patchConfig, VARIANTS, type MatchConfig } from '../src/shared/config'
import { nextPlayers } from '../src/shared/line'
import { Match, MOVES_MAX } from '../src/shared/match'
import { CALLS, EMOTES, MAX_PEOPLE, type ClientMessage, type RoomState, type ServerMessage } from '../src/shared/protocol'
import { Room, type RoomHost, type SavedRoom } from '../src/shared/room'
import { boardOf, boardsFor, colorOf, seatsFor, seatAt, teamOf } from '../src/shared/seats'

/** The same numbers for the same seed, so that a failure can be repeated. */
function numbers(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Each takes about a second. For more: VITE_FUZZ=400 VITE_SEED=1000 npx vitest run tests/fuzz.test.ts */
const RUNS = Number(import.meta.env.VITE_FUZZ ?? 12), STEPS = 600
const ROLES = ['pawn', 'knight', 'bishop', 'rook', 'queen'] as const
const JUNK = [null, undefined, 0, -1, 1e308, NaN, '', 'x'.repeat(3000), '__proto__', 'constructor', [], {}, [[]], true, { t: 'move' }, '\u202e\u0000', 2.5]

const configs = (random: () => number): Partial<MatchConfig> => {
  const of = <T,>(...list: T[]) => list[Math.floor(random() * list.length)]
  return {
    boards: of(2, 2, 3), time: of(15, 60, 180, 3600), increment: of(0, 2, 30), delay: of(0, 5), variant: of(...VARIANTS), ends: of('first', 'both'),
    mate: of('wait', 'now'), promotion: of('free', 'partner'), demote: of(true, false), dropCheck: of(true, false), dropMate: of(true, false), pawnRank: of(4, 5, 6, 7),
    repetition: of(true, false), talk: of('all', 'team', 'off'), firstTo: of(0, 1, 2), rotate: of(true, false), mix: of(true, false), turns: of('even', 'winners'), passing: of('circle', 'middle'),
  }
}

/** One room with people who come, go, play, and send nonsense, and a check of everything that must always hold. */
class World {
  now = 1_000_000
  wake: number | null = null
  saved: SavedRoom
  room: Room
  /** What each connected person's browser would know. */
  views = new Map<string, { room: RoomState; match: Match | null }>()
  ids = new Map<string, string>()
  keys = 0
  log: string[] = []

  constructor(readonly random: () => number, auto: boolean) { this.saved = Room.blank('BCDF', 1_000_000, { listed: true, auto }); this.room = new Room(this.saved, this.host) }

  host: RoomHost = {
    now: () => this.now, save: () => {}, wake: at => { this.wake = at },
    send: (to, sent) => {
      const message = JSON.parse(JSON.stringify(sent)) as ServerMessage
      if (message.t === 'chat' && message.line.scope === 'team') {
        const person = this.room.state.people.find(p => p.id === to)!
        expect(person.seat, 'team chat reached someone without a seat').not.toBeNull()
        expect(teamOf(person.seat!), 'team chat reached the other team').toBe(message.line.team)
      }
      if (message.t === 'room') this.views.set(to, { room: message.room, match: message.room.match && new Match(message.room.match) })
      if (message.t === 'reach') expect(teamOf(message.from), 'the other team saw a hand').toBe(teamOf(this.room.state.people.find(p => p.id === to)!.seat!))
      if (message.t === 'move') expect(this.views.get(to)?.match?.play(message.seat, message.move, message.at, message.credit), 'a move the browser could not repeat').toBeTruthy()
    },
  }

  pick<T>(list: readonly T[]): T { return list[Math.floor(this.random() * list.length)] }

  step() {
    const { room, random } = this, online = room.state.people.filter(p => p.online), roll = random()
    this.now += random() < .02 ? random() * 100_000 : random() * 900
    while (this.wake !== null && this.wake <= this.now) {
      const at = this.wake
      this.wake = null
      this.do('tick', () => room.tick())
      if (this.wake !== null && this.wake <= at) this.wake = at + 5
      if (room.isExpired) return
    }
    if (online.length < room.state.config.boards * 2 ? roll < .5 : roll < .01) {
      const away = [...this.ids.keys()].filter(key => !online.some(p => p.id === this.ids.get(key))), key = away.length && random() < .6 ? this.pick(away) : `key-${this.keys++}`.padEnd(20, 'x')
      return this.do(`join ${key}`, () => { const id = room.join(key, this.pick(['Ann', 'ann', '', 'Bo', 'x'.repeat(40)]), this.pick([0, 7, -1, NaN]), () => {}); if (id) this.ids.set(key, id) })
    }
    if (!online.length) return
    if (roll < .02) { const { id } = this.pick(online); return this.do(`leave ${id}`, () => { room.leave(id); this.views.delete(id) }) }
    const person = roll < .5 ? online.find(p => p.id === room.state.host) ?? online[0] : this.pick(online)
    if (room.state.phase === 'playing' && roll > .08) return this.play()
    if (room.state.phase !== 'playing' && roll > .6) {
      if (this.random() < .3) return this.say(room.state.host, { t: 'lobby' })
      for (const p of nextPlayers(room.state)) if (p) this.say(p.id, { t: 'ready', ready: true })
      return
    }
    this.say(person.id, this.message())
  }

  say(id: string, message: ClientMessage) { this.do(`${id} says ${JSON.stringify(message)?.slice(0, 200)}`, () => this.room.receive(id, message)) }

  play() {
    const { state } = this.room, match = new Match(state.match!)
    const ready = seatsFor(match.config.boards).filter(seat => match.canMove(seat, this.now) && state.people.some(p => p.seat === seat && (p.online)))
    if (!ready.length) return
    const seat = this.pick(ready), board = match.boards[boardOf(seat)], color = colorOf(seat), moves: { uci: string; donor?: string }[] = []
    const name = (square: number) => 'abcdefgh'[square % 8] + (Math.floor(square / 8) + 1)
    for (const [from, piece] of board.pieces()) if (piece.color === color) for (const to of board.dests(from)) {
      if (!board.isPromotion(from, to)) moves.push({ uci: name(from) + name(to) })
      else if (match.config.promotion === 'free') moves.push(...['q', 'n', 'r', 'b'].map(role => ({ uci: name(from) + name(to) + role })))
      else moves.push(...match.donors(seat).map(d => ({ uci: name(from) + name(to) + (d.role === 'knight' ? 'n' : d.role[0]), donor: name(d.square) })))
    }
    for (const role of ROLES) for (const to of board.drops(role, match.rules(boardOf(seat)))) moves.push({ uci: `${role === 'knight' ? 'N' : role[0].toUpperCase()}@${name(to)}` })
    if (!moves.length) return
    // Captures come up more often than they would by chance, so that reserves fill and get used.
    const taking = moves.filter(m => m.uci.includes('@') || board.piece((m.uci.charCodeAt(2) - 97) + (Number(m.uci[3]) - 1) * 8)), move = taking.length && this.random() < .5 ? this.pick(taking) : this.pick(moves)
    const holder = state.people.find(p => p.seat === seat)!, before = state.match!.boards[boardOf(seat)].moves.length
    const left = match.clock(seat, this.now)
    this.say(holder.id, { t: 'move', seat, ply: before, move })
    if (left > 0) expect(state.match === null || state.match.boards[boardOf(seat)].moves.length === before + 1, `a legal move was refused: ${JSON.stringify(move)}`).toBe(true)
  }

  /** Any message, often with a part of it replaced by junk. */
  message(): ClientMessage {
    const people = this.room.state.people.map(p => p.id), { pick, random } = this, scope = random() < .5 ? 'all' : 'team', of = pick.bind(this)
    const message = of<Record<string, unknown>>([
      { t: 'name', name: of(['Cy', 'Ann', ' ', 'x'.repeat(50)]), face: of([0, 5, -1, 1e9]) }, { t: 'seat', seat: of([0, 1, 2, 3, 4, 5, null]) }, { t: 'seat', seat: of([0, 1, 2, 3, 4, 5]) },
      { t: 'config', patch: random() < .2 ? { promotion: 'partner', time: 180 } : configs(random) }, { t: 'listed', listed: random() < .5 }, { t: 'line', join: random() < .5 }, { t: 'shuffle' }, { t: 'cover', seat: of([0, 1, 2, 3, 4, 5]) }, { t: 'place', id: of(people), seat: of([0, 1, 2, 3, 4, 5]) }, { t: 'host', id: of(people) },
      { t: 'kick', id: of(people) }, { t: 'ready', ready: true }, { t: 'ready', ready: true }, { t: 'ready', ready: true }, { t: 'ready', ready: random() < .8 }, { t: 'lobby' }, { t: 'resign' }, { t: 'draw' }, { t: 'chat', scope, text: 'hello' }, { t: 'emote', scope, emote: of(EMOTES) }, { t: 'call', call: of([...CALLS, 'pawn']) },
      { t: 'reach', role: of(['pawn', 'king', null]) }, { t: 'sync' }, { t: 'leave' }, { t: 'ping', at: 1 }, { t: 'move', seat: of([0, 1, 2, 3]), ply: 0, move: { uci: 'e2e4' } },
    ])
    if (random() < .25) message[of(Object.keys(message).filter(k => k !== 't').concat('extra'))] = of(JUNK)
    if (random() < .03) message.t = of(JUNK)
    return message as ClientMessage
  }

  do(what: string, act: () => void) {
    this.log.push(`${Math.round(this.now)} ${what}`)
    act()
    for (const id of [...this.views.keys()]) if (!this.room.state.people.some(p => p.id === id && p.online)) this.views.delete(id)
    this.check()
  }

  check() {
    const { state } = this.room, { people, line, match } = state, unique = (list: unknown[]) => expect(new Set(list).size).toBe(list.length)
    unique(people.map(p => p.id))
    unique(people.map(p => p.name.toLowerCase()))
    unique(people.filter(p => p.seat !== null).map(p => p.seat))
    unique(line)
    unique(state.ready)
    for (const id of state.ready) expect(people.some(p => p.id === id && p.online), 'someone who is gone is ready').toBe(true)
    for (const p of people) {
      expect(p.seat === null || seatsFor(state.config.boards).includes(p.seat)).toBe(true)
      expect(p.name.length).toBeGreaterThan(0)
      expect(p.name.length).toBeLessThanOrEqual(16)
      expect(p.online, 'only people who are gone have a time of leaving').toBe(p.away === null)
    }
    for (const id of line) expect(people.find(p => p.id === id)?.seat, 'someone in line has a seat or is gone').toBeNull()
    expect(people.length).toBeLessThanOrEqual(MAX_PEOPLE)
    if (people.some(p => p.online)) {
      const host = people.find(p => p.id === state.host)
      expect(host, 'no host').toBeDefined()
      expect(host!.left, 'the host has left').toBeFalsy()
      if (state.phase !== 'playing' && !host!.online) expect(this.wake, 'nothing will replace a host who is gone').toBeLessThanOrEqual(Math.max(this.now, host!.away! + 20_000))
      if (state.phase === 'lobby' && line.some(id => people.find(p => p.id === id)!.online)) expect(people.filter(p => p.seat !== null).length, 'someone waits while a seat is free').toBe(state.config.boards * 2)
      if (state.phase !== 'playing') expect(nextPlayers(state).every(p => p && state.ready.includes(p.id)), 'everyone is ready and nothing starts').toBe(false)
    } else {
      expect(this.wake, 'an empty room never closes').not.toBeNull()
      if (this.saved.nextId > 1 && !people.some(p => !p.left)) expect(this.wake, 'a room stays open after everyone left').toBeLessThanOrEqual(this.saved.emptySince! + 60_000)
    }
    for (const id of Object.values(this.saved.keys)) expect(people.some(p => p.id === id), 'a key without a person').toBe(true)
    expect(Object.keys(this.saved.keys).length, 'people without keys').toBe(people.length)
    expect(patchConfig(DEFAULT_CONFIG, state.config)).toEqual(state.config)
    expect(state.phase === 'playing').toBe(match !== null && match.outcome === null)
    expect(state.phase === 'lobby').toBe(match === null)
    if (state.phase === 'playing') expect(this.wake, 'nothing will end this game on time').not.toBeNull()
    expect(JSON.stringify(state).length).toBeLessThan(200_000)

    if (match) {
      const boards = new Match(structuredClone(match)).boards
      let pieces = 0
      if (match) expect(boards.length).toBe(match.config.boards)
      for (const [i, board] of boards.entries()) {
        let kings = 0
        for (const [square, piece] of board.pieces()) {
          pieces++
          if (piece.role === 'king') kings++
          if (piece.role === 'pawn') expect(square >= 8 && square < 56, 'a pawn on the last rank').toBe(true)
        }
        expect(kings).toBe(2)
        for (const color of ['white', 'black'] as const) for (const role of ROLES) {
          expect(board.reserve(color, role)).toBeGreaterThanOrEqual(0)
          // Where pieces go to the boards next to them, the outer ones hold the same.
          if (i === 2 && match.config.passing === 'middle') expect(board.reserve(color, role), 'a shared hand differs').toBe(boards[0].reserve(color, role))
          else pieces += board.reserve(color, role)
        }
      }
      expect(pieces, 'a piece was lost or made').toBe(boards.length * 32)
      for (const color of ['white', 'black'] as const) {
        const count = (role: string) => boards.reduce((total, board) => total + board.reserve(color, role as never) + [...board.pieces()].filter(([, p]) => p.color === color && p.role === role).length, 0)
        if (match.config.promotion === 'partner') expect([count('queen'), count('rook'), count('knight'), count('bishop'), count('pawn')]).toEqual([2, 4, 4, 4, 16])
        expect(count('king')).toBe(boards.length)
      }
      for (const { clocks, moves, since, outcome } of match.boards) {
        for (const clock of clocks) expect(Number.isFinite(clock) && clock >= 0, `clock ${clock}`).toBe(true)
        if (match.outcome || outcome) expect(since).toBeNull()
        expect(moves.length).toBeLessThanOrEqual(MOVES_MAX)
      }
      // A match that is over has a winner that agrees with how its boards ended.
      if (match.outcome?.board != null) expect(match.boards[match.outcome.board].outcome).toEqual(match.outcome)
      for (const board of boardsFor(match.config.boards)) if (match.boards[board].outcome?.reason === 'mate') expect(teamOf(seatAt(board, boards[board].turn))).not.toBe(match.boards[board].outcome!.winner)
    }

    // Everyone here sees what the server has.
    for (const p of people) if (p.online) {
      const view = this.views.get(p.id)
      expect(view, 'someone was never sent the room').toBeDefined()
      const { match: seen, ...rest } = view!.room, { match: real, ...now } = state
      expect(rest).toEqual(JSON.parse(JSON.stringify(now)))
      expect(seen).toEqual(JSON.parse(JSON.stringify(real)))
    }
    // The server could restart at any moment and carry on.
    const back = new Room(JSON.parse(JSON.stringify(this.saved)), { now: () => this.now, send: () => {}, save: () => {}, wake: () => {} })
    expect(JSON.stringify(back.state)).toBe(JSON.stringify(state))
  }
}

describe('a room given random events', () => {
  afterEach(() => { vi.restoreAllMocks() })
  for (let run = 0; run < RUNS; run++) {
    const seed = Number(import.meta.env.VITE_SEED ?? 1) + run
    it(`keeps its rules, seed ${seed}`, () => {
      // The room shuffles seats and picks starting positions at random, which has to be repeatable too.
      vi.spyOn(Math, 'random').mockImplementation(numbers(seed + 1e6))
      const world = new World(numbers(seed), seed % 2 === 0)
      try { for (let i = 0; i < STEPS && !world.room.isExpired; i++) world.step() }
      catch (error) { (error as Error).message += `\n--- last events\n${world.log.slice(-8).join('\n')}`; throw error }
    }, 30_000)
  }
})
