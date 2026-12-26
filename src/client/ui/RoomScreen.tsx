import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { isCoverable, type ErrorCode } from '../../shared/protocol'
import { boardOf, seatAt, colorOf, teammatesOf, teamOf } from '../../shared/seats'
import { makeSquare } from '../../shared/board'
import { ready } from '../art/ready'
import { play, playEmote } from '../audio/sound'
import { Hand } from '../hand'
import { face, forgetGame, keepGame, name, playerKey, testing } from '../identity'
import { Link } from '../net/link'
import { go } from '../route'
import type { Layout } from '../scene/layout'
import type { Stage } from '../scene/Stage'
import { Session } from '../session'
import { settings } from '../settings'
import { standing, tell } from './App'
import { PIECE_NAMES } from './copy'
import { Arrive, PlayerSheet } from './Player'
import { Brilliant, Icon, PieceIcon, place } from './parts'
import { LOOKS, Portrait } from './Critter'
import { Rules, ThreesSheet } from './Rules'
import { CrowdSheet, Lobby, PersonMenu, useMedia } from './Table'
import { Result } from './Result'
import { settingsOpen } from './Settings'
import { StageHost } from './StageHost'
import { Players } from './Strip'
import { above, Spectators, watching } from './Spectators'
import { Talk, Tell, useCalling, Moves } from './Talk'

const ERRORS: Record<ErrorCode, string> = { full: 'That room is full', kicked: 'The host removed you', missing: 'No room has that code', 'slow-down': 'Wait a moment before sending more', late: 'You weren’t ready in time' }

/** However someone comes to a room, they make their piece first. */
export function RoomScreen({ code }: { code: string }) {
  if (name.value) return <Room code={code} />
  return <main class="room"><Arrive code={code} /></main>
}

function Room({ code }: { code: string }) {
  const [visit, again] = useState(0), session = useMemo(() => new Session(), [visit]), hand = useMemo(() => new Hand(session), [session])
  useEffect(() => {
    const events = { message: (message: Parameters<Session['receive']>[0]) => session.receive(message), status: (status: Session['status']['value']) => { session.status.value = status } }
    session.connect(new Link(code, () => ({ t: 'hello', key: playerKey(), name: name.value, face: face.value }), events))
    const off = session.on('error', error => {
      tell(error === 'missing' && session.room.value ? 'That room has closed' : ERRORS[error])
      if (error === 'slow-down' || error === 'late') return
      forgetGame(code)
      go({ page: 'home' }, true)
    })
    if (import.meta.env.DEV) Object.assign(window, { session })
    return () => { off(); session.close() }
  }, [session])
  useEffect(() => {
    const many = testing
    if (many === undefined) return
    let leave = () => {}, gone = false
    void import('../testers').then(({ bringTesters }) => { if (!gone) leave = bringTesters(session, code, many) })
    return () => { gone = true; leave() }
  }, [session])
  useSessionSounds(session)
  useNotices(session)
  useWakeLock(session)
  const lost = useLost(session)

  const room = session.room.value, dropped = lost && room !== null, phase = room?.phase ?? 'lobby', playing = phase === 'playing' && session.seat.value !== null
  useEffect(() => { if (playing) keepGame(code); else if (room) forgetGame(code) }, [room === null, playing])
  useEffect(() => { standing.value = dropped ? 'Connection lost. Reconnecting' : null; return () => { standing.value = null } }, [dropped])
  return <main class="room" data-phase={phase}>
    {!room || !ready.value ? <Joining lost={lost} /> : phase === 'lobby' ? <Before session={session} /> : <StageHost key={room.config.boards} session={session} hand={hand} scene="play">
      {(stage, layout) => layout?.others.length === session.boards - 1 && layout.own && <Play session={session} hand={hand} stage={stage} layout={layout} />}
    </StageHost>}
    {session.status.value === 'replaced' && <Elsewhere onHere={() => again(visit + 1)} />}
  </main>
}

