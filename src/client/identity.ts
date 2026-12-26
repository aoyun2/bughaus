import { signal } from '@preact/signals'
import { cleanName, isFace, isKey, randomFace } from '../shared/protocol'
import { readStored, writeStored } from './settings'

/** The player's name. It is empty until they have made their piece, and nobody gets into a room before that. */
export const name = signal(cleanName(readStored<string>('bughaus.name') ?? ''))
export function rename(value: string) {
  name.value = cleanName(value)
  writeStored('bughaus.name', name.value)
}

/** The player's character, which is random until they pick another. */
const kept = readStored<number>('bughaus.face')
export const face = signal(isFace(kept) ? kept : randomFace())
export function setFace(value: number) {
  face.value = value
  writeStored('bughaus.face', value)
}
if (!isFace(kept)) setFace(face.value)

/**
 * A secret for this browser. With it a returning player gets their seat back. Every tab has the same one, so a person is one person however
 * many tabs they open, and a room opened in a second tab moves there.
 */
export function playerKey(): string {
  const kept = fallback ?? readStored<string>('bughaus.key')
  if (typeof kept === 'string' && isKey(kept)) return kept
  writeStored('bughaus.key', fallback = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''))
  return fallback
}
let fallback: string | undefined

const ROOM = 'bughaus.room'
/** Lets the other tabs know that this person is in a room, until the returned function is called. */
export function beInRoom(): () => void {
  let leave = () => {}
  void navigator.locks?.request(ROOM, { mode: 'shared' }, () => new Promise<void>(done => { leave = done }))
  return () => leave()
}
/** Whether any tab is in a room. */
export const isInRoom = async () => Boolean((await navigator.locks?.query())?.held?.some(lock => lock.name === ROOM))

/** How many players to bring for trying things out: null for as many as there are free places, and undefined for none. It lasts as long as the tab. */
const TEST = 'bughaus.test'
export const testing: number | null | undefined = (() => {
  try {
    const asked = new URLSearchParams(location.search).get('test')
    if (asked !== null) sessionStorage.setItem(TEST, asked)
    const kept = sessionStorage.getItem(TEST), many = Number(kept)
    return kept === null ? undefined : many >= 1 ? Math.min(20, Math.floor(many)) : null
  } catch { return undefined }
})()

const GAME = 'bughaus.game'
/** The room of a game this person is still playing, so the front page can lead back to it. */
export const keepGame = (code: string) => writeStored(GAME, code)
export const keptGame = () => readStored<string>(GAME)
/** The game in this room is over for them. One they still play in another room is kept. */
export const forgetGame = (code: string) => { if (keptGame() === code) writeStored(GAME, null) }

/** The size of team last chosen for quick join. */
const TEAMS = 'bughaus.teams'
export const keptTeams = (): 2 | 3 => { try { return localStorage.getItem(TEAMS) === '3' ? 3 : 2 } catch { return 2 } }
export const keepTeams = (boards: 2 | 3) => { try { localStorage.setItem(TEAMS, String(boards)) } catch { /* Storage is off. */ } }
