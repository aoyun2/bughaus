import { useRef, useState } from 'preact/hooks'
import { cleanName, FACE_PARTS, faceOf, NAME_MAX, partsOf, randomFace } from '../../shared/protocol'
import { face, name, rename, setFace } from '../identity'
import { go, way } from '../route'
import { Portrait } from './Critter'
import { act, type Act } from './moves'
import { Icon, Sheet } from './parts'

/** What can be chosen about a character, where it is in its number, and what the character does when it changes. */
const PARTS: [label: string, at: number, ...acts: Act[]][] = [['Piece', 0, 'land', 'flatten'], ['Colours', 1, 'twirl', 'wobble'], ['Eyes', 2, 'peer', 'hop'], ['Nose', 3, 'sneeze', 'wobble'], ['Mouth', 4, 'chomp', 'hop']]
/** Horses are drawn from the side, without a nose of their own. */
const HORSE = 5, NOSE = 3

/** Where a player chooses their name and puts together their character. They need a name to go on. */
export function Maker({ action, onDone }: { /** What the button says. */ action: string; onDone: () => void }) {
  const [draft, setDraft] = useState(face.value), [text, setText] = useState(name.value), now = useRef<HTMLSpanElement>(null)
  const put = (next: number, ...acts: Act[]) => { setDraft(next); act(now.current!, ...acts) }
  /** The next or the previous choice for a part. After the last comes the first. */
  const step = (at: number, by: number) => faceOf(...partsOf(draft).map((own, k) => (k === at ? (own + by + FACE_PARTS[at]) % FACE_PARTS[at] : own)))
  const save = (event: Event) => {
    event.preventDefault()
    if (!cleanName(text)) return
    setFace(draft)
    rename(text)
    onDone()
  }
  return <form class="player" onSubmit={save}>
    <input class="text" value={text} onInput={event => setText(event.currentTarget.value)} maxLength={NAME_MAX} placeholder="Your name" autofocus={matchMedia('(hover: hover)').matches} aria-label="Your name" autocomplete="nickname" autocapitalize="words" spellcheck={false} enterkeyhint="done" />
    <div class="player-now"><span ref={now}><Portrait face={draft} /></span></div>
    <button type="button" class="button second" onClick={() => put(randomFace(), 'tumble', 'land', 'flatten', 'jump')}><Icon name="shuffle" />Random</button>
    <div class="steps">{PARTS.map(([label, at, ...acts]) => { const off = at === NOSE && partsOf(draft)[0] === HORSE; return <div key={label} role="group" aria-label={label} data-off={off}>
      <button type="button" disabled={off} class="icon-button" aria-label={`Previous ${label.toLowerCase()}`} onClick={() => put(step(at, -1), ...acts)}><Icon name="back" /></button>
      <b>{label}</b>
      <button type="button" disabled={off} class="icon-button" aria-label={`Next ${label.toLowerCase()}`} onClick={() => put(step(at, 1), ...acts)}><Icon name="next" /></button>
    </div> })}</div>
    <button type="submit" class="button main" disabled={!cleanName(text)}>{action}</button>
  </form>
}

/** The same over a lobby, for someone who is already in the room. */
export const PlayerSheet = ({ onDone, onClose }: { onDone: () => void; onClose: () => void }) =>
  <Sheet title="Your piece" kind="sheet-player" onClose={onClose}><div class="sheet-body"><Maker action="Save" onDone={() => { onDone(); onClose() }} /></div></Sheet>

/** What someone new sees when they follow a link to a room. It is laid out like the lobby, which comes next. */
export const Arrive = ({ code }: { code: string }) => <section class="lobby arrive" aria-label="Join the room">
  <div class="lobby-main">
    <nav><button type="button" class="round leave" onClick={() => go({ page: 'home' }, true)}><Icon name="back" />Home</button></nav>
    <header><div><strong aria-label={`Room code ${[...code].join(' ')}`}>{code}</strong></div></header>
    <Maker action="Join" onDone={() => { way.last = 'on' }} />
  </div>
</section>
