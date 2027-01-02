import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { isCoverable, type ErrorCode } from '../../shared/protocol'
import { nextPlayers } from '../../shared/line'
import { boardOf, seatAt, colorOf, teammatesOf, teamOf, type BoardIndex } from '../../shared/seats'
import { makeSquare } from '../../shared/board'
import { ready } from '../art/ready'
import { play, playEmote } from '../audio/sound'
import { Hand } from '../hand'
import { face, forgetGame, keepGame, name, playerKey, testing } from '../identity'
import { Link } from '../net/link'
import { outdated, update } from '../net/version'
import { go } from '../route'
import type { Slot } from '../scene/camera'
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
import { above, Spectators, watching, type Places } from './Spectators'
import { Moves, Talk, Tell, useCalling } from './Talk'

const ERRORS: Record<ErrorCode, string> = { full: 'That room is full', kicked: 'The host kicked you', missing: 'That room doesn’t exist', 'slow-down': 'Slow down a bit', late: 'You weren’t ready in time' }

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
      tell(error === 'missing' && session.room.value ? 'That room closed' : ERRORS[error])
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
  return <div class="sheet-backdrop"><section class="sheet elsewhere" role="dialog" aria-label="You have this open in another tab">
    <h2>You have this open in another tab</h2>
    <button type="button" class="button main" onClick={onHere}><Icon name="play" />Play here</button>
    <button type="button" class="button" onClick={() => go({ page: 'home' })}><Icon name="back" />Home</button>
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
        const [giver, getter] = session.boards === 3 && session.passing === 'circle' && seat !== null ? session.others(boardOf(seat)).map(board => session.at(session.bottomSeat(board))?.name) : []
        if (giver && getter) tell(`${giver} gives you pieces, ${getter} gets yours`)
        else if (mates.length) tell(`You’re with ${mates.map(p => p.name).join(' and ')}`)
      }),
      session.on('covered', by => { if (by) tell(`${by.name} took your seat`) }),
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
    {open === 'threes' && <ThreesSheet passing={room.config.passing} onClose={close} />}
    {open === 'rules' && <Rules room={room} host={host ? null : session.person(room.host)?.name ?? ''} onListed={listed => session.send({ t: 'listed', listed })} onChange={patch => session.send({ t: 'config', patch })} onThrees={() => setOpen('threes')} onClose={close} />}
    {open === 'name' && <PlayerSheet onDone={() => session.send({ t: 'name', name: name.value, face: face.value })} onClose={close} />}
    {person && <PersonMenu session={session} person={person} by={(open as { by: Element }).by} onClose={close} />}
  </>
}

const leave = (session: Session) => { session.leave(); forgetGame(session.room.value!.code); go({ page: 'home' }) }

/** The lobby and what opens over it. */
/** Loads a new version of the site while people wait in the lobby. Not while they are ready, write, drag or have something open. */
function useUpdate(session: Session, open: boolean) {
  const old = outdated.value, busy = open || settingsOpen.value || session.room.value!.ready.includes(session.me.value)
  useEffect(() => {
    if (!old || busy) return
    const timer = setInterval(() => {
      const field = document.activeElement
      if (!(field instanceof HTMLInputElement && field.value) && !document.querySelector('[data-dragging]')) update()
    }, 1000)
    return () => clearInterval(timer)
  }, [old, busy])
}

function Before({ session }: { session: Session }) {
  const [open, setOpen] = useState<Open>(null), docked = useMedia('(min-width:1000px) and (min-height:560px)')
  useUpdate(session, open !== null)
  return <>
    <Lobby session={session} side={docked} onRules={() => setOpen('rules')} onPerson={session.isHost.value ? ({ id }, by) => setOpen({ id, by }) : undefined} onSelf={() => setOpen('name')} />
    <Sheets session={session} open={open} setOpen={setOpen} />
  </>
}

/** For someone who watches: a player is gone, and they can play on in their place. */
function Cover({ session }: { session: Session }) {
  void session.version.value
  const [, tick] = useState(0), room = session.room.value!, { match } = session, can = session.seat.value === null && room.phase === 'playing' && match
  useEffect(() => { if (!can) return; const timer = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(timer) }, [Boolean(can)])
  const gone = can ? room.people.find(p => isCoverable(p, session.now()) && match.isRunning(boardOf(p.seat!))) : undefined
  return gone ? <div class="cover" role="alert"><Portrait face={gone.face} look={LOOKS.calm} /><p><b>{gone.name}</b> {gone.left ? 'left the game' : 'lost connection'}</p><button type="button" class="button main" onClick={() => session.send({ t: 'cover', seat: gone.seat! })}><Icon name="play" />Take over</button></div> : null
}

