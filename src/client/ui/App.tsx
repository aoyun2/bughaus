import { signal } from '@preact/signals'
import { route } from '../route'
import { Home } from './Home'
import { RoomScreen } from './RoomScreen'
import { SettingsPanel, settingsOpen } from './Settings'

const notice = signal<{ text: string; key: number } | null>(null)
/** What stays there for as long as it is true. A short message covers it while it lasts. */
export const standing = signal<string | null>(null)
let timer = 0

/** Shows a short message at the top of the screen. */
export function tell(text: string) {
  notice.value = { text, key: Date.now() }
  clearTimeout(timer)
  timer = window.setTimeout(() => { notice.value = null }, 2600)
}

export function App() {
  const at = route.value, shown = notice.value ?? (standing.value === null ? null : { text: standing.value, key: 0 })
  return <>
    {at.page === 'home' ? <Home /> : <RoomScreen key={at.code} code={at.code} />}
    {settingsOpen.value && <SettingsPanel />}
    <div class="notice" role="status" aria-live="polite">{shown && <span key={shown.key}>{shown.text}</span>}</div>
  </>
}
