import { useEffect, useRef, useState } from 'preact/hooks'
import { cleanName, FACE_PARTS, faceOf, NAME_MAX, partsOf, randomFace } from '../../shared/protocol'
import { face, name, rename, setFace } from '../identity'
import { findRoom } from '../net/link'
import { go, way } from '../route'
import { tell } from './App'
import { Portrait } from './Critter'
import { squash } from './moves'
import { Icon, Sheet } from './parts'

/** What can be chosen about a character, in the order of its number. */
const PARTS = ['Piece', 'Colours', 'Eyes', 'Nose', 'Mouth']
/** Horses are drawn from the side, without a nose of their own. */
const HORSE = 5, NOSE = 3

/** Where a player chooses their name and puts together their character. They need a name to go on. */
export function Maker({ action, onDone, onBack }: { /** What the button says. */ action: string; onDone: () => void; /** Leaves everything as it was. */ onBack?: () => void }) {
  const [draft, setDraft] = useState(face.value), [text, setText] = useState(name.value), now = useRef<HTMLSpanElement>(null), field = useRef<HTMLInputElement>(null)
  const put = (next: number) => { setDraft(next); squash(now.current!) }
  /** The next or the previous choice for a part. After the last comes the first. */
  const step = (at: number, by: number) => faceOf(...partsOf(draft).map((own, k) => (k === at ? (own + by + FACE_PARTS[at]) % FACE_PARTS[at] : own)))
  const save = (event: Event) => {
    event.preventDefault()
    if (!cleanName(text)) return field.current!.focus()
    setFace(draft)
    rename(text)
    onDone()
  }
  return <form class="player" onSubmit={save}>
    <input class="text" ref={field} value={text} onInput={event => setText(event.currentTarget.value)} maxLength={NAME_MAX} placeholder="Your name" autofocus={matchMedia('(hover: hover)').matches} aria-label="Your name" autocomplete="nickname" autocapitalize="words" spellcheck={false} enterkeyhint="done" />
    <div class="player-now"><span ref={now}><Portrait face={draft} /></span></div>
    <button type="button" class="button second" onClick={() => put(randomFace())}><Icon name="shuffle" />Random</button>
    <div class="steps">{PARTS.map((label, at) => { const off = at === NOSE && partsOf(draft)[0] === HORSE; return <div key={label} role="group" aria-label={label} data-off={off}>
      <button type="button" disabled={off} class="icon-button" aria-label={`Previous ${label.toLowerCase()}`} onClick={() => put(step(at, -1))}><Icon name="back" /></button>
      <b>{label}</b>
      <button type="button" disabled={off} class="icon-button" aria-label={`Next ${label.toLowerCase()}`} onClick={() => put(step(at, 1))}><Icon name="next" /></button>
    </div> })}</div>
    <div class="done">{onBack && <button type="button" class="button" onClick={onBack}><Icon name="back" />Back</button>}<button type="submit" class="button main" aria-disabled={!cleanName(text)}>{action !== 'Next' && <Icon name={action === 'Join' ? 'play' : 'check'} />}{action}{action === 'Next' && <Icon name="next" />}</button></div>
  </form>
}

/** The same over a lobby, for someone who is already in the room. */
export const PlayerSheet = ({ onDone, onClose }: { onDone: () => void; onClose: () => void }) =>
  <Sheet title="Your piece" kind="sheet-player" onClose={onClose}><div class="sheet-body"><Maker action="Save" onDone={() => { onDone(); onClose() }} /></div></Sheet>

/** What someone new sees when they follow a link to a room. It is laid out like the lobby, which comes next. */
export function Arrive({ code }: { code: string }) {
  // Nobody makes a piece for a room that is gone. If this can't be found out now, joining will tell.
  useEffect(() => { void findRoom(code).then(({ exists }) => { if (exists === false) { tell('That room doesn’t exist'); go({ page: 'home' }, true) } }, () => {}) }, [code])
  return <section class="lobby arrive" aria-label="Join the room"><div class="lobby-main">
    <nav><button type="button" class="round named" onClick={() => go({ page: 'home' }, true)}><Icon name="back" />Home</button><a href="/rules" target="_blank">Rules</a></nav>
    <header><div><strong aria-label={`Room code ${[...code].join(' ')}`}>{code}</strong></div></header>
    <Maker action="Join" onDone={() => { way.last = 'on' }} />
  </div></section>
}
