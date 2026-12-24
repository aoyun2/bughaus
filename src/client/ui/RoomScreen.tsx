import { ArrowLeftRight, Ban, CirclePause, Crown, Ellipsis, Flag, Handshake, LogOut, MessageCircle, Repeat2, Settings, Siren, SmilePlus, Volume2, VolumeX, X, Zap } from 'lucide-preact'
import type { ComponentType } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { CALLS, type Call, type ErrorCode } from '../../shared/protocol'
import { boardOf, colorOf, opponentOf, otherBoard, partnerOf, teamOf } from '../../shared/seats'
import { makeSquare, type PocketRole } from '../../shared/board'
import { play } from '../audio/sound'
import { Hand } from '../hand'
import { name, rename, tabKey } from '../identity'
import { OnlineLink, PracticeLink } from '../net/link'
import { go } from '../route'
import type { Stage } from '../scene/Stage'
import { Session } from '../session'
import { change, settings } from '../settings'
import { tell } from './App'
import { Chat, EmoteGrid, useScope } from './Chat'
import { CALL_NAMES, PIECE_NAMES } from './copy'
import { Lobby } from './Lobby'
import { IconButton, PieceIcon, Sheet } from './parts'
import { Result } from './Result'
import { settingsOpen } from './Settings'
import { StageHost } from './StageHost'
import { Strip } from './Strip'

const ERRORS: Record<ErrorCode, string> = { full: 'That room is full', kicked: 'The host removed you', missing: 'No room has that code', 'slow-down': 'Wait a moment before sending more' }

export function RoomScreen({ code }: { code: string | null }) {
  const [named, setNamed] = useState(Boolean(name.value) || code === null)
  return named ? <Room code={code} /> : <NameGate onDone={() => setNamed(true)} />
}

