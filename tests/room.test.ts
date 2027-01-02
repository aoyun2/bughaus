import { beforeEach, describe, expect, it } from 'vitest'
import type { MatchConfig } from '../src/shared/config'
import { cleanName, packFaces, unpackFaces, type ClientMessage, type ServerMessage } from '../src/shared/protocol'
import { teamOf } from '../src/shared/seats'
import { nextPlayers } from '../src/shared/line'
import { Room, type RoomHost, type SavedRoom } from '../src/shared/room'

let now: number, sent: { to: string; message: ServerMessage }[], wake: number | null, saved: SavedRoom | null
const host: RoomHost = {
  now: () => now, send: (to, message) => { sent.push({ to, message: structuredClone(message) }) },
  save: room => { saved = structuredClone(room) }, wake: at => { wake = at },
}
const key = (n: number) => `key-${n}`.padEnd(20, 'x')
const full = () => {
  const room = new Room(Room.blank('BCDF', now, { listed: true }), host)
  const ids = [0, 1, 2, 3].map(n => room.join(key(n), `P${n}`, 0)!)
  const say = (n: number, message: ClientMessage) => room.receive(ids[n], message)
  return { room, ids, say }
}
const started = () => { const r = full(); begin(r.room); now = r.room.state.match!.startsAt; return r }
/** Everyone who plays in the next game gets ready. */
const begin = (room: Room) => { for (const p of nextPlayers(room.state)) if (p) room.receive(p.id, { t: 'ready', ready: true }) }
const last = (to: string, t: ServerMessage['t']) => sent.filter(s => s.to === to && s.message.t === t).at(-1)?.message

beforeEach(() => { now = 1_000_000; sent = []; wake = null; saved = null })

