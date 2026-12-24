import { useState } from 'preact/hooks'
import { clockLabel, ODDS_STEPS, speedName, startingClock, type MatchConfig } from '../../shared/config'
import { boardOf, colorOf, opponentOf, SEATS, seatsOf, teamOf, type Seat } from '../../shared/seats'
import { go, roomLink } from '../route'
import type { Session } from '../session'
import { tell } from './App'
import { clockText } from './Clock'
import { LEVEL_NAMES } from './copy'
import { Chat } from './Chat'
import { Choices, Icon, PieceIcon, Sheet } from './parts'
import { ruleSummary, Row, Rules } from './Rules'

async function copyLink(code: string) {
  try { await navigator.clipboard.writeText(roomLink(code)); tell('Link copied') } catch { tell(roomLink(code)) }
}

async function shareLink(code: string) {
  try { await navigator.share({ title: 'Bughaus', url: roomLink(code) }) } catch (error) { if ((error as Error).name !== 'AbortError') void copyLink(code) }
}

/** What the host can do with one seat. */
function SeatSheet({ session, seat, onClose }: { session: Session; seat: Seat; onClose: () => void }) {
  const { config } = session.room.value!, person = session.at(seat), me = person?.id === session.me.value, level = person?.bot
  const setOdds = (value: number) => {
    const odds = [...config.odds] as typeof config.odds
    odds[seat] = value
    session.send({ t: 'config', patch: { odds } })
  }
  const act = (run: () => void) => () => { run(); onClose() }
  return <Sheet title={person?.name ?? 'Empty seat'} onClose={onClose}>
    <div class="sheet-body">
      {level && <Row name="Level"><Choices label="Bot level" value={level} onChange={next => session.send({ t: 'bot', seat, level: next })} options={([1, 2, 3, 4, 5] as const).map(n => ({ value: n, label: n, name: LEVEL_NAMES[n] }))} /></Row>}
      <Row name="Starting time"><Choices label="Starting time" value={config.odds[seat]} onChange={setOdds}
        options={ODDS_STEPS.map(value => ({ value, label: clockText(startingClock({ ...config, odds: [value, value, value, value] }, seat)).replace(/\.0$/, '') }))} /></Row>
      {!me && <div class="stack">
        {!person && <button type="button" class="button second" onClick={act(() => session.send({ t: 'bot', seat, level: 3 }))}>Add a bot</button>}
        {(!person || level) && <button type="button" class="button second" onClick={act(() => session.send({ t: 'seat', seat }))}>Sit here</button>}
        {person && <button type="button" class="button danger" onClick={act(() => session.send(level ? { t: 'bot', seat, level: null } : { t: 'kick', id: person.id }))}>Remove {person.name}</button>}
      </div>}
    </div>
  </Sheet>
}

function SeatRow({ session, seat, onOpen }: { session: Session; seat: Seat; onOpen: () => void }) {
  const room = session.room.value!, person = session.at(seat), host = session.isHost.value, me = person?.id === session.me.value
  const odds = room.config.odds[seat] === 1 ? '' : clockText(startingClock(room.config, seat)).replace(/\.0$/, '')
  const kind = !person ? '' : person.bot ? `${LEVEL_NAMES[person.bot]} bot` : !person.online ? 'Left' : me ? 'You' : person.id === room.host ? 'Host' : ''
  const free = !person || (!person.bot && !person.online), note = [kind, odds].filter(Boolean).join(', ')
  return <div class="seat" data-free={free} data-me={me}>
    <PieceIcon color={colorOf(seat)} role="king" />
    {free ? <button type="button" class="sit" onClick={() => session.send({ t: 'seat', seat })}>Sit here</button>
      : <span class="seat-name" data-long={person!.name.length > 9}><bdi>{person!.name}</bdi>{note && <small>{note}</small>}</span>}
    {host && <button type="button" class="icon-button" aria-label={free ? `Add a bot as ${colorOf(seat)} on board ${boardOf(seat) + 1}` : `Options for ${person!.name}`} title={free ? 'Add a bot' : 'Options'}
      onClick={() => (free ? session.send({ t: 'bot', seat, level: 3 }) : onOpen())}><Icon name={free ? 'bot' : 'more'} /></button>}
  </div>
}

export function Lobby({ session }: { session: Session }) {
  const [seat, setSeat] = useState<Seat | null>(null), [rules, setRules] = useState(false)
  const room = session.room.value!, { config } = room, host = session.isHost.value, mine = session.seat.value, watching = room.people.filter(p => p.seat === null)
  const missing = 4 - SEATS.filter(s => session.at(s)?.online).length, change = (patch: Partial<MatchConfig>) => session.send({ t: 'config', patch })
  // Your team is on the left, and your own board comes first.
  const team = mine === null ? 0 : teamOf(mine), ours = [...seatsOf(team)].sort((a, b) => Number(b === mine) - Number(a === mine))
  return <div class="room-page">
    <section class="box table">
      <div class="invite">
        <div><small>{room.listed ? 'Public room' : 'Private room'}</small><strong aria-label={`Room code ${[...room.code].join(' ')}`}>{room.code}</strong></div>
        <button type="button" class="button second" onClick={() => ('share' in navigator && matchMedia('(pointer:coarse)').matches ? shareLink(room.code) : copyLink(room.code))}><Icon name="copy" />Invite</button>
      </div>
      <div class="teams">
        <h3>{mine === null ? 'Team 1' : 'Your team'}</h3><h3>{mine === null ? 'Team 2' : 'Opponents'}</h3>
        {ours.map(s => <div class="match-up" key={boardOf(s)}>
          <small>Board {boardOf(s) + 1}</small>
          <SeatRow session={session} seat={s} onOpen={() => setSeat(s)} />
          <SeatRow session={session} seat={opponentOf(s)} onOpen={() => setSeat(opponentOf(s))} />
        </div>)}
      </div>
      <button type="button" class="clock-row" onClick={() => setRules(true)}>
        <b>{clockLabel(config)}</b><span>{speedName(config)}<small>{ruleSummary(config).join(', ')}</small></span><em>{host ? 'Change' : 'Rules'}</em>
      </button>
      {host ? <button type="button" class="button big" disabled={missing > 0} onClick={() => session.send({ t: 'start' })}>{missing ? `Waiting for ${missing} more` : 'Start game'}</button>
        : <p class="waiting">{missing ? `Waiting for ${missing} more` : `Waiting for ${session.person(room.host)?.name ?? 'the host'} to start`}</p>}
      {room.auto && missing > 0 && <p class="hint">The game starts when four people have sat down.</p>}
      <div class="links">
        {host && <button type="button" onClick={() => session.send({ t: 'listed', listed: !room.listed })}>{room.listed ? 'Make private' : 'Make public'}</button>}
        {host && <button type="button" onClick={() => session.send({ t: 'shuffle' })}>Shuffle seats</button>}
        {mine !== null && <button type="button" onClick={() => session.send({ t: 'seat', seat: null })}>Just watch</button>}
        <button type="button" onClick={() => go({ page: 'home' })}>Leave</button>
      </div>
    </section>
    <section class="box room-chat">
      <header><h2><span>Chat</span></h2>{watching.length > 0 && <small class="watching">{watching.map(p => p.name).join(', ')} watching</small>}</header>
      <Chat session={session} />
    </section>
    {seat !== null && <SeatSheet session={session} seat={seat} onClose={() => setSeat(null)} />}
    {rules && <Rules config={config} editable={host} onChange={change} onClose={() => setRules(false)} />}
  </div>
}
