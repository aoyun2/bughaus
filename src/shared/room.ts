import { POCKET_ROLES } from './board'
import { DEFAULT_CONFIG, isCustom, mixes, patchConfig, upgradeConfig, type MatchConfig } from './config'
import { LAG_BANK, Match, MAX_LAG_CREDIT, STOP_BANK, type MatchState } from './match'
import {
  CALLS, COVER_TIME, isCoverable, cleanName, cleanText, cut, EMOTES, MAX_PEOPLE, RETURN_TIME,
  type ChatLine, type ClientMessage, type ListedRoom, type Person, type RoomState, type ServerMessage, type WatchMessage, isFace, NAME_MAX, newFace, nickname } from './protocol'
import { nextPlayers, swaps } from './line'
import { boardOf, colorOf, opponentOf, seatOf, seatsFor, seatsOf, sharerOf, teamOf, type BoardIndex, type Seat, type Team } from './seats'

/** What a room needs from whatever runs it: a Durable Object on the server, or a test. */
export interface RoomHost {
  now(): number
  send(person: string, message: ServerMessage): void
  /** Called after every change that must survive a restart. */
  save(room: SavedRoom): void
  /** Asks for `tick` to be called at a time; null cancels. */
  wake(at: number | null): void
  /** Called when the room's row in the public list may have changed. */
  list?(row: ListedRoom | null): void
  /** Given every move and every new state, for people who follow the game from the home page. */
  show?(message: WatchMessage): void
}

/** How a room is opened. */
export interface RoomOptions { listed?: boolean; auto?: boolean; config?: Partial<MatchConfig> }

/** A line with the people it is for, or null when everyone may read it. Teams change, so readers are kept by person. */
interface SavedLine { line: ChatLine; to: string[] | null }

export interface SavedRoom {
  state: RoomState
  chat: SavedLine[]
  keys: Record<string, string>
  nextId: number
  emptySince: number | null
  /** Keys of people the host removed, who may not come back. */
  removed: string[]
}

const COUNTDOWN = 3600
const CHAT_KEPT = 60, REMOVED_KEPT = 200
/** A room where nobody is connected closes after this long. */
const EMPTY_LIFE = 30 * 60_000
/** The same once everyone has chosen to leave, which is long enough to come back after a wrong press. */
const LEFT_LIFE = 60_000
/** How long a seat is kept between games for someone whose connection dropped, for example while they share the link. */
const HOLD = 90_000
/** The same before the first game of a quick join, where a seat kept for someone who has gone keeps strangers waiting. */
const PAIRING_HOLD = 10_000
/** How long the players of a public game wait for the last of them, from when the first is ready. */
const READY_TIME = 30_000
/** How long a host who dropped between games stays the host. */
const HOST_HOLD = 20_000
/** How many of the last trips of a message are remembered. */
const TRIPS = 4
/** Talk allowance per person: a burst, then one line per interval. */
const TALK_BURST = 6, TALK_INTERVAL = 1200

/** Every order of a few things. */
function permutations<T>(all: T[]): T[][] {
  return all.length < 2 ? [all] : all.flatMap((first, i) => permutations(all.filter((_, k) => k !== i)).map(rest => [first, ...rest]))
}
/** Names a way to divide people into two teams, whichever team is called the first. */
const split = (teams: Team[]) => teams.map(team => Number(team === teams[0])).join('')

/** A match that was saved by an older version. */
function upgradeMatch(saved: MatchState & { start?: number }): MatchState {
  const { start, ...match } = saved
  return {
    ...match, config: upgradeConfig(match.config), opening: match.opening ?? { white: start ?? 518, black: start ?? 518, castling: true },
    boards: match.boards.map(board => ({ ...board, checks: board.checks ?? [0, 0] })),
  }
}

/**
 * A room: who is here, where they sit, the settings and the current match. It trusts nothing in a message except
 * its sender, which the host has identified.
 */
export class Room {
  /** How long the last messages to each person and back took, in ms, and when the one on its way was sent. */
  private trips = new Map<string, { asked: number; last: number[] }>()
  /** What each player can still get back in this game for slow messages, in ms. */
  private banks = new Map<string, number>()
  private bank = LAG_BANK
  private match: Match | null
  private talk = new Map<string, { left: number; at: number }>()

