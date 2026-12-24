import { useEffect, useRef, useState } from 'preact/hooks'
import { POCKET_ROLES, type PocketRole } from '../../shared/board'
import { RETURN_TIME, type Call, type ChatLine, type Person } from '../../shared/protocol'
import { boardOf, colorOf, opponentOf, otherBoard, partnerOf, teamOf, type Seat } from '../../shared/seats'
import type { Layout, Table } from '../scene/layout'
import type { Stage } from '../scene/Stage'
import type { Session } from '../session'
import { settings } from '../settings'
import { Clock } from './Clock'
import { CALL_NAMES, PIECE_NAMES } from './copy'
import { Portrait } from './Critter'
import { EmoteIcon } from './Emote'
import { Icon, PieceIcon, place } from './parts'
import { isPairing } from './Table'

/** A player's place: at the board in front, or on the tilted plane. */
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

function Bubble({ session, said, seat }: { session: Session; said: Said; seat: Seat }) {
  const { line, call } = said
  if (line?.emote) return <span class="bubble bubble-emote" key={said.key}><EmoteIcon emote={line.emote} face={line.face} other={session.at(opponentOf(seat))?.face} /></span>
  if (line) return <span class="bubble" key={said.key}>{line.text}</span>
  // A piece call shows the piece as it would arrive: in the caller's colour.
  if (call && call in PIECE_NAMES) return <span class="bubble bubble-call" key={said.key}><PieceIcon color={colorOf(seat)} role={call as PocketRole} />?</span>
  return call ? <span class="bubble bubble-call" key={said.key}>{CALL_NAMES[call as keyof typeof CALL_NAMES]}</span> : null
}

/** The five pieces a player can hold, in the board's first five columns. Each has its own place, and is faint while there are none. */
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
    if (count > before.current) {
      const slot = element.current, options = { duration: 300, easing: 'ease-out' }
      slot?.animate([{ transform: 'scale(1.5,.5) translateY(30%)' }, { transform: 'scale(.82,1.28)', offset: .35 }, { transform: 'scale(1.08,.92)', offset: .65 }, { transform: 'scale(1)' }], options)
      // The pieces beside it hop.
      for (const near of slot?.parentElement?.children ?? []) if (near !== slot) near.animate([{ transform: 'none' }, { transform: 'translateY(-14%)', offset: .3 }, { transform: 'none', offset: .7 }, { transform: 'none' }], options)
    }
    before.current = count
  }, [count])
  const label = `${count} ${PIECE_NAMES[role]}${count === 1 ? '' : 's'}`
  return <span ref={element} class="slot" data-reserve={`${seat}-${role}`} data-count={count} aria-label={label} role={own ? 'button' : 'img'}>
    <PieceIcon color={colorOf(seat)} role={role} />
    {count > 1 && <b>{count}</b>}
  </span>
}

/** A player without a connection, and the seconds they have left to return. */
function Away({ session, since }: { session: Session; since: number }) {
  const left = () => Math.max(0, Math.ceil((since + RETURN_TIME - session.now()) / 1000)), [seconds, set] = useState(left)
  useEffect(() => { const timer = setInterval(() => set(left()), 500); return () => clearInterval(timer) }, [since])
  return <small class="away">{session.room.value?.phase === 'playing' ? `Offline ${seconds}s` : 'Offline'}</small>
}

/** One player: a row in their team's colour that continues the board, with the pieces they hold, their name and their clock. */
export function Strip({ session, stage, seat, panel, table, leans, chatting, onPerson }: { session: Session; stage: Stage | null; seat: Seat; panel: Panel; table: Table; leans: boolean; /** Whether the chat is in view, so that text is not shown twice. */ chatting: boolean; /** Opens what the host can do with a player. */ onPerson?: (person: Person) => void }) {
  void session.version.value
  const room = session.room.value, seated = room?.phase !== 'lobby', person = session.at(seat), said = useSaid(session, seat), mine = session.seat.value, me = mine === seat, partner = mine !== null && seat === partnerOf(mine), at = place(panel.endsWith('top') ? table.top : table.bottom, leans || panel.startsWith('back'))
  return <div class="strip" {...at} style={{ ...at.style, fontSize: `${table.text}px`, '--column': `${table.board.size / 8}px`, '--beside': `${table.side?.width ?? 0}px` }} data-panel={panel} data-solid data-mine={me} data-stacked={table.stacked} data-side={teamOf(seat) === (mine === null ? 0 : teamOf(mine)) ? 'us' : 'them'}>
    <Reserve session={session} stage={stage} seat={seat} own={me} />
    {!person && room?.phase === 'lobby' && !isPairing(room) ? <button type="button" class="plate sit" onClick={() => session.send({ t: 'seat', seat })}><Icon name="plus" />Play {colorOf(seat)}</button>
      : (person || !room || room.phase !== 'lobby') && <div class="plate">{!table.stacked && person && seated && <span class="beside tile"><Portrait face={person.face} bare close /></span>}<div class="who">
        <bdi data-offline={person ? !person.online : undefined}>{person?.name}</bdi>
        {room?.phase === 'lobby' && !isPairing(room) && person?.id === room.host && <Icon name="crown" />}
        {person?.away ? <Away session={session} since={person.away} /> : partner && <small>Partner</small>}
      </div>{onPerson && person && !me ? <button type="button" class="options" aria-label={`Options for ${person.name}`} onClick={() => onPerson(person)}><Icon name="more" /></button> : <Clock session={session} seat={seat} />}
      </div>}
    {table.stacked && person && seated && <span class="sitting tile"><Portrait face={person.face} bare close /></span>}
    {said && !me && !(chatting && said.line && !said.line.emote) && <Bubble session={session} said={said} seat={seat} />}
  </div>
}

/** Behind a board, its rows and what is beside it, so that they are one object with one shadow. */
function Frame({ table, leans }: { table: Table; leans: boolean }) {
  const { x, y, width } = table.top
  return <div class="frame" {...place({ x, y, width, height: table.bottom.y + table.bottom.height - y }, leans)} />
}

/** All four players, each at their own edge of their board. */
export function Players({ session, stage, layout, onPerson }: { session: Session; stage: Stage | null; layout: Layout; onPerson?: (person: Person) => void }) {
  const front = session.focus.value, bottom = session.bottomSeat(front), rear = session.bottomSeat(otherBoard(front)), own = layout.own!, partner = layout.partner!
  const strips: [Panel, Seat, Table][] = [['front-top', opponentOf(bottom), own], ['front-bottom', bottom, own], ['back-top', opponentOf(rear), partner], ['back-bottom', rear, partner]]
  return <>
    <Frame table={own} leans={layout.joined} /><Frame table={partner} leans />
    {strips.map(([panel, seat, table]) => <Strip key={`${panel}${seat}`} session={session} stage={stage} seat={seat} panel={panel} table={table} leans={layout.joined} chatting={Boolean(layout.talk ?? partner.side)} onPerson={onPerson} />)}
  </>
}
