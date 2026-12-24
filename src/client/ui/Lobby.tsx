import { Fragment } from 'preact'
import { useState } from 'preact/hooks'
import { clockLabel, ODDS_STEPS, startingClock, type MatchConfig } from '../../shared/config'
import type { Person } from '../../shared/protocol'
import { boardOf, colorOf, opponentOf, SEATS, seatsOf, teamOf, type Seat } from '../../shared/seats'
import { roomLink } from '../route'
import type { Session } from '../session'
import { tell } from './App'
import { clockText } from './Clock'
import { LEVEL_NAMES, TURNS } from './copy'
import { Choices, Icon, PieceIcon, Sheet, Switch } from './parts'
import { ruleSummary, Row, Rules } from './Rules'
import { Talk } from './Talk'

async function copyLink(code: string) {
  try { await navigator.clipboard.writeText(roomLink(code)); tell('Link copied') } catch { tell(roomLink(code)) }
}

async function shareLink(code: string) {
  try { await navigator.share({ title: 'Bughaus', url: roomLink(code) }) } catch (error) { if ((error as Error).name !== 'AbortError') void copyLink(code) }
}

/** What the host can do with a seat, or with someone in line. */
function SeatSheet({ session, seat, waiting, onClose }: { session: Session; seat: Seat | null; waiting?: Person; onClose: () => void }) {
  const { config } = session.room.value!, person = waiting ?? (seat === null ? undefined : session.at(seat)), me = person?.id === session.me.value, level = person?.bot
  const act = (run: () => void) => () => { run(); onClose() }
  const setOdds = (value: number) => session.send({ t: 'config', patch: { odds: config.odds.map((odds, i) => (i === seat ? value : odds)) as typeof config.odds } })
  return <Sheet title={person?.name ?? 'Empty seat'} onClose={onClose}>
    <div class="sheet-body">
      {level && seat !== null && <Row name="Level"><Choices label="Bot level" value={level} onChange={next => session.send({ t: 'bot', seat, level: next })} options={([1, 2, 3, 4, 5] as const).map(n => ({ value: n, label: n, name: LEVEL_NAMES[n] }))} /></Row>}
      {seat !== null && <Row name="Starting time"><Choices label="Starting time" value={config.odds[seat]} onChange={setOdds}
        options={ODDS_STEPS.map(value => ({ value, label: clockText(startingClock({ ...config, odds: [value, value, value, value] }, seat)).replace(/\.0$/, '') }))} /></Row>}
      {!me && <div class="stack">
        {seat !== null && !person && <button type="button" class="button second" onClick={act(() => session.send({ t: 'bot', seat, level: 3 }))}>Add a bot</button>}
        {seat !== null && (!person || level) && <button type="button" class="button second" onClick={act(() => session.send({ t: 'seat', seat }))}>Sit here</button>}
        {person && !level && person.online && <button type="button" class="button second" onClick={act(() => session.send({ t: 'host', id: person.id }))}>Make {person.name} the host</button>}
        {person && <button type="button" class="button danger" onClick={act(() => session.send(level && seat !== null ? { t: 'bot', seat, level: null } : { t: 'kick', id: person.id }))}>Remove {person.name}</button>}
      </div>}
    </div>
  </Sheet>
}

/** People waiting for a seat, in the order they will get one. */
function Line({ session, onOpen }: { session: Session; onOpen: (person: Person) => void }) {
  const room = session.room.value!, me = session.me.value, line = room.line.flatMap(id => session.person(id) ?? [])
  if (!line.length) return null
  return <div class="line">
    <h3>Waiting to play</h3><p>{TURNS[room.config.turns]}</p>
    <ol>{line.map(person => <li key={person.id} data-me={person.id === me}>
      <bdi>{person.name}</bdi>{person.id === room.host && <small>Host</small>}
      {session.isHost.value && person.id !== me && <button type="button" class="icon-button" aria-label={`Options for ${person.name}`} onClick={() => onOpen(person)}><Icon name="more" /></button>}
    </li>)}</ol>
  </div>
}

