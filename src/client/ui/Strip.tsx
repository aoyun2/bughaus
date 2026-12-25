import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { POCKET_ROLES, type PocketRole } from '../../shared/board'
import { RETURN_TIME, type Call, type ChatLine, type Person } from '../../shared/protocol'
import { boardOf, boardsFor, colorOf, opponentOf, sharerOf, teamOf, type Seat } from '../../shared/seats'
import type { Layout, Table } from '../scene/layout'
import type { Stage } from '../scene/Stage'
import type { Session } from '../session'
import { settings } from '../settings'
import { Clock, WARN } from './Clock'
import { CALL_NAMES, PIECE_NAMES } from './copy'
import { LOOKS, Portrait, type Look } from './Critter'
import { EmoteIcon } from './Emote'
import { Icon, PieceIcon, place } from './parts'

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
  if (line?.emote) return <Shown key={said.key}><EmoteIcon emote={line.emote} face={line.face} other={session.at(opponentOf(seat))?.face} /></Shown>
  if (line) return <span class="bubble" key={said.key}>{line.text}</span>
  // A piece call shows the piece as it would arrive: in the caller's colour.
  if (call && call in PIECE_NAMES) return <span class="bubble bubble-call" key={said.key}><PieceIcon color={colorOf(seat)} role={call as PocketRole} />?</span>
  return call ? <span class="bubble bubble-call" key={said.key}>{CALL_NAMES[call as keyof typeof CALL_NAMES]}</span> : null
}

/** An emote over its sender's character, as large as it can be there without leaving the screen. */
function Shown({ children }: { children: ComponentChildren }) {
  const element = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const node = element.current!, tile = node.parentElement!, { left, right, top, width } = tile.getBoundingClientRect(), scale = width / tile.offsetWidth
    node.style.setProperty('--most', `${Math.floor((width + 2 * Math.min(left, innerWidth - right)) / scale) + 4}px`)
    node.toggleAttribute('data-over', top < node.offsetHeight * scale * .9)
  }, [])
  return <span class="bubble bubble-emote" ref={element}>{children}</span>
}

/** The five pieces a player can hold, in the board's first five columns. Each has its own place, and is faint while there are none. */
function Reserve({ session, stage, seat, own, front }: { session: Session; stage: Stage | null; seat: Seat; own: boolean; front: boolean }) {
  void session.version.value
  const color = colorOf(seat), board = session.match?.boards[boardOf(seat)], sharer = own ? sharerOf(seat, session.boards) : null, reached = sharer === null ? null : session.reaching.value[sharer]
  return <div class="reserve" role="group" aria-label={`${session.at(seat)?.name ?? ''} reserve`}>
    {POCKET_ROLES.map(role => {
      const count = Math.max(0, (board?.reserve(color, role) ?? 0) - (stage?.flying(seat, role) ?? 0))
      return <Slot key={role} seat={seat} role={role} count={count} own={own && (front || count > 0)} reached={role === reached} />
    })}
  </div>
}