describe('lobby', () => {
  it('seats the first four, makes the first the host and lets others watch', () => {
    const { room } = full()
    room.join(key(9), 'P0', 0)
    expect(room.state.people.map(p => p.seat)).toEqual([0, 1, 2, 3, null])
    expect(room.state.people[4].name).toBe('P0 2')
    expect(room.state.host).toBe(room.state.people[0].id)
  })
  it('closes soon after everyone has left, but waits for those who only lost their connection', () => {
    const left = full()
    for (const id of left.ids) left.room.leave(id, true)
    now += 59_000
    expect(left.room.isExpired).toBe(false)
    now += 1000
    expect(left.room.isExpired).toBe(true)
    const lost = full()
    for (const id of lost.ids) lost.room.leave(id)
    now += 29 * 60_000
    expect(lost.room.isExpired).toBe(false)
    now += 60_000
    expect(lost.room.isExpired).toBe(true)
  })
  it('keeps the settings to the host', () => {
    const { room, say } = full()
    say(1, { t: 'config', patch: { time: 60 } })
    expect(room.state.config.time).toBe(180)
    say(0, { t: 'config', patch: { time: 60 } })
    expect(room.state.config.time).toBe(60)
  })
  it('passes the host on and frees the seat when someone leaves', () => {
    const { room, ids } = full()
    room.leave(ids[0], true)
    expect(room.state.host).toBe(ids[1])
    expect(room.state.people.length).toBe(3)
  })
  it('starts when the last player is ready, and asks again after a change', () => {
    const { room, say } = full()
    for (const n of [0, 1, 2]) say(n, { t: 'ready', ready: true })
    expect(room.state.phase).toBe('lobby')
    say(1, { t: 'ready', ready: false }); say(3, { t: 'ready', ready: true })
    expect(room.state.phase).toBe('lobby')
    say(0, { t: 'config', patch: { time: 60 } })
    expect(room.state.ready).toEqual([])
    begin(room)
    expect(room.state.phase).toBe('playing')
    expect(room.state.ready).toEqual([])
  })
  it('gives up on a player of a public game who does not get ready', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true, auto: true }), host), ids = [0, 1, 2, 3].map(n => room.join(key(n), `P${n}`, 0)!)
    expect(room.state.phase).toBe('playing')
    now = room.state.match!.startsAt; room.receive(ids[0], { t: 'resign' })
    for (const n of [0, 1, 2]) room.receive(ids[n], { t: 'ready', ready: true })
    now += 29_000; room.tick()
    expect(room.state.phase).toBe('over')
    now += 1000; room.tick()
    expect(room.state.phase).toBe('lobby')
    expect(room.state.people.find(p => p.id === ids[3])!.seat).toBeNull()
    expect(room.state.ready.length).toBe(3)
  })
  it('gives up on one in the lobby too, once every seat is taken, and gives a newcomer the full time', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true, auto: true }), host), ids = [0, 1, 2, 3].map(n => room.join(key(n), `P${n}`, 0)!)
    now = room.state.match!.startsAt; room.receive(ids[0], { t: 'resign' }); room.receive(room.state.host, { t: 'lobby' })
    room.leave(ids[3], true)
    for (const n of [0, 1, 2]) room.receive(ids[n], { t: 'ready', ready: true })
    now += 60_000; room.tick()
    expect(room.state.ready).toHaveLength(3)
    const slow = room.join(key(4), 'Slow', 0)!
    now += 29_000; room.tick()
    expect(room.state.people.find(p => p.id === slow)!.seat).not.toBeNull()
    const waiting = room.join(key(5), 'Next', 0)!
    now += 1000; room.tick()
    expect(last(slow, 'error')).toEqual({ t: 'error', code: 'late' })
    expect(room.state.people.find(p => p.id === slow)!.seat).toBeNull()
    expect(room.state.people.find(p => p.id === waiting)!.seat).not.toBeNull()
    expect(room.state.ready).toHaveLength(3)
    now += 29_000; room.tick()
    expect(room.state.people.find(p => p.id === waiting)!.seat).not.toBeNull()
    room.receive(waiting, { t: 'ready', ready: true })
    expect(room.state.phase).toBe('playing')
  })
  it('looks for another player by itself when one leaves a public game, whatever the host does', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true, auto: true }), host), ids = [0, 1, 2, 3].map(n => room.join(key(n), `P${n}`, 0)!)
    now = room.state.match!.startsAt; room.leave(ids[3], true)
    expect(room.state.phase).toBe('over')
    now += 30_000; expect(wake).toBeLessThanOrEqual(now); room.tick()
    expect(room.state.phase).toBe('lobby')
    expect(room.state.people.map(p => p.seat).filter(seat => seat !== null)).toHaveLength(3)
  })
  it('keeps the place in line of someone who is not in the next game when the others are late', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true, auto: true, config: { turns: 'winners' } }), host), ids = [0, 1, 2, 3, 4, 5].map(n => room.join(key(n), `P${n}`, 0)!), seventh = room.join(key(6), 'P6', 0)!
    for (const id of ids) room.receive(id, { t: 'ready', ready: true })
    now = room.state.match!.startsAt; room.receive(ids[0], { t: 'resign' })
    expect(nextPlayers(room.state).some(p => p?.id === seventh)).toBe(false)
    room.receive(nextPlayers(room.state)[0]!.id, { t: 'ready', ready: true })
    now += 30_000; room.tick()
    expect(room.state.people.find(p => p.id === seventh)!.seat).not.toBeNull()
  })
  it('does not keep strangers waiting for the seat of someone who has gone', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true, auto: true }), host), ids = [0, 1, 2].map(n => room.join(key(n), `P${n}`, 0)!)
    room.leave(ids[1]); now += 10_000; room.tick()
    expect(room.state.people).toHaveLength(2)
    room.join(key(3), 'P3', 0); room.join(key(4), 'P4', 0)
    expect(room.state.phase).toBe('playing')
  })
  it('starts a public game by itself, but not under rules that changed while someone was there', () => {
    const open = () => new Room(Room.blank('BCDF', now, { listed: true, auto: true }), host), ten = { t: 'config', patch: { time: 600 } } as const
    const alone = open(), first = alone.join(key(0), 'P0', 0)!
    alone.receive(first, ten)
    for (const n of [1, 2, 3]) alone.join(key(n), `P${n}`, 0)
    expect(alone.state.phase).toBe('playing')
    const room = open(), ids = [0, 1].map(n => room.join(key(n), `P${n}`, 0)!)
    room.receive(ids[0], { t: 'config', patch: { time: room.state.config.time } })
    expect(room.state.changed).toBeUndefined()
    room.receive(ids[0], ten)
    for (const n of [2, 3]) ids.push(room.join(key(n), `P${n}`, 0)!)
    expect(room.state.phase).toBe('lobby')
    for (const id of ids) room.receive(id, { t: 'ready', ready: true })
    expect(room.state.phase).toBe('playing')
  })
  it('waits for everyone to get ready under unusual rules, even when nobody saw them change', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true, auto: true }), host), ids = [room.join(key(0), 'P0', 0)!]
    room.receive(ids[0], { t: 'config', patch: { repetition: false } })
    for (const n of [1, 2, 3]) ids.push(room.join(key(n), `P${n}`, 0)!)
    expect(room.state.phase).toBe('lobby')
    for (const id of ids) room.receive(id, { t: 'ready', ready: true })
    expect(room.state.phase).toBe('playing')
  })
  it('is the room of its host once a public game is made private', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true, auto: true }), host), ids = [0, 1, 2].map(n => room.join(key(n), `P${n}`, 0)!)
    room.receive(ids[1], { t: 'listed', listed: false })
    expect(room.state.auto).toBe(true)
    room.receive(ids[0], { t: 'listed', listed: false }); room.receive(ids[0], { t: 'config', patch: { time: 600 } })
    expect(room.state.config.time).toBe(600)
    const last = room.join(key(3), 'P3', 0)!
    expect(room.state.phase).toBe('lobby')
    for (const id of [...ids, last]) room.receive(id, { t: 'ready', ready: true })
    expect(room.state.phase).toBe('playing')
  })
  it('will not start with an empty seat', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true }), host), id = room.join(key(0), 'A', 0)!
    room.receive(id, { t: 'ready', ready: true })
    expect(room.state.phase).toBe('lobby')
  })
})