function NameGate({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState('')
  const submit = (event: Event) => { event.preventDefault(); rename(value); if (name.value) onDone() }
  return <main class="gate"><form class="island" onSubmit={submit}>
    <input class="name-input" value={value} onInput={event => setValue(event.currentTarget.value)} maxLength={16} placeholder="Your name" aria-label="Your name" autocomplete="nickname" autofocus />
    <button type="submit" class="primary" data-confirm disabled={!value.trim()}>Join</button>
  </form></main>
}

function Room({ code }: { code: string | null }) {
  const session = useMemo(() => new Session(), []), hand = useMemo(() => new Hand(session), [session])
  useEffect(() => {
    const events = { message: (message: Parameters<Session['receive']>[0]) => session.receive(message), status: (status: Session['status']['value']) => { session.status.value = status } }
    session.connect(code ? new OnlineLink(code, () => ({ t: 'hello', key: tabKey(), name: name.value }), events) : new PracticeLink(name.value || 'You', events))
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
    <StageHost session={session} hand={hand} scene={phase === 'lobby' ? 'menu' : 'play'}>
      {(stage, layout) => room && phase !== 'lobby' && layout && <Play session={session} hand={hand} stage={stage} wide={layout.mode === 'wide'} docked={Boolean(layout.chat)} />}
    </StageHost>
    {phase === 'lobby' && <>
      <nav class="corner corner-left"><IconButton label="Leave" onClick={() => go({ page: 'home' })}><LogOut class="flip" /></IconButton></nav>
      <nav class="corner corner-right"><IconButton label="Settings" onClick={() => { settingsOpen.value = true }}><Settings /></IconButton></nav>
      <div class="island island-lobby">{room ? <Lobby session={session} /> : <p class="waiting"><i class="puck" />Joining</p>}</div>
      {room && !session.practice && <LobbyChat session={session} />}
    </>}
    {session.status.value === 'lost' && room && <div class="lost" role="status"><i class="puck" />Reconnecting</div>}
  </main>
}

function LobbyChat({ session }: { session: Session }) {
  const [open, setOpen] = useState(false)
  return <>
    <nav class="corner corner-chat"><IconButton label="Chat" onClick={() => setOpen(true)}><MessageCircle />{session.unread.value > 0 && <i class="unread" />}</IconButton></nav>
    {open && <Sheet label="Chat" kind="sheet-chat" onClose={() => setOpen(false)}><Chat session={session} focus /></Sheet>}
  </>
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

const CALL_ICONS: Record<(typeof CALLS)[number], ComponentType> = { go: Zap, sit: CirclePause, trade: Repeat2, hold: Ban, mating: Crown, danger: Siren }

function Play({ session, hand, stage, wide, docked }: { session: Session; hand: Hand; stage: Stage | null; wide: boolean; docked: boolean }) {
  const front = session.focus.value, back = otherBoard(front), bottom = session.bottomSeat(front), rear = session.bottomSeat(back)
  const over = session.room.value!.phase === 'over', [open, setOpen] = useState<'chat' | 'emotes' | 'calls' | 'more' | null>(null)
  const [dismissed, dismiss] = useState(false)
  useEffect(() => { if (stage) stage.onAsk = role => session.send({ t: 'call', call: role }) }, [stage])
  useEffect(() => { if (!over) dismiss(false); setOpen(null) }, [over])
  const leave = () => go({ page: 'home' })
  const rearStrips = <>
    <Strip key={`bt${opponentOf(rear)}`} session={session} stage={stage} seat={opponentOf(rear)} panel="back-top" />
    <Strip key={`bb${rear}`} session={session} stage={stage} seat={rear} panel="back-bottom" />
  </>
  return <>
    <Strip key={`ft${opponentOf(bottom)}`} session={session} stage={stage} seat={opponentOf(bottom)} panel="front-top" />
    <Strip key={`fb${bottom}`} session={session} stage={stage} seat={bottom} panel="front-bottom" />
    {wide ? rearStrips : <div class="side">{rearStrips}</div>}
    {docked && <div class="docked-chat panel"><Chat session={session} /></div>}
    <Countdown session={session} />
    <Waiting session={session} />
    {hand.choice.value && stage && <Promotion hand={hand} stage={stage} color={colorOf(session.seat.value!)} />}
    <Bar session={session} open={open} setOpen={setOpen} docked={docked} onLeave={leave} />
    {open === 'chat' && <Sheet label="Chat" kind="sheet-chat" onClose={() => setOpen(null)}><Chat session={session} focus /></Sheet>}
    {over && !dismissed && <div class="result-layer"><Result session={session} onLeave={leave} /><IconButton label="Look at the boards" class="icon-button result-close" onClick={() => dismiss(true)}><X /></IconButton></div>}
    {over && dismissed && <button type="button" class="primary result-return" data-solid onClick={() => dismiss(false)}>Result</button>}
  </>
}

function Bar({ session, open, setOpen, docked, onLeave }: {
  session: Session; open: string | null; setOpen: (open: 'chat' | 'emotes' | 'calls' | 'more' | null) => void; docked: boolean; onLeave: () => void
}) {
  const seat = session.seat.value, playing = session.room.value!.phase === 'playing', { scope, silent } = useScope(session)
  const toggle = (name: 'chat' | 'emotes' | 'calls' | 'more') => setOpen(open === name ? null : name)
  const call = (value: Call) => { session.send({ t: 'call', call: value }); setOpen(null) }
  const talkOff = session.room.value!.config.talk === 'off'
  return <div class="bar" data-solid>
    {open === 'emotes' && <div class="pop panel"><EmoteGrid onPick={emote => { session.send({ t: 'emote', scope, emote }); setOpen(null) }} /></div>}
    {open === 'calls' && seat !== null && <div class="pop panel">
      <div class="call-grid">{CALLS.map(value => { const Icon = CALL_ICONS[value]; return <button type="button" key={value} onClick={() => call(value)}><Icon />{CALL_NAMES[value]}</button> })}</div>
      <div class="call-pieces" role="group" aria-label="Ask for a piece">{(Object.keys(PIECE_NAMES) as PocketRole[]).map(role =>
        <button type="button" key={role} aria-label={`Ask for a ${PIECE_NAMES[role]}`} onClick={() => call(role)}><PieceIcon color={colorOf(seat)} role={role} /></button>)}</div>
    </div>}
    {open === 'more' && <More session={session} onClose={() => setOpen(null)} onLeave={onLeave} />}
    {seat !== null && playing && !talkOff && <IconButton label="Tell your partner" aria-expanded={open === 'calls'} onClick={() => toggle('calls')}><Zap /></IconButton>}
    {!silent && <IconButton label="Emotes" aria-expanded={open === 'emotes'} onClick={() => toggle('emotes')}><SmilePlus /></IconButton>}
    {!docked && <IconButton label="Chat" onClick={() => toggle('chat')}><MessageCircle />{session.unread.value > 0 && <i class="unread" />}</IconButton>}
    <IconButton label="Swap boards" onClick={() => { session.focus.value = otherBoard(session.focus.value) }}><ArrowLeftRight /></IconButton>
    <IconButton label="More" aria-expanded={open === 'more'} onClick={() => toggle('more')}><Ellipsis /></IconButton>
  </div>
}

function More({ session, onClose, onLeave }: { session: Session; onClose: () => void; onLeave: () => void }) {
  void session.version.value
  const [sure, setSure] = useState(false), seat = session.seat.value, { match } = session
  const playing = seat !== null && session.room.value!.phase === 'playing' && match?.isRunning(boardOf(seat))
  const draws = match?.state.draws ?? [], offered = seat !== null && draws.includes(seat), theirs = seat !== null && draws.some(s => teamOf(s) !== teamOf(seat))
  const resign = () => {
    if (settings.value.confirmResign && !sure) return setSure(true)
    session.send({ t: 'resign' })
    onClose()
  }
  const muted = settings.value.volume === 0
  return <div class="pop panel menu">
    {playing && <button type="button" data-danger={sure} onClick={resign}><Flag />{sure ? 'Tap again to resign' : 'Resign'}</button>}
    {playing && <button type="button" disabled={offered} onClick={() => { session.send({ t: 'draw' }); onClose() }}><Handshake />{offered ? 'Draw offered' : theirs ? 'Accept draw' : 'Offer draw'}</button>}
    <button type="button" onClick={() => change({ volume: muted ? .8 : 0 })}>{muted ? <VolumeX /> : <Volume2 />}{muted ? 'Sound on' : 'Sound off'}</button>
    <button type="button" onClick={() => { settingsOpen.value = true; onClose() }}><Settings />Settings</button>
    <button type="button" onClick={onLeave}><LogOut />Leave</button>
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
  if (match.canMove(seat, session.now()) && !match.boards[board].hasLegalMove(match.rules(board))) return <div class="over-board"><span class="panel">Waiting for a piece</span></div>
  const offer = match.state.draws.find(s => teamOf(s) !== teamOf(seat))
  if (offer !== undefined && !match.state.draws.includes(seat)) return <div class="over-board" data-solid>
    <span class="panel">{session.at(offer)?.name} offers a draw<button type="button" class="chip" onClick={() => session.send({ t: 'draw' })}>Accept</button></span>
  </div>
  const partner = match.state.boards[boardOf(partnerOf(seat))]
  if (!match.isRunning(board) && !partner.outcome) return <div class="over-board"><span class="panel">Your partner is still playing</span></div>
  return null
}

function Promotion({ hand, stage, color }: { hand: Hand; stage: Stage; color: 'white' | 'black' }) {
  const { to, options } = hand.choice.value!, quad = stage.anchor(to), size = Math.max(52, Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y) * 1.1)
  const middle = (quad[0].x + quad[1].x) / 2, across = Math.min(options.length, 4) * size
  const left = Math.max(6, Math.min(middle - across / 2, window.innerWidth - across - 6))
  return <div class="promotion panel" data-solid role="dialog" aria-label="Promote to" style={{ left, top: quad[0].y + 4, '--cell': `${size}px`, width: across + 8 }}>
    {options.map(option => <button type="button" key={`${option.role}${option.donor}`} aria-label={PIECE_NAMES[option.role]} onClick={() => hand.choose(option)}>
      <PieceIcon color={color} role={option.role} />{option.donor !== null && <small>{makeSquare(option.donor)}</small>}
    </button>)}
  </div>
}
