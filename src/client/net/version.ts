import { signal } from '@preact/signals'

let first: number | null = null

/** Whether the site has been deployed again since this page was opened, as when a tab was left open for a day. */
export const outdated = signal(false)

export function heardVersion(at: number) {
  first ??= at
  // Rooms with games in progress can be behind the rest of the site for a while.
  if (at > first) outdated.value = true
}
