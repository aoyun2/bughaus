import { useEffect, useMemo, useState } from 'preact/hooks'
import { clockLabel, DEFAULT_CONFIG, speedName, type MatchConfig } from '../../shared/config'
import { Match } from '../../shared/match'
import { CODE_LENGTH, CODE_LETTERS, isCode, type ListedRoom } from '../../shared/protocol'
import type { Seat } from '../../shared/seats'
import { name } from '../identity'
import { hostRoom, listRooms, quickRoom, roomExists } from '../net/link'
import { go } from '../route'
import { Session } from '../session'
import { tell } from './App'
import demo from './demo.json'
import { Header, NameSheet } from './Header'
import { Brilliant, Choices, Sheet } from './parts'
import { ClockPicker, Row, RuleList } from './Rules'
import { StageHost } from './StageHost'

/** Replays an engine game on the boards behind the menu. */
function useDemo(): Session {
  const session = useMemo(() => new Session(), [])
  useEffect(() => {
    let timer = 0, at = 0
    const begin = () => {
      const { state } = Match.create({ ...DEFAULT_CONFIG, time: 3600, grading: false }, Date.now() - 1000)
      at = 0
      session.receive({
        t: 'room', you: '', now: Date.now(),
        room: { code: '', listed: false, auto: false, phase: 'playing', host: '', driver: null, people: [], config: state.config, match: state, wins: {}, games: 0, series: [0, 0], champion: null },
      })
    }
    const step = () => {
      timer = window.setTimeout(step, at >= demo.length ? 5000 : 900)
      if (document.hidden) return
      if (at >= demo.length) return begin()
      const [seat, uci] = demo[at++] as [Seat, string], board = session.match!.state.boards[seat < 2 ? 0 : 1]
      session.receive({ t: 'move', seat, ply: board.moves.length + 1, move: { uci }, at: Date.now(), credit: 0 })
    }
    begin()
    timer = window.setTimeout(step, 1400)
    return () => { clearTimeout(timer); session.close() }
  }, [session])
  return session
}

const PAIRINGS = [[60, 0], [60, 1], [120, 1], [180, 0], [180, 2], [300, 0], [300, 3], [600, 0], [600, 5]] as const

/** Something to do once the player has a name. */
type Next = () => void

export function Home() {
  const session = useDemo(), [busy, setBusy] = useState<string | null>(null), [open, setOpen] = useState<'create' | 'join' | null>(null), [next, setNext] = useState<{ run: Next } | null>(null)
  /** Everyone at a table has a name, so ask for one before going there. */
  const named = (run: Next) => () => (name.value ? run() : setNext({ run }))
  const enter = (key: string, find: () => Promise<string>) => named(async () => {
    if (busy) return
    setBusy(key)
    try { go({ page: 'room', code: await find() }) } catch { tell('Could not reach the server'); setBusy(null) }
  })
  return <main class="page">
    <Header big />
    <div class="home">
      <section class="hero"><h1>Bughaus<Brilliant /></h1><p>Two against two on two boards. What you capture, your partner can drop.</p><StageHost session={session} hand={null} scene="menu" quiet /></section>
      <section class="pairing">
        <h2><span>Quick pairing</span></h2>
        <div class="tiles">{PAIRINGS.map(([time, increment]) => {
          const clock = { time, increment, delay: 0 }, label = clockLabel(clock)
          return <button type="button" key={label} disabled={busy !== null} data-busy={busy === label} onClick={enter(label, () => quickRoom(time, increment))}><b>{label}</b><span>{speedName(clock)}</span></button>
        })}</div>
        <div class="pair">
          <button type="button" class="button" onClick={named(() => setOpen('create'))}>Create a room</button>
          <button type="button" class="button second" onClick={named(() => setOpen('join'))}>Join a room</button>
        </div>
      </section>
      <OpenRooms onEnter={code => named(() => go({ page: 'room', code }))()} />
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
      <Row name="Who can join" note={listed ? 'Anyone, from the front page' : 'People with the code or link'}>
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
      <p class="hint" role="status">{wrong ? 'No room has that code.' : 'Four letters, from the person who made the room.'}</p>
    </div>
  </Sheet>
}

function OpenRooms({ onEnter }: { onEnter: (code: string) => void }) {
  const [rooms, setRooms] = useState<ListedRoom[] | null>(null)
  useEffect(() => {
    let timer = 0, ended = false
    const load = async () => {
      if (!document.hidden) { try { const next = await listRooms(); if (!ended) setRooms(next) } catch { /* The list stays as it was. */ } }
      if (!ended) timer = window.setTimeout(load, 4000)
    }
    void load()
    return () => { ended = true; clearTimeout(timer) }
  }, [])
  return <section class="lobby-list">
    <h2><span>Public rooms</span></h2>
    {rooms?.length ? <ul>{rooms.map(room => <li key={room.code}><button type="button" onClick={() => onEnter(room.code)}>
      <bdi>{room.host}</bdi><span>{clockLabel(room)} {room.custom ? 'Custom rules' : speedName(room)}</span>
      {room.playing ? <em>Playing</em> : <span class="places" aria-label={`${room.seated + room.bots} of 4 seats taken`}>{[0, 1, 2, 3].map(i => <i key={i} data-taken={i < room.seated + room.bots} />)}</span>}
      <strong>{room.playing ? 'Watch' : 'Join'}</strong>
    </button></li>)}</ul> : <p class="empty">{rooms ? 'No public rooms right now.' : ''}</p>}
  </section>
}
