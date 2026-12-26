import type { MatchConfig, Variant } from './config'
import type { MatchState, MoveRequest, Outcome } from './match'
import type { PocketRole } from './board'
import type { BoardCount, Seat, Team } from './seats'

export const NAME_MAX = 12
export const CHAT_MAX = 200
export const CODE_LENGTH = 4
/** Consonants without look-alikes, so codes are easy to read out and do not spell words. */
export const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'
export const MAX_PEOPLE = 24
/** A player who loses their connection in a game has this long to come back before it counts as leaving. */
export const RETURN_TIME = 60_000
/** Once a player has been gone this long, someone who watches can play on for them. For a player who left on purpose there is no wait. */
export const COVER_AFTER = 10_000
/** How long the seat of a player who left waits for someone to play on. */
export const COVER_TIME = 20_000

export const EMOTES = ['son', 'who', 'sixseven', 'sideeye', 'haw', 'holding', 'happy', 'cooked', 'ez', 'gg'] as const
export type Emote = (typeof EMOTES)[number]

/**
 * How many kinds there are of each part of a character: piece, colours, eyes, nose, mouth, and where the eyes are. One number stands for a
 * choice of all six, so that a character is sent as a number and looks the same to everyone.
 */
export const FACE_PARTS = [6, 12, 14, 4, 8, 3] as const
const FACES = FACE_PARTS.reduce((all, many) => all * many, 1)
/** The number of the character with these parts, in the order of `FACE_PARTS`. Parts left out are the first of their kind. */
export const faceOf = (...choices: number[]) => choices.reduceRight((number, choice, i) => number * FACE_PARTS[i] + choice, 0)
/** The choices a number stands for, in the order of `FACE_PARTS`. */
export const partsOf = (face: number) => FACE_PARTS.map((many, i) => Math.floor((face || 0) / FACE_PARTS.slice(0, i).reduce((a, b) => a * b, 1)) % many)
const KINDS = ['Pawn', 'Rook', 'Bishop', 'Queen', 'King', 'Knight']
const MOODS = ['Dizzy', 'Soggy', 'Sneaky', 'Grumpy', 'Sleepy', 'Wobbly', 'Nosy', 'Salty', 'Crusty', 'Jumpy', 'Greedy', 'Moody', 'Lost', 'Rusty', 'Spicy', 'Bossy', 'Clumsy', 'Hungry', 'Shifty', 'Tiny', 'Loud', 'Smelly', 'Fancy', 'Feral']
/** What someone is called until they choose a name. It goes with their character. */
export const nickname = (face: number) => `${MOODS[Math.floor(face / KINDS.length) % MOODS.length]} ${KINDS[face % KINDS.length]}`
export const isFace = (face: unknown): face is number => Number.isInteger(face) && (face as number) >= 0 && (face as number) < FACES
/** Characters as text, three letters each, for a crowd too large to send with names. */
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
export const packFaces = (faces: number[]) => faces.map(face => DIGITS[face >> 12] + DIGITS[face >> 6 & 63] + DIGITS[face & 63]).join('')
export const unpackFaces = (text: string) => Array.from({ length: Math.floor(text.length / 3) }, (_, i) => [0, 1, 2].reduce((face, k) => face * 64 + DIGITS.indexOf(text[i * 3 + k]), 0)).filter(isFace)
export const randomFace = (random: () => number = Math.random) => Math.floor(random() * FACES)
/** A random character that is easy to tell from these: another piece, or the same one in other colours. */
export function newFace(taken: number[]) {
  const alike = FACE_PARTS[0] * FACE_PARTS[1], looks = new Set(taken.map(face => face % alike))
  let face = randomFace()
  while (looks.size < alike && looks.has(face % alike)) face = randomFace()
  return face
}

/** Quick calls to a partner. A piece call asks for that piece; the others are about how to play right now. */
export const CALLS = ['go', 'sit', 'trade', 'hold', 'mating', 'danger'] as const
export type Call = (typeof CALLS)[number] | PocketRole