/** Joining is usually over before anyone could read a message, so the message waits. */
const Joining = ({ lost }: { lost: boolean }) => <p key={String(lost)} class="joining" role="status">{lost ? 'Can’t reach the server. Trying again.' : 'Joining the room'}</p>

/** True once the connection has been gone long enough to be worth mentioning. */
function useLost(session: Session) {
  const down = session.status.value === 'lost', [shown, show] = useState(false)
  useEffect(() => {
    if (!down) return show(false)
    const timer = setTimeout(() => show(true), 2000)
    return () => clearTimeout(timer)
  }, [down])
  return shown
}

/** The same player opened the room in another tab, which has taken over. */
function Elsewhere({ onHere }: { onHere: () => void }) {
  return <div class="sheet-backdrop"><section class="sheet elsewhere" role="dialog" aria-label="Open in another tab">
    <h2>Open in another tab</h2><p>You’re playing in this room from another tab.</p>
    <button type="button" class="button main" onClick={onHere}>Play here</button>
    <button type="button" class="button" onClick={() => go({ page: 'home' })}>Home page</button>
  </section></div>
}

function useSessionSounds(session: Session) {
  useEffect(() => {
    let people = 0
    const off = [
      session.on('chat', line => { const own = line.from === session.me.value; if (line.emote) playEmote(line.emote, { level: own ? .8 : 1 }); else play(own ? 'sent' : 'message') }),
      session.on('call', ({ from }) => play('call', { level: from === session.seat.value ? .4 : 1 })),
      session.on('reset', () => {
        const count = session.room.value?.people.filter(p => p.online).length ?? 0
        if (people && count > people && session.room.value?.phase === 'lobby') play('seat')
        people = count
      }),
      session.on('begin', () => play('start')),
    ]
    return () => { for (const stop of off) stop() }
  }, [session])
}

/** Says who the player is with when a game starts, and who has their seat if someone took over while they were gone. */
function useNotices(session: Session) {
  useEffect(() => {
    const off = [
      session.on('start', () => {
        // Someone who comes back to a game knows, and it would cover the boards.
        if ((session.match?.state.startsAt ?? 0) <= session.now()) return
        const seat = session.seat.value, mates = seat === null ? [] : teammatesOf(seat, session.boards).flatMap(s => session.at(s) ?? [])
        if (mates.length) tell(`You’re with ${mates.map(p => p.name).join(' and ')}`)
      }),
      session.on('covered', by => { if (by) tell(`${by.name} took over your seat`) }),
    ]
    return () => { for (const stop of off) stop() }
  }, [session])
}

