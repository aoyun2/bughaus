import { signal } from '@preact/signals'
import { cleanName } from '../shared/protocol'
import { readStored, writeStored } from './settings'

export const name = signal(cleanName(readStored<string>('silviant.name') ?? ''))
export function rename(value: string) {
  name.value = cleanName(value)
  writeStored('silviant.name', name.value)
}

/**
 * A secret for this tab. The server uses it to give a returning player their seat back, so a reload or a dropped
 * connection rejoins as the same person while a second tab joins as someone new.
 */
export function tabKey(): string {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  try {
    const kept = sessionStorage.getItem('silviant.key')
    if (kept) return kept
    const key = make()
    sessionStorage.setItem('silviant.key', key)
    return key
  } catch { return (fallback ??= make()) }
}
let fallback: string | undefined
