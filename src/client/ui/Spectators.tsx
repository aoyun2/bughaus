import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'preact/hooks'
import type { Person } from '../../shared/protocol'
import type { Layout, Rect, Table } from '../scene/layout'
import type { Session } from '../session'
import { Portrait } from './Critter'
import { Acting, useEmotes } from './Emote'
import { place } from './parts'
import { ACROSS, DEEP, holds, Standing, strayOf } from './standing'
import { leads } from './Table'

export const watching = (session: Session) => session.room.value!.people.filter(p => p.seat === null && p.online)

/** The height of the chat that is always left for messages. */
const TALK = 300
/** The space that the number needs over the chat. */
const LINE = 21
/** How far apart they stand while there is room, in one row and in more, as shares of their size. */
const APART = .92, CLOSE = .8

interface Crowd extends Rect { size: number; /** Where each of them stands: how far from the right and from the ground, and in which row. */ spots: [right: number, up: number, row: number][] }
export interface Places { count: Rect; crowd: Crowd | null }

/** The size of someone who watches, which is always less than that of the smallest player on the screen. A player's follows from the height of the nameplate. */
const sizeNextTo = (tables: Table[]) => Math.round(Math.max(38, Math.min(66, ...tables.map(({ top }) => top.height * 1.05))))

/** The smallest they get, as a share of their usual size, and the most rows. */
const LEAST = .8, ROWS = 4

/** The crowd, close together. A few people stand in one row, and more of them stand several rows deep before they take up the whole width. If there are more people than places, they take turns. */
function gather(chat: Rect, high: number, people: number, usual: number): Crowd {
  const width = chat.width - 16, fits = (columns: number, rows: number) => Math.min(usual, width / (1 + (columns - 1) * ACROSS), high / (1 + (rows - 1) * DEEP))
  const wide = Math.max(4, Math.ceil(Math.sqrt(people * 2.6)))
  let rows = 0, columns: number
  do {
    rows++
    columns = Math.min(2, people)
    while (holds(columns, rows) < people && columns < wide && fits(columns + 1, rows) >= usual * LEAST) columns++
  } while (holds(columns, rows) < people && rows < ROWS && fits(columns, rows + 1) >= usual * LEAST)
  const size = Math.floor(fits(columns, rows)), step = Math.min(size * (rows > 1 ? CLOSE : APART), columns > 1 ? (width - size) / (columns - 1) : 0), all = Math.min(people, holds(columns, rows)), spots: Crowd['spots'] = []
  for (let row = 0; spots.length < all; row++) {
    // The last row is in the middle if it is not full.
    const behind = row % 2, places = columns - behind, here = Math.min(places, all - spots.length), from = row ? Math.floor((places - here) / 2) : 0
    for (let i = 0; i < here; i++) {
      const stray = strayOf(spots.length) * size
      spots.push([Math.max(0, Math.min(width - size, (from + i + behind / 2) * step + stray)), row * size * DEEP + Math.abs(stray) * .5, row])
    }
  }
  return { x: chat.x + 8, y: chat.y, width, height: size * (1 + (rows - 1) * DEEP), size, spots }
}

/** The number of those who watch is at the top right. They stand on the chat, in what is free over it and in what it has beyond the height it needs. `under` is what is below the chat in its space. */
export function above(chat: Rect, { count, free, own, others }: Layout, people: number, under = 0): { chat: Rect } & Places {
  const down = count || !people ? 0 : Math.max(0, LINE - free), rest = { ...chat, y: chat.y + down, height: chat.height - down }
  const line = count ?? { x: chat.x, y: Math.min(rest.y - LINE + 2, chat.y - free + 11), width: chat.width, height: 16 }
  const size = sizeNextTo([own!, ...others]), over = Math.max(0, free - LINE - 11), high = over + Math.max(0, rest.height - under - TALK)
  if (!people || high < size) return { chat: rest, count: line, crowd: null }
  // Their feet are a little below the upper edge of the chat.
  const crowd = gather(rest, high, people, size), taken = Math.max(0, crowd.height - crowd.size * .11 - over)
  return { chat: { ...rest, y: rest.y + taken, height: rest.height - taken }, count: line, crowd: { ...crowd, y: rest.y + taken + crowd.size * .11 - crowd.height } }
}

