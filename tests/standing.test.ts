import { expect, it } from 'vitest'
import { Standing } from '../src/client/ui/standing'

const people = (names: string) => [...names].map(id => ({ id }))
const here = (places: Standing<{ id: string }>) => places.here.map(({ id }) => id).join('')

it('keeps everyone in their place while there are enough', () => {
  const places = new Standing<{ id: string }>()
  places.update(people('abc'), 3, true)
  places.update(people('abcd'), 4, false)
  expect(here(places)).toBe('abcd')
  expect([places.isSettled('a'), places.isSettled('d')]).toEqual([true, false])
  places.update(people('acd'), 3, false)
  expect(here(places)).toBe('acd')
  expect(places.going).toEqual([{ person: { id: 'b' }, place: 1 }])
})

it('shows everyone in turn when there are too few places', () => {
  const places = new Standing<{ id: string }>(), crowd = people('abcdefgh'), seen = new Set<string>()
  places.update(crowd, 3, true)
  for (let i = 0; i < 40; i++) {
    places.turn()
    for (const { person } of places.going) places.forget(person.id)
    places.update(crowd, 3, false)
    expect(new Set(places.here.map(({ id }) => id)).size).toBe(3)
    for (const { id } of places.here) seen.add(id)
  }
  expect(seen.size).toBe(8)
})

it('lets those in who were here all along when there is room again', () => {
  const places = new Standing<{ id: string }>()
  places.update(people('ab'), 2, true)
  places.update(people('ab'), 0, false)
  expect(places.going).toEqual([])
  places.update(people('abc'), 3, false)
  expect(here(places)).toBe('abc')
  expect(['a', 'b', 'c'].map(id => places.isSettled(id))).toEqual([true, true, false])
})

it('does not show someone twice who is back before they are out of sight', () => {
  const places = new Standing<{ id: string }>()
  places.update(people('ab'), 2, true)
  places.update(people('a'), 1, false)
  places.update(people('ab'), 2, false)
  expect(here(places)).toBe('a')
  places.forget('b')
  places.update(people('ab'), 2, false)
  expect(here(places)).toBe('ab')
})
