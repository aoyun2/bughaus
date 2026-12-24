import { useState } from 'preact/hooks'
import { FACE_PARTS, faceOf, NAME_MAX, nickname, partsOf, randomFace } from '../../shared/protocol'
import { face, name, rename, setFace } from '../identity'
import { Portrait } from './Critter'
import { Icon, Sheet } from './parts'

/** What can be chosen about a character, and where it is in its number. A horse has no nose to choose. */
const PARTS = [['Piece', 0], ['Colours', 1], ['Eyes', 2], ['Nose', 3], ['Mouth', 4]] as const
const HORSE = 5

/** Where a player puts together their character and chooses their name. It opens at any time, and nothing waits for it. */
export function PlayerSheet({ onDone, onClose }: { onDone?: () => void; onClose: () => void }) {
  const [draft, setDraft] = useState(face.value), [part, setPart] = useState(0), [text, setText] = useState(name.value), chosen = partsOf(draft)
  const save = (event: Event) => {
    event.preventDefault()
    setFace(draft)
    rename(text)
    onDone?.()
    onClose()
  }
  const open = PARTS.filter(([, at]) => at !== 3 || chosen[0] !== HORSE), at = (open.find(([, at]) => at === part) ?? open[0])[1]
  return <Sheet title="Your player" kind="sheet-player" onClose={onClose}>
    <form class="sheet-body player" onSubmit={save}>
      <div class="player-top">
        <span class="player-now" key={draft}><Portrait face={draft} /></span>
        <div>
          <input class="text" value={text} onInput={event => setText(event.currentTarget.value)} maxLength={NAME_MAX} placeholder={nickname(draft)} aria-label="Your name" autocomplete="nickname" autocapitalize="words" spellcheck={false} enterkeyhint="done" />
          <button type="button" class="button second" onClick={() => setDraft(randomFace())}><Icon name="shuffle" />Reroll</button>
        </div>
      </div>
      <div class="tabs" role="tablist" aria-label="Parts">{open.map(([label, value]) => <button key={label} type="button" role="tab" aria-selected={value === at} onClick={() => setPart(value)}>{label}</button>)}</div>
      <div class="looks" role="radiogroup" aria-label={PARTS[at][0]}>{Array.from({ length: FACE_PARTS[at] }, (_, i) => {
        const option = faceOf(...chosen.map((now, k) => (k === at ? i : now)))
        return <button key={i} type="button" role="radio" aria-checked={chosen[at] === i} aria-label={`${PARTS[at][0]} ${i + 1}`} onClick={() => setDraft(option)}><Portrait face={option} /></button>
      })}</div>
      <button type="submit" class="button main">Save</button>
    </form>
  </Sheet>
}