describe('play', () => {
  it('relays moves and refuses the wrong player', () => {
    const { room, ids, say } = started()
    say(1, { t: 'move', seat: 0, ply: 0, move: { uci: 'e2e4' } })
    expect(room.state.match!.boards[0].moves).toHaveLength(0)
    expect(last(ids[1], 'room')).toBeDefined()
    say(0, { t: 'move', seat: 0, ply: 0, move: { uci: 'e2e4' } })
    expect(last(ids[2], 'move')).toMatchObject({ seat: 0, ply: 1, move: { uci: 'e2e4' } })
  })
  it('ends on time through the alarm', () => {
    const { room } = started()
    now = wake!
    room.tick()
    expect(room.state.phase).toBe('over')
    expect(room.state.match!.outcome).toMatchObject({ winner: 1, reason: 'time' })
  })
  it('holds a seat for a dropped player and restores it', () => {
    const { room, ids } = started()
    room.leave(ids[2])
    expect(room.state.people.find(p => p.id === ids[2])).toMatchObject({ seat: 2, online: false })
    expect(room.join(key(2), 'P2', 0)).toBe(ids[2])
    expect(room.state.people).toHaveLength(4)
  })
  it('keeps the score with the players when colours rotate', () => {
    const { room, ids, say } = full()
    say(0, { t: 'config', patch: { mix: false } }); begin(room); now = room.state.match!.startsAt
    say(1, { t: 'resign' })
    expect(room.state.series).toEqual([1, 0])
    begin(room)
    expect(room.state.people.map(p => p.seat)).toEqual([1, 0, 3, 2])
    expect(room.state.series).toEqual([0, 1])
    expect(room.state.wins).toEqual({ [ids[0]]: 1, [ids[3]]: 1 })
  })
  it('names a champion at the target', () => {
    const r = full()
    r.say(0, { t: 'config', patch: { firstTo: 1 } }); begin(r.room)
    r.say(1, { t: 'resign' })
    expect(r.room.state.champion).toBe(0)
  })
  it('restarts from what was saved', () => {
    const { say } = started()
    say(0, { t: 'move', seat: 0, ply: 0, move: { uci: 'e2e4' } })
    const again = new Room(saved!, host)
    again.receive(saved!.keys[key(1)], { t: 'move', seat: 1, ply: 1, move: { uci: 'e7e5' } })
    expect(again.state.match!.boards[0].moves).toHaveLength(2)
  })
})