function SeatRow({ session, seat, onOpen }: { session: Session; seat: Seat; onOpen: () => void }) {
  const room = session.room.value!, person = session.at(seat), host = session.isHost.value, me = person?.id === session.me.value
  const odds = room.config.odds[seat] === 1 ? '' : clockText(startingClock(room.config, seat)).replace(/\.0$/, '')
  const kind = !person ? '' : person.bot ? `${LEVEL_NAMES[person.bot]} bot` : person.id === room.host ? 'Host' : ''
  const free = !person, note = [kind, odds].filter(Boolean).join(', ')
  return <div class="seat" data-side={teamOf(seat) === (session.seat.value === null ? 0 : teamOf(session.seat.value)) ? 'us' : 'them'} data-free={free} data-me={me} data-away={person?.online === false}>
    <PieceIcon color={colorOf(seat)} role="king" />
    {free ? <button type="button" class="sit" onClick={() => session.send({ t: 'seat', seat })}>Sit here</button>
      : <span class="seat-name" data-long={person!.name.length > 9}><bdi>{person!.name}</bdi>{note && <small>{note}</small>}</span>}
    {host && <button type="button" class="icon-button" aria-label={free ? `Add a bot as ${colorOf(seat)} on board ${boardOf(seat) + 1}` : `Options for ${person!.name}`} title={free ? 'Add a bot' : 'Options'}
      onClick={() => (free ? session.send({ t: 'bot', seat, level: 3 }) : onOpen())}><Icon name={free ? 'bot' : 'more'} /></button>}
  </div>
}

export function Lobby({ session }: { session: Session }) {
  const [seat, setSeat] = useState<Seat | null>(null), [waiting, setWaiting] = useState<Person | null>(null), [rules, setRules] = useState(false)
  const room = session.room.value!, { config } = room, host = session.isHost.value, mine = session.seat.value, watching = room.people.filter(p => p.seat === null && !room.line.includes(p.id))
  const missing = 4 - SEATS.filter(s => session.at(s)?.online).length, change = (patch: Partial<MatchConfig>) => session.send({ t: 'config', patch })
  // Your team is on the left, and your own board comes first.
  const team = mine === null ? 0 : teamOf(mine), ours = [...seatsOf(team)].sort((a, b) => Number(b === mine) - Number(a === mine))
  return <div class="room-page">
    <section class="box table">
      <div class="invite">
        <strong aria-label={`Room code ${[...room.code].join(' ')}`}>{room.code}</strong>
        <button type="button" class="button second" onClick={() => ('share' in navigator && matchMedia('(pointer:coarse)').matches ? shareLink(room.code) : copyLink(room.code))}><Icon name="copy" />Invite</button>
      </div>
      <div class="teams">
        <h3>{mine === null ? 'Team 1' : 'Your team'}</h3><h3>{mine === null ? 'Team 2' : 'Opponents'}</h3>
        {ours.map(s => <Fragment key={boardOf(s)}>
          <SeatRow session={session} seat={s} onOpen={() => setSeat(s)} />
          <SeatRow session={session} seat={opponentOf(s)} onOpen={() => setSeat(opponentOf(s))} />
        </Fragment>)}
      </div>
      <Line session={session} onOpen={setWaiting} />
      <button type="button" class="clock-row" onClick={() => setRules(true)}>
        <b>{clockLabel(config)}</b><small>{ruleSummary(config).join(', ')}</small><em>{host ? 'Change' : 'Rules'}</em>
      </button>
      {host && <Row name="Public" note="List this room on the home page"><Switch label="Public" value={room.listed} onChange={listed => session.send({ t: 'listed', listed })} /></Row>}
      {host && !(room.auto && missing) ? <button type="button" class="button big" disabled={missing > 0} onClick={() => session.send({ t: 'start' })}>{missing ? `Waiting for ${missing} more` : 'Start'}</button>
        : <p class="waiting">{missing ? `Waiting for ${missing} more` : `Waiting for ${session.person(room.host)?.name ?? 'the host'} to start`}</p>}
      <div class="links">
        {host && <button type="button" onClick={() => session.send({ t: 'shuffle' })}>Shuffle seats</button>}
        {mine !== null || room.line.includes(session.me.value) ? <button type="button" onClick={() => session.send(mine !== null ? { t: 'seat', seat: null } : { t: 'line', join: false })}>Watch</button>
          : <button type="button" onClick={() => session.send({ t: 'line', join: true })}>Play</button>}
      </div>
    </section>
    <section class="box room-talk">
      {watching.length > 0 && <p class="watching">{watching.map(p => p.name).join(', ')} watching</p>}
      <Talk session={session} />
    </section>
    {seat !== null && <SeatSheet session={session} seat={seat} onClose={() => setSeat(null)} />}
    {waiting && <SeatSheet session={session} seat={null} waiting={waiting} onClose={() => setWaiting(null)} />}
    {rules && <Rules config={config} host={host ? null : session.person(room.host)?.name ?? ''} onChange={change} onClose={() => setRules(false)} />}
  </div>
}