  constructor(private saved: SavedRoom, private host: RoomHost) {
    // A room saved by an older version has fewer settings.
    saved.state.config = upgradeConfig(saved.state.config)
    saved.state.ready ??= []
    saved.state.played ??= []
    if (saved.state.match) saved.state.match = upgradeMatch(saved.state.match)
    this.match = saved.state.match ? new Match(saved.state.match) : null
    if (saved.state.phase === 'playing') this.bank = STOP_BANK
  }

  static blank(code: string, now: number, { listed = false, auto = false, config = {} }: RoomOptions = {}): SavedRoom {
    return {
      state: {
        code, listed, auto, phase: 'lobby', host: '', people: [], config: patchConfig(DEFAULT_CONFIG, config), match: null, played: [], ready: [],
        wins: {}, line: [], streaks: {}, games: 0, series: [0, 0], champion: null,
      },
      chat: [], keys: {}, nextId: 1, emptySince: now, removed: [],
    }
  }

  get state() { return this.saved.state }
  get isEmpty() { return !this.state.people.some(p => p.online) }

  hasRemoved(key: string) { return this.saved.removed.includes(key) }

  /**
   * Admits a person, or brings them back when the key is known. Returns their id, or null when the
   * room is full. `admitted` runs before anything is sent, so the host can route messages to them.
   */
  join(key: string, name: string, face: number, admitted: (id: string) => void = () => {}): string | null {
    if (this.saved.removed.includes(key)) return null
    const known = this.saved.keys[key]
    const back = known && this.person(known)
    const clean = cleanName(name)
    // While nobody was here, nobody was late. The others get their full time to return.
    if (this.isEmpty) for (const p of this.state.people) if (p.away !== null && !p.left) p.away = this.host.now()
    if (back) {
      back.online = true
      back.away = null
      delete back.left
      if (clean) back.name = this.uniqueName(clean, back.id)
      if (isFace(face)) back.face = face
    } else {
      if (this.state.people.length >= MAX_PEOPLE) return null
      const id = String(this.saved.nextId++), own = isFace(face) ? face : newFace(this.state.people.map(p => p.face))
      this.saved.keys[key] = id
      this.state.people.push({ id, name: this.uniqueName(clean || nickname(own), id), face: own, seat: null, online: true, away: null })
      // Whoever opens a public game that is being played has come to watch. Anyone else has come to play.
      if (!(this.state.listed && this.state.phase === 'playing')) this.state.line.push(id)
    }
    const id = this.saved.keys[key]
    admitted(id)
    this.settle()
    if (!this.startWhenFull()) this.publish()
    this.host.send(id, { t: 'room', you: id, room: this.state, now: this.host.now(), chat: this.visibleChat(id) })
    return id
  }

  leave(id: string, forGood = false) {
    const person = this.person(id)
    if (!person) return
    person.online = false
    person.away ??= this.host.now()
    this.unready(id)
    const playing = this.state.phase === 'playing' && person.seat !== null
    // Everyone's place is kept for a while so that a dropped connection can return. Whoever chooses to go gives it up at once.
    if (forGood && playing) {
      person.left = true
      person.away = this.host.now()
      // The seat waits a little when there is someone who could take it.
      const covered = this.match!.isRunning(boardOf(person.seat!)) && this.state.people.some(p => p.seat === null && p.online)
      if (!covered && this.match!.resign(person.seat!, this.host.now(), 'left')) this.record()
    } else if (forGood) this.remove(id)
    this.settle()
    this.publish()
  }

