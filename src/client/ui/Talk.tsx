import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { PocketRole } from '../../shared/board'
import { CALLS, CHAT_MAX, EMOTES, type ChatLine, type Scope } from '../../shared/protocol'
import { colorOf, partnerOf } from '../../shared/seats'
import { sanMoves } from '../san'
import type { Session } from '../session'
import { CALL_NAMES, PIECE_NAMES } from './copy'
import { EmoteIcon, emoteLabel } from './Emote'
import { PieceIcon } from './parts'

/** Who a line goes to. Room settings can limit play to team talk or none. */
function useScope(session: Session) {
  const [chosen, want] = useState<Scope | null>(null)
  const room = session.room.value, seated = session.seat.value !== null, playing = room?.phase === 'playing', talk = room?.config.talk
  const silent = playing && (talk === 'off' || (talk === 'team' && !seated))
  const forced: Scope | null = !seated ? 'all' : playing && talk === 'team' ? 'team' : null
  // During a game most of what is said is for the partner.
  return { scope: forced ?? chosen ?? (playing ? 'team' : 'all'), silent, choose: forced ? null : want }
}

const Line = ({ line }: { line: ChatLine }) => <p><b>{line.name}</b>{line.scope === 'team' && <small>to partner</small>}{line.emote ? <EmoteIcon emote={line.emote} /> : <span>{line.text}</span>}</p>

/** The moves on the board in front, on one line that keeps the latest in view. */
function Moves({ session }: { session: Session }) {
  void session.version.value
  const list = useRef<HTMLOListElement>(null), board = session.focus.value, { match } = session, count = match?.state.boards[board].moves.length ?? 0
  const moves = useMemo(() => (match ? sanMoves(match.state, board) : []), [match, board, count])
  useEffect(() => { list.current?.scrollTo({ left: list.current.scrollWidth }) }, [count, board])
  if (!moves.length) return null
  return <ol class="moves" ref={list} aria-label="Moves">{moves.map((san, i) => <li key={i}>{i % 2 === 0 && <i>{i / 2 + 1}</i>}<span>{san}</span></li>)}</ol>
}

/** Everything said at a table: the moves, the chat, ready-made messages to a partner, emotes, and a line to type. */
export function Talk({ session, focus, onSent }: { session: Session; focus?: boolean; onSent?: () => void }) {
  const [text, setText] = useState(''), { scope, silent, choose } = useScope(session), seat = session.seat.value
  const list = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), lines = session.chat.value, latest = lines.at(-1)?.id, calling = seat !== null && session.room.value?.phase === 'playing' && !silent
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [latest])
  useEffect(() => { session.unread.value = 0 }, [latest])
  useEffect(() => { if (focus) input.current?.focus() }, [])
  const submit = (event: Event) => {
    event.preventDefault()
    if (!text.trim()) return
    session.send({ t: 'chat', scope, text })
    setText('')
  }
  return <div class="talk" data-solid>
    <Moves session={session} />
    <div class="chat-lines" ref={list} role="log" aria-label="Chat">{lines.map(line => <Line key={line.id} line={line} />)}</div>
    {calling && <div class="quick" role="group" aria-label="Tell your partner">
      {(Object.keys(PIECE_NAMES) as PocketRole[]).map(role => <button type="button" key={role} class="ask" aria-label={`Ask for a ${PIECE_NAMES[role]}`} onClick={() => { session.send({ t: 'call', call: role }); onSent?.() }}><PieceIcon color={colorOf(seat)} role={role} /></button>)}
      {CALLS.map(call => <button type="button" key={call} onClick={() => { session.send({ t: 'call', call }); onSent?.() }}>{CALL_NAMES[call]}</button>)}
    </div>}
    {!silent && <div class="quick emotes" role="group" aria-label="Emotes">{EMOTES.map(emote => <button type="button" key={emote} aria-label={emoteLabel(emote)} onClick={() => { session.send({ t: 'emote', scope, emote }); onSent?.() }}><EmoteIcon emote={emote} /></button>)}</div>}
    <form onSubmit={submit}>
      <input ref={input} value={text} onInput={event => setText(event.currentTarget.value)} maxLength={CHAT_MAX} disabled={silent} enterkeyhint="send" autocomplete="off"
        placeholder={silent ? 'Chat is off during play' : choose ? 'Message' : scope === 'team' ? 'Message your partner' : 'Message everyone'} aria-label="Message" />
      {choose && <button type="button" onClick={() => choose(scope === 'team' ? 'all' : 'team')}>{scope === 'team' ? 'To partner' : 'To all'}</button>}
    </form>
  </div>
}

/** The chat in the space beside the partner's board on a phone: the latest lines, buttons that ask the partner for a piece, and a way in to the rest. */
export function SideTalk({ session, onOpen }: { session: Session; onOpen: () => void }) {
  const { silent } = useScope(session), seat = session.seat.value, calling = seat !== null && session.room.value?.phase === 'playing' && !silent
  return <div class="side-talk" data-solid>
    <button type="button" class="feed" aria-label="Open chat" onClick={onOpen}>{session.chat.value.slice(-5).map(line => <Line key={line.id} line={line} />)}</button>
    {calling && <div class="asks" role="group" aria-label="Tell your partner">
      <h3>Ask {session.at(partnerOf(seat))?.name} for</h3>
      {(Object.keys(PIECE_NAMES) as PocketRole[]).map(role => <button type="button" key={role} aria-label={`Ask for a ${PIECE_NAMES[role]}`} onClick={() => session.send({ t: 'call', call: role })}><PieceIcon color={colorOf(seat)} role={role} /></button>)}
    </div>}
    <button type="button" class="say" aria-label="Chat" onClick={onOpen}><span>{silent ? 'Chat' : 'Message'}</span></button>
  </div>
}
