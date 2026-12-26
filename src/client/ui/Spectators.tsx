import type { Layout, Rect } from '../scene/layout'
import type { Session } from '../session'
import { Portrait } from './Critter'
import { Acting, useEmotes } from './Emote'
import { place } from './parts'
import { leads } from './Table'

export const watching = (session: Session) => session.room.value!.people.filter(p => p.seat === null && p.online)

/** The height of the chat that is always left for messages. What a tall one has over that is for the crowd. */
const TALK = 300
/** How much higher each row stands than the one in front of it, as a share of a character's size. */
const RISE = .54
/** The space that the number needs over the chat. */
const LINE = 21

interface Crowd extends Rect { size: number; /** Where each of them stands: how far from the right, and in which row. */ spots: [right: number, row: number][] }
export interface Places { count: Rect; crowd: Crowd | null }

/** How far apart they stand, as a share of their size. */
const APART = .9
/** The size of a character next to a board of this size, before it is known how many there are. */
const usual = (board: number) => Math.max(54, Math.min(100, board * .11))
/** How many fit in rows of this many. Every second row is in the gaps of the one in front, so that no face is covered, and has one place less. */
const holds = (columns: number, rows: number) => columns * rows - Math.floor(rows / 2)

/** Where the crowd stands in this space. A few people are larger, and many are smaller and in more rows. Those without a place are only counted. */
function gather(chat: Rect, high: number, people: number, board: number): Crowd {
  const width = chat.width - 16, normal = usual(board), least = Math.max(40, normal * .6)
  const largest = (columns: number, rows: number) => Math.min(normal * 1.25, width / (1 + (columns - 1) * APART), high / (1 + (rows - 1) * RISE))
  let best = { columns: 1, rows: 1, size: 0 }
  for (let rows = 1; rows <= 4 && (best.size < normal * .66 || holds(best.columns, best.rows) < people); rows++) {
    let columns = rows > 1 ? 2 : 1
    // There are as many places as people, or as many as fit at the least size.
    while (holds(columns, rows) < people && width / (1 + columns * APART) >= least) columns++
    const size = Math.floor(largest(columns, rows)), more = Math.min(people, holds(columns, rows)) - Math.min(people, holds(best.columns, best.rows))
    if (size >= least && (more > 0 || more === 0 && size > best.size) || rows === 1) best = { columns, rows, size }
  }
  // One row stands at the right, under the number. More than one fill the width.
  const { columns, rows, size } = best, step = rows > 1 ? (width - size) / (columns - 1) : size * APART, spots: Crowd['spots'] = []
  for (let row = 0; row < rows && spots.length < people; row++) {
    const behind = row % 2, places = columns - behind, middle = (places - 1) / 2, along = Array.from({ length: places }, (_, i) => i)
    // A row that is not full is filled from the middle outwards.
    if (row) along.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
    for (const i of along.slice(0, people - spots.length)) spots.push([(i + behind / 2) * step, row])
  }
  return { x: chat.x + 8, y: chat.y, width, height: size * (1 + spots.at(-1)![1] * RISE), size, spots }
}

/** The number of those who watch is at the top right, and where the chat is taller than it needs to be they stand on it. `under` is what is below the chat in its space. */
export function above(chat: Rect, { count, free, front }: Layout, people: number, under = 0): { chat: Rect } & Places {
  const down = count || !people ? 0 : Math.max(0, LINE - free), rest = { ...chat, y: chat.y + down, height: chat.height - down }
  const line = count ?? { x: chat.x, y: rest.y - LINE + 2, width: chat.width, height: 16 }, spare = rest.height - under - TALK
  if (!people || spare < usual(front.size)) return { chat: rest, count: line, crowd: null }
  // Their feet are a little below the upper edge of the chat.
  const crowd = gather(rest, spare, people, front.size), taken = crowd.height - crowd.size * .11
  return { chat: { ...rest, y: rest.y + taken, height: rest.height - taken }, count: line, crowd }
}

/** Everyone without a seat: how many they are, and the crowd itself where it has room. Pressing either opens the list of their names. */
export function Spectators({ session, places: { count, crowd }, leans, onOpen }: { session: Session; places: Places; leans: boolean; onOpen: () => void }) {
  const people = watching(session), sent = useEmotes(session)
  if (!people.length) return null
  return <>
    <button type="button" class="watching-count" {...place(count, leans)} onClick={onOpen}>{people.length} watching</button>
    {crowd && <button type="button" class="spectators" {...place(crowd, leans)} aria-label="Who is watching" onClick={onOpen}>
      {people.slice(0, crowd.spots.length).map((person, i) => {
        const { size, spots } = crowd, [right, line] = spots[i]
        return <span key={person.id} style={{ width: `${size}px`, height: `${size}px`, right: `${right}px`, bottom: `${line * size * RISE}px`, zIndex: -line }}>
          <Acting sent={sent[person.id] ?? null}><Portrait face={person.face} crowned={leads(session.room.value!, person)} /></Acting>
        </span>
      })}
    </button>}
  </>
}