  tick() {
    const now = this.host.now()
    if (this.state.phase === 'playing' && this.match?.checkFlags(now - MAX_LAG_CREDIT)) this.afterChange()
    // Places are given up for the sake of the others. With nobody here they are kept until the room closes.
    const away = this.isEmpty ? [] : this.state.people.filter(p => p.away !== null)
    if (this.state.phase === 'playing') {
      const late = away.filter(p => p.seat === null && now - p.away! >= HOLD)
      late.forEach(p => this.remove(p.id))
      if (late.length) { this.settle(); this.publish() }
      const lost = away.filter(p => p.seat !== null && now - p.away! >= (p.left ? COVER_TIME : RETURN_TIME) && this.match?.resign(p.seat, now, 'left'))
      if (lost.length) this.afterChange()
    } else {
      const late = away.filter(p => now - p.away! >= this.hold), { host, line } = this.state
      late.forEach(p => this.remove(p.id))
      this.settle()
      if (this.state.readyBy !== undefined && now >= this.state.readyBy) return this.dropLate()
      if (late.length || host !== this.state.host || line.length !== this.state.line.length) this.publish()
    }
    this.schedule()
  }

  /** When the room closes if nobody comes, or null while someone is here. Nobody has a place in it any more once they have all left, and before the first person arrives. */
  private get closes() { return this.saved.emptySince === null ? null : this.saved.emptySince + (this.state.people.some(p => !p.left) || this.saved.nextId === 1 ? EMPTY_LIFE : LEFT_LIFE) }
  get isExpired() { return this.closes !== null && this.host.now() >= this.closes }

  receive(id: string, message: ClientMessage) {
    const person = this.person(id)
    if (!person) return
    const lead = id === this.state.host, idle = this.state.phase !== 'playing'
    switch (message.t) {
      case 'name': {
        const name = cleanName(message.name)
        if (isFace(message.face)) person.face = message.face
        if (name) person.name = this.uniqueName(name, id)
        this.publish()
        return
      }
      case 'seat':
        if (idle && (message.seat === null || this.isSeat(message.seat))) this.sit(person, message.seat)
        if (person.seat !== message.seat) this.show(person)
        return
      case 'config':
        if (lead && idle) this.configure(message.patch)
        return
      case 'listed':
        if (lead && typeof message.listed === 'boolean') {
          this.state.listed = message.listed
          // A private room is for friends, who start when they are ready and can take their time.
          if (!message.listed) this.state.auto = false
          this.publish()
        }
        return
      case 'cover': return this.cover(person, message.seat)
      case 'line': return this.queue(person, message.join === true)
      case 'host': {
        const next = this.person(message.id)
        if (lead && next?.online) { this.state.host = next.id; this.publish() }
        return
      }
      case 'place': {
        const other = this.person(message.id)
        if (lead && other?.online && this.state.phase === 'lobby' && this.isSeat(message.seat)) this.place(other, message.seat)
        if (other?.seat !== message.seat) this.show(person)
        return
      }
      case 'shuffle': if (lead && idle) this.shuffle(); return
      case 'kick': if (lead && message.id !== id && (idle || this.person(message.id)?.seat === null)) this.kick(message.id); return
      case 'ready': if (idle) this.ready(id, message.ready === true); return
      case 'lobby': if (this.state.phase === 'over') this.toLobby(); return
      case 'move': return this.move(person, message)
      case 'resign':
        if (person.seat !== null && !idle && this.match?.resign(person.seat, this.host.now())) this.afterChange()
        return
      case 'draw':
        if (person.seat !== null && !idle && this.match?.offerDraw(person.seat, this.host.now())) this.afterChange()
        return
      case 'chat': {
        const text = cleanText(message.text)
        if (text) this.say(person, message.scope === 'team' ? 'team' : 'all', { text })
        return
      }
      case 'emote':
        if (EMOTES.includes(message.emote)) this.say(person, message.scope === 'team' ? 'team' : 'all', { emote: message.emote })
        return
      case 'call': return this.call(person, message.call)
      case 'reach': return this.reach(person, message.role)
      case 'leave': return this.leave(id, true)
      case 'sync': this.host.send(id, { t: 'room', you: id, room: this.state, now: this.host.now(), chat: this.visibleChat(id) }); return
      case 'ping': {
        const now = this.host.now(), trips = this.trips.get(id) ?? { asked: 0, last: [] }
        this.trips.set(id, trips)
        trips.asked = now
        this.host.send(id, { t: 'pong', at: message.at, now })
        return
      }
      case 'here': {
        const trips = this.trips.get(id)
        if (!trips || message.at !== trips.asked) return
        trips.last = [this.host.now() - trips.asked, ...trips.last].slice(0, TRIPS)
        trips.asked = 0
        return
      }
    }
  }

