import { signal } from '@preact/signals'
import { route } from '../route'
import { Home } from './Home'
import { RoomScreen } from './RoomScreen'
import { SettingsPanel, settingsOpen } from './Settings'

const notice = signal<{ text: string; key: number } | null>(null)
let timer = 0

/** Shows a short message at the top of the screen. */
export function tell(text: string) {
  notice.value = { text, key: Date.now() }
  clearTimeout(timer)
  timer = window.setTimeout(() => { notice.value = null }, 2600)
}

export function App() {
  const at = route.value
  return <>
    {at.page === 'home' ? <Home /> : <RoomScreen key={at.page === 'room' ? at.code : 'practice'} code={at.page === 'room' ? at.code : null} />}
    {settingsOpen.value && <SettingsPanel />}
    <div class="notice" role="status" aria-live="polite">{notice.value && <span key={notice.value.key}>{notice.value.text}</span>}</div>
  </>
}
