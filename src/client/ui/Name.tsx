import { useEffect, useRef, useState } from 'preact/hooks'
import { NAME_MAX, randomFace } from '../../shared/protocol'
import { face, name, rename, setFace } from '../identity'
import { Portrait } from './Critter'
import { Icon, Sheet } from './parts'

/** The player's character, a box for their name, and one button, which says what happens next. A press on the character deals another. */
export function NameForm({ action, onDone }: { action: string; onDone: (name: string) => void }) {
  const [value, setValue] = useState(name.value), input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  const submit = (event: Event) => {
    event.preventDefault()
    rename(value)
    if (name.value) onDone(name.value)
    else input.current?.focus()
  }
  return <form class="name-form" onSubmit={submit}>
    <button type="button" class="reroll" aria-label="Another character" onClick={() => setFace(randomFace())}><span key={face.value}><Portrait face={face.value} /></span><i><Icon name="shuffle" /></i></button>
    <input ref={input} class="text" value={value} onInput={event => setValue(event.currentTarget.value)} maxLength={NAME_MAX} aria-label="Your name" autocomplete="nickname" autocapitalize="words" spellcheck={false} enterkeyhint="go" />
    <button type="submit" class="button main">{action}</button>
  </form>
}

export const NameSheet = ({ action, onDone, onClose }: { action: string; onDone: (name: string) => void; onClose: () => void }) =>
  <Sheet title="Your name" kind="sheet-top" onClose={onClose}><div class="sheet-body"><NameForm action={action} onDone={onDone} /></div></Sheet>