  // People and seats

  private get seats() { return seatsFor(this.state.config.boards) }
  private isSeat(value: unknown): value is Seat { return this.seats.includes(value as Seat) }
  private person(id: string) { return this.state.people.find(p => p.id === id) }
  private at(seat: Seat) { return this.state.people.find(p => p.seat === seat) }
  /** How long the place of someone who dropped is kept between games. */
  private get hold() { return this.state.auto && this.state.phase === 'lobby' && !this.state.games ? PAIRING_HOLD : HOLD }
  private openSeat(): Seat | null { return this.seats.find(seat => !this.at(seat)) ?? null }

  private uniqueName(name: string, id: string) {
    const taken = new Set(this.state.people.filter(p => p.id !== id).map(p => p.name.toLowerCase()))
    if (!taken.has(name.toLowerCase())) return name
    for (let n = 2; ; n++) {
      const next = `${cut(name, NAME_MAX - String(n).length - 1)} ${n}`
      if (!taken.has(next.toLowerCase())) return next
    }
  }

  private remove(id: string) {
    this.state.people = this.state.people.filter(p => p.id !== id)
    for (const [key, value] of Object.entries(this.saved.keys)) if (value === id) delete this.saved.keys[key]
    delete this.state.wins[id]
    delete this.state.streaks[id]
    this.state.line = this.state.line.filter(other => other !== id)
    this.unready(id)
    this.talk.delete(id)
  }

  /** Takes a seat. Someone who has gone loses it, and a person who is here keeps it, except that partners can change places before a game. */
  private sit(person: Person, seat: Seat | null) {
    if (seat !== null) {
      const holder = this.at(seat)
      if (holder && holder.id !== person.id) {
        if (holder.online) {
          if (this.state.phase === 'lobby' && person.seat !== null && teamOf(person.seat) === teamOf(seat)) this.place(person, seat)
          return
        }
        this.remove(holder.id)
      }
    }
    person.seat = seat
    delete this.state.readyBy
    this.unready(person.id)
    this.state.line = this.state.line.filter(id => id !== person.id)
    // After a game the score stays on the screen. It starts again when somebody else takes the place.
    if (this.state.phase === 'lobby') this.resetSeries()
    this.settle()
    if (!this.startWhenFull()) this.publish()
  }

  /** Changes the rules. With one board fewer, whoever sat there goes to the front of the line, and with one more the line fills it. */
  private configure(patch: unknown) {
    const before = this.state.config, { boards } = before
    this.state.config = patchConfig(before, patch)
    if (this.state.people.length > 1 && JSON.stringify(before) !== JSON.stringify(this.state.config)) this.state.changed = true
    // The result on the screen still belongs to the boards that were played.
    if (this.state.phase !== 'lobby') this.state.config = patchConfig(this.state.config, { boards })
    const standing = this.state.people.filter(p => p.seat !== null && !this.isSeat(p.seat))
    for (const p of standing) p.seat = null
    this.state.line.unshift(...standing.map(p => p.id))
    if (boards !== this.state.config.boards) this.resetSeries()
    this.state.ready = []
    this.settle()
    this.publish()
  }

  private queue(person: Person, join: boolean) {
    if (person.seat !== null || this.state.line.includes(person.id) === join) return
    // Whoever stopped after the last game and wants to play after all gets their place back.
    const had = join && this.state.phase === 'over' ? this.state.played.find(p => p.id === person.id)?.seat : undefined
    if (had !== undefined && this.isSeat(had) && !this.at(had)) person.seat = had
    else if (join) this.state.line.push(person.id)
    else this.state.line = this.state.line.filter(id => id !== person.id)
    this.settle()
    if (!this.startWhenFull()) this.publish()
  }