describe('teams', () => {
  const pairs = (room: Room) => { const at = (seat: number) => room.state.people.find(p => p.seat === seat)!.name; return [[at(0), at(3)].sort().join('+'), [at(1), at(2)].sort().join('+')].sort().join(' ') }
  it('makes new teams after every game, and in time every team there is', () => {
    const { room, ids } = started(), seen = new Set([pairs(room)]), colours = new Set<number>()
    for (let n = 0; n < 40; n++) {
      const before = pairs(room), seat = room.state.people[0].seat!
      room.receive(ids[n % 4], { t: 'resign' }); begin(room); now = room.state.match!.startsAt
      expect(pairs(room)).not.toBe(before)
      expect(room.state.people.map(p => p.seat).sort()).toEqual([0, 1, 2, 3])
      seen.add(pairs(room)); colours.add(Math.abs(seat - room.state.people[0].seat!) % 2)
    }
    expect(seen.size).toBe(3)
    expect(room.state.series).toEqual([0, 0])
    expect(Object.values(room.state.wins).reduce((a, b) => a + b, 0)).toBe(80)
  })
  it('keeps teams through a series, and while winners stay', () => {
    for (const patch of [{ firstTo: 3 }, { turns: 'winners' as const }, { mix: false }]) {
      const { room, say } = full(), before = pairs(room)
      say(0, { t: 'config', patch }); begin(room); now = room.state.match!.startsAt
      say(1, { t: 'resign' }); begin(room)
      expect(pairs(room)).toBe(before)
    }
  })
  it('lets the host put anyone on any seat, before a game only', () => {
    const { room, ids, say } = full(), fifth = room.join(key(4), 'P4', 0)!, seats = () => room.state.people.map(p => p.seat)
    say(1, { t: 'place', id: ids[0], seat: 1 })
    expect(seats()).toEqual([0, 1, 2, 3, null])
    say(0, { t: 'place', id: ids[0], seat: 1 })
    expect(seats()).toEqual([1, 0, 2, 3, null])
    say(0, { t: 'place', id: fifth, seat: 2 })
    expect(seats()).toEqual([1, 0, null, 3, 2])
    expect(room.state.line).toEqual([ids[2]])
    begin(room); say(0, { t: 'place', id: ids[0], seat: 0 })
    expect(seats()).toEqual([1, 0, null, 3, 2])
  })
  it('lets partners swap colours before a game, but not opponents', () => {
    const { room, say } = full(), seats = () => room.state.people.map(p => p.seat)
    say(1, { t: 'seat', seat: 0 })
    expect(seats()).toEqual([0, 1, 2, 3])
    say(1, { t: 'seat', seat: 2 })
    expect(seats()).toEqual([0, 2, 1, 3])
    begin(room); say(1, { t: 'seat', seat: 1 })
    expect(seats()).toEqual([0, 2, 1, 3])
  })
  it('opens a room from an older version, with its teams and its shuffled pieces', () => {
    const { room } = started(), old = structuredClone(saved!) as any
    delete old.state.config.variant; delete old.state.config.mix; old.state.config.start = 'chess960'
    old.state.match.config = { ...old.state.config }; delete old.state.match.opening; old.state.match.start = 100
    for (const board of old.state.match.boards) delete board.checks
    const { config, match } = new Room(old, host).state
    expect(config).toMatchObject({ variant: 'chess960', mix: false })
    expect(match).toMatchObject({ opening: { white: 100, black: 100, castling: true }, boards: [{ checks: [0, 0] }, { checks: [0, 0] }] })
    expect(room.state.phase).toBe('playing')
  })
})

describe('talk', () => {
  it('keeps team lines within the team', () => {
    const { ids, say } = started()
    say(0, { t: 'chat', scope: 'team', text: 'need a knight' })
    expect(last(ids[3], 'chat')).toBeDefined()
    expect(last(ids[1], 'chat')).toBeUndefined()
  })
  it('slows down a flood', () => {
    const { ids, say } = full()
    for (let i = 0; i < 10; i++) say(0, { t: 'chat', scope: 'all', text: 'hi' })
    expect(sent.filter(s => s.to === ids[1] && s.message.t === 'chat')).toHaveLength(6)
    expect(last(ids[0], 'error')).toEqual({ t: 'error', code: 'slow-down' })
  })
  it('sends calls to the partner only', () => {
    const { ids, say } = started()
    say(0, { t: 'call', call: 'knight' })
    expect(sent.filter(s => s.message.t === 'call').map(s => s.to)).toEqual([ids[0], ids[3]])
  })
})

it('starts a quick join by itself once four people are seated', () => {
  const host = { now: () => 1000, send() {}, save() {}, wake() {} }
  const room = new Room(Room.blank('BCDF', 1000, { listed: true, auto: true, config: { time: 60, increment: 1 } }), host)
  for (let i = 0; i < 3; i++) room.join(`quick-key-number-${i}`, `P${i}`, 0)
  expect(room.state.phase).toBe('lobby')
  room.join('quick-key-number-3', 'P3', 0)
  expect(room.state.phase).toBe('playing')
  expect(room.state.match!.config.time).toBe(60)
})

