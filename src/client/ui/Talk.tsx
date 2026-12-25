import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { PocketRole } from '../../shared/board'
import { CALLS, CHAT_MAX, EMOTES, type Call, type ChatLine, type Scope } from '../../shared/protocol'
import { colorOf, opponentOf, type Seat } from '../../shared/seats'
import { sanMoves } from '../san'
import { face } from '../identity'
import type { Session } from '../session'
import { CALL_NAMES, PIECE_NAMES } from './copy'
import { Portrait } from './Critter'
import { EmoteIcon, emoteLabel } from './Emote'
import { Icon, PieceIcon } from './parts'

/** Who a line goes to. Room settings can limit play to team talk or none. */
function useScope(session: Session) {
  const [chosen, want] = useState<Scope | null>(null)
  const room = session.room.value, seated = session.seat.value !== null, playing = room?.phase === 'playing', talk = room?.config.talk
  const silent = playing && (talk === 'off' || (talk === 'team' && !seated))
  const forced: Scope | null = !seated ? 'all' : playing && talk === 'team' ? 'team' : null
  // During a game most of what is said is for the partner. Emotes are for the whole table.
  return { scope: forced ?? chosen ?? (playing ? 'team' : 'all'), silent, choose: forced ? null : want, table: forced ?? 'all' }
}

const Line = ({ session, line }: { session: Session; line: ChatLine }) => line.note ? <p class="note"><Portrait face={line.face} /><span><b>{line.name}</b>{line.note}</span></p> : <p><b>{line.name}</b>{line.scope === 'team' && <small>{session.boards === 2 ? 'to partner' : 'to team'}</small>}{line.emote ? <EmoteIcon emote={line.emote} face={line.face} other={rival(session, line.from)} /> : line.call ? <Called call={line.call} seat={session.person(line.from)?.seat ?? 0} /> : <span>{line.text}</span>}</p>

/** A ready-made message. One that asks for a piece shows it as it would arrive, in the colour of whoever asks. */
export const Called = ({ call, seat }: { call: Call; seat: Seat }) => call in PIECE_NAMES ? <span class="called"><PieceIcon color={colorOf(seat)} role={call as PocketRole} />?</span> : <span>{CALL_NAMES[call as keyof typeof CALL_NAMES]}</span>

/** The character of whoever this person plays against. */
const rival = (session: Session, id: string) => { const seat = session.person(id)?.seat ?? null; return seat === null ? undefined : session.at(opponentOf(seat))?.face }

/** The people without a seat, and a way to the list of them. */
function Crowd({ session, onCrowd }: { session: Session; onCrowd: () => void }) {
  const people = session.room.value!.people.filter(p => p.seat === null && p.online), shown = people.slice(0, 5)
  if (!people.length) return null
  return <button type="button" class="watchers" aria-label={`Spectators: ${people.length}`} onClick={onCrowd}><span>{shown.map(p => <Portrait key={p.id} face={p.face} />)}</span>{people.length > shown.length && <b>{people.length}</b>}</button>
}

/** The moves on the board in front, on one line that keeps the latest in view. */
function Moves({ session }: { session: Session }) {
  void session.version.value
  const list = useRef<HTMLOListElement>(null), board = session.focus.value, { match } = session, count = match?.state.boards[board].moves.length ?? 0
  const moves = useMemo(() => (match ? sanMoves(match.state, board) : []), [match, board, count])
  useEffect(() => { list.current?.scrollTo({ left: list.current.scrollWidth }) }, [count, board])
  if (!moves.length) return null
  return <ol class="moves" ref={list} aria-label="Moves">{moves.map((san, i) => <li key={i}>{i % 2 === 0 && <i>{i / 2 + 1}</i>}<span>{san}</span></li>)}</ol>
}

/** The emotes, acted by the player's own character. Each goes out as it is pressed. */
function EmotePicker({ session, scope, onSent }: { session: Session; scope: Scope; onSent?: () => void }) {
  return <div class="emote-grid" role="group" aria-label="Emotes">{EMOTES.map(emote => <button type="button" key={emote} aria-label={emoteLabel(emote)} title={emoteLabel(emote)} onClick={() => { session.send({ t: 'emote', scope, emote }); onSent?.() }}><EmoteIcon emote={emote} face={face.value} other={rival(session, session.me.value)} /></button>)}</div>
}

/** Asks the partner for a piece. */
const Asks = ({ session, seat, children, onSent }: { session: Session; seat: Seat; children?: ComponentChildren; onSent?: () => void }) => <div class="asks" role="group" aria-label="Ask for a piece">
  {children}
  {(Object.keys(PIECE_NAMES) as PocketRole[]).map(role => <button type="button" key={role} aria-label={`Ask for a ${PIECE_NAMES[role]}`} onClick={() => { session.send({ t: 'call', call: role }); onSent?.() }}><PieceIcon color={colorOf(seat)} role={role} /></button>)}
