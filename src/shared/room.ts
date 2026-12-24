import { POCKET_ROLES } from './board'
import { DEFAULT_CONFIG, isCustom, patchConfig, type MatchConfig } from './config'
import { Match, MAX_LAG_CREDIT } from './match'
import {
  CALLS, cleanName, cleanText, EMOTES, MAX_PEOPLE, RETURN_TIME,
  type BotLevel, type ChatLine, type ClientMessage, type ListedRoom, type Person, type RoomState, type ServerMessage, type WatchMessage,
} from './protocol'
import { swaps } from './line'
import { boardOf, opponentOf, partnerOf, SEATS, teamOf, type Seat } from './seats'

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
/** An empty room closes after this long. */
const EMPTY_LIFE = 30 * 60_000
/** How long a seat is kept between games for someone whose connection dropped, for example while they share the link. */
const HOLD = 90_000
/** How long a host who dropped between games stays the host. */
const HOST_HOLD = 20_000
/** Talk allowance per person: a burst, then one line per interval. */
const TALK_BURST = 6, TALK_INTERVAL = 1200

const BOT_NAMES = ['Pip', 'Juno', 'Moss', 'Wren', 'Otto', 'Fig', 'Bram', 'Tove']

const isSeat = (value: unknown): value is Seat => SEATS.includes(value as Seat)
const isLevel = (value: unknown): value is BotLevel => [1, 2, 3, 4, 5].includes(value as number)

/**
 * A room: who is here, where they sit, the settings and the current match. It trusts nothing in a message except
 * its sender, which the host has identified.
 */
export class Room {
  private match: Match | null
  private talk = new Map<string, { left: number; at: number }>()

  constructor(private saved: SavedRoom, private host: RoomHost) {
    this.match = saved.state.match ? new Match(saved.state.match) : null
  }

  static blank(code: string, now: number, { listed = false, auto = false, config = {} }: RoomOptions = {}): SavedRoom {
    return {
      state: {
        code, listed, auto, phase: 'lobby', host: '', driver: null, people: [], config: patchConfig(DEFAULT_CONFIG, config), match: null,
        wins: {}, line: [], streaks: {}, games: 0, series: [0, 0], champion: null,
      },
      chat: [], keys: {}, nextId: 1, emptySince: now, removed: [],
    }
  }

  get state() { return this.saved.state }
  get isEmpty() { return !this.state.people.some(p => p.online && !p.bot) }

  hasRemoved(key: string) { return this.saved.removed.includes(key) }

