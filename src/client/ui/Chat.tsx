import { Send, Users } from 'lucide-preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { CHAT_MAX, EMOTES, type Scope } from '../../shared/protocol'
import type { Session } from '../session'
import { EmoteIcon, emoteLabel } from './Emote'

export function EmoteGrid({ onPick }: { onPick: (emote: (typeof EMOTES)[number]) => void }) {
  return <div class="emote-grid">{EMOTES.map(emote => <button type="button" key={emote} aria-label={emoteLabel(emote)} title={emoteLabel(emote)} onClick={() => onPick(emote)}><EmoteIcon emote={emote} /></button>)}</div>
}

/** Who a line goes to. Room settings can limit play to team talk or none. */
export function useScope(session: Session) {
  const [wanted, want] = useState<Scope>('all')
  const room = session.room.value, seated = session.seat.value !== null, playing = room?.phase === 'playing', talk = room?.config.talk
  const silent = playing && (talk === 'off' || (talk === 'team' && !seated))
  const forced: Scope | null = !seated ? 'all' : playing && talk === 'team' ? 'team' : null
  return { scope: forced ?? wanted, silent, choose: forced ? null : want }
}

export function Chat({ session, focus }: { session: Session; focus?: boolean }) {
  const [text, setText] = useState(''), { scope, silent, choose } = useScope(session)
  const list = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), lines = session.chat.value
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [lines.length])
  useEffect(() => { session.unread.value = 0 }, [lines.length])
  useEffect(() => { if (focus) input.current?.focus() }, [])

  const submit = (event: Event) => {
    event.preventDefault()
    if (!text.trim()) return
    session.send({ t: 'chat', scope, text })
    setText('')
  }
  return <div class="chat" data-solid>
    <div class="chat-lines" ref={list} role="log" aria-label="Chat">
      {lines.map(line => <p key={line.id} data-scope={line.scope} data-mine={line.from === session.me.value}>
        <b data-team={line.team ?? 'none'}>{line.name}</b>
        {line.emote ? <EmoteIcon emote={line.emote} /> : <span>{line.text}</span>}
      </p>)}
    </div>
    <form onSubmit={submit}>
      {choose && <button type="button" class="scope" aria-pressed={scope === 'team'} onClick={() => choose(scope === 'team' ? 'all' : 'team')}>{scope === 'team' ? <><Users aria-hidden="true" />Team</> : 'All'}</button>}
      <input ref={input} value={text} onInput={event => setText(event.currentTarget.value)} maxLength={CHAT_MAX} disabled={silent} enterkeyhint="send" autocomplete="off"
        placeholder={silent ? 'Chat is off during play' : scope === 'team' ? 'To your team' : 'To everyone'} aria-label="Message" />
      <button type="submit" class="icon-button" aria-label="Send" disabled={silent || !text.trim()}><Send /></button>
    </form>
  </div>
}
