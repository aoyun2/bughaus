import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { clockLabel, DEFAULT_CONFIG, speedName, VARIANT_NAMES } from '../../shared/config'
import { Match, type MatchState } from '../../shared/match'
import { CODE_LENGTH, CODE_LETTERS, isCode, newFace, ROWS_MAX, unpackFaces, type Emote, type LobbyMessage, type Guest, type ListedRoom, type RoomState } from '../../shared/protocol'
import { boardOf, opponentOf, seatsFor, teamOf, type Seat } from '../../shared/seats'
import type { Grade } from '../engine/grade'
import { face, keepTeams, forgetGame, keptGame, keptTeams, name, playerKey } from '../identity'
import { Refused, hostRoom, watchLobby, quickRoom, findRoom } from '../net/link'
import { go, way } from '../route'
import type { Layout, Rect } from '../scene/layout'
import { Session } from '../session'
import { tell } from './App'
import recorded from './games.json'
import { LOOKS, Part, Portrait, prepare, type Look } from './Critter'
import { Crowd } from './Crowd'
import { Acting, EMOTE_FOR } from './Emote'
import { Maker } from './Player'
import { Brilliant, Choices, Icon, Name, Sheet } from './parts'
import { SettingsButton } from './Settings'
import { StageHost } from './StageHost'
import { Players } from './Strip'

type Recorded = [seat: Seat, uci: string, grade?: Grade]
/** Moves of a recorded game played before it is shown. What is shown starts shortly before the first brilliant move of its last 45 moves and ends with mate. */
const skipped = (moves: Recorded[]) => moves.findIndex(([, , grade], i) => i >= moves.length - 45 && grade === 'brilliant') - 5

const table = (match: MatchState): RoomState =>
  ({ code: '', listed: false, auto: false, phase: 'playing', host: '', people: [], config: match.config, match, played: [], ready: [], wins: {}, line: [], streaks: {}, games: 0, series: [0, 0], champion: null })

/** Plays recorded engine games one after another. Returns a function that stops. */
function playRecorded(session: Session) {
  let timer = 0, game = Math.floor(Math.random() * recorded.length), at = 0
  const begin = () => {
    const match = Match.create({ ...DEFAULT_CONFIG, time: 3600, grading: false }, Date.now() - 1000)
    game = (game + 1) % recorded.length
    const moves = recorded[game] as Recorded[], start = skipped(moves)
    for (at = 0; at < start; at++) match.play(moves[at][0], { uci: moves[at][1] }, Date.now())
    session.receive({ t: 'room', you: '', now: Date.now(), room: table(match.state) })
  }
  const step = () => {
    const moves = recorded[game] as Recorded[], done = at >= moves.length, last = at === moves.length - 1
    // A move with an effect is given time to show it.
    timer = window.setTimeout(step, last ? 5000 : moves[at]?.[2] ? 2600 : 650 + Math.random() * 900)
    if (document.hidden) return
    if (done) return begin()
    const [seat, uci, grade] = moves[at++], board = session.match!.state.boards[boardOf(seat)]
    const stop = session.on('move', ({ event }) => { if (grade) session.emit('grade', { event, grade }) })
    session.receive({ t: 'move', seat, ply: board.moves.length + 1, move: { uci }, at: Date.now(), credit: 0, clock: 0 })
    stop()
  }
  begin()
  timer = window.setTimeout(step, 1200)
  return () => clearTimeout(timer)
}

type Here = Extract<LobbyMessage, { t: 'here' }>

/** The public rooms, who is on the site, and a session that follows the game being played in one of them, or a recorded one when there is none. */
function useLobby() {
  const session = useMemo(() => new Session(), []), [rooms, setRooms] = useState<ListedRoom[] | null>(null), [live, setLive] = useState<string | null>(null), [here, setHere] = useState<Here | null>(null), lobby = useRef<ReturnType<typeof watchLobby>>(null)
  useEffect(() => {
    let stopRecorded: (() => void) | null = playRecorded(session)
    lobby.current = watchLobby(message => {
      if (message.t === 'rooms') return setRooms(message.rooms)
      if (message.t === 'here') return setHere(message)
      const news = message.message
      if (!news) { setLive(null); stopRecorded ??= playRecorded(session); return }
      stopRecorded?.()
      stopRecorded = null
      if (news.t === 'room') {
        setLive(news.room.code)
        // This page does not load the engine, so it rates nothing.
        news.room.config.grading = false
        if (news.room.match) news.room.match.config.grading = false
      }
      session.receive(news)
    }, () => ({ key: playerKey(), name: name.value, face: face.value }))
    return () => { lobby.current!.stop(); stopRecorded?.(); session.close() }
  }, [session])
  useEffect(() => lobby.current?.introduce(), [name.value, face.value])
  return { session, rooms, live, here }
}