/** Keeps the screen on during a game, and until one that starts by itself has found its players. */
function useWakeLock(session: Session) {
  const room = session.room.value, playing = room?.phase === 'playing' || Boolean(room?.auto && !room.games)
  useEffect(() => {
    if (!playing || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null, ended = false
    const request = async () => {
      if (document.hidden) return
      try { lock = await navigator.wakeLock.request('screen'); if (ended) void lock.release() } catch { /* Refused, for example on low battery. */ }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => { ended = true; document.removeEventListener('visibilitychange', request); void lock?.release() }
  }, [playing])
}

type Open = 'threes' | 'name' | 'crowd' | 'rules' | { id: string; by: Element } | null

/** What opens over the lobby and over a game. */
function Sheets({ session, open, setOpen }: { session: Session; open: Open; setOpen: (open: Open) => void }) {
  const room = session.room.value!, host = session.isHost.value, close = () => setOpen(null), person = typeof open === 'object' && open ? session.person(open.id) : undefined
  return <>
    {open === 'crowd' && <CrowdSheet session={session} onClose={close} />}
    {open === 'threes' && <ThreesSheet onClose={close} />}
    {open === 'rules' && <Rules room={room} host={host ? null : session.person(room.host)?.name ?? ''} onListed={listed => session.send({ t: 'listed', listed })} onChange={patch => session.send({ t: 'config', patch })} onThrees={() => setOpen('threes')} onClose={close} />}
    {open === 'name' && <PlayerSheet onDone={() => session.send({ t: 'name', name: name.value, face: face.value })} onClose={close} />}
    {person && <PersonMenu session={session} person={person} by={(open as { by: Element }).by} onClose={close} />}
  </>
}

const leave = (session: Session) => { session.leave(); forgetGame(session.room.value!.code); go({ page: 'home' }) }

/** The lobby and what opens over it. */
function Before({ session }: { session: Session }) {
  const [open, setOpen] = useState<Open>(null), docked = useMedia('(min-width:1000px) and (min-height:560px)')
  return <>
    <Lobby session={session} side={docked} onRules={() => setOpen('rules')} onThrees={() => setOpen('threes')} onPerson={session.isHost.value ? ({ id }, by) => setOpen({ id, by }) : undefined} onSelf={() => setOpen('name')} />
    <Sheets session={session} open={open} setOpen={setOpen} />
  </>
}

/** For someone who watches: a player is gone, and they can play on in their place. */
function Cover({ session }: { session: Session }) {
  void session.version.value
  const [, tick] = useState(0), room = session.room.value!, { match } = session, can = session.seat.value === null && room.phase === 'playing' && match
  useEffect(() => { if (!can) return; const timer = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(timer) }, [Boolean(can)])
  const gone = can ? room.people.find(p => isCoverable(p, session.now()) && match.isRunning(boardOf(p.seat!))) : undefined
  return gone ? <div class="cover" role="alert"><Portrait face={gone.face} look={LOOKS.calm} /><p><b>{gone.name}</b> {gone.left ? 'left the game' : 'lost connection'}</p><button type="button" class="button main" onClick={() => session.send({ t: 'cover', seat: gone.seat! })}>Take over</button></div> : null
}

function Play({ session, hand, stage, layout }: { session: Session; hand: Hand; stage: Stage | null; layout: Layout }) {
  const { phase } = session.room.value!, over = phase === 'over', [open, setOpen] = useState<Open>(null), [dismissed, dismiss] = useState(false), close = () => setOpen(null)
  useEffect(() => { if (!over) dismiss(false); close() }, [phase])
  useEffect(() => { if (stage) stage.onRefuse = tell }, [stage])
  // Without a partner to ask, the chat or the buttons have that space.
  const { talk, tell: asking } = layout, bar = layout.bar!, calling = useCalling(session)
  // On a tablet the buttons are in the column beside the board, and are only as high as they need to be.
  const column = asking && !talk ? { ...asking, height: bar.y + bar.height - asking.y } : null
  const buttons = <Bar session={session} at={column ? {} : place(asking && !calling && asking.y !== talk!.y ? { ...bar, y: asking.y } : bar, layout.leans)} high={!column && bar.height > bar.width ? bar.height : 0} onResult={over && dismissed ? () => dismiss(false) : null} />
  // On a wide screen the chat is at the upper edge, or under the other boards.
  const free = !talk ? 16 : talk.y === 0 ? 22 : 8
  const { chat, row } = above(talk && asking && !calling && asking.y === talk.y ? { ...talk, width: asking.x + asking.width - talk.x } : talk ?? layout.side!, free, watching(session).length > 0)
  return <>
    <Players session={session} stage={stage} layout={layout} />
    {talk && asking && calling && <div class="docked box" data-flat={asking.width > asking.height * 1.6 || undefined} {...place(asking, layout.leans)}><Tell session={session} /></div>}
    {talk ? <div class="docked box" {...place(chat, layout.leans)}><Talk session={session} /></div>
      : <div class="docked side" {...place(chat, layout.leans)}><Talk small asks={!asking} session={session} /></div>}
    <Countdown session={session} />
    <Watching session={session} />
    <Waiting session={session} />
    {hand.choice.value && stage && <Promotion hand={hand} stage={stage} color={colorOf(session.seat.value!)} />}
    {column ? <div class="column" {...place(column, layout.leans)}><div class="docked box">{calling ? <Tell session={session} /> : <Moves session={session} />}</div>{buttons}</div> : buttons}
    <Spectators session={session} row={row} leans={layout.leans} foot={layout.foot!} onOpen={() => setOpen('crowd')} />
    <Cover session={session} />
    <Sheets session={session} open={open} setOpen={setOpen} />
    {over && !dismissed && <Result session={session} onLeave={() => leave(session)} onClose={() => dismiss(true)} onRules={() => setOpen('rules')} />}
  </>
}

/** A bar button that asks for a second press before it acts. */
function Sure({ label, confirm, strong, disabled, children, onDo }: { label: string; confirm: boolean; strong?: boolean; disabled?: boolean; children: ComponentChildren; onDo: () => void }) {
  const [asked, ask] = useState(false), button = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!asked) return
    // Pressing anything else means no, and so does waiting.
    const no = () => ask(false), other = (event: Event) => { if (!button.current?.contains(event.target as Node)) no() }, timer = setTimeout(no, 3000)
    addEventListener('pointerdown', other, true)
    return () => { clearTimeout(timer); removeEventListener('pointerdown', other, true) }
  }, [asked])
  return <button type="button" ref={button} disabled={disabled} data-asked={asked} data-strong={strong} onClick={() => { if (confirm && !asked) return ask(true); ask(false); onDo() }}>{children}{asked ? `${label}?` : label}</button>
}

