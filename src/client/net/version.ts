import { signal } from '@preact/signals'

declare const __BUILT_AT__: number

/** Whether the site has been deployed again since this page was opened, as when a tab was left open for a day. */
export const outdated = signal(false)
const TRIED = 'bughaus.update'
let latest = 0

/** Looks at when the site was last built. The file is static, so this asks nothing of the game server. */
export async function checkVersion() {
  if (outdated.value || !import.meta.env.PROD) return
  latest = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' }).then(answer => answer.json() as Promise<number>).catch(() => 0)
  outdated.value = latest > __BUILT_AT__
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) void checkVersion() })

/** Loads the new version of the page. Each version is tried once, in case an old page is still handed out for a while. */
export function update() {
  try {
    if (sessionStorage.getItem(TRIED) === String(latest)) return
    sessionStorage.setItem(TRIED, String(latest))
  } catch { return }
  location.reload()
}
