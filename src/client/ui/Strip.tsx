import { useEffect, useRef, useState } from 'preact/hooks'
import { POCKET_ROLES, type PocketRole } from '../../shared/board'
import { COVER_TIME, RETURN_TIME, type Call, type ChatLine } from '../../shared/protocol'
import { boardOf, colorOf, opponentOf, receiversOf, sharerOf, suppliersOf, teamOf, type Seat } from '../../shared/seats'
import type { Layout, Table } from '../scene/layout'
import type { Stage } from '../scene/Stage'
import type { Session } from '../session'
import { settings } from '../settings'
import { Clock, WARN } from './Clock'
import { PIECE_NAMES } from './copy'
import { LOOKS, Portrait, type Look } from './Critter'
import { Acting, EMOTE_FOR, sentIn, type Sent } from './Emote'
import { Icon, Mate, Name, PieceIcon, place } from './parts'
import { leads } from './Table'
import { Called } from './Talk'

/** A player's place: at the board in front, or on the tilted plane. */
export type Panel = 'front-top' | 'front-bottom' | 'back-top' | 'back-bottom'

/** What a player last said in words, and the emote they act. Each lasts for a few seconds of its own. */
interface Said { words: { key: number; line?: ChatLine; call?: Call } | null; emote: Sent | null }
function useSaid(session: Session, seat: Seat): Said {
  const [said, setSaid] = useState<Said>({ words: null, emote: null })
  useEffect(() => {
    const timers = { words: 0, emote: 0 }
    const show = <K extends keyof Said>(kind: K, next: Said[K], ms: number) => {
      setSaid(now => ({ ...now, [kind]: next }))
      clearTimeout(timers[kind])
      timers[kind] = window.setTimeout(() => setSaid(now => ({ ...now, [kind]: null })), ms)
    }
    const stop = [
      session.on('chat', line => {
        if (!settings.value.bubbles || session.player(seat)?.id !== line.from) return
        if (line.emote) show('emote', sentIn(session, { ...line, emote: line.emote }), EMOTE_FOR)
        else show('words', { key: line.id, line }, 4200)
      }),
      session.on('call', ({ from, call }) => { if (from === seat) show('words', { key: Date.now() + Math.random(), call }, 3800) }),
    ]
    return () => { clearTimeout(timers.words); clearTimeout(timers.emote); for (const off of stop) off() }
  }, [session, seat])
  return said
}

/** The five pieces a player can hold, in the board's first five columns. Each has its own place, and is faint while there are none. */
function Reserve({ session, stage, seat, own, front }: { session: Session; stage: Stage | null; seat: Seat; own: boolean; front: boolean }) {
  void session.version.value
  const color = colorOf(seat), board = session.match?.boards[boardOf(seat)], sharer = own ? sharerOf(seat, session.boards, session.passing) : null, reached = sharer === null ? null : session.reaching.value[sharer]
  return <div class="reserve" role="group" aria-label={`${session.player(seat)?.name ?? ''} reserve`}>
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
    {count > 1 && <b data-long={count > 9}>{count}</b>}
  </span>
}

/** How long someone's connection has to be gone before their plate says so, in ms. */
const NOTICED_AFTER = 2000

/** A player without a connection, and while their board is played, the seconds they have left to return. */
function Away({ session, seat, since, left }: { session: Session; seat: Seat; since: number; /** They went on purpose. */ left: boolean }) {
  const rest = () => Math.max(0, Math.ceil((since + (left ? COVER_TIME : RETURN_TIME) - session.now()) / 1000)), [seconds, set] = useState(rest)
  useEffect(() => { const timer = setInterval(() => set(rest()), 500); return () => clearInterval(timer) }, [since, left])
  // Most connections that drop are back in a moment.
  if (!left && session.now() - since < NOTICED_AFTER) return null
  return <small class="away">{session.match?.isRunning(boardOf(seat)) ? `${left ? 'Left' : 'Offline'} ${seconds}s` : left ? 'Left' : 'Offline'}</small>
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
  return look ?? (session.player(seat)?.online === false ? LOOKS.calm : worried ? LOOKS.scared : undefined)
}