describe('teams of three', () => {
  const six = (config: Partial<MatchConfig> = {}) => {
    const room = new Room(Room.blank('BCDF', now, { listed: true, config: { boards: 3, ...config } }), host), ids = [0, 1, 2, 3, 4, 5].map(n => room.join(key(n), `P${n}`, 0)!)
    return { room, ids, say: (n: number, message: ClientMessage) => room.receive(ids[n], message) }
  }
  it('starts with six players, and tells only the teammate with the same hand what is picked up', () => {
    const { room, ids, say } = six({ passing: 'middle' })
    expect(room.state.people.map(p => p.seat)).toEqual([0, 1, 2, 3, 4, 5])
    begin(room)
    expect(room.state.match!.boards).toHaveLength(3)
    sent = []; say(0, { t: 'reach', role: 'knight' }); say(3, { t: 'reach', role: 'knight' })
    expect(sent).toEqual([{ to: ids[4], message: { t: 'reach', from: 0, role: 'knight' } }])
    sent = []; say(0, { t: 'chat', scope: 'team', text: 'hi' })
    expect(sent.map(s => s.to)).toEqual([ids[0], ids[3], ids[4]])
  })
  it('keeps teams together and gives everyone a turn in the middle', () => {
    const { room, say } = six(), team = () => room.state.people.map(p => p.seat! ), middle = new Set<number>()
    say(0, { t: 'config', patch: { mix: false } })
    for (let game = 0; game < 3; game++) {
      begin(room); now = room.state.match!.startsAt
      const seats = team(), side = (n: number) => (Math.floor(seats[n] / 2) + seats[n]) % 2
      expect([side(3), side(4)]).toEqual([side(0), side(0)])
      seats.forEach((seat, n) => { if (seat === 2 || seat === 3) middle.add(n) })
      say(0, { t: 'resign' })
    }
    expect(middle.size).toBe(6)
  })
  it('puts people in line when a board is taken away, and seats them again when it comes back', () => {
    const { room, ids, say } = six()
    say(0, { t: 'config', patch: { boards: 2 } })
    expect(room.state.people.map(p => p.seat)).toEqual([0, 1, 2, 3, null, null])
    expect(room.state.line).toEqual([ids[4], ids[5]])
    say(0, { t: 'config', patch: { boards: 3 } })
    expect(room.state.people.map(p => p.seat)).toEqual([0, 1, 2, 3, 4, 5])
  })
  it('loads a room saved before there were three boards', () => {
    const { room } = started(), old = structuredClone(saved ?? undefined) as unknown as SavedRoom
    delete (old.state.config as Partial<typeof old.state.config>).boards; delete (old.state.match!.config as Partial<typeof old.state.config>).boards
    expect(new Room(old, host).state.config.boards).toBe(2)
    expect(room.state.config.boards).toBe(2)
  })
})

describe('after the review', () => {
  it('is empty once everyone has left, and no longer listed', () => {
    const rows: unknown[] = [], room = new Room(Room.blank('BCDF', now, { listed: true }), { ...host, list: row => { rows.push(row) } })
    const id = room.join(key(0), 'A', 0)!
    room.leave(id, true)
    expect(room.isEmpty).toBe(true)
    expect(rows.at(-1)).toBeNull()
  })
  it('holds the seat and the room of a host who drops for a moment, then lets go', () => {
    const { room, ids } = full()
    room.leave(ids[0])
    expect(room.state.host).toBe(ids[0])
    now += 30_000; room.join(key(0), 'P0', 0)
    expect(room.state.people.find(p => p.id === ids[0])).toMatchObject({ online: true, seat: 0 })
    room.leave(ids[0]); now += 91_000; room.tick()
    expect(room.state.people.some(p => p.id === ids[0])).toBe(false)
    expect(room.state.host).toBe(ids[1])
  })
  it('keeps team chat from the other team after colours swap', () => {
    const { room, ids, say } = started()
    say(0, { t: 'chat', scope: 'team', text: 'secret' }); say(0, { t: 'resign' }); begin(room)
    const reads = ids.map((id, n) => { say(n, { t: 'sync' }); const m = last(id, 'room'); return m?.t === 'room' && m.chat!.length })
    expect(room.state.phase).toBe('playing')
    expect(reads).toEqual([1, 0, 0, 1])
  })
  it('ignores a donor that nothing was taken for, and sends the mover’s clock', () => {
    const { room, ids, say } = started()
    now += 2000; say(0, { t: 'move', seat: 0, ply: 0, move: { uci: 'e2e4', donor: 'x'.repeat(3000) } })
    expect(last(ids[1], 'move')).toMatchObject({ move: { uci: 'e2e4' }, clock: 178_000 })
    expect(room.state.match!.boards[0].moves[0].donor).toBeUndefined()
  })
})

