import type { Rect } from '../scene/layout'
import type { Session } from '../session'
import { Portrait } from './Critter'
import { Acting, useEmotes } from './Emote'
import { place } from './parts'
import { leads } from './Table'

/** The size of a character who watches, and how much of that is above the chat, whose edge they stand on. */
const SIZE = 44, STANDS = SIZE * .93 - 5
/** The width of the words next to them. */
const WORDS = 92
/** The least size of a chat with room for them. */
const HIGH = 260, WIDE = WORDS + SIZE * 3 + 24

export const watching = (session: Session) => session.room.value!.people.filter(p => p.seat === null && p.online)

/** Where the spectators stand on the chat, and what is left of the chat below them. They have no place where the chat is small. */
export function above(chat: Rect, /** What is free over the chat. */ free: number, anyone: boolean): { chat: Rect; row: Rect | null } {
  if (!anyone || chat.height < HIGH || chat.width < WIDE) return { chat, row: null }
  const down = STANDS - free
  return { chat: { ...chat, y: chat.y + down, height: chat.height - down }, row: { x: chat.x + 12, y: chat.y - free, width: chat.width - 24, height: SIZE } }
}

/** Everyone without a seat: how many they are, and as many of them as there is room for in a row. Pressing it opens the list of their names. */
export function Spectators({ session, row, foot, leans, onOpen }: { session: Session; row: Rect | null; foot: Rect; leans: boolean; onOpen: () => void }) {
  const people = watching(session), sent = useEmotes(session), words = `${people.length} watching`
  if (!people.length) return null
  if (!row) return <button type="button" class="watching-count" {...place(foot, leans)} onClick={onOpen}>{words}</button>
  return <button type="button" class="spectators" {...place(row, leans)} aria-label={words} onClick={onOpen}>
    <b>{words}</b>
    {people.slice(0, Math.floor((row.width - WORDS) / SIZE)).map(person => <span key={person.id}><Acting sent={sent[person.id] ?? null}><Portrait face={person.face} crowned={leads(session.room.value!, person)} /></Acting></span>)}
  </button>
}
