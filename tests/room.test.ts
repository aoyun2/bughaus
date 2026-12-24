import { beforeEach, describe, expect, it } from 'vitest'
import type { ClientMessage, ServerMessage } from '../src/shared/protocol'
import { Room, type RoomHost, type SavedRoom } from '../src/shared/room'

let now: number, sent: { to: string; message: ServerMessage }[], wake: number | null, saved: SavedRoom | null
const host: RoomHost = {
  now: () => now, send: (to, message) => { sent.push({ to, message: structuredClone(message) }) },
  save: room => { saved = structuredClone(room) }, wake: at => { wake = at },
}
const key = (n: number) => `key-${n}`.padEnd(20, 'x')
const full = () => {
  const room = new Room(Room.blank('BCDF', now, { listed: true }), host)
  const ids = [0, 1, 2, 3].map(n => room.join(key(n), `P${n}`)!)
  const say = (n: number, message: ClientMessage) => room.receive(ids[n], message)
  return { room, ids, say }
}
const started = () => { const r = full(); r.say(0, { t: 'start' }); now = r.room.state.match!.startsAt; return r }
const last = (to: string, t: ServerMessage['t']) => sent.filter(s => s.to === to && s.message.t === t).at(-1)?.message

beforeEach(() => { now = 1_000_000; sent = []; wake = null; saved = null })

describe('lobby', () => {
  it('seats the first four, makes the first the host and lets others watch', () => {
    const { room } = full()
    room.join(key(9), 'P0')
    expect(room.state.people.map(p => p.seat)).toEqual([0, 1, 2, 3, null])
    expect(room.state.people[4].name).toBe('P0 2')
    expect(room.state.host).toBe(room.state.people[0].id)
  })
  it('keeps settings and starting to the host', () => {
    const { room, say } = full()
    say(1, { t: 'config', patch: { time: 60 } }); say(1, { t: 'start' })
    expect(room.state.config.time).toBe(180)
    expect(room.state.phase).toBe('lobby')
    say(0, { t: 'config', patch: { time: 60 } })
    expect(room.state.config.time).toBe(60)
  })
  it('passes the host on and frees the seat when someone leaves', () => {
    const { room, ids } = full()
    room.leave(ids[0], true)
    expect(room.state.host).toBe(ids[1])
    expect(room.state.people.length).toBe(3)
  })
  it('swaps a bot out of the way', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true }), host), id = room.join(key(0), 'A')!
    room.receive(id, { t: 'bot', seat: 3, level: 2 })
    room.receive(id, { t: 'seat', seat: 3 })
    expect(room.state.people.map(p => [p.bot, p.seat])).toEqual([[null, 3], [2, 0]])
  })
  it('will not start with an empty seat', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true }), host), id = room.join(key(0), 'A')!
    room.receive(id, { t: 'start' })
    expect(room.state.phase).toBe('lobby')
  })
})