/** The height of the card of buttons under the chat of someone who watches. */
const BUTTONS = 78

function Play({ session, hand, stage, layout }: { session: Session; hand: Hand; stage: Stage | null; layout: Layout }) {
  const { phase } = session.room.value!, over = phase === 'over', [open, setOpen] = useState<Open>(null), [dismissed, dismiss] = useState(false), close = () => setOpen(null)
  useEffect(() => { if (!over) { dismiss(false); session.viewing.value = false } close() }, [phase])
  useEffect(() => { if (stage) stage.onRefuse = tell }, [stage])
  const { talk, tell: asking, watch, leans } = layout, playing = useCalling(session), after = over && dismissed, watchers = watching(session).length
  const spectators = (places: Places) => <Spectators session={session} places={places} leans={leans} onOpen={() => setOpen('crowd')} />
  let around: ComponentChildren
  if (watch) {
    const { chat, ...places } = above(watch.column, layout, watchers, BUTTONS), fronts = [layout.front, ...layout.backs], order = [session.focus.value, ...session.others(session.focus.value)]
    around = <>
      {order.map((board, i) => <div key={board} class="moves-under" {...place(watch.moves[i], false)}><Moves session={session} board={board} /></div>)}
      <div class="column" {...place(chat, false)}><div class="docked box"><Talk session={session} /></div><Bar session={session} at={{}} high={0} after={after} /></div>
      {order.map((board, i) => <Waiting key={board} session={session} board={board} at={fronts[i]} />)}
      {spectators(places)}
    </>
  } else {
    // What could be asked stays where it was while the result is shown.
    const bar = layout.bar!, calling = playing || (over && session.seat.value !== null && session.room.value!.config.talk !== 'off'), ended = calling && !playing, beside = asking !== null && !talk
    // Whether the chat can have the space of what is asked when there is nobody to ask.
    const joins = talk && asking && asking.y === talk.y && asking.x < talk.x + talk.width + 30
    // On a tablet the buttons are in the column beside the board, and are only as high as they need to be. Without a partner to ask, the chat or the buttons have that space.
    const whole = beside ? { ...asking, height: bar.y + bar.height - asking.y } : asking && !calling && !joins ? { ...bar, y: asking.y } : bar, column = beside && calling
    const buttons = <Bar session={session} at={column ? {} : place(whole, leans)} high={!column && whole.height > whole.width ? whole.height : 0} after={after} />
    const { chat, ...places } = above(talk && asking && !calling && joins ? { ...talk, width: asking.x + asking.width - talk.x } : talk ?? layout.side!, layout, watchers)
    around = <>
      {talk && asking && calling && <div class="docked box" data-flat={asking.width > asking.height * 2.1 || undefined} {...place(asking, leans)}><Tell session={session} still={ended} /></div>}
      {/* A player sees the moves on their own board, and only while it is the one in front. */}
      {layout.moves && session.seat.value !== null && session.focus.value === boardOf(session.seat.value) && <div class="moves-under" {...place(layout.moves, false)}><Moves session={session} board={session.focus.value} /></div>}
      <div class={chat.width >= 180 && talk ? 'docked box' : 'docked side'} {...place(chat, leans)}><Talk asks={!asking} session={session} /></div>
      <Watching session={session} />
      <Waiting session={session} board={session.focus.value} at={layout.front} />
      {column ? <div class="column" {...place(whole, leans)}><div class="docked box"><Tell session={session} still={ended} /></div>{buttons}</div> : buttons}
      {spectators(places)}
    </>
  }
  return <>
    <Players session={session} stage={stage} layout={layout} />
    {around}
    <Countdown session={session} />
    {hand.choice.value && stage && <Promotion hand={hand} stage={stage} color={colorOf(session.seat.value!)} />}
    <Cover session={session} />
    <Sheets session={session} open={open} setOpen={setOpen} />
    {over && !dismissed && <Result session={session} onLeave={() => leave(session)} centred={!leans && !watch} onClose={() => { session.viewing.value = true; dismiss(true) }} onRules={() => setOpen('rules')} />}
  </>
}

/** Puts what is shown over the board in front over another place instead. */
const onBoard = ({ x, y, size }: { x: number; y: number; size: number }) => ({ '--front': `${size}px`, '--front-x': `${x}px`, '--front-y': `${y}px` })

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

