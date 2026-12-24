import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { clockLabel, DEFAULT_CONFIG, speedName, type MatchConfig } from '../../shared/config'
import { Match, type MatchState } from '../../shared/match'
import { CODE_LENGTH, CODE_LETTERS, isCode, type ListedRoom, type RoomState } from '../../shared/protocol'
import { boardOf, type Seat } from '../../shared/seats'
import type { Grade } from '../engine/grade'
import { keptGame, name } from '../identity'
import { Refused, hostRoom, watchLobby, quickRoom, roomExists } from '../net/link'
import { go } from '../route'
import { Session } from '../session'
import { tell } from './App'
import recorded from './games.json'
import { NameForm, NameSheet } from './Name'
import { Brilliant, Icon, Sheet, Switch } from './parts'
import { ClockPicker, Row, RuleList } from './Rules'
import { SettingsButton } from './Settings'
import { StageHost } from './StageHost'
import { Players } from './Strip'

type Recorded = [seat: Seat, uci: string, grade?: Grade]
/** Moves of a recorded game played before it is shown, so that pieces are already in play. */
const SKIPPED = 16

const table = (match: MatchState): RoomState =>
  ({ code: '', listed: false, auto: false, phase: 'playing', host: '', people: [], config: match.config, match, wins: {}, line: [], streaks: {}, games: 0, series: [0, 0], champion: null })

