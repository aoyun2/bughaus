import { mixes } from '../../shared/config'
import { nextPlayers, swaps } from '../../shared/line'
import { boardOf, opponentOf, seatsFor, seatsOf, teamOf, type Team } from '../../shared/seats'
import type { Session } from '../session'
import { END_NAMES } from './copy'
import { LOOKS, Portrait } from './Critter'
import { Icon, Name, Tick } from './parts'
import { Invite, leads, Ready, SetupRules } from './Table'

/** The titles without names, which are set larger. */
const TITLES = ['You won the series', 'Draw', 'You won', 'You lost']

const points = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n))

const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

export function Result({ session, centred, onLeave, onClose, onRules }: { session: Session; /** In the middle of the screen instead of over the player's board. */ centred: boolean; onLeave: () => void; onClose: () => void; onRules: () => void }) {
  const room = session.room.value!, outcome = session.match?.outcome
  if (!outcome) return null
  const own = room.played.find(p => p.id === session.me.value)?.seat ?? session.seat.value, mine: Team | null = own === null ? null : teamOf(own), order: Team[] = mine === 1 ? [1, 0] : [0, 1]
  const { boards } = session, names = (team: Team) => listed(seatsOf(team, boards).map(s => session.player(s)?.name ?? ''))
  const title = room.champion !== null ? (room.champion === mine ? 'You won the series' : `${names(room.champion)} won the series`)
    : outcome.winner === null ? 'Draw' : mine === null ? `${names(outcome.winner)} won` : outcome.winner === mine ? 'You won' : 'You lost'
  const host = session.isHost.value, coming = swaps(room).map(change => ({ ...change, out: change.out ?? session.player(change.seat) })), next = nextPlayers(room), grades = session.grades.value
  // On a single board the player it happened to is named.
  const loser = outcome.winner === null || outcome.board === null ? undefined : seatsOf((1 - outcome.winner) as Team, boards).find(s => boardOf(s) === outcome.board)
  const ending = loser === undefined ? END_NAMES[outcome.reason] : outcome.reason === 'hill' ? `${session.player(opponentOf(loser))?.name ?? 'A player'}’s king got to the middle` : outcome.reason === 'checks' ? `${session.player(opponentOf(loser))?.name ?? 'A player'} gave 3 checks`
    : `${session.player(loser)?.name ?? 'A player'} ${{ time: 'ran out of time', resign: 'resigned', left: 'left', mate: 'got checkmated' }[outcome.reason as 'mate']}`
  // Whoever left, or only watches from now on, without anyone in line to take their place.
  const stopped = seatsFor(boards).filter((_, i) => !next[i]).map(s => session.player(s)), plays = session.seat.value !== null || room.line.includes(session.me.value)
  const leaving = coming.flatMap(c => c.out?.name ?? [])
  // When teams change after every game, wins belong to people and not to teams.
  const mixed = mixes(session.match!.config)
  const scored = session.match!.config.ends === 'both' ? order.map(team => points(session.match!.score()[team])).join('–') : ''
  return <section class="result" data-centred={centred} data-mate={outcome.reason === 'mate'} data-solid aria-label="Result" data-won={outcome.winner !== null && outcome.winner === mine}>
    <div class="result-head"><h1 data-names={!TITLES.includes(title)}>{title}</h1>{(ending || scored) && <p>{[ending, scored].filter(Boolean).join(', ')}</p>}</div>
    {/* Everyone who played, the winners before the others. */}
    <div class="stood"><ul class="lineup">{(outcome.winner === null ? order : [outcome.winner, (1 - outcome.winner) as Team]).map(team => <li key={team}>
      {seatsOf(team, boards).map(s => {
        const { great, brilliant } = grades[s], person = session.player(s)
        return <figure key={s}><span class="perch"><Portrait face={person?.face ?? 0} crowned={leads(room, person)} mood={outcome.winner === null ? undefined : outcome.winner === team ? 'won' : 'lost'} />{room.ready.includes(person?.id ?? '') && <Tick />}</span>
          <figcaption><span class="name"><Name least={11}>{person?.name}</Name></span>
            <span class="tally">{mixed && <strong title="Games won">{room.played.find(p => p.seat === s)?.wins ?? 0}</strong>}{brilliant > 0 && <em title="Brilliant moves">{brilliant}!!</em>}{great > 0 && <em title="Great moves">{great}!</em>}</span></figcaption></figure>
      })}
      {!mixed && <strong title="Games won">{room.series[team]}</strong>}
    </li>)}</ul>
    {coming.length > 0 && <div class="swaps" role="group" aria-label={`Next game: ${listed(coming.map(c => c.in.name))} in${leaving.length ? `, ${listed(leaving)} out` : ''}`}>
      <h2>Next game</h2>
      <ul data-many={coming.length}>{coming.map(({ out, in: joins, seat }) => <li key={seat}>
        {/* Whoever goes is named above. */}
        <span class="goes">{out ? <Portrait face={out.face} look={LOOKS.kind} /> : <Portrait face={0} shadow />}</span>
        <svg class="turns" viewBox="0 0 34 26" aria-hidden="true"><path d="M2 14.5C9.5 8.2 18.6 7.6 30.6 12.4M22.4 4.6C25.8 7 28.7 9.6 31.4 12.7 27.4 15 24.2 17.6 21.6 21.2" /></svg>
        <span class="comes"><Portrait face={joins.face} look={LOOKS.fine} /></span>
        <span class="name"><Name least={11}>{joins.name}</Name></span>
      </li>)}</ul>
    </div>}</div>
    <div class="result-actions">
      <SetupRules room={room} host={host} onOpen={onRules} />
      {plays && stopped.length > 0 && <p class="waiting">{stopped.length > 2 ? `${stopped.length} players` : listed(stopped.map(p => p?.name ?? 'Someone'))} {stopped.some(p => p?.online) ? 'stopped playing' : 'left'}</p>}
      {/* Everyone has the same buttons in the same places: first whatever leads to the next game, and then the ways out of this one. */}
      {!plays ? <button type="button" class="button main" onClick={() => session.send({ t: 'line', join: true })}><Icon name="play" />Play</button>
        : stopped.length > 0 ? <Invite code={room.code} as="button main" />
        : <Ready session={session} again={room.played.some(p => p.id === session.me.value)} />}
      <div class="pair">
        <button type="button" class="button second" onClick={onClose}><Icon name="board" />View boards</button>
        <button type="button" class="button second" onClick={() => session.send({ t: 'lobby' })}><Icon name="back" />Back to lobby</button>
      </div>
      <div class="ways">
        <button type="button" class="link" onClick={onLeave}><Icon name="leave" />Leave</button>
        {plays && <button type="button" class="link" onClick={() => session.send(session.seat.value !== null ? { t: 'seat', seat: null } : { t: 'line', join: false })}><Icon name="eye" />Just watch</button>}
      </div>
    </div>
  </section>
}