  /** Someone who watches takes over the seat of a player who is gone, with their clock and their pieces. */
  private cover(person: Person, seat: Seat) {
    if (this.state.phase !== 'playing' || person.seat !== null || !this.isSeat(seat) || !this.match?.isRunning(boardOf(seat))) return
    const holder = this.at(seat)
    if (!holder || !isCoverable(holder, this.host.now())) return
    this.state.line = this.state.line.filter(id => id !== person.id)
    if (holder.left) this.remove(holder.id)
    // Whoever lost the connection is first in line once they are back.
    else { holder.seat = null; delete this.state.streaks[holder.id]; this.state.line.unshift(holder.id) }
    person.seat = seat
    this.settle()
    this.publish()
  }

  private shuffle() {
    const seated = this.state.people.filter(p => p.seat !== null)
    const seats = [...this.seats].sort(() => Math.random() - .5)
    seated.forEach((p, i) => { p.seat = seats[i] })
    this.state.ready = []
    this.resetSeries()
    this.publish()
  }

  /** Puts a person on a seat before a game. Whoever has it gets the seat that the person leaves, or else is first in line. */
  /** Sends the room to one person, whose browser has already shown something that did not happen. */
  private show(person: Person) { this.host.send(person.id, { t: 'room', you: person.id, room: this.state, now: this.host.now() }) }

  private place(person: Person, seat: Seat) {
    const holder = this.at(seat)
    if (!holder || !holder.online) return this.sit(person, seat)
    if (holder === person) return
    holder.seat = person.seat
    person.seat = seat
    this.state.line = this.state.line.filter(id => id !== person.id)
    if (holder.seat === null) this.state.line.unshift(holder.id)
    this.state.ready = []
    this.resetSeries()
    this.settle()
    this.publish()
  }

  private kick(id: string) {
    const person = this.person(id)
    if (!person) return
    this.host.send(id, { t: 'error', code: 'kicked' })
    this.saved.removed = [...this.saved.removed, ...Object.keys(this.saved.keys).filter(key => this.saved.keys[key] === id)].slice(-REMOVED_KEPT)
    this.remove(id)
    this.settle()
    this.publish()
  }

  /** Keeps a host, and in the lobby gives free seats to the line. A host who dropped out stays host for a moment. */
  private settle() {
    const online = this.state.people.filter(p => p.online)
    const host = this.person(this.state.host), held = host && host.away !== null && !host.left && (this.state.phase === 'playing' || this.host.now() - host.away < HOST_HOLD)
    if (online.length && !held && !online.some(p => p.id === this.state.host)) this.state.host = online[0]?.id ?? ''
    while (this.state.phase === 'lobby') {
      const next = this.state.line.find(id => this.person(id)?.online), seat = this.openSeat()
      if (next === undefined || seat === null) break
      this.bringIn(next, seat)
    }
    if (!online.length) this.saved.emptySince ??= this.host.now()
    else this.saved.emptySince = null
  }

  // Match

  /** Quick join: the people who fill a new room start their first game without a host having to. With other rules than the usual ones they get ready first, since they did not choose those. */
  private startWhenFull() {
    const ready = this.state.auto && !this.state.changed && !isCustom(this.state.config) && this.state.phase === 'lobby' && !this.state.games && this.seats.every(seat => this.at(seat)?.online)
    if (ready) this.start()
    return ready
  }

  /** Gives a seat to someone in line. Whoever had it goes to the end of the line, or leaves if they are gone. */
  private bringIn(id: string, seat: Seat) {
    const holder = this.at(seat)
    this.state.line = this.state.line.filter(other => other !== id)
    if (holder && !holder.online) this.remove(holder.id)
    else if (holder) { holder.seat = null; delete this.state.streaks[holder.id]; this.state.line.push(holder.id) }
    this.person(id)!.seat = seat
    // They get as long to be ready as anyone else.
    delete this.state.readyBy
  }

  /** Brings people in from the line after a game. A pair that stays keeps its score in the series. */
  private takeTurns() {
    const changes = swaps(this.state)
    if (!changes.length) return
    for (const change of changes) this.bringIn(change.in.id, change.seat)
    for (const team of [0, 1] as const) if (changes.some(({ seat }) => teamOf(seat) === team)) this.state.series[team] = 0
  }

  private unready(id: string) { this.state.ready = this.state.ready.filter(other => other !== id) }