const PAIRINGS = [['Bullet', [60, 0], [60, 1], [120, 1]], ['Blitz', [180, 0], [180, 2], [300, 0]], ['Rapid', [600, 0], [600, 5], [900, 10]]] as const

/** Letters that hop when the pointer passes over them. */
const Letters = ({ of }: { of: string }) => <>{[...of].map((letter, i) => <span key={i} class="letter" aria-hidden="true" onPointerEnter={event => event.currentTarget.animate([{ transform: 'scale(1.12,.82)' }, { transform: `translateY(-16%) rotate(${i % 2 ? 7 : -7}deg)`, offset: .4 }, { transform: 'scale(1.1,.88)', offset: .75 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' })}>{letter}</span>)}</>

/** How long a character keeps a face, and an emote stays, in ms. */
const FACE_FOR = 1500
type Reaction = { look: Look; mood?: 'won'; emote?: Emote; key: number }

/** As many of the crowd as leave enough other looks for the players of a recorded game. */
const APART = 60
/** Players for a recorded game, who look like nobody else on the page. */
const drawPlayers = (crowd: number[]) => seatsFor(3).reduce<number[]>((drawn, _) => [...drawn, newFace([face.value, ...crowd.slice(0, APART), ...drawn])], [])
/** Those of the first game. They are drawn before the page is shown, so that it appears in one go, unless that takes too long. */
const OPENERS = drawPlayers([])
export const prepareHome = () => Promise.race([prepare([face.value, ...OPENERS]), new Promise(done => setTimeout(done, 1500))])

/** The players of the game on the home page. They stand at their ends of the boards and react to what is taken. */
function Seated({ session, layout, crowd }: { session: Session; layout: Layout; crowd: number[] | null }) {
  const [game, next] = useState(0), strangers = useMemo(() => (game ? drawPlayers(crowd ?? []) : OPENERS), [game]), [acting, act] = useState<Partial<Record<Seat, Reaction>>>({})
  useEffect(() => {
    let key = 0
    const timers = new Set<number>()
    const show = (seat: Seat, look: Look, more: Partial<Reaction> = {}) => {
      const mine = ++key
      act(now => ({ ...now, [seat]: { look, key: mine, ...more } }))
      const timer = window.setTimeout(() => { timers.delete(timer); act(now => (now[seat]?.key === mine ? { ...now, [seat]: undefined } : now)) }, more.emote ? EMOTE_FOR : FACE_FOR)
      timers.add(timer)
    }
    const stop = session.on('move', ({ event: { seat, captured, to } }) => {
      const outcome = session.match?.outcome
      if (outcome && outcome.winner !== null) { for (const one of seatsFor(2)) show(one, teamOf(one) === outcome.winner ? LOOKS.laughing : LOOKS.bawling, teamOf(one) === outcome.winner ? { mood: 'won' } : {}); return }
      if (!captured) return
      const great = captured.role === 'queen' || captured.role === 'rook'
      show(seat, LOOKS.smug, { mood: 'won', emote: great ? BOASTS[Math.floor(Math.random() * BOASTS.length)] : undefined })
      show(opponentOf(seat), great ? LOOKS.hurt : LOOKS.scared)
      for (const mate of to?.seats ?? []) show(mate, LOOKS.fine)
    })
    const again = session.on('reset', () => next(n => n + 1))
    return () => { stop(); again(); for (const timer of timers) clearTimeout(timer) }
  }, [session])
  void session.version.value
  const front = session.focus.value, bottom = session.bottomSeat(front), rear = session.bottomSeat(front === 0 ? 1 : 0), [partner] = layout.others, column = layout.own!.board.size / 8
  const places: [seat: Seat, row: Rect, down: number][] = [[opponentOf(bottom), layout.own!.top, .9], [bottom, layout.own!.bottom, 1.25], [opponentOf(rear), partner.top, .9], [rear, partner.bottom, 1.25]]
  return <>{places.map(([seat, row, down]) => {
    const now = acting[seat], face = session.player(seat)?.face ?? strangers[seat]
    return <div key={seat} class="seated" data-far={row === layout.own!.top || row === partner.top} data-stand={`${row.x + column * 6.55},${row.y + row.height * down},${column * 2.3}`}><div>
      <Acting sent={now?.emote ? { key: now.key, emote: now.emote, face, other: (one => session.player(one)?.face ?? strangers[one])(seatsFor(2).filter(one => one !== seat)[now.key % 3]) } : null}><Portrait face={face} look={now?.look} mood={now?.mood} /></Acting>
    </div></div>
  })}</>
}
const BOASTS: Emote[] = ['haw', 'ez', 'sixseven']

/** The name of the site over a game on both boards. */
const Splash = ({ session, crowd, children }: { session: Session; /** The characters of everyone on the page, once they are known. */ crowd: number[] | null; children?: ComponentChildren }) => <section class="splash">
  <h1 aria-label="Bughaus"><Letters of="Bug" /><em><Letters of="haus" /><Brilliant /></em></h1>
  <p><span>Bughouse chess, 2v2 or 3v3. </span><span>When you take a piece, it goes to your partner. </span><a href="/rules">Rules</a></p>
  <StageHost session={session} hand={null} scene="menu" quiet>{(stage, layout) => layout?.own && <><Players session={session} stage={stage} layout={layout} /><Seated session={session} layout={layout} crowd={crowd} /></>}</StageHost>
  {children}
</section>

/** The player stands in front of everyone else. */
const ownFirst = (people: Guest[]) => { const mine = people.findIndex(p => p.name === name.value && p.face === face.value); return mine < 0 ? people : [people[mine], ...people.filter((_, i) => i !== mine)] }

const Mode = ({ speed }: { speed: string }) => <svg class="mode" viewBox="0 0 40 40" aria-hidden="true"><Part name={`mode-${speed.toLowerCase()}`} /></svg>

/** The room of the game this person has left and can go back to. It is asked for again and again, because the game can end without them. */
function useOwnGame() {
  const [game, found] = useState<string | null>(null)
  useEffect(() => {
    let ended = false
    const ask = async () => {
      const code = keptGame()
      if (!code) return found(null)
      try {
        const { exists, playing } = await findRoom(code)
        if (ended || exists === undefined) return
        if (!playing) forgetGame(code)
        found(playing ? code : null)
      } catch { /* The server cannot be reached. What was known stays. */ }
    }
    const seen = () => { if (!document.hidden) void ask() }
    const timer = setInterval(seen, 10_000)
    void ask()
    document.addEventListener('visibilitychange', seen); addEventListener('pageshow', seen)
    return () => { ended = true; clearInterval(timer); document.removeEventListener('visibilitychange', seen); removeEventListener('pageshow', seen) }
  }, [])
  return game
}

export function Home() {
  const { session, rooms, live, here } = useLobby(), [busy, setBusy] = useState<string | null>(null), [boards, setBoards] = useState(keptTeams), [making, setMaking] = useState(!name.value), [browsing, browse] = useState(false), [chosen, choose] = useState('Blitz')
  const enter = async (key: string, find: () => Promise<string>) => {
    if (busy) return
    setBusy(key)
    try { go({ page: 'room', code: await find() }) } catch (error) { tell(error instanceof Refused ? error.message : 'Can’t reach the server'); setBusy(null) }
  }
  /** Everyone makes their piece first. The play options are next to it, and their piece in the corner leads back. */
  const make = (now: boolean) => { way.last = now ? 'back' : 'on'; setMaking(now) }
  const visit = (code: string) => go({ page: 'room', code }), game = useOwnGame()
  return <main class="home" data-making={making ? (name.value ? 'again' : 'first') : undefined}>
    <Splash session={session} crowd={here && [...here.people.map(p => p.face), ...unpackFaces(here.more)]}>{live && <button type="button" class="button watch-live" onClick={() => visit(live)}><Icon name="eye" />Watch</button>}</Splash>
    <div class="corner">{!making && <button type="button" class="round me" aria-label="Your piece" onClick={() => make(true)}><Portrait face={face.value} /><span><Name>{name.value}</Name></span></button>}<SettingsButton /></div>
    <section class="play" key={String(making)} data-way={way.last}>
      {making ? <>
        <Maker action={name.value ? 'Save' : 'Next'} onDone={() => make(false)} onBack={name.value ? () => make(false) : undefined} />
      </> : <>
      {game && <button type="button" class="button main return" onClick={() => visit(game)}><Icon name="play" />Return to your game</button>}
      <section class="quick-play" aria-label="Quick play">
      <div class="quick-head"><div><h2>Quick play</h2>{rooms && rooms.length > 0 && <button type="button" class="open-rooms" onClick={() => browse(true)}>Public rooms <b>{rooms.length}{rooms.length === ROWS_MAX && '+'}</b></button>}</div><Choices label="Teams" value={boards} onChange={value => { setBoards(value); keepTeams(value) }} options={[{ value: 2, label: '2v2' }, { value: 3, label: '3v3' }]} /></div>
      {/* A phone shows the clocks of one speed at a time, and leaves the height to the boards. */}
      <div class="speeds"><Choices label="Speed" value={chosen} onChange={choose} options={PAIRINGS.map(([speed]) => ({ value: speed as string, label: <><Mode speed={speed} />{speed}</> }))} /></div>
      <div class="pairing">{PAIRINGS.map(([speed, ...clocks]) => <div key={speed} role="group" aria-label={speed} data-chosen={speed === chosen}>
        <h3><Mode speed={speed} />{speed}</h3>
        {clocks.map(([time, increment]) => {
          const label = clockLabel({ time, increment, delay: 0 })
          return <button type="button" key={label} disabled={busy !== null} data-busy={busy === label} onClick={() => void enter(label, () => quickRoom(time, increment, boards))}>{label}</button>
        })}
      </div>)}</div>
      </section>
      <div class="friends">
        <button type="button" class="button main" disabled={busy !== null} onClick={() => void enter('create', () => hostRoom({ listed: false, config: { ...DEFAULT_CONFIG, boards, time: 300 } }))}><Icon name="friends" />Play with friends</button>
        <CodeField onEnter={code => visit(code)} />
      </div>
      </>}
      <div class="now"><p role="status">{here && <b>{here.total} online</b>}</p></div>
    </section>
    {here && <Crowd people={ownFirst(here.people)} more={here.more} />}
    {browsing && rooms && <OpenRooms rooms={rooms} onEnter={code => visit(code)} onClose={() => browse(false)} />}
  </main>
}

/** Takes a room code, or a pasted link, and goes there once the room is known to exist. */
function CodeField({ onEnter }: { onEnter: (code: string) => void }) {
  const [value, setValue] = useState(''), [wrong, setWrong] = useState(false)
  const enter = async (input: HTMLInputElement) => {
    // The last part of a link is its code.
    const raw = input.value.toUpperCase().trim().split('/').at(-1) ?? '', code = [...raw].filter(c => CODE_LETTERS.includes(c)).join('').slice(0, CODE_LENGTH)
    input.value = code
    if (code === value) return
    setValue(code)
    setWrong(false)
    if (!isCode(code)) return
    try {
      if ((await findRoom(code)).exists) return onEnter(code)
      setWrong(true)
      tell('That room doesn’t exist')
    } catch { tell('Can’t reach the server') }
  }
  /** A letter that has no place in a code never shows up. A whole link can still be pasted. */
  const check = (event: InputEvent) => {
    const { value: now, selectionStart, selectionEnd } = event.currentTarget as HTMLInputElement, typed = event.data
    if (typed?.length === 1 && (!CODE_LETTERS.includes(typed.toUpperCase()) || (now.length >= CODE_LENGTH && selectionStart === selectionEnd))) event.preventDefault()
  }
  return <form class="code" data-wrong={wrong} onSubmit={event => event.preventDefault()}>
    <input value={value} onBeforeInput={check} onInput={event => void enter(event.currentTarget)} placeholder="Room code" aria-label="Room code" aria-invalid={wrong} autocomplete="off" autocapitalize="characters" spellcheck={false} enterkeyhint="go" />
  </form>
}

/** The public rooms, each with its players and the seats that are free. */
function OpenRooms({ rooms, onEnter, onClose }: { rooms: ListedRoom[]; onEnter: (code: string) => void; onClose: () => void }) {
  // The first rows are there at once, and the others follow a few at a time.
  const [drawn, setDrawn] = useState(8)
  useEffect(() => {
    if (drawn >= rooms.length) return
    const next = setTimeout(() => setDrawn(drawn + 4), 30)
    return () => clearTimeout(next)
  }, [drawn, rooms.length])
  return <Sheet title="Public rooms" onClose={onClose}><div class="sheet-body lobby-list">
    <ul>{rooms.slice(0, drawn).map(room => <li key={room.code}><button type="button" onClick={() => onEnter(room.code)}>
      <span class="seats" data-many={room.boards * 2} aria-label={`${room.seated} of ${room.boards * 2} players`}>{seatsFor(room.boards).map(i => <Portrait key={i} small face={room.faces[i] ?? i} shadow={i >= room.faces.length} />)}</span>
      <span class="listed"><Name>{room.host}</Name><small>{room.boards === 3 && '3v3, '}{clockLabel(room)} {room.variant !== 'standard' ? VARIANT_NAMES[room.variant] : room.custom ? 'Custom rules' : speedName(room)}</small></span>
      {room.watching > 0 && <span class="watching" aria-label={`Spectators: ${room.watching}`}><Icon name="eye" />{room.watching}</span>}
      <b>{room.open && room.seated < room.boards * 2 ? 'Join' : 'Watch'}</b>
    </button></li>)}</ul>
  </div></Sheet>
}
