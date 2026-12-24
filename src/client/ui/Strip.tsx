import { useEffect, useRef, useState } from 'preact/hooks'
import { POCKET_ROLES, type PocketRole } from '../../shared/board'
import type { Call, ChatLine } from '../../shared/protocol'
import { boardOf, colorOf, partnerOf, type Seat } from '../../shared/seats'
import type { Rect } from '../scene/layout'
import type { Stage } from '../scene/Stage'
import type { Session } from '../session'
import { settings } from '../settings'
import { Clock } from './Clock'
import { CALL_NAMES, PIECE_NAMES } from './copy'
import { EmoteIcon } from './Emote'
import { PieceIcon, px } from './parts'

/** A player's place: above or below the board in front, or on the partner's panel. */
export type Panel = 'front-top' | 'front-bottom' | 'back-top' | 'back-bottom'

type Said = { key: number; line?: ChatLine; call?: Call }

/** What a player last said, for a few seconds. */
function useSaid(session: Session, seat: Seat): Said | null {
  const [said, setSaid] = useState<Said | null>(null)
  useEffect(() => {
    let timer = 0
    const show = (next: Omit<Said, 'key'>, ms: number) => {
      setSaid({ key: Date.now() + Math.random(), ...next })
      clearTimeout(timer)
      timer = window.setTimeout(() => setSaid(null), ms)
    }
    const stop = [
      session.on('chat', line => { if (settings.value.bubbles && session.at(seat)?.id === line.from) show({ line }, line.emote ? 2600 : 4200) }),
      session.on('call', ({ from, call }) => { if (from === seat) show({ call }, 3800) }),
    ]
    return () => { clearTimeout(timer); for (const off of stop) off() }
  }, [session, seat])
  return said
}

function Bubble({ said, seat }: { said: Said; seat: Seat }) {
  const { line, call } = said
  if (line?.emote) return <span class="bubble bubble-emote" key={said.key}><EmoteIcon emote={line.emote} /></span>
  if (line) return <span class="bubble" key={said.key}>{line.text}</span>
  // A piece call shows the piece as it would arrive: in the caller's colour.
  if (call && call in PIECE_NAMES) return <span class="bubble bubble-call" key={said.key}><PieceIcon color={colorOf(seat)} role={call as PocketRole} />?</span>
  return call ? <span class="bubble bubble-call" key={said.key}>{CALL_NAMES[call as keyof typeof CALL_NAMES]}</span> : null
}

function Reserve({ session, stage, seat, own }: { session: Session; stage: Stage | null; seat: Seat; own: boolean }) {
  void session.version.value
  const color = colorOf(seat), board = session.match?.boards[boardOf(seat)]
  return <div class="reserve" role="group" aria-label={`${session.at(seat)?.name ?? ''} reserve`}>
    {POCKET_ROLES.map(role => {
      const count = Math.max(0, (board?.reserve(color, role) ?? 0) - (stage?.flying(seat, role) ?? 0))
      return <Slot key={role} seat={seat} role={role} count={count} own={own} />
    })}
  </div>
}

function Slot({ seat, role, count, own }: { seat: Seat; role: PocketRole; count: number; own: boolean }) {
  const before = useRef(count), element = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (count > before.current) element.current?.animate([{ transform: 'scale(1.34)' }, { transform: 'scale(.94)', offset: .55 }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' })
    before.current = count
  }, [count])
  const label = `${count} ${PIECE_NAMES[role]}${count === 1 ? '' : 's'}`
  return <span ref={element} class="slot" data-reserve={`${seat}-${role}`} data-count={count} title={own && !count ? `Ask for a ${PIECE_NAMES[role]}` : label} aria-label={label} role={own ? 'button' : 'img'}>
    <PieceIcon color={colorOf(seat)} role={role} />
    {count > 0 && <b>{count}</b>}
  </span>
}

/** One player: name, clock, reserve and whatever they are saying. */
export function Strip({ session, stage, seat, panel, place }: { session: Session; stage: Stage | null; seat: Seat; panel: Panel; place: Rect }) {
  void session.version.value
  const person = session.at(seat), said = useSaid(session, seat), mine = session.seat.value, me = mine === seat, partner = mine !== null && partnerOf(mine) === seat
  return <div class="strip" data-panel={panel} data-solid data-mine={me} data-short={place.height < 72} style={px(place)}>
    <span class="who" data-offline={person ? !person.online : undefined}>
      <bdi>{person?.name}</bdi>
      {person && !person.online ? <small>Left</small> : me ? <small>You</small> : partner ? <small>Partner</small> : null}
    </span>
    <Reserve session={session} stage={stage} seat={seat} own={me} />
    <Clock session={session} seat={seat} />
    {said && <Bubble said={said} seat={seat} />}
  </div>
}