  private ready(id: string, ready: boolean) {
    if (this.state.ready.includes(id) === ready || !nextPlayers(this.state).some(p => p?.id === id)) return
    if (ready) this.state.ready.push(id)
    else this.unready(id)
    if (nextPlayers(this.state).every(p => p && this.state.ready.includes(p.id))) return this.start()
    this.publish()
  }

  /** With strangers, nobody has to wait long for someone who has walked away. The time runs while someone is ready, and after a game also while a player is missing. */
  private timeReady() {
    const { auto, phase, ready } = this.state, missing = nextPlayers(this.state).includes(null)
    if (auto && !this.isEmpty && (phase === 'over' ? missing || ready.length : phase === 'lobby' && !missing && ready.length)) this.state.readyBy ??= this.host.now() + READY_TIME
    else delete this.state.readyBy
  }

  /** Lets the others look for someone else when a player of a public game has gone, or has not got ready in time. */
  private dropLate() {
    const { ready } = this.state, next = nextPlayers(this.state)
    // Nobody can get ready while a player is missing.
    const late = next.includes(null) ? [] : next.filter(p => p !== null && !ready.includes(p.id)) as Person[]
    for (const p of late) { p.seat = null; this.host.send(p.id, { t: 'error', code: 'late' }) }
    this.state.line = this.state.line.filter(id => !late.some(p => p.id === id))
    delete this.state.readyBy
    if (this.state.phase === 'over') this.toLobby()
    else this.settle()
    this.state.ready = ready.filter(id => this.person(id)?.seat != null)
    this.publish()
  }

  /** Starts a game once every seat has a player. */
  private start() {
    if (nextPlayers(this.state).includes(null)) return
    if (this.state.phase === 'over') {
      if (this.state.champion !== null) this.resetSeries()
      this.takeTurns()
      if (mixes(this.state.config)) this.mix()
      else if (this.state.config.rotate) this.rotate()
      this.settle()
    }
    this.match = Match.create(this.state.config, this.host.now() + COUNTDOWN)
    this.state.match = this.match.state
    this.state.phase = 'playing'
    this.banks.clear()
    this.bank = LAG_BANK
    this.state.played = []
    this.state.ready = []
    this.publish()
  }

  /** Swaps colours on every board. Teams stay together, but each now holds the other's seats. With three boards everyone also moves one board along, so that all get to play in the middle. */
  private rotate() {
    const { boards } = this.state.config
    for (const p of this.state.people) if (p.seat !== null) p.seat = boards === 2 ? opponentOf(p.seat) : seatOf(teamOf(opponentOf(p.seat)), (boardOf(p.seat) + 1) % boards as BoardIndex)
    this.state.series.reverse()
  }

  /** Puts new teams together, never the ones that have just played. As many people as possible get the other colour, and with three boards another board. */
  private mix() {
    const seated = this.seats.map(seat => this.at(seat)!), before = seated.map(p => p.seat!), old = split(before.map(teamOf))
    const orders = permutations(this.seats).filter(seats => split(seats.map(teamOf)) !== old), one = orders[Math.floor(Math.random() * orders.length)], teams = split(one.map(teamOf))
    const moved = (seats: Seat[]) => seats.reduce((sum: number, seat, i) => sum + (this.state.config.rotate && colorOf(seat) !== colorOf(before[i]) ? 2 : 0) + (boardOf(seat) !== boardOf(before[i]) ? 1 : 0), 0)
    const same = orders.filter(seats => split(seats.map(teamOf)) === teams), most = Math.max(...same.map(moved)), best = same.filter(seats => moved(seats) === most)
    const next = best[Math.floor(Math.random() * best.length)]
    seated.forEach((p, i) => { p.seat = next[i] })
    this.resetSeries()
  }

  /** Anyone can take the room back to the lobby after a game. Whoever was ready for the next one still is. */
  private toLobby() {
    this.takeTurns()
    this.state.phase = 'lobby'
    this.state.played = []
    this.state.match = this.match = null
    for (const p of [...this.state.people]) if (!p.online) this.remove(p.id)
    this.state.ready = this.state.ready.filter(id => this.person(id)?.seat != null)
    this.settle()
    this.publish()
  }

  private resetSeries() { this.state.series = [0, 0]; this.state.champion = null }

