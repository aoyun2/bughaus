let first: number | null = null

/** Whether the site has been deployed again since this page was opened, as when a tab was left open for a day. */
export let outdated = false

export function heardVersion(at: number) {
  first ??= at
  // Rooms can be on servers that are behind the rest of the site for a while.
  if (at > first) outdated = true
}
