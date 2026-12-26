import { packFaces, type Guest, type LobbyMessage } from './protocol'

/** Someone with the home page open. */
export interface Visitor extends Guest { who: string; since: number }
/** Someone in a room, and the code of the room if they have a seat in a public game. */
export interface Present { who: string; face: number; at?: string }

/** Tells people apart without giving away their keys. It stays between the servers. */
export const tagOf = (key: string) => key.slice(-12)

/** How many of the people on the home page are sent with their names, and how many others as characters only. */
const NAMED = 100, FACES = 900

/**
 * Who is on the site. A person can have several tabs open, or can have gone from a room to the home page before the room's server has said so,
 * and is still one character. The players of the game on the home page are drawn at its boards, so they are counted but not sent.
 */
export function gather(visitors: Visitor[], present: Present[], shown: string | null): Extract<LobbyMessage, { t: 'here' }> {
  const everyone = new Set([...visitors, ...present].map(({ who }) => who)), seen = new Set(present.filter(({ at }) => at !== undefined && at === shown).map(({ who }) => who))
  /** Takes each person the first time they come up. */
  const once = <T extends { who: string }>(list: T[]) => list.filter(({ who }) => !seen.has(who) && seen.add(who))
  const here = once([...visitors].sort((a, b) => b.since - a.since)), rooms = once(present)
  return { t: 'here', total: everyone.size, people: here.slice(0, NAMED).map(({ name, face }) => ({ name, face })), more: packFaces([...here.slice(NAMED), ...rooms].slice(0, FACES).map(({ face }) => face)) }
}