  /**
   * The time a move gets back for its way over the network: what is left of the turn without the time the player says they had it. A browser could claim
   * anything, so no more than the server has measured between itself and this player counts, plus a small amount for the whole game. The fastest of the
   * last few measurements counts, so holding one answer back gains nothing.
   */
  private creditOf(id: string, seat: Seat, spent: unknown): number {
    const { last } = this.trips.get(id) ?? { last: [] }, usual = last.length ? Math.min(MAX_LAG_CREDIT, ...last) : 0
    const { since } = this.match!.state.boards[boardOf(seat)]
    if (typeof spent !== 'number' || !(spent >= 0) || since === null) return 0
    const lost = Math.max(0, this.host.now() - since - spent), bank = this.banks.get(id) ?? this.bank, extra = Math.min(bank, Math.max(0, lost - usual))
    this.banks.set(id, bank - extra)
    return Math.min(lost, usual) + extra
  }

  private move(person: Person, message: Extract<ClientMessage, { t: 'move' }>) {
    if (!this.match || this.state.phase !== 'playing' || !this.isSeat(message.seat) || typeof message.move?.uci !== 'string') return
    const board = this.match.state.boards[boardOf(message.seat)]
    const now = this.host.now()
    const move = { uci: message.move.uci, ...(typeof message.move.donor === 'string' ? { donor: message.move.donor } : {}) }
    // A player who reconnects sends their last move again, in case it was lost on the way.
    if (person.seat === message.seat && board.moves[message.ply]?.uci === move.uci) return
    const due = person.seat === message.seat && message.ply === board.moves.length && this.match.canMove(message.seat, now), lag = due ? this.creditOf(person.id, message.seat, message.spent) : 0
    const event = due ? this.match.play(message.seat, move, now, lag) : null
    if (!event) {
      this.host.send(person.id, { t: 'room', you: person.id, room: this.state, now, refused: message.seat })
      return
    }
    const played: WatchMessage = { t: 'move', seat: message.seat, ply: event.ply, move: { uci: move.uci, ...(event.donated ? { donor: move.donor } : {}) }, at: now, credit: lag, clock: board.moves[event.ply - 1].clock }
    this.broadcast(played)
    this.host.show?.(played)
    if (this.match.outcome || this.match.state.boards.some(b => b.outcome)) this.afterChange()
    else { this.persist(); this.schedule() }
  }

  /** After anything other than a plain move changed the match: record a finished game and send everyone the state. */
  private afterChange() {
    this.record()
    this.settle()
    this.publish()
  }

  private record() {
    if (this.match?.outcome && this.state.phase === 'playing') {
      this.state.phase = 'over'
      this.state.games++
      for (const p of this.state.people) if (p.seat !== null) this.state.streaks[p.id] = (this.state.streaks[p.id] ?? 0) + 1
      const { winner } = this.match.outcome
      if (winner !== null) {
        this.state.series[winner]++
        for (const p of this.state.people) if (p.seat !== null && teamOf(p.seat) === winner) this.state.wins[p.id] = (this.state.wins[p.id] ?? 0) + 1
        const target = this.state.config.firstTo
        if (target && this.state.series[winner] >= target) this.state.champion = winner
      }
      this.state.played = this.state.people.flatMap(({ seat, id, name, face }) => (seat === null ? [] : { seat, id, name, face, wins: this.state.wins[id] ?? 0 }))
      for (const { id, left } of [...this.state.people]) if (left) this.remove(id)
    }
  }

  // Talk

  private allowTalk(id: string) {
    const now = this.host.now(), entry = this.talk.get(id) ?? { left: TALK_BURST, at: now }
    entry.left = Math.min(TALK_BURST, entry.left + (now - entry.at) / TALK_INTERVAL)
    entry.at = now
    this.talk.set(id, entry)
    if (entry.left < 1) { this.host.send(id, { t: 'error', code: 'slow-down' }); return false }
    entry.left--
    return true
  }

