import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { CALLS, type Call, type ErrorCode } from '../../shared/protocol'
import { boardOf, colorOf, opponentOf, otherBoard, partnerOf, teamOf, type Seat } from '../../shared/seats'
import { makeSquare, type PocketRole } from '../../shared/board'
import { play } from '../audio/sound'
import { Hand } from '../hand'
import { name, tabKey } from '../identity'
import { Link } from '../net/link'
import { go } from '../route'
import type { Layout, Rect } from '../scene/layout'
import type { Stage } from '../scene/Stage'
import { Session } from '../session'
import { change, settings } from '../settings'
import { tell } from './App'
import { EmoteGrid, Side, useScope } from './Chat'
import { CALL_NAMES, PIECE_NAMES } from './copy'
import { Lobby } from './Lobby'
import { Header, NameSheet } from './Header'
import { Icon, PieceIcon, px, Sheet, type IconName } from './parts'
import { Result } from './Result'
import { settingsOpen } from './Settings'
import { StageHost } from './StageHost'
import { Strip, type Panel } from './Strip'

const ERRORS: Record<ErrorCode, string> = { full: 'That room is full', kicked: 'The host removed you', missing: 'No room has that code', 'slow-down': 'Wait a moment before sending more' }

export function RoomScreen({ code }: { code: string }) {
  const [named, setNamed] = useState(Boolean(name.value))
  return named ? <Room code={code} /> : <NameGate code={code} onDone={() => setNamed(true)} />
}

function NameGate({ code, onDone }: { code: string; onDone: () => void }) {
  return <main class="page"><Header /><NameSheet onClose={() => { if (!name.value) go({ page: 'home' }) }} onDone={onDone} /><p class="waiting">Room {code}</p></main>
}

