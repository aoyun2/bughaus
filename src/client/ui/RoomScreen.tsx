import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { ErrorCode } from '../../shared/protocol'
import { boardOf, colorOf, otherBoard, partnerOf, teamOf } from '../../shared/seats'
import { makeSquare } from '../../shared/board'
import { play } from '../audio/sound'
import { Hand } from '../hand'
import { keepGame, name, tabKey } from '../identity'
import { Link } from '../net/link'
import { go } from '../route'
import type { Layout } from '../scene/layout'
import type { Stage } from '../scene/Stage'
import { Session } from '../session'
import { change, settings } from '../settings'
import { tell } from './App'
import { PIECE_NAMES } from './copy'
import { Lobby } from './Lobby'
import { Header, NameSheet } from './Header'
import { Icon, PieceIcon, place, Sheet } from './parts'
import { Result } from './Result'
import { settingsOpen } from './Settings'
import { StageHost } from './StageHost'
import { Players } from './Strip'
import { SideTalk, Talk } from './Talk'

const ERRORS: Record<ErrorCode, string> = { full: 'That room is full', kicked: 'The host removed you', missing: 'No room has that code', 'slow-down': 'Wait a moment before sending more' }

export function RoomScreen({ code }: { code: string }) {
  const [named, setNamed] = useState(Boolean(name.value))
  return named ? <Room code={code} /> : <NameGate code={code} onDone={() => setNamed(true)} />
}

function NameGate({ code, onDone }: { code: string; onDone: () => void }) {
  return <main class="page"><Header /><NameSheet onClose={() => { if (!name.value) go({ page: 'home' }) }} onDone={onDone} /><p class="waiting">Room {code}</p></main>
}

function Room({ code }: { code: string }) {
  const [visit, again] = useState(0), session = useMemo(() => new Session(), [visit]), hand = useMemo(() => new Hand(session), [session])
  useEffect(() => {
    const events = { message: (message: Parameters<Session['receive']>[0]) => session.receive(message), status: (status: Session['status']['value']) => { session.status.value = status } }
    session.connect(new Link(code, () => ({ t: 'hello', key: tabKey(), name: name.value }), events))
    const off = session.on('error', error => {
      tell(error === 'missing' && session.room.value ? 'That room has closed' : ERRORS[error])
      if (error !== 'slow-down') go({ page: 'home' }, true)
    })
    if (import.meta.env.DEV) Object.assign(window, { session })
    return () => { off(); session.close() }
  }, [session])
  useSessionSounds(session)
  useWakeLock(session)
  const lost = useLost(session)

  const room = session.room.value, phase = room?.phase ?? 'lobby', playing = phase === 'playing' && session.seat.value !== null
  useEffect(() => { if (room) keepGame(playing ? code : null) }, [room === null, playing])
  return <main class="room" data-phase={phase}>
    <StageHost session={session} hand={hand} scene={phase === 'lobby' ? 'away' : 'play'}>
      {(stage, layout) => room && phase !== 'lobby' && layout?.partner && layout.own && <Play session={session} hand={hand} stage={stage} layout={layout} />}
    </StageHost>
    {phase === 'lobby' && <div class="page">
      <Header room onRename={next => session.send({ t: 'name', name: next })} />
      {room ? <Lobby session={session} /> : <p class="waiting">{lost ? 'Can’t reach the server. Trying again.' : 'Joining the room'}</p>}
    </div>}
    {lost && room && <div class="lost" role="status">Connection lost. Reconnecting</div>}
    {session.status.value === 'replaced' && <Elsewhere onHere={() => again(visit + 1)} />}
  </main>
}

/** True once the connection has been gone long enough to be worth mentioning. */
function useLost(session: Session) {
  const down = session.status.value === 'lost', [shown, show] = useState(false)
  useEffect(() => {
    if (!down) return show(false)
    const timer = setTimeout(() => show(true), 800)
    return () => clearTimeout(timer)
  }, [down])
  return shown
}