describe('playing on for someone', () => {
  const five = () => { const r = full(), id = r.room.join(key(4), 'P4', 0)!; begin(r.room); now = r.room.state.match!.startsAt; return { ...r, id, fifth: (message: ClientMessage) => r.room.receive(id, message) } }
  it('keeps the game going when a player leaves and someone who watches takes over', () => {
    const { room, ids, say, id, fifth } = five()
    say(0, { t: 'move', seat: 0, ply: 0, move: { uci: 'e2e4' } })
    say(1, { t: 'leave' })
    expect(room.state.phase).toBe('playing')
    now += 3000; fifth({ t: 'cover', seat: 1 })
    expect(room.state.people.find(p => p.id === id)!.seat).toBe(1)
    expect(room.state.people.some(p => p.id === ids[1])).toBe(false)
    fifth({ t: 'move', seat: 1, ply: 1, move: { uci: 'e7e5' } })
    expect(room.state.match!.boards[0].moves).toHaveLength(2)
    expect(room.state.match!.boards[0].moves[1].clock).toBe(177_000)
  })
  it('counts it as leaving when nobody takes over in time, or nobody is watching', () => {
    const { room, say } = five()
    say(1, { t: 'leave' }); now += 19_000; room.tick()
    expect(room.state.phase).toBe('playing')
    now += 1500; room.tick()
    expect(room.state.match!.outcome).toMatchObject({ winner: 0, reason: 'left' })
    const four = started(); four.say(1, { t: 'leave' })
    expect(four.room.state.match!.outcome).toMatchObject({ winner: 0, reason: 'left' })
  })
  it('waits a little for a lost connection, and then lets someone in and the player back in line', () => {
    const { room, ids, id, fifth } = five()
    room.leave(ids[1]); fifth({ t: 'cover', seat: 1 })
    expect(room.state.people.find(p => p.id === id)!.seat).toBe(null)
    now += 10_000; fifth({ t: 'cover', seat: 0 }); fifth({ t: 'cover', seat: 1 })
    expect(room.state.people.find(p => p.id === id)!.seat).toBe(1)
    room.join(key(1), 'P1', 0)
    expect(room.state.people.find(p => p.id === ids[1])).toMatchObject({ seat: null, online: true })
    expect(room.state.line).toEqual([ids[1]])
  })
  it('gives the seat back to a player who returns first, and passes on a host who left', () => {
    const { room, ids, say } = five()
    say(0, { t: 'leave' })
    expect(room.state.host).toBe(ids[1])
    room.join(key(0), 'P0', 0)
    expect(room.state.people.find(p => p.id === ids[0])).toMatchObject({ seat: 0, online: true })
    now += 30_000; room.tick()
    expect(room.state.phase).toBe('playing')
  })
})

