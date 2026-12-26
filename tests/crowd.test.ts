import { describe, expect, it } from 'vitest'
import { gather, tagOf } from '../src/shared/crowd'
import { newFace, unpackFaces } from '../src/shared/protocol'
import { Room } from '../src/shared/room'

const visitor = (who: string, face: number, since = 0) => ({ who, name: who, face, since })
const faces = ({ people, more }: ReturnType<typeof gather>) => [...people.map(p => p.face), ...unpackFaces(more)]

describe('who is on the site', () => {
  it('has one character for someone with several tabs of the home page, from the latest', () => {
    const here = gather([visitor('a', 1, 1), visitor('a', 2, 2), visitor('b', 3, 1)], [], null)
    expect(here.total).toBe(2)
    expect(faces(here).sort()).toEqual([2, 3])
  })
  it('has one for someone with the home page and a room open, or who has just gone from one to the other', () => {
    const here = gather([visitor('a', 1)], [{ who: 'a', face: 1 }, { who: 'b', face: 2 }], null)
    expect(here.total).toBe(2)
    expect(faces(here)).toEqual([1, 2])
  })
  it('has one for someone in two rooms', () => {
    const here = gather([], [{ who: 'a', face: 1 }, { who: 'a', face: 1 }], null)
    expect(here.total).toBe(1)
    expect(faces(here)).toEqual([1])
  })
  it('counts the players of the game that is shown, and leaves drawing them to it', () => {
    const here = gather([visitor('a', 1), visitor('c', 3)], [{ who: 'a', face: 1, at: 'BCDF' }, { who: 'b', face: 2, at: 'BCDF' }, { who: 'd', face: 4 }, { who: 'e', face: 5, at: 'GHJK' }], 'BCDF')
    expect(here.total).toBe(5)
    expect(faces(here)).toEqual([3, 4, 5])
  })
  it('keeps two people who chose the same character', () => expect(faces(gather([visitor('a', 1)], [{ who: 'b', face: 1 }], null))).toEqual([1, 1]))
  it('never sends who they are', () => {
    const key = '0123456789abcdef0123456789abcdef'
    expect(JSON.stringify(gather([{ ...visitor(tagOf(key), 1), name: 'Ann' }], [{ who: tagOf(key), face: 1 }], null))).not.toContain(tagOf(key))
  })
})

describe('characters in a room', () => {
  const room = () => new Room(Room.blank('BCDF', 0), { now: () => 0, send() {}, save() {}, wake() {} }), key = (n: number) => `key-${n}`.padEnd(20, 'x')
  it('differ for people who come without one', () => {
    const { state, join } = (r => ({ state: r.state, join: r.join.bind(r) }))(room())
    for (let n = 0; n < 24; n++) join(key(n), `P${n}`, n ? -1 : 7)
    expect(new Set(state.people.map(p => p.face % 72)).size).toBe(24)
    expect(state.people[0].face).toBe(7)
  })
  it('stay as chosen, even if two are the same, and as given after a return', () => {
    const r = room()
    r.join(key(0), 'A', 7); r.join(key(1), 'B', 7); r.join(key(2), 'C', -1)
    const given = r.state.people[2].face
    r.leave(r.state.people[2].id); r.join(key(2), 'C', -1)
    expect(r.state.people.map(p => p.face)).toEqual([7, 7, given])
  })
  it('do not run out', () => expect(newFace(Array.from({ length: 72 }, (_, i) => i))).toBeGreaterThanOrEqual(0))
})