  /**
   * Admits a person, or brings them back when the key is known. Returns their id, or null when the
   * room is full. `admitted` runs before anything is sent, so the host can route messages to them.
   */
  join(key: string, name: string, admitted: (id: string) => void = () => {}): string | null {
    if (this.saved.removed.includes(key)) return null
    const known = this.saved.keys[key]
    const back = known && this.person(known)
    const clean = cleanName(name)
    if (back) {
      back.online = true
      back.away = null
      if (clean) back.name = this.uniqueName(clean, back.id)
    } else {
      if (this.state.people.filter(p => !p.bot).length >= MAX_PEOPLE) return null
      const id = String(this.saved.nextId++)
      this.saved.keys[key] = id
      this.state.people.push({ id, name: this.uniqueName(clean || 'Guest', id), seat: null, online: true, away: null, bot: null })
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
    const playing = this.state.phase === 'playing' && person.seat !== null
    // A seat is kept for a while so that a dropped connection can return. Whoever chooses to go gives it up at once.
    if (forGood && playing) { if (this.match?.resign(person.seat!, this.host.now(), 'left')) this.record() }
    else if (forGood || (person.seat === null && !this.state.line.includes(id))) this.remove(id)
    this.settle()
    this.publish()
  }

  tick() {
    const now = this.host.now()
    if (this.state.phase === 'playing' && this.match?.checkFlags(now - MAX_LAG_CREDIT)) this.afterChange()
    const away = this.state.people.filter(p => p.away !== null)
    if (this.state.phase === 'playing') {
      // Somebody has to be here to win.
      const late = away.filter(p => p.seat === null && now - p.away! >= HOLD)
      late.forEach(p => this.remove(p.id))
      if (late.length) { this.settle(); this.publish() }
      for (const p of away) if (p.seat !== null && now - p.away! >= RETURN_TIME && !this.isEmpty && this.match?.resign(p.seat, now, 'left')) { this.afterChange(); break }
    } else {
      const late = away.filter(p => now - p.away! >= HOLD), host = this.state.host
      late.forEach(p => this.remove(p.id))
      this.settle()
      if (late.length || host !== this.state.host) this.publish()
    }
    this.schedule()
  }

  /** True once nobody has been here for long enough to close the room. */
  get isExpired() { return this.saved.emptySince !== null && this.host.now() - this.saved.emptySince >= EMPTY_LIFE }

  receive(id: string, message: ClientMessage) {
    const person = this.person(id)
    if (!person) return
    const lead = id === this.state.host, idle = this.state.phase !== 'playing'
    switch (message.t) {
      case 'name': {
        const name = cleanName(message.name)
        if (name) { person.name = this.uniqueName(name, id); this.publish() }
        return
      }
      case 'seat':
        if (idle && (message.seat === null || isSeat(message.seat))) this.sit(person, message.seat)
        return
      case 'bot':
        if (lead && idle && isSeat(message.seat) && (message.level === null || isLevel(message.level))) this.setBot(message.seat, message.level)
        return
      case 'config':
        if (lead && idle) { this.state.config = patchConfig(this.state.config, message.patch); this.publish() }
        return
      case 'listed':
        if (lead && typeof message.listed === 'boolean') { this.state.listed = message.listed; this.publish() }
        return
      case 'line': return this.queue(person, message.join === true)
      case 'host': {
        const next = this.person(message.id)
        if (lead && next?.online && !next.bot) { this.state.host = next.id; this.publish() }
        return
      }
      case 'shuffle': if (lead && idle) this.shuffle(); return
      case 'kick': if (lead && message.id !== id && (idle || this.person(message.id)?.seat === null)) this.kick(message.id); return
      case 'start': if (lead && idle) this.start(); return
      case 'lobby': if (lead && this.state.phase === 'over') this.toLobby(); return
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
      case 'leave': return this.leave(id, true)
      case 'sync': this.host.send(id, { t: 'room', you: id, room: this.state, now: this.host.now(), chat: this.visibleChat(id) }); return
      case 'ping': this.host.send(id, { t: 'pong', at: message.at, now: this.host.now() }); return
    }
  }

  // People and seats

  private person(id: string) { return this.state.people.find(p => p.id === id) }
  private at(seat: Seat) { return this.state.people.find(p => p.seat === seat) }
  private openSeat(): Seat | null { return SEATS.find(seat => !this.at(seat)) ?? null }

  private uniqueName(name: string, id: string) {
    const taken = new Set(this.state.people.filter(p => p.id !== id).map(p => p.name.toLowerCase()))
    if (!taken.has(name.toLowerCase())) return name
    for (let n = 2; ; n++) {
      const next = `${name.slice(0, 13)} ${n}`
      if (!taken.has(next.toLowerCase())) return next
    }
  }

  private remove(id: string) {
    this.state.people = this.state.people.filter(p => p.id !== id)
    for (const [key, value] of Object.entries(this.saved.keys)) if (value === id) delete this.saved.keys[key]
    delete this.state.wins[id]
    delete this.state.streaks[id]
    this.state.line = this.state.line.filter(other => other !== id)
    this.talk.delete(id)
  }

  /** Takes a seat. A bot there swaps or leaves, someone who has gone loses it, and a person who is here keeps it. */
  private sit(person: Person, seat: Seat | null) {
    if (seat !== null) {
      const holder = this.at(seat)
      if (holder && holder.id !== person.id) {
        if (holder.bot && person.seat !== null) holder.seat = person.seat
        else if (holder.bot || !holder.online) this.remove(holder.id)
        else return
      }
    }
    person.seat = seat
    this.state.line = this.state.line.filter(id => id !== person.id)
    this.resetSeries()
    this.settle()
    if (!this.startWhenFull()) this.publish()
  }

  private queue(person: Person, join: boolean) {
    if (person.seat !== null || this.state.line.includes(person.id) === join) return
    if (join) this.state.line.push(person.id)
    else this.state.line = this.state.line.filter(id => id !== person.id)
    this.settle()
    if (!this.startWhenFull()) this.publish()
  }

  private setBot(seat: Seat, level: BotLevel | null) {
    const holder = this.at(seat)
    if (holder && !holder.bot && holder.online) return
    if (holder && !holder.bot) this.remove(holder.id)
    if (level === null) { if (holder?.bot) this.remove(holder.id) }
    else if (holder?.bot) holder.bot = level
    else {
      const id = String(this.saved.nextId++), used = this.state.people.map(p => p.name)
      const name = BOT_NAMES.find(n => !used.includes(n)) ?? `Bot ${id}`
      this.state.people.push({ id, name, seat, online: true, away: null, bot: level })
    }
    this.resetSeries()
    this.settle()
    this.publish()
  }

  private shuffle() {
    const seated = this.state.people.filter(p => p.seat !== null)
    const seats = [...SEATS].sort(() => Math.random() - .5)
    seated.forEach((p, i) => { p.seat = seats[i] })
    this.resetSeries()
    this.publish()
  }

  private kick(id: string) {
    const person = this.person(id)
    if (!person) return
    if (!person.bot) this.host.send(id, { t: 'error', code: 'kicked' })
    this.saved.removed = [...this.saved.removed, ...Object.keys(this.saved.keys).filter(key => this.saved.keys[key] === id)].slice(-REMOVED_KEPT)
    this.remove(id)
    this.settle()
    this.publish()
  }

  /** Keeps a host and a bot driver, and in the lobby gives free seats and bots' seats to the line. A host who dropped out stays host for a moment. */
  private settle() {
    const online = this.state.people.filter(p => p.online && !p.bot)
    const host = this.person(this.state.host), held = host && host.away !== null && (this.state.phase === 'playing' || this.host.now() - host.away < HOST_HOLD)
    if (!held && !online.some(p => p.id === this.state.host)) this.state.host = online[0]?.id ?? ''
    if (!online.some(p => p.id === this.state.driver)) this.state.driver = online[0]?.id ?? null
    while (this.state.phase === 'lobby') {
      const next = this.state.line.find(id => this.person(id)?.online), seat = this.openSeat() ?? SEATS.find(s => this.at(s)?.bot)
      if (next === undefined || seat === undefined || seat === null) break
      this.bringIn(next, seat)
    }
    if (!online.length) this.saved.emptySince ??= this.host.now()
    else this.saved.emptySince = null
  }

  // Match

  /** Quick pairing: four people seated in a new room start their first game without a host having to. */
  private startWhenFull() {
    const ready = this.state.auto && this.state.phase === 'lobby' && !this.state.games && SEATS.every(seat => { const p = this.at(seat); return p?.online && !p.bot })
    if (ready) this.start()
    return ready
  }

  /** Gives a seat to someone in line. Whoever had it goes to the end of the line, or leaves if they are a bot or gone. */
  private bringIn(id: string, seat: Seat) {
    const holder = this.at(seat)
    this.state.line = this.state.line.filter(other => other !== id)
    if (holder && (holder.bot || !holder.online)) this.remove(holder.id)
    else if (holder) { holder.seat = null; delete this.state.streaks[holder.id]; this.state.line.push(holder.id) }
    this.person(id)!.seat = seat
  }

  /** Brings people in from the line after a game. A pair that stays keeps its score in the series. */
  private takeTurns() {
    const changes = swaps(this.state)
    if (!changes.length) return
    for (const change of changes) this.bringIn(change.in.id, change.seat)
    for (const team of [0, 1] as const) if (changes.some(({ seat }) => teamOf(seat) === team)) this.state.series[team] = 0
  }

  private start() {
    const after = this.state.phase === 'over'
    if (after) {
      const coming = swaps(this.state)
      if (SEATS.some(seat => !this.at(seat)?.online && !coming.some(change => change.seat === seat))) return
      if (this.state.champion !== null) this.resetSeries()
      this.takeTurns()
      if (this.state.config.rotate) this.rotate()
      this.settle()
    } else if (SEATS.some(seat => !this.at(seat)?.online)) return
    this.match = Match.create(this.state.config, this.host.now() + COUNTDOWN)
    this.state.match = this.match.state
    this.state.phase = 'playing'
    this.publish()
  }

  /** Swaps colours on both boards. Teams stay together, but each now holds the other's seats. */
  private rotate() {
    for (const p of this.state.people) if (p.seat !== null) p.seat = opponentOf(p.seat)
    this.state.series.reverse()
  }

  private toLobby() {
    this.takeTurns()
    this.state.phase = 'lobby'
    this.state.match = this.match = null
    for (const p of [...this.state.people]) if (!p.online) this.remove(p.id)
    this.settle()
    this.publish()
  }

  private resetSeries() { this.state.series = [0, 0]; this.state.champion = null }

  private move(person: Person, message: Extract<ClientMessage, { t: 'move' }>) {
    if (!this.match || this.state.phase !== 'playing' || !isSeat(message.seat) || typeof message.move?.uci !== 'string') return
    const holder = this.at(message.seat)
    const allowed = person.seat === message.seat || (holder?.bot && person.id === this.state.driver)
    const board = this.match.state.boards[boardOf(message.seat)]
    const now = this.host.now()
    const lag = Number.isFinite(message.lag) ? Math.max(0, Math.min(message.lag, MAX_LAG_CREDIT)) : 0
    const move = { uci: message.move.uci, ...(typeof message.move.donor === 'string' ? { donor: message.move.donor } : {}) }
    const event = allowed && message.ply === board.moves.length ? this.match.play(message.seat, move, now, lag) : null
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
      id: this.saved.nextId++, from: person.id, name: person.name, scope,
      team: person.seat === null ? null : teamOf(person.seat), at: this.host.now(), ...content,
    }
    const to = scope === 'all' ? null : [person.seat!, partnerOf(person.seat!)].flatMap(seat => this.at(seat)?.id ?? [])
    this.saved.chat = [...this.saved.chat, { line, to }].slice(-CHAT_KEPT)
    for (const p of this.state.people) if (p.online && !p.bot && (!to || to.includes(p.id))) this.host.send(p.id, { t: 'chat', line })
    this.persist()
  }