describe('more than four people', () => {
  const crowd = (size: number, turns: 'even' | 'winners' = 'even') => {
    const { room, ids, say } = full()
    for (let n = 4; n < size; n++) ids.push(room.join(key(n), `P${n}`, 0)!)
    say(0, { t: 'config', patch: { turns, rotate: false, mix: false } })
    const seated = () => [0, 1, 2, 3].map(seat => room.state.people.find(p => p.seat === seat)?.name)
    /** Plays a game that the holder of `loser` resigns. */
    const game = (loser: number) => {
      begin(room)
      now = room.state.match!.startsAt + 1000
      const played = seated()
      room.receive(room.state.people.find(p => p.seat === loser)!.id, { t: 'resign' })
      return played
    }
    return { room, ids, say, seated, game }
  }
  it('puts them in line, in order', () => {
    const { room, ids } = crowd(6)
    expect(room.state.line).toEqual([ids[4], ids[5]])
  })
  it('gives everyone the same number of games', () => {
    const { game } = crowd(6), count: Record<string, number> = {}
    for (let n = 0; n < 12; n++) for (const name of game(n % 4)) count[name!] = (count[name!] ?? 0) + 1
    expect(Object.values(count)).toEqual([8, 8, 8, 8, 8, 8])
  })
  it('keeps the winners on when the host chose that', () => {
    const { game, seated, room } = crowd(6, 'winners')
    game(1)
    begin(room)
    expect(seated()).toEqual(['P0', expect.stringMatching(/P[45]/), expect.stringMatching(/P[45]/), 'P3'])
    expect(room.state.series).toEqual([1, 0])
    expect(room.state.line.length).toBe(2)
  })
  it('lets a player stop after a game, and gives the place back when they change their mind', () => {
    const { room, ids, say, game } = crowd(4)
    say(0, { t: 'config', patch: { firstTo: 3 } })
    game(1)
    const { series } = room.state, seat = room.state.people.find(p => p.id === ids[2])!.seat
    say(2, { t: 'seat', seat: null })
    expect(room.state.phase).toBe('over')
    expect(room.state.series).toEqual(series)
    expect(nextPlayers(room.state)).toContain(null)
    say(2, { t: 'line', join: true })
    expect(room.state.people.find(p => p.id === ids[2])!.seat).toBe(seat)
    expect(room.state.line).toEqual([])
    begin(room)
    expect(room.state.series).toEqual(series)
  })
  it('lets anyone go back to the lobby, where whoever was ready still is', () => {
    const { room, ids, say, game } = crowd(5)
    game(1)
    const [first, ...others] = nextPlayers(room.state).map(p => p!.id)
    room.receive(first, { t: 'ready', ready: true })
    say(ids.findIndex(id => id !== room.state.host), { t: 'lobby' })
    expect(room.state.phase).toBe('lobby')
    expect(room.state.ready).toEqual([first])
    for (const id of others) room.receive(id, { t: 'ready', ready: true })
    expect(room.state.phase).toBe('playing')
  })
  it('lets the host play on while waiting in line', () => {
    const five = crowd(5)
    for (let n = 0; n < 6; n++) five.game(0)
    expect(five.room.state.games).toBe(6)
  })
  it('gives a seat that comes free in the lobby to the first in line', () => {
    const { room, ids, say, seated } = crowd(6)
    say(1, { t: 'seat', seat: null })
    expect(seated()).toEqual(['P0', 'P4', 'P2', 'P3'])
    expect(room.state.line).toEqual([ids[5]])
  })
  it('lets people who open a public game only watch until they ask to play', () => {
    const { room } = started(), id = room.join(key(8), 'Eve', 0)!
    expect(room.state.line).toEqual([])
    room.receive(id, { t: 'line', join: true })
    expect(room.state.line).toEqual([id])
  })
  it('lets the host hand over, and nobody else', () => {
    const { room, ids, say } = crowd(5)
    say(1, { t: 'host', id: ids[1] })
    expect(room.state.host).toBe(ids[0])
    say(0, { t: 'host', id: ids[4] })
    expect(room.state.host).toBe(ids[4])
  })
})

