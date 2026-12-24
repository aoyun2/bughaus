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
import { Header, NameSheet } from './Header'
import { Brilliant, Choices, Sheet } from './parts'
import { ClockPicker, Row, RuleList } from './Rules'
import { StageHost } from './StageHost'
import { Players } from './Strip'

type Recorded = [seat: Seat, uci: string, grade?: Grade]
/** Moves of a recorded game played before it is shown, so that pieces are already in play. */
const SKIPPED = 16

const table = (match: MatchState): RoomState =>
  ({ code: '', listed: false, auto: false, phase: 'playing', host: '', driver: null, people: [], config: match.config, match, wins: {}, line: [], streaks: {}, games: 0, series: [0, 0], champion: null })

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

const PAIRINGS = [[60, 0], [60, 1], [120, 1], [180, 0], [180, 2], [300, 0], [300, 3], [600, 0], [600, 5]] as const

/** Something to do once the player has a name. */
type Next = () => void

export function Home() {
  const { session, rooms, live } = useLobby(), [busy, setBusy] = useState<string | null>(null), [open, setOpen] = useState<'create' | 'join' | null>(null), [next, setNext] = useState<{ run: Next } | null>(null)
  /** Everyone at a table has a name, so ask for one before going there. */
  const named = (run: Next) => () => (name.value ? run() : setNext({ run }))
  const enter = (key: string, find: () => Promise<string>) => named(async () => {
    if (busy) return
    setBusy(key)
    try { go({ page: 'room', code: await find() }) } catch (error) { tell(error instanceof Refused ? error.message : 'Could not reach the server'); setBusy(null) }
  })
  const game = keptGame()
  return <main class="page">
    <Header />
    {game && <button type="button" class="button return" onClick={() => go({ page: 'room', code: game })}>Back to your game</button>}
    <div class="home">
      <section class="hero"><h1>Bughaus<Brilliant /></h1><p>2v2 chess. When you take a piece, your partner gets to play it.</p><div aria-hidden="true"><StageHost session={session} hand={null} scene="menu" quiet>{(stage, layout) => layout?.own && <Players session={session} stage={stage} layout={layout} />}</StageHost></div>
        {live && <button type="button" class="watch-live" aria-label="Watch this game" title="Watch this game" onClick={named(() => go({ page: 'room', code: live }))} />}
      </section>
      <section class="pairing">
        <h2>Quick pairing</h2>
        <div class="tiles">{PAIRINGS.map(([time, increment]) => {
          const clock = { time, increment, delay: 0 }, label = clockLabel(clock)
          return <button type="button" key={label} disabled={busy !== null} data-busy={busy === label} data-speed={speedName(clock).toLowerCase()} onClick={enter(label, () => quickRoom(time, increment))}><b>{label}</b><span>{speedName(clock)}</span></button>
        })}</div>
        <div class="pair">
          <button type="button" class="button" onClick={named(() => setOpen('create'))}>Create a room</button>
          <button type="button" class="button second" onClick={named(() => setOpen('join'))}>Join a room</button>
        </div>
      </section>
      <OpenRooms rooms={rooms} onEnter={code => named(() => go({ page: 'room', code }))()} />
    </div>
    {open === 'create' && <Create busy={busy !== null} onClose={() => setOpen(null)} onCreate={options => enter('create', () => hostRoom(options))()} />}
    {open === 'join' && <Join onClose={() => setOpen(null)} />}
    {next && <NameSheet onClose={() => setNext(null)} onDone={() => next.run()} />}
  </main>
}

function Create({ busy, onClose, onCreate }: { busy: boolean; onClose: () => void; onCreate: (options: { listed: boolean; config: MatchConfig }) => void }) {
  const [listed, setListed] = useState(false), [config, setConfig] = useState<MatchConfig>({ ...DEFAULT_CONFIG, time: 300 }), change = (patch: Partial<MatchConfig>) => setConfig(now => ({ ...now, ...patch }))
  return <Sheet title="Create a room" onClose={onClose}>
    <div class="sheet-body">
      <ClockPicker clock={config} onChange={change} />
      <Row name="Who can join" note={listed ? 'Listed on the home page' : 'Only people with the code or link'}>
        <Choices label="Who can join" value={listed} onChange={setListed} options={[{ value: false, label: 'Private' }, { value: true, label: 'Public' }]} />
      </Row>
      <RuleList config={config} onChange={change} />
    </div>
    <footer><button type="button" class="button" disabled={busy} onClick={() => onCreate({ listed, config })}>Create</button></footer>
  </Sheet>
}

/** The four boxes sit over one real input, so paste, autofill and phone keyboards work as usual. */
function Join({ onClose }: { onClose: () => void }) {
  const [value, setValue] = useState(''), [wrong, setWrong] = useState(false)
  const enter = async (text: string) => {
    // A pasted link counts too: its code is the last part.
    const raw = text.toUpperCase().trim().split('/').at(-1) ?? '', code = [...raw].filter(c => CODE_LETTERS.includes(c)).join('').slice(0, CODE_LENGTH)
    setValue(code)
    setWrong(false)
    if (!isCode(code)) return
    try {
      if (await roomExists(code)) return go({ page: 'room', code })
      setWrong(true)
    } catch { tell('Could not reach the server') }
  }
  return <Sheet title="Join a room" onClose={onClose}>
    <div class="sheet-body stack">
      <label class="cells" data-wrong={wrong}>
        <input value={value} onInput={event => enter(event.currentTarget.value)} aria-label="Room code" autocomplete="off" autocapitalize="characters" spellcheck={false} autofocus />
        {Array.from({ length: CODE_LENGTH }, (_, i) => <b key={i} data-next={i === value.length} aria-hidden="true">{value[i] ?? ''}</b>)}
      </label>
      <p class="hint" role="status">{wrong ? 'No room has that code.' : 'Enter the room’s four letters.'}</p>
    </div>
  </Sheet>
}

function OpenRooms({ rooms, onEnter }: { rooms: ListedRoom[] | null; onEnter: (code: string) => void }) {
  return <section class="lobby-list">
    <h2>Public rooms</h2>
    {rooms?.length ? <ul>{rooms.map(room => <li key={room.code}><button type="button" onClick={() => onEnter(room.code)}>
      <bdi>{room.host}</bdi><span>{clockLabel(room)} {room.custom ? 'Custom rules' : speedName(room)}</span>
      <em>{room.open && room.seated + room.bots < 4 ? `${room.seated + room.bots} of 4` : 'Watch'}</em>
    </button></li>)}</ul> : <p class="hint">{rooms ? 'There are no public rooms.' : ''}</p>}
  </section>
}