describe('play', () => {
  it('relays moves and refuses the wrong player', () => {
    const { room, ids, say } = started()
    say(1, { t: 'move', seat: 0, ply: 0, lag: 0, move: { uci: 'e2e4' } })
    expect(room.state.match!.boards[0].moves).toHaveLength(0)
    expect(last(ids[1], 'room')).toBeDefined()
    say(0, { t: 'move', seat: 0, ply: 0, lag: 0, move: { uci: 'e2e4' } })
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
    expect(room.join(key(2), 'P2')).toBe(ids[2])
    expect(room.state.people).toHaveLength(4)
  })
  it('keeps the score with the players when colours rotate', () => {
    const { room, ids, say } = started()
    say(1, { t: 'resign' })
    expect(room.state.series).toEqual([1, 0])
    say(0, { t: 'start' })
    expect(room.state.people.map(p => p.seat)).toEqual([1, 0, 3, 2])
    expect(room.state.series).toEqual([0, 1])
    expect(room.state.wins).toEqual({ [ids[0]]: 1, [ids[3]]: 1 })
  })
  it('names a champion at the target', () => {
    const r = full()
    r.say(0, { t: 'config', patch: { firstTo: 1 } }); r.say(0, { t: 'start' })
    r.say(1, { t: 'resign' })
    expect(r.room.state.champion).toBe(0)
  })
  it('restarts from what was saved', () => {
    const { say } = started()
    say(0, { t: 'move', seat: 0, ply: 0, lag: 0, move: { uci: 'e2e4' } })
    const again = new Room(saved!, host)
    again.receive(saved!.keys[key(1)], { t: 'move', seat: 1, ply: 1, lag: 0, move: { uci: 'e7e5' } })
    expect(again.state.match!.boards[0].moves).toHaveLength(2)
  })
  it('lets only the driver move bots', () => {
    const room = new Room(Room.blank('BCDF', now, { listed: true }), host), a = room.join(key(0), 'A')!, b = room.join(key(1), 'B')!
    room.receive(a, { t: 'bot', seat: 2, level: 1 }); room.receive(a, { t: 'bot', seat: 3, level: 1 }); room.receive(a, { t: 'start' })
    now = room.state.match!.startsAt
    const move = { t: 'move', seat: 2, ply: 0, lag: 0, move: { uci: 'e2e4' } } as const
    room.receive(b, move)
    expect(room.state.match!.boards[1].moves).toHaveLength(0)
    room.receive(a, move)
    expect(room.state.match!.boards[1].moves).toHaveLength(1)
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

it('starts a quick pairing by itself once four people are seated', () => {
  const host = { now: () => 1000, send() {}, save() {}, wake() {} }
  const room = new Room(Room.blank('BCDF', 1000, { listed: true, auto: true, config: { time: 60, increment: 1 } }), host)
  for (let i = 0; i < 3; i++) room.join(`quick-key-number-${i}`, `P${i}`)
  expect(room.state.phase).toBe('lobby')
  room.join('quick-key-number-3', 'P3')
  expect(room.state.phase).toBe('playing')
  expect(room.state.match!.config.time).toBe(60)
})

describe('after the review', () => {
  it('is empty once only bots are left, and no longer listed', () => {
    const rows: unknown[] = [], room = new Room(Room.blank('BCDF', now, { listed: true }), { ...host, list: row => { rows.push(row) } })
    const id = room.join(key(0), 'A')!
    for (const seat of [1, 2, 3] as const) room.receive(id, { t: 'bot', seat, level: 1 })
    room.leave(id, true)
    expect(room.isEmpty).toBe(true)
    expect(rows.at(-1)).toBeNull()
  })
  it('holds the seat and the room of a host who drops for a moment, then lets go', () => {
    const { room, ids } = full()
    room.leave(ids[0])
    expect(room.state.host).toBe(ids[0])
    now += 30_000; room.join(key(0), 'P0')
    expect(room.state.people.find(p => p.id === ids[0])).toMatchObject({ online: true, seat: 0 })
    room.leave(ids[0]); now += 91_000; room.tick()
    expect(room.state.people.some(p => p.id === ids[0])).toBe(false)
    expect(room.state.host).toBe(ids[1])
  })
  it('keeps team chat from the other team after colours swap', () => {
    const { room, ids, say } = started()
    say(0, { t: 'chat', scope: 'team', text: 'secret' }); say(0, { t: 'resign' }); say(0, { t: 'start' })
    const reads = ids.map((id, n) => { say(n, { t: 'sync' }); const m = last(id, 'room'); return m?.t === 'room' && m.chat!.length })
    expect(room.state.phase).toBe('playing')
    expect(reads).toEqual([1, 0, 0, 1])
  })
  it('ignores a donor that nothing was taken for, and sends the mover’s clock', () => {
    const { room, ids, say } = started()
    now += 2000; say(0, { t: 'move', seat: 0, ply: 0, lag: 0, move: { uci: 'e2e4', donor: 'x'.repeat(3000) } })
    expect(last(ids[1], 'move')).toMatchObject({ move: { uci: 'e2e4' }, clock: 178_000 })
    expect(room.state.match!.boards[0].moves[0].donor).toBeUndefined()
  })
})