function Slot({ seat, role, count, own, reached }: { seat: Seat; role: PocketRole; count: number; own: boolean; /** The teammate who shares this hand has picked one of these up. */ reached: boolean }) {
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
  return <span ref={element} class="slot" data-reserve={`${seat}-${role}`} data-count={count} data-reached={reached && count === 1} aria-label={label} role={own ? 'button' : 'img'}>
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

/** How long a character keeps a face, in ms. */
const FACE_FOR = 1700

/** What a player's character thinks of the game: captures, checks and good moves pass, and little time or a lost connection stays on its face. */
function useActing(session: Session, seat: Seat): Look | undefined {
  const [look, pull] = useState<Look>(), [worried, worry] = useState(false)
  useEffect(() => {
    let timer = 0
    const show = (next: Look) => { pull(next); clearTimeout(timer); timer = window.setTimeout(() => pull(undefined), FACE_FOR) }
    const stop = [
      session.on('move', ({ event: { seat: mover, captured, check, to } }) => {
        const great = captured !== null && ['queen', 'rook'].includes(captured.role)
        if (mover === seat && captured) show(great ? LOOKS.haw : LOOKS.smug)
        else if (opponentOf(mover) === seat && (captured || check)) show(great ? LOOKS.hurt : LOOKS.scared)
        else if (to?.seats.includes(seat)) show(LOOKS.fine)
      }),
      session.on('grade', ({ event, grade }) => { if (grade === 'brilliant' && event.seat === seat) show(LOOKS.haw) }),
    ]
    const watch = setInterval(() => { const { match } = session; worry(Boolean(match && match.isRunning(boardOf(seat)) && match.clock(seat, session.now()) < WARN)) }, 400)
    return () => { clearTimeout(timer); clearInterval(watch); for (const off of stop) off() }
  }, [session, seat])
  return look ?? (session.at(seat)?.online === false ? LOOKS.calm : worried ? LOOKS.scared : undefined)
}

/** One player: a row in their team's colour that continues the board. It has the pieces they hold, a card with their name and time, and their character on the last square. */
export function Strip({ session, stage, seat, panel, table, leans, chatting, onPerson }: { session: Session; stage: Stage | null; seat: Seat; panel: Panel; table: Table; leans: boolean; /** Whether the chat is in view, so that text is not shown twice. */ chatting: boolean; /** Opens what the host can do with a player. */ onPerson?: (person: Person) => void }) {
  void session.version.value
  const room = session.room.value, seated = room?.phase !== 'lobby', person = session.at(seat), said = useSaid(session, seat), mine = session.seat.value, me = mine === seat, partner = mine !== null && session.boards === 2 && !me && teamOf(seat) === teamOf(mine), look = useActing(session, seat), winner = room?.phase === 'over' ? session.match?.outcome?.winner ?? null : null, at = place(panel.endsWith('top') ? table.top : table.bottom, leans || panel.startsWith('back'))
  const emote = Boolean(said?.line?.emote && person && seated), options = Boolean(onPerson && person && !me)
  return <div class="strip" {...at} style={{ ...at.style, fontSize: `${table.text}px`, '--column': `${table.board.size / 8}px`, '--beside': `${table.side?.width ?? 0}px` }} data-panel={panel} data-solid data-mine={me} data-stacked={table.stacked} data-side={teamOf(seat) === (mine === null ? 0 : teamOf(mine)) ? 'us' : 'them'}>
    <Reserve session={session} stage={stage} seat={seat} own={me} front={panel.startsWith('front')} />
    {!person && room?.phase === 'lobby' ? <button type="button" class="plate sit" onClick={() => session.send({ t: 'seat', seat })}><Icon name="plus" />Play {colorOf(seat)}</button>
      : (person || !room || room.phase !== 'lobby') && <div class="plate">
        <div class="card">{[false, true].map(over => <div key={over} class={over ? 'face over' : 'face'} aria-hidden={over}>
          <div class="who"><bdi data-offline={person ? !person.online : undefined}>{person?.name}</bdi>
            {room?.phase === 'lobby' && person?.id === room.host && <Icon name="crown" />}
            {person?.away ? <Away session={session} since={person.away} /> : partner && <small>Partner</small>}</div>
          {room?.config.variant === 'checks' && session.match && <span class="checks" role={over ? undefined : 'img'} aria-label={over ? undefined : `Checks given: ${session.match.state.boards[boardOf(seat)].checks[colorOf(seat) === 'white' ? 0 : 1]}`}>{[1, 2, 3].map(n => <i key={n} data-on={session.match!.state.boards[boardOf(seat)].checks[colorOf(seat) === 'white' ? 0 : 1] >= n} />)}</span>}
          {!options && <Clock session={session} seat={seat} over={over} />}
        </div>)}</div>
        {options ? <button type="button" class="options" aria-label={`Options for ${person!.name}`} onClick={() => onPerson!(person!)}><Icon name="more" /></button> : null}
        {/* The last square of the row, at the far end from the pieces they hold, so that it is not taken for one of them. */}
        {person && seated && <span class="tile"><Portrait face={person.face} look={look} mood={winner === null ? undefined : winner === teamOf(seat) ? 'won' : 'lost'} />{emote && <Bubble session={session} said={said!} seat={seat} />}</span>}
      </div>}
    {said && !emote && (!me || said.line?.emote) && !(chatting && said.line && !said.line.emote) && <Bubble session={session} said={said} seat={seat} />}
  </div>
}

/** Behind a board, its rows and what is beside it, so that they are one shape. */
function Frame({ table, leans, panel }: { table: Table; leans: boolean; panel: 'front' | 'back' }) {
  const { x, y, width } = table.top
  return <div class="frame" data-panel={panel} {...place({ x, y, width, height: table.bottom.y + table.bottom.height - y }, leans)} />
}

/** Every player, each at their own edge of their board. */
export function Players({ session, stage, layout, onPerson }: { session: Session; stage: Stage | null; layout: Layout; onPerson?: (person: Person) => void }) {
  const front = session.focus.value, own = layout.own!
  const tables: ['front' | 'back', Seat, Table][] = [['front', session.bottomSeat(front), own], ...boardsFor(session.boards).filter(board => board !== front).map((board, i): ['back', Seat, Table] => ['back', session.bottomSeat(board), layout.others[i]])]
  const strips = tables.flatMap(([place, bottom, table]): [Panel, Seat, Table][] => [[`${place}-top`, opponentOf(bottom), table], [`${place}-bottom`, bottom, table]])
  return <>
    {tables.map(([place, seat, table]) => <Frame key={boardOf(seat)} table={table} panel={place} leans={layout.joined || place === 'back'} />)}
    {strips.map(([panel, seat, table]) => <Strip key={`${panel}${seat}`} session={session} stage={stage} seat={seat} panel={panel} table={table} leans={layout.joined} chatting={Boolean(layout.talk)} onPerson={onPerson} />)}
  </>
}