function Bar({ session, at, high, after }: {
  session: Session; at: Place; /** The height of the buttons where they are in a column, and otherwise 0. */ high: number; /** Whether the game is over and its result has been put away. */ after: boolean
}) {
  void session.version.value
  const room = session.room.value!
  const seat = session.seat.value, { match } = session, running = seat !== null && room.phase === 'playing' && match!.isRunning(boardOf(seat))
  const me = session.me.value, ahead = room.line.indexOf(me), next = nextPlayers(room), again = after && !next.includes(null) && next.some(p => p?.id === me), ready = room.ready.includes(me)
  /** Whether they play in the games to come, now or once it is their turn. Everyone decides that for themselves, except in the middle of a game. */
  const plays = seat !== null || ahead >= 0, decides = seat === null || room.phase === 'over'
  const draws = match?.state.draws ?? [], offered = seat !== null && draws.includes(seat), theirs = seat !== null && draws.some(s => teamOf(s) !== teamOf(seat)), away = running && session.focus.value !== boardOf(seat)
  // A column that is too low for all its buttons has no words.
  const buttons = (away ? 1 : running ? 2 : 0) + Number(decides) + Number(again) + 2
  return <div class="bar" data-solid data-away={(room.phase === 'over' && !after) || undefined} data-upright={high > 0} data-short={high > 0 && high < buttons * 42} {...at}>
    {away && <button type="button" class="home-board" onClick={() => { session.focus.value = boardOf(seat) }}>{match!.boards[boardOf(seat)].turn === colorOf(seat) ? 'Your turn' : 'Your board'}</button>}
    {running && !away && <Sure label={offered ? 'Offered' : theirs ? 'Accept draw' : 'Draw'} confirm={!theirs} strong={theirs && !offered} disabled={offered} onDo={() => session.send({ t: 'draw' })}><b class="half">½</b></Sure>}
    {running && !away && <Sure label="Resign" confirm={settings.value.confirmResign} onDo={() => session.send({ t: 'resign' })}><Icon name="flag" /></Sure>}
    {again && <button type="button" aria-pressed={ready} onClick={() => session.send({ t: 'ready', ready: !ready })}><Icon name={ready ? 'check' : room.played.some(p => p.id === me) ? 'again' : 'play'} />{ready ? 'Ready' : room.played.some(p => p.id === me) ? 'Play again' : 'Play'}</button>}
    {decides && <button type="button" onClick={() => session.send(seat !== null ? { t: 'seat', seat: null } : { t: 'line', join: !plays })}><Icon name={plays ? 'eye' : 'play'} />{plays ? 'Just watch' : 'Play'}</button>}
    {after && <button type="button" onClick={() => session.send({ t: 'lobby' })}><Icon name="back" />Back to lobby</button>}
    {!after && <button type="button" class="gear" aria-label="Settings" onClick={() => { settingsOpen.value = true }}><Icon name="settings" /><span>Settings</span></button>}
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

/** A sign that tells a player whose board they have switched to. */
function Watching({ session }: { session: Session }) {
  void session.version.value
  const seat = session.seat.value, board = session.focus.value, { match } = session, away = seat !== null && match !== null && board !== boardOf(seat)
  if (!away || session.room.value?.phase !== 'playing') return null
  return <div class="over-board watching-sign" key={board} role="status"><p><Icon name="eye" />Watching {session.at(session.bottomSeat(board))?.name}</p></div>
}

/**
 * Shown on a board while nothing can happen there. A position that would be mate in chess goes on for as long as a piece from the partner
 * could block it, so both players and everyone who watches are told what the game waits for. It is also shown to a player who has finished before their partner.
 */
function Waiting({ session, board, at }: { session: Session; board: BoardIndex; at: Slot }) {
  void session.version.value
  const seat = session.seat.value, { match } = session
  if (!match || session.room.value?.phase !== 'playing') return null
  const position = match.boards[board], stuck = seatAt(board, position.turn)
  if (match.isRunning(board) && session.now() >= match.state.startsAt && !position.hasLegalMove(match.rules(board)))
    return <div class="over-board" style={onBoard(at)}><p>{stuck === seat ? 'You need' : `${session.at(stuck)?.name ?? 'The other player'} needs`} a piece {position.inCheck ? 'to block' : 'to move'}</p></div>
  if (seat === null || board !== boardOf(seat)) return null
  const playing = teammatesOf(seat, session.boards).filter(other => match.isRunning(boardOf(other)))
  if (!match.isRunning(board) && playing.length) return <div class="over-board" style={onBoard(at)} data-late={match.state.boards[board].outcome?.reason === 'mate'}><p>{playing.length === 1 ? `${session.at(playing[0])?.name ?? 'Your partner'} is` : 'Your team is'} still playing</p></div>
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