function Room({ code }: { code: string }) {
  const session = useMemo(() => new Session(), []), hand = useMemo(() => new Hand(session), [session])
  useEffect(() => {
    const events = { message: (message: Parameters<Session['receive']>[0]) => session.receive(message), status: (status: Session['status']['value']) => { session.status.value = status } }
    session.connect(new Link(code, () => ({ t: 'hello', key: tabKey(), name: name.value }), events))
    const off = session.on('error', error => {
      tell(ERRORS[error])
      if (error !== 'slow-down') go({ page: 'home' }, true)
    })
    if (import.meta.env.DEV) Object.assign(window, { session })
    return () => { off(); session.close() }
  }, [session])
  useSessionSounds(session)
  useWakeLock(session)

  const room = session.room.value, phase = room?.phase ?? 'lobby'
  return <main class="room" data-phase={phase}>
    <StageHost session={session} hand={hand} scene={phase === 'lobby' ? 'away' : 'play'}>
      {(stage, layout) => room && phase !== 'lobby' && layout?.partner && <Play session={session} hand={hand} stage={stage} layout={layout} />}
    </StageHost>
    {phase === 'lobby' && <div class="page">
      <Header onRename={next => session.send({ t: 'name', name: next })} />
      {room ? <Lobby session={session} /> : <p class="waiting">Joining the room</p>}
    </div>}
    {session.status.value === 'lost' && room && <div class="lost" role="status">Connection lost. Reconnecting</div>}
  </main>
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

type Open = 'chat' | 'emotes' | 'calls' | 'menu' | null

function Play({ session, hand, stage, layout }: { session: Session; hand: Hand; stage: Stage | null; layout: Layout }) {
  const front = session.focus.value, back = otherBoard(front), bottom = session.bottomSeat(front), rear = session.bottomSeat(back), docked = Boolean(layout.chat)
  const over = session.room.value!.phase === 'over', [open, setOpen] = useState<Open>(null)
  const [dismissed, dismiss] = useState(false)
  useEffect(() => { if (stage) stage.onAsk = role => session.send({ t: 'call', call: role }) }, [stage])
  useEffect(() => { if (!over) dismiss(false); setOpen(null) }, [over])
  const leave = () => go({ page: 'home' })
  const { partner } = layout
  const strips: [Panel, Seat, Rect][] = [
    ['front-top', opponentOf(bottom), layout.top!], ['front-bottom', bottom, layout.bottom!],
    ['back-top', opponentOf(rear), { ...partner!.top, x: 0, y: 0 }], ['back-bottom', rear, { ...partner!.bottom, x: 0, y: 0 }],
  ]
  return <>
    {strips.map(([panel, seat, place]) => <Strip key={`${panel}${seat}`} session={session} stage={stage} seat={seat} panel={panel} place={place} />)}
    {layout.chat && <div class="docked box" style={px(layout.chat)}><Side session={session} /></div>}
    <Countdown session={session} />
    <Waiting session={session} />
    {hand.choice.value && stage && <Promotion hand={hand} stage={stage} color={colorOf(session.seat.value!)} />}
    <Bar session={session} place={layout.bar!} open={open} setOpen={setOpen} docked={docked} onLeave={leave} />
    {open === 'chat' && <Sheet title="Table" kind="sheet-chat" onClose={() => setOpen(null)}><Side session={session} focus /></Sheet>}
    {over && !dismissed && <Result session={session} onLeave={leave} onClose={() => dismiss(true)} />}
    {over && dismissed && <button type="button" class="button result-return" data-solid onClick={() => dismiss(false)}>Result</button>}
  </>
}

/** A bar button that asks for a second press before it acts. */
function Sure({ label, sure, confirm, disabled, children, onDo }: { label: string; sure: string; confirm: boolean; disabled?: boolean; children: ComponentChildren; onDo: () => void }) {
  const [asked, ask] = useState(false)
  useEffect(() => {
    if (!asked) return
    const timer = setTimeout(() => ask(false), 3000)
    return () => clearTimeout(timer)
  }, [asked])
  return <button type="button" disabled={disabled} data-asked={asked} onClick={() => { if (confirm && !asked) return ask(true); ask(false); onDo() }}>{children}<span>{asked ? sure : label}</span></button>
}

function Bar({ session, place, open, setOpen, docked, onLeave }: { session: Session; place: Rect; open: Open; setOpen: (open: Open) => void; docked: boolean; onLeave: () => void }) {
  void session.version.value
  const seat = session.seat.value, { match } = session, { scope, silent } = useScope(session), playing = seat !== null && session.room.value!.phase === 'playing'
  const running = playing && match!.isRunning(boardOf(seat)), draws = match?.state.draws ?? [], offered = seat !== null && draws.includes(seat), theirs = seat !== null && draws.some(s => teamOf(s) !== teamOf(seat))
  const call = (value: Call) => { session.send({ t: 'call', call: value }); setOpen(null) }
  const Item = ({ name, label, icon }: { name: Exclude<Open, null>; label: string; icon: IconName }) =>
    <button type="button" data-unread={name === 'chat' && session.unread.value > 0} aria-expanded={open === name} onClick={() => setOpen(open === name ? null : name)}><Icon name={icon} /><span>{label}</span></button>
  return <div class="bar" data-solid style={px(place)}>
    {open === 'emotes' && <div class="pop"><EmoteGrid onPick={emote => { session.send({ t: 'emote', scope, emote }); setOpen(null) }} /></div>}
    {open === 'calls' && seat !== null && <div class="pop calls">
      <h3>Ask your partner for</h3>
      <div class="call-pieces">{(Object.keys(PIECE_NAMES) as PocketRole[]).map(role =>
        <button type="button" key={role} aria-label={`Ask for a ${PIECE_NAMES[role]}`} onClick={() => call(role)}><PieceIcon color={colorOf(seat)} role={role} /></button>)}</div>
      <h3>Tell your partner</h3>
      <div class="call-grid">{CALLS.map(value => <button type="button" key={value} onClick={() => call(value)}>{CALL_NAMES[value]}</button>)}</div>
    </div>}
    {open === 'menu' && <Menu session={session} onClose={() => setOpen(null)} onLeave={onLeave} />}
    {playing && session.room.value!.config.talk !== 'off' && <Item name="calls" label="Partner" icon="ask" />}
    {!silent && <Item name="emotes" label="Emote" icon="smile" />}
    {!docked && <Item name="chat" label="Chat" icon="chat" />}
    {running && <Sure label={offered ? 'Offered' : theirs ? 'Accept' : 'Draw'} sure="Sure?" confirm={!theirs} disabled={offered} onDo={() => session.send({ t: 'draw' })}><b class="half">½</b></Sure>}
    {running && <Sure label="Resign" sure="Sure?" confirm={settings.value.confirmResign} onDo={() => session.send({ t: 'resign' })}><Icon name="flag" /></Sure>}
    <Item name="menu" label="Menu" icon="menu" />
  </div>
}

function Menu({ session, onClose, onLeave }: { session: Session; onClose: () => void; onLeave: () => void }) {
  const seat = session.seat.value, muted = settings.value.volume === 0
  return <div class="pop menu">
    <button type="button" onClick={() => { session.focus.value = otherBoard(session.focus.value); onClose() }}>{seat === null ? 'Swap boards' : session.focus.value === boardOf(seat) ? 'Show my partner’s board large' : 'Back to my board'}</button>
    <button type="button" onClick={() => change({ volume: muted ? .8 : 0 })}>{muted ? 'Turn sound on' : 'Turn sound off'}</button>
    <button type="button" onClick={() => { settingsOpen.value = true; onClose() }}>Settings</button>
    <button type="button" onClick={onLeave}>Leave the room</button>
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

/** Shown when the player has no legal move and can only wait for a piece, or when a draw is offered. */
function Waiting({ session }: { session: Session }) {
  void session.version.value
  const seat = session.seat.value, { match } = session
  if (seat === null || !match || session.room.value?.phase !== 'playing' || session.focus.value !== boardOf(seat)) return null
  const board = boardOf(seat)
  if (match.canMove(seat, session.now()) && !match.boards[board].hasLegalMove(match.rules(board))) return <div class="over-board"><p>Waiting for a piece</p></div>
  const offer = match.state.draws.find(s => teamOf(s) !== teamOf(seat))
  if (offer !== undefined && !match.state.draws.includes(seat)) return <div class="over-board" data-solid>
    <p>{session.at(offer)?.name} offers a draw<button type="button" onClick={() => session.send({ t: 'draw' })}>Accept</button></p>
  </div>
  const partner = match.state.boards[boardOf(partnerOf(seat))]
  if (!match.isRunning(board) && !partner.outcome) return <div class="over-board"><p>Your partner is still playing</p></div>
  return null
}

function Promotion({ hand, stage, color }: { hand: Hand; stage: Stage; color: 'white' | 'black' }) {
  const { to, options } = hand.choice.value!, quad = stage.anchor(to), size = Math.max(52, Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y) * 1.1)
  const middle = (quad[0].x + quad[1].x) / 2, across = Math.min(options.length, 4) * size
  const left = Math.max(6, Math.min(middle - across / 2, window.innerWidth - across - 6))
  return <div class="promotion" data-solid role="dialog" aria-label="Promote to" style={{ left, top: quad[0].y + 4, '--cell': `${size}px`, width: across }}>
    {options.map(option => <button type="button" key={`${option.role}${option.donor}`} aria-label={PIECE_NAMES[option.role]} onClick={() => hand.choose(option)}>
      <PieceIcon color={color} role={option.role} />{option.donor !== null && <small>{makeSquare(option.donor)}</small>}
    </button>)}
  </div>
}