type Place = Partial<ReturnType<typeof place>>

function Bar({ session, at, high, onResult }: {
  session: Session; at: Place; /** The height of the buttons where they are in a column, and otherwise 0. */ high: number; onResult: (() => void) | null
}) {
  void session.version.value
  const room = session.room.value!
  const seat = session.seat.value, { match } = session, running = seat !== null && room.phase === 'playing' && match!.isRunning(boardOf(seat))
  const ahead = room.line.indexOf(session.me.value)
  const draws = match?.state.draws ?? [], offered = seat !== null && draws.includes(seat), theirs = seat !== null && draws.some(s => teamOf(s) !== teamOf(seat)), away = running && session.focus.value !== boardOf(seat)
  // A column that is too low for all its buttons has no words.
  const buttons = (away ? 1 : running ? 2 : 0) + Number(seat === null) + Number(onResult !== null) + 2
  return <div class="bar" data-solid data-upright={high > 0} data-short={high > 0 && high < buttons * 42} {...at}>
    {away && <button type="button" class="home-board" onClick={() => { session.focus.value = boardOf(seat) }}>{match!.boards[boardOf(seat)].turn === colorOf(seat) ? 'Your turn' : 'Your board'}</button>}
    {running && !away && <Sure label={offered ? 'Offered' : theirs ? 'Accept draw' : 'Draw'} confirm={!theirs} strong={theirs && !offered} disabled={offered} onDo={() => session.send({ t: 'draw' })}><b class="half">½</b></Sure>}
    {running && !away && <Sure label="Resign" confirm={settings.value.confirmResign} onDo={() => session.send({ t: 'resign' })}><Icon name="flag" /></Sure>}
    {seat === null && <button type="button" onClick={() => session.send({ t: 'line', join: ahead < 0 })}><Icon name={ahead < 0 ? 'user' : 'eye'} />{ahead < 0 ? 'Play' : 'Just watch'}</button>}
    {onResult && <button type="button" onClick={onResult}><Icon name="flag" />Result</button>}
    <button type="button" class="gear" aria-label="Settings" onClick={() => { settingsOpen.value = true }}><Icon name="settings" /><span>Settings</span></button>
    <Sure label="Leave" confirm={running} onDo={() => leave(session)}><Icon name="leave" /></Sure>
  </div>
}