export interface Person {
  id: string
  name: string
  /** Their character. */
  face: number
  seat: Seat | null
  online: boolean
  /** When they lost their connection, or null while they are here. */
  away: number | null
  /** They left a game on purpose. Their seat is free for someone who watches. */
  left?: true
}

/** Someone who played in the last game, as they were when it ended. They may have gone since. */
export interface Played { seat: Seat; id: string; name: string; face: number; wins: number }

export type Phase = 'lobby' | 'playing' | 'over'
export type Scope = 'all' | 'team'

export interface ChatLine { id: number; from: string; name: string; face: number; scope: Scope; team: Team | null; text?: string; emote?: Emote; at: number; /** Not said by this person but about them. The browser adds these lines itself. */ note?: string; /** A ready-made message, which the browser also adds itself. */ call?: Call }

export interface RoomState {
  code: string
  listed: boolean
  /** The first game starts by itself once every seat is taken, as in quick join. */
  auto: boolean
  phase: Phase
  /** Person who can change settings and start. */
  host: string
  people: Person[]
  config: MatchConfig
  match: MatchState | null
  /** Who played in the game that has just ended, for its result. Empty in the lobby and during a game. */
  played: Played[]
  /** Who is ready for the next game. */
  ready: string[]
  /** When a public game stops waiting for whoever is not ready, or goes back to the lobby to find another player. */
  readyBy?: number
  /** Match wins, keyed by person, so they survive a change of teams. */
  wins: Record<string, number>
  /** People waiting for a seat, first in line first. Anyone else without a seat is only watching. */
  line: string[]
  /** Games each seated person has played in a row. */
  streaks: Record<string, number>
  /** Games finished in this room. */
  games: number
  /** Teams' wins in the current series, by team in the current seating. */
  series: [number, number]
  /** The winning team once the series target is reached. */
  champion: Team | null
}

export type ClientMessage =
  /** Without a valid character the room gives them one that nobody there has. */
  | { t: 'hello'; key: string; name: string; face: number }
  | { t: 'name'; name: string; face: number }
  | { t: 'seat'; seat: Seat | null }
  | { t: 'config'; patch: Partial<MatchConfig> }
  | { t: 'listed'; listed: boolean }
  /** Joins the end of the line for a seat, or leaves it. */
  | { t: 'line'; join: boolean }
  /** Plays on for someone who is gone. */
  | { t: 'cover'; seat: Seat }
  | { t: 'shuffle' }
  /** Puts someone on a seat. Whoever has it takes theirs. */
  | { t: 'place'; id: string; seat: Seat }
  /** Makes someone else the host. */
  | { t: 'host'; id: string }
  | { t: 'kick'; id: string }
  /** Says that this person is ready for the next game, or takes it back. It starts when everyone who plays in it is ready. */
  | { t: 'ready'; ready: boolean }
  | { t: 'lobby' }
  /** `spent` is how long the player had the turn on their own screen, in ms. */
  | { t: 'move'; seat: Seat; ply: number; spent?: number; move: MoveRequest }
  | { t: 'resign' }
  | { t: 'draw' }
  | { t: 'chat'; scope: Scope; text: string }
  | { t: 'emote'; scope: Scope; emote: Emote }
  | { t: 'call'; call: Call }
  /** What this player has picked up from a hand that a teammate shares, or null when they have let go. */
  | { t: 'reach'; role: PocketRole | null }
  | { t: 'sync' }
  /** Leaves for good, rather than by losing the connection. */
  | { t: 'leave' }
  | { t: 'ping'; at: number }
  /** The answer to `hey`, and to `pong` with its `now`, from which the server knows how long messages take. */
  | { t: 'here'; at?: number }

