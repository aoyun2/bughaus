declare const __BUILT_AT__: number

/** Whether the site has been deployed again since this page was opened, as when a tab was left open for a day. */
export let outdated = false

/** Looks at when the site was last built. The file is static, so this asks nothing of the game server. */
export async function checkVersion() {
  if (outdated || !import.meta.env.PROD) return
  const latest = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' }).then(answer => answer.json() as Promise<number>).catch(() => 0)
  outdated = latest > __BUILT_AT__
}
