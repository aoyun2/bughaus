import { Bot, Eye, Globe, Lock, Pencil, Play, Settings } from 'lucide-preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { clockLabel, DEFAULT_CONFIG } from '../../shared/config'
import { Match } from '../../shared/match'
import { CODE_LENGTH, CODE_LETTERS, isCode, NAME_MAX, type ListedRoom } from '../../shared/protocol'
import type { Seat } from '../../shared/seats'
import { name, rename } from '../identity'
import { hostRoom, listRooms, quickRoom, roomExists } from '../net/link'
import { go } from '../route'
import { Session } from '../session'
import { tell } from './App'
import demo from './demo.json'
import { IconButton, Mark } from './parts'
import { settingsOpen } from './Settings'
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
        room: { code: '', listed: false, phase: 'playing', host: '', driver: null, people: [], config: state.config, match: state, wins: {}, games: 0, series: [0, 0], champion: null },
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

export function Home() {
  const session = useDemo(), [busy, setBusy] = useState(false)
  /** Opens a room and goes to it, or says that the server cannot be reached. */
  const enter = async (find: () => Promise<string>) => {
    if (busy) return
    setBusy(true)
    try { go({ page: 'room', code: await find() }) } catch { tell('Could not reach the server'); setBusy(false) }
  }
  return <main class="home">
    <StageHost session={session} hand={null} scene="menu" quiet />
    <nav class="corner corner-right"><IconButton label="Settings" onClick={() => { settingsOpen.value = true }}><Settings /></IconButton></nav>
    <div class="home-panel">
      <h1 class="wordmark"><Mark />silviant</h1>
      <div class="island island-home">
        <NameField />
        <button type="button" class="primary" data-confirm disabled={busy} onClick={() => enter(quickRoom)}>{busy ? <i class="puck" /> : <Play />}Play</button>
        <HostButton busy={busy} onHost={listed => enter(() => hostRoom(listed))} />
        <button type="button" class="tile" onClick={() => go({ page: 'practice' })}><Bot />Bots</button>
        <CodeField />
        <OpenRooms />
      </div>
    </div>
  </main>
}

function NameField() {
  const [value, setValue] = useState(name.value)
  return <label class="name-field">
    <input value={value} maxLength={NAME_MAX} placeholder="Your name" autocomplete="nickname" spellcheck={false}
      onInput={event => { setValue(event.currentTarget.value); rename(event.currentTarget.value) }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} aria-label="Your name" />
    <Pencil aria-hidden="true" />
  </label>
}

function HostButton({ busy, onHost }: { busy: boolean; onHost: (listed: boolean) => void }) {
  const [listed, setListed] = useState(false)
  return <div class="host">
    <button type="button" class="tile" disabled={busy} onClick={() => onHost(listed)}>Host a room</button>
    <button type="button" class="tile tile-icon" aria-pressed={listed} aria-label={listed ? 'Public room' : 'Private room'} title={listed ? 'Public: anyone can join' : 'Private: join by code'}
      onClick={() => setListed(!listed)}>{listed ? <Globe /> : <Lock />}</button>
  </div>
}

/** Four boxes over one real input, so paste, autofill and phone keyboards work as usual. */
function CodeField() {
  const [value, setValue] = useState(''), [wrong, setWrong] = useState(false), input = useRef<HTMLInputElement>(null)
  const enter = async (text: string) => {
    // A pasted link counts too: its code is the last part.
    const raw = text.toUpperCase().trim().split('/').at(-1) ?? '', next = [...raw].filter(c => CODE_LETTERS.includes(c)).join('').slice(0, CODE_LENGTH)
    setValue(next)
    setWrong(false)
    if (!isCode(next)) return
    try {
      if (await roomExists(next)) return go({ page: 'room', code: next })
      setWrong(true)
      tell('No room has that code')
    } catch { tell('Could not reach the server') }
  }
  return <label class="code-field" data-wrong={wrong}>
    <span>Code</span>
    <span class="cells">
      <input ref={input} value={value} onInput={event => enter(event.currentTarget.value)} aria-label="Room code" autocomplete="off" autocapitalize="characters" spellcheck={false} inputMode="text" />
      {Array.from({ length: CODE_LENGTH }, (_, i) => <b key={i} data-next={i === value.length} aria-hidden="true">{value[i] ?? ''}</b>)}
    </span>
  </label>
}

function OpenRooms() {
  const [rooms, setRooms] = useState<ListedRoom[]>([])
  useEffect(() => {
    let timer = 0, ended = false
    const load = async () => {
      if (!document.hidden) { try { const next = await listRooms(); if (!ended) setRooms(next) } catch { /* The list stays as it was. */ } }
      if (!ended) timer = window.setTimeout(load, 5000)
    }
    void load()
    return () => { ended = true; clearTimeout(timer) }
  }, [])
  if (!rooms.length) return null
  return <ul class="open-rooms" aria-label="Open rooms">{rooms.map(room => <li key={room.code}>
    <button type="button" onClick={() => go({ page: 'room', code: room.code })}>
      <bdi>{room.host}</bdi><span class="time">{clockLabel(room)}</span>
      {room.playing ? <Eye aria-label="Watch" /> : <span class="places" role="img" aria-label={`${room.seated} of 4 seats taken`}>{[0, 1, 2, 3].map(i => <i key={i} data-on={i < room.seated} />)}</span>}
    </button>
  </li>)}</ul>
}
