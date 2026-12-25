import { useRef, useState } from 'preact/hooks'
import { cleanName, FACE_PARTS, faceOf, NAME_MAX, partsOf, randomFace } from '../../shared/protocol'
import { face, name, rename, setFace } from '../identity'
import { Feature, Portrait } from './Critter'
import { act, type Act } from './moves'
import { Icon, Sheet } from './parts'

/** What can be chosen about a character, and where it is in its number. A horse has no nose to choose. */
const PARTS = [['Piece', 0], ['Colours', 1], ['Eyes', 2], ['Nose', 3], ['Mouth', 4]] as const
const HORSE = 5
/** What the character does when one of its parts changes, in the order of `PARTS`. */
const REACTIONS: Act[][] = [['land', 'flatten'], ['twirl', 'wobble'], ['peer', 'hop'], ['sneeze', 'wobble'], ['chomp', 'hop']]

/** Where a player puts together their character and chooses their name. They need a name to go on. */
export function PlayerSheet({ action = 'Save', onDone, onClose }: { /** What the button says. */ action?: string; onDone?: () => void; onClose: () => void }) {
  const [draft, setDraft] = useState(face.value), [part, setPart] = useState(0), [text, setText] = useState(name.value), chosen = partsOf(draft), now = useRef<HTMLSpanElement>(null)
  const put = (next: number, ...acts: Act[]) => { if (next === draft) return; setDraft(next); act(now.current!, ...acts) }
  const save = (event: Event) => {
    event.preventDefault()
    if (!cleanName(text)) return
    setFace(draft)
    rename(text)
    onDone?.()
    onClose()
  }
  const open = PARTS.filter(([, at]) => at !== 3 || chosen[0] !== HORSE), at = (open.find(([, at]) => at === part) ?? open[0])[1]
  return <Sheet title="Your piece" kind="sheet-player" onClose={onClose}>
    <form class="sheet-body player" onSubmit={save}>
      <div class="player-top">
        <span class="player-now" ref={now}><Portrait face={draft} /></span>
        <div>
          <input class="text" value={text} onInput={event => setText(event.currentTarget.value)} maxLength={NAME_MAX} placeholder="Your name" autofocus={matchMedia('(hover: hover)').matches} aria-label="Your name" autocomplete="nickname" autocapitalize="words" spellcheck={false} enterkeyhint="done" />
          <button type="button" class="button second" onClick={() => put(randomFace(), 'tumble', 'land', 'flatten', 'jump')}><Icon name="shuffle" />Reroll</button>
        </div>
      </div>
      <div class="tabs" role="tablist" aria-label="Parts">{open.map(([label, value]) => <button key={label} type="button" role="tab" aria-selected={value === at} onClick={() => setPart(value)}>{label}</button>)}</div>
      <div class="looks" data-many={FACE_PARTS[at]} role="radiogroup" aria-label={PARTS[at][0]}>{Array.from({ length: FACE_PARTS[at] }, (_, i) => {
        const option = faceOf(...chosen.map((own, k) => (k === at ? i : own)))
        return <button key={i} type="button" role="radio" aria-checked={chosen[at] === i} aria-label={`${PARTS[at][0]} ${i + 1}`} onClick={() => put(option, ...REACTIONS[at])}><Feature part={at} choice={i} face={draft} lit={chosen[at] === i} /></button>
      })}</div>
      <button type="submit" class="button main" disabled={!cleanName(text)}>{action}</button>
    </form>
  </Sheet>
}