/** The same player opened the room in another tab, which has taken over. */
function Elsewhere({ onHere }: { onHere: () => void }) {
  return <div class="sheet-backdrop"><section class="sheet elsewhere" role="dialog" aria-label="Open in another tab">
    <h2>Open in another tab</h2><p>You’re playing in this room from another tab.</p>
    <button type="button" class="button" onClick={onHere}>Play here</button>
    <button type="button" class="button second" onClick={() => go({ page: 'home' })}>Home page</button>
  </section></div>
}

function useSessionSounds(session: Session) {
  useEffect(() => {
    let people = 0
    const off = [
      session.on('chat', line => { if (line.from !== session.me.value) play(line.emote ? 'emote' : 'message') }),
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

/** Keeps the screen on during a game. */
function useWakeLock(session: Session) {
  const playing = session.room.value?.phase === 'playing'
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

function Play({ session, hand, stage, layout }: { session: Session; hand: Hand; stage: Stage | null; layout: Layout }) {
  const over = session.room.value!.phase === 'over', [open, setOpen] = useState<'talk' | 'menu' | null>(null), [dismissed, dismiss] = useState(false)
  useEffect(() => { if (!over) dismiss(false); setOpen(null) }, [over])
  useEffect(() => { if (stage) stage.onRefuse = tell }, [stage])
  const leave = () => go({ page: 'home' })
  return <>
    <Players session={session} stage={stage} layout={layout} />
    {layout.talk && <div class="docked box" {...place(layout.talk, layout.leans)}><Talk session={session} /></div>}
    {layout.partner!.side && <div class="docked" {...place(layout.partner!.side, true)}><SideTalk session={session} onOpen={() => setOpen('talk')} /></div>}
    <Countdown session={session} />
    <Waiting session={session} />
    {hand.choice.value && stage && <Promotion hand={hand} stage={stage} color={colorOf(session.seat.value!)} />}
    {open === 'menu' && <div class="shade" data-solid onClick={() => setOpen(null)} />}
    <Bar session={session} at={place(layout.bar!, layout.leans)} upright={!layout.leans} talk={!layout.talk && !layout.partner!.side} onTalk={() => setOpen('talk')} onResult={over && dismissed ? () => dismiss(false) : null}
      menu={open === 'menu' ? <Menu session={session} onClose={() => setOpen(null)} onLeave={leave} /> : null} onMenu={() => setOpen(open === 'menu' ? null : 'menu')} />
    {open === 'talk' && !layout.talk && <Sheet title="Chat" kind="sheet-chat" onClose={() => setOpen(null)}><Talk session={session} onSent={() => setOpen(null)} /></Sheet>}
    {over && !dismissed && <Result session={session} onLeave={leave} onClose={() => dismiss(true)} />}
  </>
}

/** A bar button that asks for a second press before it acts. */
function Sure({ label, confirm, strong, disabled, children, onDo }: { label: string; confirm: boolean; strong?: boolean; disabled?: boolean; children: ComponentChildren; onDo: () => void }) {
  const [asked, ask] = useState(false)
  useEffect(() => {
    if (!asked) return
    const timer = setTimeout(() => ask(false), 3000)
    return () => clearTimeout(timer)
  }, [asked])
  return <button type="button" disabled={disabled} data-asked={asked} data-strong={strong} onClick={() => { if (confirm && !asked) return ask(true); ask(false); onDo() }}>{children}{asked ? `${label}?` : label}</button>
}

type Place = ReturnType<typeof place>

function Bar({ session, at, upright, talk, menu, onTalk, onMenu, onResult }: {
  session: Session; at: Place; upright: boolean; talk: boolean; menu: ComponentChildren; onTalk: () => void; onMenu: () => void; onResult: (() => void) | null
}) {
  void session.version.value
  const seat = session.seat.value, { match } = session, running = seat !== null && session.room.value!.phase === 'playing' && match!.isRunning(boardOf(seat))
  const ahead = session.room.value!.line.indexOf(session.me.value)
  const draws = match?.state.draws ?? [], offered = seat !== null && draws.includes(seat), theirs = seat !== null && draws.some(s => teamOf(s) !== teamOf(seat)), away = running && session.focus.value !== boardOf(seat)
  return <div class="bar" data-solid data-upright={upright} {...at}>
    {menu}
    {away && <button type="button" class="home-board" onClick={() => { session.focus.value = boardOf(seat) }}>Back to my board</button>}
    {talk && !away && <button type="button" data-unread={session.unread.value > 0} onClick={onTalk}><Icon name="chat" />Chat</button>}
    {running && !away && <Sure label={offered ? 'Offered' : theirs ? 'Accept draw' : 'Draw'} confirm={!theirs} strong={theirs && !offered} disabled={offered} onDo={() => session.send({ t: 'draw' })}><b class="half">½</b></Sure>}
    {running && !away && <Sure label="Resign" confirm={settings.value.confirmResign} onDo={() => session.send({ t: 'resign' })}><Icon name="flag" /></Sure>}
    {seat === null && (ahead < 0 ? <button type="button" onClick={() => session.send({ t: 'line', join: true })}>Join the line</button> : <span>{ahead === 0 ? 'You’re next' : `${ahead} ahead of you`}</span>)}
    {onResult && <button type="button" onClick={onResult}><Icon name="flag" />Result</button>}
    <button type="button" aria-expanded={menu !== null} onClick={onMenu}><Icon name="menu" />Menu</button>
  </div>
}

function Menu({ session, onClose, onLeave }: { session: Session; onClose: () => void; onLeave: () => void }) {
  const seat = session.seat.value, muted = settings.value.volume === 0, playing = seat !== null && session.room.value!.phase === 'playing'
  return <div class="menu">
    <button type="button" onClick={() => { session.focus.value = otherBoard(session.focus.value); onClose() }}>{seat === null || session.focus.value === boardOf(seat) ? 'Swap boards' : 'Back to my board'}</button>
    <button type="button" onClick={() => change({ volume: muted ? .8 : 0 })}>{muted ? 'Sound on' : 'Sound off'}</button>
    <button type="button" onClick={() => { settingsOpen.value = true; onClose() }}>Settings</button>
    <Sure label={playing ? 'Leave the game' : 'Leave'} confirm={playing} onDo={onLeave}>{null}</Sure>
  </div>
}

function Countdown({ session }: { session: Session }) {
  const starts = session.match?.state.startsAt ?? 0, [left, setLeft] = useState(0)
  useEffect(() => {
    let shown = 0
    const update = () => {
      const next = Math.min(3, Math.ceil((starts - session.now()) / 1000))
      if (next === shown) return
      shown = next
      setLeft(next)
      if (next > 0) play('tick')
      else clearInterval(timer)
    }
    const timer = setInterval(update, 60)
    update()
    return () => clearInterval(timer)
  }, [starts])
  return left > 0 ? <div class="countdown" key={left} aria-live="assertive">{left}</div> : null
}

/** Shown when the player has no legal move and can only wait for a piece, or has finished before their partner. */
function Waiting({ session }: { session: Session }) {
  void session.version.value
  const seat = session.seat.value, { match } = session
  if (seat === null || !match || session.room.value?.phase !== 'playing' || session.focus.value !== boardOf(seat)) return null
  const board = boardOf(seat)
  if (match.canMove(seat, session.now()) && !match.boards[board].hasLegalMove(match.rules(board))) return <div class="over-board"><p>Waiting for a piece</p></div>
  const partner = match.state.boards[boardOf(partnerOf(seat))]
  if (!match.isRunning(board) && !partner.outcome) return <div class="over-board" data-late={match.state.boards[board].outcome?.reason === 'mate'}><p>Your partner is still playing</p></div>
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
