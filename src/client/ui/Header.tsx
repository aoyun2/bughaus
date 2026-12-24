import { useState } from 'preact/hooks'
import { NAME_MAX } from '../../shared/protocol'
import { name, rename } from '../identity'
import { go } from '../route'
import { SettingsButton } from './Settings'
import { Brilliant, Sheet } from './parts'

/** The bar over every page outside a game: the name of the site, your own name, and settings. */
export function Header({ onRename, big }: { onRename?: (name: string) => void; big?: boolean }) {
  const [editing, edit] = useState(false)
  return <header class="top">
    {big ? <span /> : <a class="logo" href={import.meta.env.BASE_URL} onClick={event => { event.preventDefault(); go({ page: 'home' }) }}>Bughaus<Brilliant /></a>}
    <div>
      <button type="button" class="me" onClick={() => edit(true)}>{name.value || 'Set your name'}</button>
      <SettingsButton />
    </div>
    {editing && <NameSheet onClose={() => edit(false)} onDone={onRename} />}
  </header>
}

/** Asks for a name. `onDone` runs only when one was given. */
export function NameSheet({ onClose, onDone }: { onClose: () => void; onDone?: (name: string) => void }) {
  const [value, setValue] = useState(name.value)
  const submit = (event: Event) => {
    event.preventDefault()
    rename(value)
    if (!name.value) return
    onClose()
    onDone?.(name.value)
  }
  return <Sheet title="Your name" onClose={onClose}><form class="sheet-body stack" onSubmit={submit}>
    <input class="field" value={value} onInput={event => setValue(event.currentTarget.value)} maxLength={NAME_MAX} aria-label="Your name" autocomplete="nickname" spellcheck={false} autofocus />
    <button type="submit" class="button" disabled={!value.trim()}>Save</button>
  </form></Sheet>
}
