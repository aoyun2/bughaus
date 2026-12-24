import { useState } from 'preact/hooks'
import { NAME_MAX } from '../../shared/protocol'
import { name, rename } from '../identity'
import { go } from '../route'
import { SettingsButton } from './Settings'
import { Icon, Sheet } from './parts'

/** The bar over every page outside a game: the way out of a room, your own name, and settings. */
export function Header({ onRename, room }: { onRename?: (name: string) => void; room?: boolean }) {
  const [editing, edit] = useState(false)
  return <header class="top">
    {room ? <button type="button" class="icon-button round" aria-label="Leave" onClick={() => go({ page: 'home' })}><Icon name="back" /></button> : <span />}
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
    <input class="text" value={value} onInput={event => setValue(event.currentTarget.value)} maxLength={NAME_MAX} aria-label="Your name" autocomplete="nickname" spellcheck={false} autofocus />
    <button type="submit" class="button" disabled={!value.trim()}>Save</button>
  </form></Sheet>
}
