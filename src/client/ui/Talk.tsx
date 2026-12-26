import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { PocketRole } from '../../shared/board'
import { CALLS, CHAT_MAX, EMOTES, type Call, type Scope } from '../../shared/protocol'
import { colorOf, type BoardIndex, type Seat } from '../../shared/seats'
import { sanMoves } from '../san'
import { face } from '../identity'
import type { Line as Said, Session } from '../session'
import { CALL_NAMES, PIECE_NAMES } from './copy'
import { Portrait } from './Critter'
import { EmoteIcon, emoteLabel } from './Emote'
import { Icon, PieceIcon, Readers } from './parts'

/** Who a line goes to. Room settings can limit play to team talk or none. */
function useScope(session: Session) {
  const [chosen, want] = useState<Scope | null>(null)
  const room = session.room.value, seated = session.seat.value !== null, playing = room?.phase === 'playing', talk = room?.config.talk
  const silent = playing && (talk === 'off' || (talk === 'team' && !seated))
  const forced: Scope | null = !seated ? 'all' : playing && talk === 'team' ? 'team' : null
  // During a game most of what is said is for the partner. Emotes are for the whole table.
  return { scope: forced ?? chosen ?? (playing ? 'team' : 'all'), silent, choose: forced ? null : want, table: forced ?? 'all' }
}

const Line = ({ session, line }: { session: Session; line: Said }) => line.note && !line.name ? <p class="hint">{line.note}</p> : line.note ? <p class="note"><Portrait face={line.face} /><span><b>{line.name}</b>{' '}{line.note}</span></p> : <p><b>{line.name}</b>{' '}{line.scope === 'team' && <small>{session.boards === 2 ? 'to partner' : 'to team'}</small>}{line.emote ? <EmoteIcon emote={line.emote} face={line.face} other={line.other} /> : line.call ? <Called call={line.call} seat={session.person(line.from)?.seat ?? 0} /> : <span>{line.text}</span>}</p>

/** A ready-made message. One that asks for a piece shows it as it would arrive, in the colour of whoever asks. */
export const Called = ({ call, seat }: { call: Call; seat: Seat }) => call in PIECE_NAMES ? <span class="called"><PieceIcon color={colorOf(seat)} role={call as PocketRole} />?</span> : <span>{CALL_NAMES[call as keyof typeof CALL_NAMES]}</span>

/** The moves on a board, on one line that keeps the latest in view. */
export function Moves({ session, board }: { session: Session; board: BoardIndex }) {
  void session.version.value
  const list = useRef<HTMLOListElement>(null), { match } = session, count = match?.state.boards[board].moves.length ?? 0
  const moves = useMemo(() => (match ? sanMoves(match.state, board) : []), [match, board, count])
  useEffect(() => {
    const line = list.current
    if (!line) return
    const end = () => line.scrollTo({ left: line.scrollWidth }), resized = new ResizeObserver(end)
    end()
    resized.observe(line)
    return () => resized.disconnect()
  }, [count, board])
  if (!moves.length) return null
  return <ol class="moves" ref={list} aria-label="Moves">{moves.map((san, i) => <li key={i}>{i % 2 === 0 && <i>{i / 2 + 1}</i>}<span>{san}</span></li>)}</ol>
}

/** The emotes, acted by the player's own character. Each goes out as it is pressed. */
function EmotePicker({ session, scope, onSent }: { session: Session; scope: Scope; onSent?: () => void }) {
  return <div class="emote-grid" role="group" aria-label="Emotes">{EMOTES.map((emote, i) => <button type="button" key={emote} aria-label={emoteLabel(emote)} title={emoteLabel(emote)} onClick={() => { session.send({ t: 'emote', scope, emote }); onSent?.() }}><EmoteIcon emote={emote} face={face.value} other={session.other(session.me.value, i + 1)} /></button>)}</div>
}

