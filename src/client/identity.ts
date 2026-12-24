import { signal } from '@preact/signals'
import { cleanName, isFace, randomFace } from '../shared/protocol'
import { readStored, writeStored } from './settings'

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
 * A secret for this tab. The server uses it to give a returning player their seat back, so a reload or a dropped
 * connection rejoins as the same person while a second tab joins as someone new.
 */
export function tabKey(): string {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  try {
    const kept = sessionStorage.getItem('bughaus.key')
    if (kept) return kept
    const key = make()
    sessionStorage.setItem('bughaus.key', key)
    return key
  } catch { return (fallback ??= make()) }
}
let fallback: string | undefined

const GAME = 'bughaus.game'
/** The room of a game this tab is still playing, so the front page can lead back to it. */
export function keepGame(code: string | null) {
  try { if (code) sessionStorage.setItem(GAME, code); else sessionStorage.removeItem(GAME) } catch { /* Not kept. */ }
}
export function keptGame(): string | null { try { return sessionStorage.getItem(GAME) } catch { return null } }