export type ServerMessage =
  /** `refused` names the seat whose move was not accepted. */
  | { t: 'room'; you: string; room: RoomState; now: number; chat?: ChatLine[]; refused?: Seat }
  | { t: 'move'; seat: Seat; ply: number; move: MoveRequest; at: number; credit: number; clock: number }
  | { t: 'chat'; line: ChatLine }
  | { t: 'call'; from: Seat; call: Call }
  | { t: 'reach'; from: Seat; role: PocketRole | null }
  | { t: 'pong'; at: number; now: number }
  /** Asks for any answer, to find connections that died without closing. */
  | { t: 'hey' }
  /** When the code that is running was deployed, sent first on every connection. A page that hears two different times loads itself again. */
  | { t: 'version'; at: number }
  | { t: 'error'; code: ErrorCode }

/** What it takes to follow a game without being in the room. */
export type WatchMessage = Extract<ServerMessage, { t: 'room' | 'move' }>

/** Sent to people on the home page. */
export type LobbyMessage =
  | { t: 'version'; at: number }
  /** The public list, whenever it changes. */
  | { t: 'rooms'; rooms: ListedRoom[] }
  /** The public game shown on the home page, as it is played; null when there is none. */
  | { t: 'live'; message: WatchMessage | null }
  /** Who is on the site: how many, and those on the home page, the newest first. `more` is the characters of the others, without the players of the game shown there. */
  | { t: 'here'; total: number; people: Guest[]; more: string }

export type ErrorCode = 'full' | 'kicked' | 'missing' | 'slow-down' | 'late'

/** What the secret by which a player is known looks like. */
export const isKey = (key: string) => /^[\w-]{16,64}$/.test(key)

/** The home page sends this now and then, to show that it is still open. Cloudflare answers it without waking the lobby. */
export const BEAT = '.', BEAT_EVERY = 20_000

/** Sent by someone on the home page, so that the others can see them. */
export interface Hello { t: 'me'; /** The same for every tab of a browser, so that a person counts once. Nobody else is told. */ key: string; name: string; face: number }

/** Someone as strangers see them. */
export interface Guest { name: string; face: number }

/** One row of the public room list. */
export interface ListedRoom {
  code: string
  host: string
  boards: BoardCount
  /** The characters of the players. */
  faces: number[]
  seated: number
  watching: number
  /** False once its first game has started and it is not back in the lobby. */
  open: boolean
  time: number
  increment: number
  delay: number
  variant: Variant
  /** Some rule other than the clock was changed. */
  custom: boolean
}

export type { Outcome }

/** Shortens a text without cutting an emoji in half. */
export const cut = (text: string, length: number) => text.slice(0, length).replace(/\p{Cs}$/u, '').trimEnd()

export const cleanName = (name: unknown) =>
  typeof name === 'string' ? cut(name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim(), NAME_MAX) : ''

export const cleanText = (text: unknown) =>
  typeof text === 'string' ? cut(text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim(), CHAT_MAX) : ''

export const isCode = (code: string) => code.length === CODE_LENGTH && [...code].every(c => CODE_LETTERS.includes(c))

/** How many servers rooms can be spread over. The letters of a code add up to its server's number, so a code alone is enough to find its room. */
export const HALLS = CODE_LETTERS.length
const sum = (letters: string) => [...letters].reduce((total, c) => total + CODE_LETTERS.indexOf(c), 0)
export const hallOf = (code: string) => sum(code) % HALLS

/** A random code for a room on this server. */
export const makeCode = (hall: number, random: () => number = Math.random) => {
  const letters = Array.from({ length: CODE_LENGTH - 1 }, () => CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length)]).join('')
  return letters + CODE_LETTERS[(hall + HALLS * CODE_LENGTH - sum(letters)) % HALLS]
}

/** Whether someone who watches can play on for this person now. */
export const isCoverable = (p: Person, now: number) => p.seat !== null && !p.online && (p.left === true || (p.away !== null && now - p.away >= COVER_AFTER))

/** The header in which the site's Worker tells the game servers when the site was deployed, which they pass on to the page. */
export const SITE_VERSION = 'x-site-version'

/** What someone sees of a room in a chat where its link was posted. */
export interface RoomCard { host: string; boards: MatchConfig['boards']; variant: Variant; clock: Pick<MatchConfig, 'time' | 'increment' | 'delay'> }