/** Asks the partner for a piece. */
const Asks = ({ session, seat, onSent, onClose }: { session: Session; seat: Seat; onSent?: () => void; onClose?: () => void }) => <div class="asks" role="group" aria-label="Ask for a piece">
  {(Object.keys(PIECE_NAMES) as PocketRole[]).map(role => <button type="button" key={role} aria-label={`Ask for a ${PIECE_NAMES[role]}`} onClick={() => { session.send({ t: 'call', call: role }); onSent?.() }}><PieceIcon color={colorOf(seat)} role={role} /></button>)}
  {onClose && <button type="button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>}
</div>

/** Ready-made messages for the partner. */
const Calls = ({ session, onSent }: { session: Session; onSent?: () => void }) => <div class="quick" role="group" aria-label="Tell your partner">{CALLS.map(call => <button type="button" key={call} onClick={() => { session.send({ t: 'call', call }); onSent?.() }}>{CALL_NAMES[call]}</button>)}</div>

type Tray = 'asks' | 'emotes'

/** Whether this person is playing and may talk to a partner. */
export const useCalling = (session: Session) => { const { silent } = useScope(session); return session.seat.value !== null && session.room.value?.phase === 'playing' && !silent }

/** Everything that can be asked of a partner with one press. */
export const Tell = ({ session }: { session: Session }) => <div class="tell" data-solid><Asks session={session} seat={session.seat.value!} /><Calls session={session} /></div>

/** Everything said at a table: the moves, the chat, a line to type, and what its buttons open. */
export function Talk({ session, moves, asks }: { session: Session; /** Whether the moves on the board in front are above the chat. */ moves?: boolean; /** Whether a button here opens what can be asked of a partner, where that has no place of its own. */ asks?: boolean }) {
  const [text, setText] = useState(''), [tray, open] = useState<Tray | null>(null), { scope, silent, choose, table } = useScope(session), seat = session.seat.value
  const list = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), lines = session.chat.value, latest = lines.at(-1), playing = session.room.value?.phase === 'playing', calling = useCalling(session) && asks
  // The list keeps itself at its end, unless someone has scrolled up. What they say themselves brings them back.
  useEffect(() => { session.unread.value = 0; if (latest?.from === session.me.value) list.current?.scrollTo({ top: 0 }) }, [latest?.id])
  const readers = scope !== 'team' ? 'everyone' : session.boards === 2 ? 'partner' : 'team'
  const submit = (event: Event) => {
    event.preventDefault()
    if (!text.trim()) return
    session.send({ t: 'chat', scope, text })
    setText('')
  }
  const sent = () => open(null), toggle = (name: Tray) => { open(tray === name ? null : name); input.current?.blur() }
  return <div class="talk" data-playing={playing || undefined} data-open={(!silent && tray) || undefined} data-solid>
    {moves && <div class="talk-top"><Moves session={session} board={session.focus.value} /></div>}
    <div class="chat-lines" ref={list} role="log" aria-label="Chat"><div>{lines.map(line => <Line key={line.id} session={session} line={line} />)}</div></div>
    {tray === 'emotes' && !silent ? <EmotePicker session={session} scope={table} onSent={sent} />
      : calling && tray === 'asks' && <><Asks session={session} seat={seat!} onSent={sent} onClose={() => open(null)} /><Calls session={session} onSent={sent} /></>}
    {/* A button here leaves the line to type as it is, so that nothing moves away from under a finger. */}
    <form data-worded={!asks || undefined} onSubmit={submit} onMouseDown={event => { if (event.target !== input.current) event.preventDefault() }}>
      <input ref={input} value={text} onInput={event => setText(event.currentTarget.value)} maxLength={CHAT_MAX} disabled={silent} enterkeyhint="send" autocomplete="off"
        placeholder={silent ? 'Chat is off during play' : asks && choose ? readers[0].toUpperCase() + readers.slice(1) : 'Chat'} aria-label="Message" />
      {calling && <button type="button" class="pick" aria-label="Tell your partner" title="Tell your partner" aria-expanded={tray === 'asks'} onClick={() => toggle('asks')}><Icon name="chat" /></button>}
      {!silent && <button type="button" class="pick" aria-label="Emotes" title="Emotes" aria-expanded={tray === 'emotes'} onClick={() => toggle('emotes')}><Icon name={tray === 'emotes' ? 'close' : 'smile'} /></button>}
      {choose && <button type="button" class="to" onClick={() => choose(scope === 'team' ? 'all' : 'team')} title={`To ${readers}`} aria-label={`To ${readers}`}>{!asks && <span>To {readers}</span>}<Readers team={scope === 'team'} /></button>}
    </form>
  </div>
}