/** How long "Go!!" stays, in ms. */
const GO_FOR = 900
/** 3, 2, 1, Go!! over the board, in the lettering of the logo. */
function Countdown({ session }: { session: Session }) {
  // Without this, a second game in the same room would not be noticed.
  void session.version.value
  const starts = session.match?.state.startsAt ?? 0, [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    let shown: number | null = null
    const update = () => {
      const wait = starts - session.now(), next = wait > -GO_FOR ? Math.max(0, Math.min(3, Math.ceil(wait / 1000))) : null
      if (next === null) clearInterval(timer)
      if (next === shown) return
      shown = next
      setLeft(next)
      if (next) play((['one', 'two', 'three'] as const)[next - 1])
    }
    const timer = setInterval(update, 60)
    update()
    return () => clearInterval(timer)
  }, [starts])
  return left === null ? null : <div class="countdown" aria-live="assertive"><b key={left} data-go={left === 0}>{left || <>Go<Brilliant /></>}</b></div>
}

/** Tells a player that the board in front is not theirs: a sign when they switch to it, and a faded board for as long as their own game goes on. */
function Watching({ session }: { session: Session }) {
  void session.version.value
  const seat = session.seat.value, board = session.focus.value, { match } = session, away = seat !== null && match !== null && board !== boardOf(seat), running = away && match.isRunning(boardOf(seat))
  useEffect(() => {
    document.documentElement.toggleAttribute('data-watching', running)
    return () => document.documentElement.removeAttribute('data-watching')
  }, [running])
  if (!away || session.room.value?.phase !== 'playing') return null
  return <div class="over-board watching-sign" key={board} role="status"><p><Icon name="eye" />Watching {session.at(session.bottomSeat(board))?.name}</p></div>
}

/**
 * Shown on the board in front while nothing can happen there. A position that would be mate in chess goes on for as long as a piece from the partner
 * could block it, so both players and everyone who watches are told what the game waits for. It is also shown to a player who has finished before their partner.
 */
function Waiting({ session }: { session: Session }) {
  void session.version.value
  const seat = session.seat.value, { match } = session, board = session.focus.value
  if (!match || session.room.value?.phase !== 'playing') return null
  const position = match.boards[board], stuck = seatAt(board, position.turn)
  if (match.isRunning(board) && session.now() >= match.state.startsAt && !position.hasLegalMove(match.rules(board)))
    return <div class="over-board"><p>{stuck === seat ? 'You need' : `${session.at(stuck)?.name ?? 'The other player'} needs`} a piece {position.inCheck ? 'to block' : 'to move'}</p></div>
  if (seat === null || board !== boardOf(seat)) return null
  const playing = teammatesOf(seat, session.boards).filter(other => match.isRunning(boardOf(other)))
  if (!match.isRunning(board) && playing.length) return <div class="over-board" data-late={match.state.boards[board].outcome?.reason === 'mate'}><p>{playing.length === 1 ? `${session.at(playing[0])?.name ?? 'Your partner'} is` : 'Your team is'} still playing</p></div>
  return null
}

function Promotion({ hand, stage, color }: { hand: Hand; stage: Stage; color: 'white' | 'black' }) {
  const { to, options } = hand.choice.value!, quad = stage.anchor(to), size = Math.max(52, Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y) * 1.1)
  const middle = (quad[0].x + quad[1].x) / 2, across = Math.min(options.length, 4) * size
  const left = Math.max(6, Math.min(middle - across / 2, window.innerWidth - across - 6))
  return <div class="promotion" data-solid role="dialog" aria-label="Promote to" style={{ left: `${left}px`, top: `${quad[0].y + 4}px`, '--cell': `${size}px`, width: `${across}px` }}>
    {options.map(option => <button type="button" key={`${option.role}${option.donor}`} aria-label={PIECE_NAMES[option.role]} onClick={() => hand.choose(option)}>
      <PieceIcon color={color} role={option.role} />{option.donor !== null && <small>{makeSquare(option.donor)}</small>}
    </button>)}
  </div>
}