/** One player, at their edge of the board: the pieces they hold, and a plate with their name, time and character. */
export function Strip({ session, stage, seat, panel, table, on, chatting }: { session: Session; stage: Stage | null; seat: Seat; panel: Panel; table: Table; /** Whether it lies on the plane. */ on: boolean; /** Whether the chat is in view, so that text is not shown twice. */ chatting: boolean; }) {
  void session.version.value
  const room = session.room.value, seated = room?.phase !== 'lobby', person = session.player(seat), said = useSaid(session, seat), mine = session.seat.value, me = mine === seat, look = useActing(session, seat), front = panel.startsWith('front'), winner = room?.phase === 'over' ? session.match?.outcome?.winner ?? null : null, end = panel.endsWith('top') ? 'top' : 'bottom', at = place(table[end], on), hand = table.hands?.[end], has = POCKET_ROLES.filter(role => (session.match?.boards[boardOf(seat)].reserve(colorOf(seat), role) ?? 0) > 0).length, kinds = Math.max(1, has), held = <Reserve session={session} stage={stage} seat={seat} own={me} front={front} />, column = `${table.board.size / 8}px`
  const given = session.match?.state.boards[boardOf(seat)].checks[colorOf(seat) === 'white' ? 0 : 1] ?? 0, { words } = said
  return <>
  {hand && <div class="strip hand" {...place(hand, on)} style={{ ...place(hand, on).style, '--high': `${hand.height}px`, '--column': column }} data-panel={panel} data-solid data-mine={me}>{held}</div>}
  <div class="strip" {...at} style={{ ...at.style, '--high': `${table.top.height}px`, '--column': column, '--beside': `${table.side?.width ?? 0}px`, '--kinds': kinds, '--room': hand && !has ? `${hand.height * (end === 'top' ? 1 : -1)}px` : undefined }} data-panel={panel} data-lined={Boolean(hand)} data-crowded={!front && (hand ? table.board.size < 105 : kinds > (table.board.size < 150 ? 1 : table.board.size < 200 ? 2 : 3))} data-stack={table.top.height >= 34} data-color={colorOf(seat)} data-solid data-mine={me} data-side={teamOf(seat) === (mine === null ? 0 : teamOf(mine)) ? 'us' : 'them'}>
    {!hand && held}
    {(person || !room || seated) && <div class="plate">
      <div class="card">
        <i class="time-bar" />
        <div class="face">
          <div class="who">{person?.away ? <Away session={session} seat={seat} since={person.away} left={person.left === true} /> : <Name>{person?.name}</Name>}</div>
          {room?.config.variant === 'checks' && session.match && <span class="checks" role="img" aria-label={`Checks given: ${given}`}>{[1, 2, 3].map(n => <i key={n} data-on={given >= n} />)}</span>}
          <Clock session={session} seat={seat} />
        </div>
      </div>
      {/* At the far end from the pieces they hold, so that it is not taken for one of them. */}
      {person && seated && <span class="tile"><Mate session={session} seat={seat} /><Acting sent={said.emote}><Portrait face={person.face} crowned={leads(room!, person)} look={look} mood={winner === null ? undefined : winner === teamOf(seat) ? 'won' : 'lost'} /></Acting></span>}
    </div>}
    {words && !me && !(chatting && words.line) && <span class={`bubble ${words.call ? 'bubble-call' : ''}`} key={words.key}>{words.call ? <Called call={words.call} seat={seat} /> : words.line!.text}</span>}
  </div></>
}

/** Behind a board, its rows and what is beside it, so that they are one shape. */
function Frame({ table, leans, panel }: { table: Table; leans: boolean; panel: 'front' | 'back' }) {
  const { y } = table.top, x = Math.min(table.top.x, table.board.x), width = table.top.x + table.top.width - x
  return <div class="frame" data-panel={panel} {...place({ x, y, width, height: table.bottom.y + table.bottom.height - y }, leans)} />
}

/** With two teammates, which way pieces go between each of their boards and the one in front. */
function Ways({ session, layout: { ways } }: { session: Session; layout: Layout }) {
  const front = session.focus.value, gives = suppliersOf(front, session.boards, session.passing), gets = receiversOf(front, session.boards, session.passing)
  return <>{session.others(front).map((board, i) => {
    const way = ways[i], comes = gives.includes(board), goes = gets.includes(board)
    if (!way || !(comes || goes)) return null
    const { x, y, size, turn } = way
    return <span key={i} class="way" {...place({ x: x - size / 2, y: y - size / 2, width: size, height: size }, true)}><i style={{ rotate: `${comes ? turn : turn + 180}deg` }}><Icon name={comes && goes ? 'swap' : 'pass'} /></i></span>
  })}</>
}

/** Every player, each at their own edge of their board. */
export function Players({ session, stage, layout }: { session: Session; stage: Stage | null; layout: Layout }) {
  // Where every board is the same size, all of them look the same.
  const front = session.focus.value, own = layout.own!, large = own.board.size >= 300
  const tables: ['front' | 'back', Seat, Table][] = [['front', session.bottomSeat(front), own], ...session.others(front).map((board, i): ['back', Seat, Table] => ['back', session.bottomSeat(board), layout.others[i]])]
  return <>
    <Ways session={session} layout={layout} />
    {tables.map(([place, seat, table]) => <Frame key={boardOf(seat)} table={table} panel={place} leans={layout.joined || place === 'back'} />)}
    {tables.flatMap(([place, seat, table]) => (['top', 'bottom'] as const).map(end => {
      const panel: Panel = `${layout.watch ? large ? 'front' : 'back' : place}-${end}`, player = end === 'top' ? opponentOf(seat) : seat
      return <Strip key={`${panel}${player}`} session={session} stage={stage} seat={player} panel={panel} table={table} on={layout.joined || place === 'back'} chatting={Boolean(layout.talk ?? layout.watch) || (layout.side?.height ?? 0) > 84} />
    }))}
  </>
}