  private visibleChat(id: string) { return this.saved.chat.filter(({ to }) => !to || to.includes(id)).map(({ line }) => line) }

  private call(person: Person, call: unknown) {
    if (person.seat === null || this.state.phase !== 'playing' || this.state.config.talk === 'off') return
    if (![...CALLS, ...POCKET_ROLES].includes(call as never) || !this.allowTalk(person.id)) return
    for (const seat of [person.seat, partnerOf(person.seat)]) {
      const p = this.at(seat)
      if (p && !p.bot && p.online) this.host.send(p.id, { t: 'call', from: person.seat, call: call as never })
    }
  }

  // Output

  private broadcast(message: ServerMessage) {
    for (const p of this.state.people) if (p.online && !p.bot) this.host.send(p.id, message)
  }

  private publish() {
    const now = this.host.now()
    for (const p of this.state.people) if (p.online && !p.bot) this.host.send(p.id, { t: 'room', you: p.id, room: this.state, now })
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
    const close = this.saved.emptySince === null ? null : this.saved.emptySince + EMPTY_LIFE
    const now = this.host.now(), playing = this.state.phase === 'playing'
    const holds = this.state.people.flatMap(p => (p.away === null ? [] : playing ? [p.away + (p.seat === null ? HOLD : RETURN_TIME)] : [p.away + HOLD, p.away + HOST_HOLD])).filter(at => at > now)
    const times = [flag === null ? null : flag + MAX_LAG_CREDIT, close, ...holds].filter(t => t !== null)
    this.host.wake(times.length ? Math.min(...times) : null)
  }

  private row(): ListedRoom | null {
    if (!this.state.listed || this.isEmpty) return null
    const seated = this.state.people.filter(p => p.seat !== null), { time, increment, delay } = this.state.config
    return {
      code: this.state.code, host: this.person(this.state.host)?.name ?? '', open: this.state.phase === 'lobby', time, increment, delay, custom: isCustom(this.state.config),
      seated: seated.filter(p => !p.bot).length, bots: seated.filter(p => p.bot).length,
    }
  }
}