  private say(person: Person, scope: 'all' | 'team', content: Pick<ChatLine, 'text' | 'emote'>) {
    const playing = this.state.phase === 'playing', { talk } = this.state.config
    if (playing && talk === 'off') return
    if (playing && talk === 'team' && person.seat !== null) scope = 'team'
    if (playing && talk === 'team' && person.seat === null) return
    if (person.seat === null) scope = 'all'
    if (!this.allowTalk(person.id)) return
    const line: ChatLine = {
      id: this.saved.nextId++, from: person.id, name: person.name, face: person.face, scope,
      team: person.seat === null ? null : teamOf(person.seat), at: this.host.now(), ...content,
    }
    const to = scope === 'all' ? null : seatsOf(teamOf(person.seat!), this.state.config.boards).flatMap(seat => this.at(seat)?.id ?? [])
    this.saved.chat = [...this.saved.chat, { line, to }].slice(-CHAT_KEPT)
    for (const p of this.state.people) if (p.online && (!to || to.includes(p.id))) this.host.send(p.id, { t: 'chat', line })
    this.persist()
  }

  private visibleChat(id: string) { return this.saved.chat.filter(({ to }) => !to || to.includes(id)).map(({ line }) => line) }

  private call(person: Person, call: unknown) {
    if (person.seat === null || this.state.phase !== 'playing' || this.state.config.talk === 'off') return
    if (![...CALLS, ...POCKET_ROLES].includes(call as never) || !this.allowTalk(person.id)) return
    for (const seat of seatsOf(teamOf(person.seat), this.state.config.boards)) {
      const p = this.at(seat)
      if (p?.online) this.host.send(p.id, { t: 'call', from: person.seat, call: call as never })
    }
  }

  /** Tells the teammate who shares this player's hand which piece they are about to drop. */
  private reach(person: Person, role: unknown) {
    const sharer = person.seat === null || this.state.phase !== 'playing' ? null : sharerOf(person.seat, this.state.config.boards, this.state.config.passing), other = sharer === null ? undefined : this.at(sharer)
    if (other?.online && (role === null || POCKET_ROLES.includes(role as never))) this.host.send(other.id, { t: 'reach', from: person.seat!, role: role as never })
  }

  // Output

  private broadcast(message: ServerMessage) {
    for (const p of this.state.people) if (p.online) this.host.send(p.id, message)
  }

  private publish() {
    // Only those who play the next game can be ready for it, so that whoever takes a place has to say so.
    if (this.state.ready.length) { const next = nextPlayers(this.state); this.state.ready = this.state.ready.filter(id => next.some(p => p?.id === id)) }
    const now = this.host.now()
    this.timeReady()
    for (const p of this.state.people) if (p.online) this.host.send(p.id, { t: 'room', you: p.id, room: this.state, now })
    this.persist()
    this.schedule()
    this.host.list?.(this.row())
    this.host.show?.(this.view())
  }

  /** The room as someone outside it sees it. */
  view(): Extract<WatchMessage, { t: 'room' }> { return { t: 'room', you: '', room: this.state, now: this.host.now() } }

  private persist() { this.host.save(this.saved) }

  private schedule() {
    const flag = this.state.phase === 'playing' ? this.match?.nextFlag() ?? null : null
    const now = this.host.now(), playing = this.state.phase === 'playing'
    const holds = this.state.people.flatMap(p => (p.away === null ? [] : playing ? [p.away + (p.seat === null ? HOLD : p.left ? COVER_TIME : RETURN_TIME)] : [p.away + this.hold, p.away + HOST_HOLD])).filter(at => at > now)
    const times = [flag === null ? null : flag + MAX_LAG_CREDIT, this.closes, this.state.readyBy ?? null, ...holds].filter(t => t !== null)
    this.host.wake(times.length ? Math.min(...times) : null)
  }

  private row(): ListedRoom | null {
    if (!this.state.listed || this.isEmpty) return null
    const seated = this.state.people.filter(p => p.seat !== null), { time, increment, delay, boards, variant } = this.state.config
    return {
      code: this.state.code, host: this.person(this.state.host)?.name ?? '', open: this.state.phase === 'lobby', boards, time, increment, delay, variant, custom: isCustom(this.state.config),
      seated: seated.length, faces: seated.map(p => p.face), watching: this.state.people.filter(p => p.seat === null && p.online).length,
    }
  }
}
