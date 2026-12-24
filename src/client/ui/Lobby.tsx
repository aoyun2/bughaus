import { Bot, Copy, Crown, Eye, Globe, Lock, Play, Share2, Shuffle, UserMinus, X } from 'lucide-preact'
import { ODDS_STEPS, startingClock } from '../../shared/config'
import type { BotLevel, Person } from '../../shared/protocol'
import { colorOf, SEATS, type Seat } from '../../shared/seats'
import { roomLink } from '../route'
import type { Session } from '../session'
import { tell } from './App'
import { clockText } from './Clock'
import { LEVEL_NAMES } from './copy'
import { PieceIcon } from './parts'
import { Rules } from './Rules'

/** Seats as they sit at the table: columns are boards, and each row is a team. */
const TABLE: Seat[] = [1, 2, 0, 3]

async function copy(code: string) {
  try { await navigator.clipboard.writeText(roomLink(code)); tell('Link copied') } catch { tell(roomLink(code)) }
}

async function share(code: string) {
  try { await navigator.share({ title: 'Silviant', url: roomLink(code) }) } catch (error) { if ((error as Error).name !== 'AbortError') void copy(code) }
}

function SeatTile({ session, seat, person }: { session: Session; seat: Seat; person: Person | undefined }) {
  const host = session.isHost.value, me = person?.id === session.me.value, { config } = session.room.value!
  const odds = config.odds[seat]
  const nextOdds = () => {
    const values = [...config.odds] as typeof config.odds
    values[seat] = ODDS_STEPS[(ODDS_STEPS.indexOf(odds) + 1) % ODDS_STEPS.length]
    session.send({ t: 'config', patch: { odds: values } })
  }
  const level = person?.bot
  return <div class="seat" data-taken={Boolean(person)} data-me={me} data-offline={person && !person.online}>
    <button type="button" class="seat-face" disabled={me || Boolean(person && !person.bot && person.online)} onClick={() => session.send({ t: 'seat', seat })}
      aria-label={person ? `${person.name}, ${colorOf(seat)}` : `Sit here, ${colorOf(seat)}`}>
      <PieceIcon color={colorOf(seat)} role="king" />
      <span><b>{person ? <bdi>{person.name}</bdi> : 'Sit'}</b>{level && <small>{LEVEL_NAMES[level]}</small>}</span>
      {person?.id === session.room.value!.host && <Crown class="host-crown" aria-label="Host" />}
    </button>
    <div class="seat-tools">
      {host && level && <button type="button" onClick={() => session.send({ t: 'bot', seat, level: (level % 5 + 1) as BotLevel })} aria-label={`Bot level, now ${LEVEL_NAMES[level]}`} title="Bot level"><span class="level">{[1, 2, 3, 4, 5].map(n => <i key={n} data-on={n <= level} />)}</span></button>}
      {host && !person && <button type="button" onClick={() => session.send({ t: 'bot', seat, level: 3 })} aria-label="Add a bot" title="Add a bot"><Bot /></button>}
      {(host || odds !== 1) && <button type="button" disabled={!host} class="odds" data-less={odds !== 1} onClick={nextOdds} aria-label={`Starting time ${clockText(startingClock(config, seat))}`} title="Handicap: starting time">{clockText(startingClock(config, seat))}</button>}
      {host && person && !me && <button type="button" onClick={() => session.send(person.bot ? { t: 'bot', seat, level: null } : { t: 'kick', id: person.id })} aria-label={`Remove ${person.name}`} title="Remove">{person.bot ? <X /> : <UserMinus />}</button>}
    </div>
  </div>
}

export function Lobby({ session }: { session: Session }) {
  const room = session.room.value!, host = session.isHost.value, me = session.person(session.me.value)
  const seated = SEATS.map(seat => session.at(seat)), ready = seated.every(p => p?.online), watching = room.people.filter(p => p.seat === null)
  return <div class="lobby" data-solid>
    {!session.practice && <header class="room-code">
      <button type="button" class="code" onClick={() => copy(room.code)} aria-label={`Room code ${[...room.code].join(' ')}. Copy link`}>{[...room.code].map((letter, i) => <span key={i}>{letter}</span>)}</button>
      <div>
        {'share' in navigator ? <button type="button" class="icon-button" aria-label="Share link" title="Share link" onClick={() => share(room.code)}><Share2 /></button>
          : <button type="button" class="icon-button" aria-label="Copy link" title="Copy link" onClick={() => copy(room.code)}><Copy /></button>}
        <button type="button" class="icon-button" disabled={!host} aria-pressed={room.listed} onClick={() => session.send({ t: 'listed', listed: !room.listed })}
          aria-label={room.listed ? 'Public room' : 'Private room'} title={room.listed ? 'Public: anyone can join' : 'Private: join by code'}>{room.listed ? <Globe /> : <Lock />}</button>
      </div>
    </header>}

    <div class="table">
      {TABLE.map(seat => <SeatTile key={seat} session={session} seat={seat} person={session.at(seat)} />)}
      <i class="team-link" aria-hidden="true" /><i class="team-link" aria-hidden="true" />
    </div>

    <div class="table-tools">
      {host && <button type="button" class="chip" onClick={() => session.send({ t: 'shuffle' })}><Shuffle />Shuffle</button>}
      {me?.seat !== null && !session.practice && <button type="button" class="chip" onClick={() => session.send({ t: 'seat', seat: null })}><Eye />Watch</button>}
      {watching.length > 0 && <span class="watching"><Eye aria-label="Watching" />{watching.map(p => p.name).join(', ')}</span>}
    </div>

    <Rules config={room.config} editable={host} onChange={patch => session.send({ t: 'config', patch })} />

    <footer>
      {host ? <button type="button" class="primary" data-confirm disabled={!ready} onClick={() => session.send({ t: 'start' })}><Play />{ready ? 'Start' : `${4 - seated.filter(p => p?.online).length} more to start`}</button>
        : <p class="waiting"><i class="puck" />{ready ? `Waiting for ${session.person(room.host)?.name ?? 'the host'}` : 'Waiting for players'}</p>}
    </footer>
  </div>
}