</div>

/** Everything said at a table: the moves, the chat, a line to type, and over it ready-made messages or emotes, one of them at a time. */
export function Talk({ session, focus, onSent, onCrowd }: { session: Session; focus?: boolean; onSent?: () => void; onCrowd: () => void }) {
  const [text, setText] = useState(''), [tray, open] = useState<'calls' | 'emotes' | null>(null), { scope, silent, choose, table } = useScope(session), seat = session.seat.value
  const list = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), lines = session.chat.value, latest = lines.at(-1), playing = session.room.value?.phase === 'playing', calling = seat !== null && playing && !silent
  // The list keeps itself at its end, unless someone has scrolled up. What they say themselves brings them back.
  useEffect(() => { session.unread.value = 0; if (latest?.from === session.me.value) list.current?.scrollTo({ top: 0 }) }, [latest?.id])
  useEffect(() => { if (focus) input.current?.focus() }, [])
  const submit = (event: Event) => {
    event.preventDefault()
    if (!text.trim()) return
    session.send({ t: 'chat', scope, text })
    setText('')
  }
  const sent = () => { open(null); onSent?.() }, toggle = (name: 'calls' | 'emotes') => open(tray === name ? null : name)
  return <div class="talk" data-solid>
    <div class="talk-top"><Moves session={session} /><Crowd session={session} onCrowd={onCrowd} /></div>
    <div class="chat-lines" ref={list} role="log" aria-label="Chat"><div>{lines.filter(line => !line.note || !playing).map(line => <Line key={line.id} session={session} line={line} />)}</div></div>
    {tray === 'emotes' && !silent ? <EmotePicker session={session} scope={table} onSent={sent} />
      : tray === 'calls' && calling ? <div class="quick" role="group" aria-label="Tell your partner">{CALLS.map(call => <button type="button" key={call} onClick={() => { session.send({ t: 'call', call }); sent() }}>{CALL_NAMES[call]}</button>)}</div>
      : calling && <Asks session={session} seat={seat} onSent={onSent} />}
    <form onSubmit={submit}>
      <input ref={input} value={text} onInput={event => setText(event.currentTarget.value)} maxLength={CHAT_MAX} disabled={silent} enterkeyhint="send" autocomplete="off"
        placeholder={silent ? 'Chat is off during play' : choose ? 'Message' : scope === 'team' ? session.boards === 2 ? 'Message your partner' : 'Message your team' : 'Message everyone'} aria-label="Message" />
      {calling && <button type="button" class="pick" aria-label="Quick messages" title="Quick messages" aria-expanded={tray === 'calls'} onClick={() => toggle('calls')}><Icon name={tray === 'calls' ? 'close' : 'chat'} /></button>}
      {!silent && <button type="button" class="pick" aria-label="Emotes" title="Emotes" aria-expanded={tray === 'emotes'} onClick={() => toggle('emotes')}><Icon name={tray === 'emotes' ? 'close' : 'smile'} /></button>}
      {choose && <button type="button" onClick={() => choose(scope === 'team' ? 'all' : 'team')}>{scope !== 'team' ? 'To all' : session.boards === 2 ? 'To partner' : 'To team'}</button>}
    </form>
  </div>
}

/** The chat in the space beside the partner's board on a phone: the latest lines, buttons that ask the partner for a piece, and a way in to the rest. */
export function SideTalk({ session, onOpen, onCrowd }: { session: Session; onOpen: () => void; onCrowd: () => void }) {
  const { silent, table } = useScope(session), [picking, pick] = useState(false), seat = session.seat.value, calling = seat !== null && session.room.value?.phase === 'playing' && !silent
  return <div class="side-talk" data-solid>
    {!picking && <Crowd session={session} onCrowd={onCrowd} />}
    {picking ? <EmotePicker session={session} scope={table} onSent={() => pick(false)} /> : <button type="button" class="feed" aria-label="Open chat" onClick={onOpen}>{session.chat.value.filter(line => !line.note || session.room.value?.phase !== 'playing').slice(-6).reverse().map(line => <Line key={line.id} session={session} line={line} />)}</button>}
    {calling && !picking && <Asks session={session} seat={seat}><h3>Ask for</h3></Asks>}
    <div class="say"><button type="button" aria-label="Chat" onClick={onOpen}>Chat</button>
      {!silent && <button type="button" class="pick" aria-label="Emotes" aria-expanded={picking} onClick={() => pick(!picking)}><Icon name={picking ? 'close' : 'smile'} /></button>}</div>
  </div>
}