describe('lost connections', () => {
  it('gives a player who dropped a minute to come back, then counts it as leaving', () => {
    const { room, ids } = started()
    room.leave(ids[2]); now += 59_000; room.tick()
    expect(room.state.phase).toBe('playing')
    expect(wake).toBe(now + 1000)
    now += 1000; room.tick()
    expect(room.state.match!.outcome).toMatchObject({ winner: 0, reason: 'left', board: 1 })
  })
  it('starts the minute again after a return', () => {
    const { room, ids } = started()
    room.leave(ids[2]); now += 50_000; room.join(key(2), 'P2', 0); now += 5_000; room.leave(ids[2]); now += 50_000; room.tick()
    expect(room.state.phase).toBe('playing')
  })
  it('ends the game at once for someone who chooses to leave', () => {
    const { room, ids } = started()
    room.leave(ids[1], true)
    expect(room.state.match!.outcome).toMatchObject({ winner: 0, reason: 'left' })
  })
  it('makes someone else the host at once when the host leaves a game, and lets go of their seat', () => {
    const { room, ids, say } = started()
    say(0, { t: 'leave' })
    expect(room.state.phase).toBe('over')
    expect(room.state.host).toBe(ids[1])
    expect(room.state.people.map(p => p.id)).toEqual(ids.slice(1))
    expect(room.state.played).toHaveLength(4)
  })
  it('ends every board whose player is gone for too long, when all boards count', () => {
    const { room, ids, say } = full()
    say(0, { t: 'config', patch: { ends: 'both', time: 3600 } }); begin(room); now = room.state.match!.startsAt
    room.leave(ids[1]); room.leave(ids[3]); now += 60_000; room.tick()
    expect(room.state.phase).toBe('over')
  })
  it('knows someone who watches after a short drop, and keeps the host who does', () => {
    const { room, ids, say } = full()
    say(0, { t: 'seat', seat: null }); const id = room.join(key(4), 'P4', 0)!
    room.leave(ids[0]); room.join(key(0), 'P0', 0)
    expect(room.state.host).toBe(ids[0])
    expect(room.state.line).toEqual([])
    expect(room.state.people.find(p => p.id === id)!.seat).toBe(0)
    room.leave(ids[0]); now += 90_000; room.tick()
    expect(room.state.people.some(p => p.id === ids[0])).toBe(false)
  })
  it('decides nothing while everyone is gone, as when the server restarts', () => {
    const { room, ids } = started()
    ids.forEach(id => room.leave(id)); now += 70_000; room.tick()
    expect(room.state.phase).toBe('playing')
  })
  it('keeps every seat while nobody is here, and gives the others time to return after the first', () => {
    const { room, ids, say } = started()
    say(1, { t: 'resign' }); ids.forEach(id => room.leave(id)); now += 10 * 60_000; room.tick()
    expect(room.state.people.map(p => p.seat).sort()).toEqual([0, 1, 2, 3])
    expect(room.join(key(1), 'P1', 0)).toBe(ids[1])
    now += 60_000; room.tick()
    expect(room.state.people).toHaveLength(4)
    now += 40_000; room.tick()
    expect(room.state.people.map(p => p.id)).toEqual([ids[1]])
    expect(room.state.host).toBe(ids[1])
  })
  it('remembers who played after they have gone, until the next game or the lobby', () => {
    const { room, ids, say } = started()
    expect(room.state.played).toEqual([])
    say(1, { t: 'resign' }); say(2, { t: 'leave' })
    expect(room.state.people.some(p => p.id === ids[2])).toBe(false)
    const { winner } = room.state.match!.outcome!
    expect(room.state.played.map(p => p.name).sort()).toEqual(['P0', 'P1', 'P2', 'P3'])
    for (const p of room.state.played) expect(p.wins).toBe(teamOf(p.seat) === winner ? 1 : 0)
    say(0, { t: 'lobby' })
    expect(room.state.played).toEqual([])
  })
  it('keeps a place in line through a short drop', () => {
    const { room } = full(), id = room.join(key(7), 'Eve', 0)!
    room.leave(id); now += 5000
    expect(room.join(key(7), 'Eve', 0)).toBe(id)
    expect(room.state.line).toEqual([id])
  })
  it('passes the host on after a short wait between games, but not during one', () => {
    const { room, ids, say } = started()
    room.leave(ids[0]); now += 25_000; room.tick()
    expect(room.state.host).toBe(ids[0])
    say(1, { t: 'resign' })
    expect(room.state.host).toBe(ids[1])
  })
  it('keeps out someone the host removed', () => {
    const { room, ids, say } = full()
    say(0, { t: 'kick', id: ids[3] })
    expect(room.join(key(3), 'P3', 0)).toBeNull()
    expect(room.hasRemoved(key(3))).toBe(true)
  })
})

describe('people in line who have dropped', () => {
  it('are passed over when the next game starts', () => {
    const { room, ids, say } = started(), fifth = room.join(key(5), 'Gone', 0)!, sixth = room.join(key(6), 'Here', 0)!
    if (!room.state.line.includes(fifth)) { room.receive(fifth, { t: 'line', join: true }); room.receive(sixth, { t: 'line', join: true }) }
    room.leave(fifth)
    say(0, { t: 'resign' })
    begin(room)
    expect(room.state.phase).toBe('playing')
    expect(room.state.people.find(p => p.id === sixth)?.seat).not.toBeNull()
    expect(ids).toContain(room.state.host)
  })
})

it('never cuts an emoji in half', () => {
  expect(cleanName('abcdefghijk😀')).toBe('abcdefghijk')
  expect(cleanName('abcdefghij😀')).toBe('abcdefghij😀')
  const room = new Room(Room.blank('BCDF', now), host)
  room.join(key(0), 'abcdefghi😀', 0); room.join(key(1), 'abcdefghi😀', 0)
  expect(room.state.people[1].name).toBe('abcdefghi 2')
})

it('packs characters into three letters each', () => {
  const faces = [0, 1, 63, 64, 4095, 4096, 96767]
  expect(packFaces(faces)).toHaveLength(21)
  expect(unpackFaces(packFaces(faces))).toEqual(faces)
})