/** Plays recorded engine games one after another. Returns a function that stops. */
function playRecorded(session: Session) {
  let timer = 0, game = Math.floor(Math.random() * recorded.length), at = 0
  const begin = () => {
    const match = Match.create({ ...DEFAULT_CONFIG, time: 3600, grading: false }, Date.now() - 1000)
    game = (game + 1) % recorded.length
    for (at = 0; at < SKIPPED; at++) match.play((recorded[game] as Recorded[])[at][0], { uci: (recorded[game] as Recorded[])[at][1] }, Date.now())
    session.receive({ t: 'room', you: '', now: Date.now(), room: table(match.state) })
  }
  const step = () => {
    const moves = recorded[game] as Recorded[], done = at >= moves.length, last = at === moves.length - 1
    timer = window.setTimeout(step, last ? 5000 : 650 + Math.random() * 900)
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

/** The public rooms, and a session that follows the game being played in one of them, or a recorded one when there is none. */
function useLobby() {
  const session = useMemo(() => new Session(), []), [rooms, setRooms] = useState<ListedRoom[] | null>(null), [live, setLive] = useState<string | null>(null)
  useEffect(() => {
    let stopRecorded: (() => void) | null = playRecorded(session)
    const stop = watchLobby(message => {
      if (message.t === 'rooms') return setRooms(message.rooms)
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
    })
    return () => { stop(); stopRecorded?.(); session.close() }
  }, [session])
  return { session, rooms, live }
}

const PAIRINGS = [['Bullet', [60, 0], [60, 1], [120, 1]], ['Blitz', [180, 0], [180, 2], [300, 0]], ['Rapid', [600, 0], [600, 5], [900, 10]]] as const

/** The name of the site over a game on both boards. */
const Splash = ({ session, children }: { session: Session; children?: ComponentChildren }) => <section class="splash">
  <h1 aria-label="Bughaus">Bug<em>haus<Brilliant /></em></h1>
  <p>Bughouse chess for two teams of two. Pieces you capture go to your partner. <a href="/rules">Rules</a></p>
  <StageHost session={session} hand={null} scene="menu" quiet>{(stage, layout) => layout?.own && <Players session={session} stage={stage} layout={layout} />}</StageHost>
  {children}
</section>

/** For someone who opened a link to a room and has no name yet. */
export function Arrival({ onDone }: { onDone: () => void }) {
  const { session } = useLobby()
  return <main class="home"><Splash session={session} /><section class="play"><div class="panel"><h2>Your name</h2><NameForm action="Join" onDone={onDone} /></div></section></main>
}

/** What to do once the player has a name, and the word for it. */
interface Next { action: string; run: () => void }

export function Home() {
  const { session, rooms, live } = useLobby(), [busy, setBusy] = useState<string | null>(null), [creating, create] = useState(false), [next, setNext] = useState<Next | null>(null)
  /** The first time, asks for a name on the way in. */
  const named = (action: string, run: () => void) => (name.value ? run() : setNext({ action, run }))
  const enter = async (key: string, find: () => Promise<string>) => {
    if (busy) return
    setBusy(key)
    try { go({ page: 'room', code: await find() }) } catch (error) { tell(error instanceof Refused ? error.message : 'Could not reach the server'); setBusy(null) }
  }
  const visit = (code: string) => go({ page: 'room', code }), game = keptGame()
  return <main class="home">
    <Splash session={session}>{live && <button type="button" class="button watch-live" onClick={() => named('Watch', () => visit(live))}><Icon name="eye" />Watch</button>}</Splash>
    <SettingsButton />
    <section class="play">
      {game && <button type="button" class="button main return" onClick={() => visit(game)}>Return to your game</button>}
      <h2>Quick pairing</h2>
      <div class="pairing">{PAIRINGS.map(([speed, ...clocks]) => <div key={speed} role="group" aria-label={speed}>
        <h3>{speed}</h3>
        {clocks.map(([time, increment]) => {
          const label = clockLabel({ time, increment, delay: 0 })
          return <button type="button" key={label} disabled={busy !== null} data-busy={busy === label} onClick={() => named('Play', () => void enter(label, () => quickRoom(time, increment)))}>{label}</button>
        })}
      </div>)}</div>
      <div class="pair">
        <button type="button" class="button main" onClick={() => create(true)}>Create a room</button>
        <CodeField onEnter={code => named('Join', () => visit(code))} />
      </div>
      {rooms && rooms.length > 0 && <OpenRooms rooms={rooms} onEnter={code => named('Join', () => visit(code))} />}
    </section>
    {creating && <Create busy={busy !== null} onClose={() => create(false)} onCreate={options => { create(false); named('Create', () => void enter('create', () => hostRoom(options))) }} />}
    {next && <NameSheet action={next.action} onClose={() => setNext(null)} onDone={() => { setNext(null); next.run() }} />}
  </main>
}

function Create({ busy, onClose, onCreate }: { busy: boolean; onClose: () => void; onCreate: (options: { listed: boolean; config: MatchConfig }) => void }) {
  const [listed, setListed] = useState(false), [config, setConfig] = useState<MatchConfig>({ ...DEFAULT_CONFIG, time: 300 }), change = (patch: Partial<MatchConfig>) => setConfig(now => ({ ...now, ...patch }))
  return <Sheet title="Create a room" onClose={onClose}>
    <div class="sheet-body">
      <ClockPicker clock={config} onChange={change} />
      <Row name="Public" note="Anyone can join from the home page"><Switch label="Public" value={listed} onChange={setListed} /></Row>
      <RuleList config={config} onChange={change} />
    </div>
    <footer><button type="button" class="button main" disabled={busy} onClick={() => onCreate({ listed, config })}>Create</button></footer>
  </Sheet>
}

/** Takes a room code, or a pasted link, and goes there once the room is known to exist. */
function CodeField({ onEnter }: { onEnter: (code: string) => void }) {
  const [value, setValue] = useState(''), [wrong, setWrong] = useState(false)
  const enter = async (text: string) => {
    // The last part of a link is its code.
    const raw = text.toUpperCase().trim().split('/').at(-1) ?? '', code = [...raw].filter(c => CODE_LETTERS.includes(c)).join('').slice(0, CODE_LENGTH)
    setValue(code)
    setWrong(false)
    if (!isCode(code)) return
    try {
      if (await roomExists(code)) return onEnter(code)
      setWrong(true)
      tell('No room has that code')
    } catch { tell('Could not reach the server') }
  }
  return <form class="code" data-wrong={wrong} onSubmit={event => { event.preventDefault(); void enter(value) }}>
    <input value={value} onInput={event => enter(event.currentTarget.value)} placeholder="Room code" aria-label="Room code" aria-invalid={wrong} autocomplete="off" autocapitalize="characters" spellcheck={false} enterkeyhint="go" />
    <button type="submit" disabled={!isCode(value)}>Join</button>
  </form>
}

function OpenRooms({ rooms, onEnter }: { rooms: ListedRoom[]; onEnter: (code: string) => void }) {
  return <section class="lobby-list">
    <h2>Public rooms</h2>
    <ul>{rooms.map(room => <li key={room.code}><button type="button" onClick={() => onEnter(room.code)}>
      <bdi>{room.host}</bdi><span>{clockLabel(room)} {room.custom ? 'Custom rules' : speedName(room)}</span>
      <em>{room.open && room.seated < 4 ? `${room.seated} of 4` : 'Watch'}</em>
    </button></li>)}</ul>
  </section>
}