/** How often someone who had no place takes the place of someone who had one, in ms. */
const TURN = 5000
/** How long one hop takes, in ms, and how far it goes, as a share of their size. */
const HOP = 170, STRIDE = .8

/** Someone in the crowd. They hop in from the side of the screen when they join, and out again when they go. */
function Watcher({ size, spot: [right, up, row], walks, onDone, children }: { size: number; spot: Crowd['spots'][number]; walks: 'in' | 'out' | null; onDone: () => void; children: ComponentChildren }) {
  const element = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!walks) return
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return onDone()
    const node = element.current!, out = walks === 'out', far = innerWidth - node.getBoundingClientRect().left + 4, hops = Math.max(2, Math.min(9, Math.round(far / (size * STRIDE))))
    // On the ground at every even frame, and in the air between them.
    const frames = Array.from({ length: hops * 2 + 1 }, (_, i): Keyframe => {
      const x = far * (out ? i : hops * 2 - i) / (hops * 2)
      return i % 2 ? { transform: `translate(${x}px, ${-size * .24}px) rotate(${out ? 7 : -7}deg)`, easing: 'ease-in' } : { transform: `translate(${x}px, 0) scaleY(${i % (hops * 2) ? .9 : 1})`, easing: 'ease-out' }
    })
    const walk = node.animate(frames, { duration: hops * HOP, fill: out ? 'forwards' : 'none' })
    walk.onfinish = onDone
    return () => walk.cancel()
  }, [walks])
  return <span ref={element} style={{ width: `${size}px`, height: `${size}px`, right: `${right}px`, bottom: `${up}px`, zIndex: -row }}>{children}</span>
}

/** Everyone without a seat: how many they are, and the crowd itself where it has room. Pressing either opens the list of their names. */
export function Spectators({ session, places: { count, crowd: room }, leans, onOpen }: { session: Session; places: Places; leans: boolean; onOpen: () => void }) {
  const people = watching(session), sent = useEmotes(session), [, redraw] = useReducer<number, void>(n => n + 1, 0), crowd = useRef(room), start = useRef(true)
  const places = useMemo(() => new Standing<Person>(), []), many = room?.spots.length ?? 0, crowded = many > 0 && people.length > many
  // The last one to go still has a place to go from.
  if (room || people.length) crowd.current = room
  places.update(people, many, start.current)
  start.current = false
  useEffect(() => {
    if (!crowded) return
    const timer = setInterval(() => { if (!document.hidden) { places.turn(); redraw() } }, TURN)
    return () => clearInterval(timer)
  }, [crowded])
  const watcher = ({ size, spots }: Crowd, person: Person, place: number, out: boolean) =>
    <Watcher key={person.id} size={size} spot={spots[Math.min(place, spots.length - 1)]} walks={out ? 'out' : places.isSettled(person.id) ? null : 'in'}
      onDone={() => { if (out) places.forget(person.id); else places.settle(person.id); redraw() }}>
      <Acting sent={sent[person.id] ?? null}><Portrait face={person.face} crowned={leads(session.room.value!, person)} /></Acting>
    </Watcher>
  return <>
    {people.length > 0 && <button type="button" class="watching-count" {...place(count, leans)} onClick={onOpen}>{people.length} watching</button>}
    {crowd.current && places.here.length + places.going.length > 0 && <button type="button" class="spectators" {...place(crowd.current, leans)} aria-label="Who is watching" onClick={onOpen}>
      {[...places.here.map((person, i) => watcher(crowd.current!, person, i, false)), ...places.going.map(({ person, place }) => watcher(crowd.current!, person, place, true))]}
    </button>}
  </>
}
