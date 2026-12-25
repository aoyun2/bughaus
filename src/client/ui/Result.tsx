import { mixes } from '../../shared/config'
import { swaps } from '../../shared/line'
import { boardOf, opponentOf, seatsFor, seatsOf, teamOf, type Team } from '../../shared/seats'
import type { Session } from '../session'
import { END_NAMES } from './copy'
import { LOOKS, Portrait } from './Critter'
import { Invite } from './Table'

const points = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n))

const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

export function Result({ session, onLeave, onClose }: { session: Session; onLeave: () => void; onClose: () => void }) {
  const room = session.room.value!, outcome = session.match?.outcome
  if (!outcome) return null
  const seat = session.seat.value, mine: Team | null = seat === null ? null : teamOf(seat), order: Team[] = mine === 1 ? [1, 0] : [0, 1]
  const { boards } = session, names = (team: Team) => listed(seatsOf(team, boards).map(s => session.at(s)?.name ?? ''))
  const title = room.champion !== null ? (room.champion === mine ? 'You won the series' : `${names(room.champion)} won the series`)
    : outcome.winner === null ? 'Draw' : mine === null ? `${names(outcome.winner)} won` : outcome.winner === mine ? 'You won' : 'You lost'
  const host = session.isHost.value, coming = swaps(room), everyone = seatsFor(boards).every(s => session.at(s)?.online || coming.some(c => c.seat === s)), grades = session.grades.value
  // On a single board the player it happened to is named.
  const loser = outcome.winner === null || outcome.board === null ? undefined : seatsOf((1 - outcome.winner) as Team, boards).find(s => boardOf(s) === outcome.board)
  const ending = loser === undefined ? END_NAMES[outcome.reason] : outcome.reason === 'hill' ? `${session.at(opponentOf(loser))?.name ?? 'A player'}’s king reached the middle` : outcome.reason === 'checks' ? `${session.at(opponentOf(loser))?.name ?? 'A player'} gave three checks`
    : `${session.at(loser)?.name ?? 'A player'} ${{ time: 'ran out of time', resign: 'resigned', left: 'left', mate: 'was checkmated' }[outcome.reason as 'mate']}`
  // Whoever left without anyone in line to take their place.
  const gone = seatsFor(boards).filter(s => !session.at(s)?.online && !coming.some(c => c.seat === s)).map(s => session.at(s)?.name ?? 'Someone')
  const leaving = coming.flatMap(c => c.out?.name ?? [])
  // When teams change after every game, wins belong to people and not to teams.
  const mixed = mixes(room.config)
  const scored = session.match!.config.ends === 'both' ? `, ${order.map(team => points(session.match!.score()[team])).join('–')} on boards` : ''
  return <section class="result" data-mate={outcome.reason === 'mate'} data-solid aria-label="Result" data-won={outcome.winner !== null && outcome.winner === mine}>
    <div class="result-head"><h1>{title}</h1><p>{ending}{scored}</p></div>
    <ul class="score">{order.map(team => <li key={team} data-side={team === order[0] ? 'us' : 'them'}>
      {!mixed && <strong>{room.series[team]}</strong>}
      {seatsOf(team, boards).map(s => {
        const { great, brilliant } = grades[s]
        return <div class="member" key={s}><Portrait face={session.at(s)?.face ?? 0} mood={outcome.winner === null ? undefined : outcome.winner === team ? 'won' : 'lost'} /><bdi>{session.at(s)?.name}</bdi>{mixed && <strong title="Games won">{room.wins[session.at(s)?.id ?? ''] ?? 0}</strong>}{brilliant > 0 && <em title="Brilliant moves">{brilliant}!!</em>}{great > 0 && <em title="Great moves">{great}!</em>}</div>
      })}
    </li>)}</ul>
    {coming.length > 0 && <div class="swaps" role="group" aria-label={`Next game: ${listed(coming.map(c => c.in.name))} in${leaving.length ? `, ${listed(leaving)} out` : ''}`}>
      <h2>Next game</h2>
      <ul data-many={coming.length}>{coming.map(({ out, in: next, seat }) => <li key={seat}>
        <figure class="goes">{out ? <Portrait face={out.face} look={LOOKS.kind} /> : <Portrait face={0} shadow />}<figcaption>{out?.name}</figcaption></figure>
        <svg class="turns" viewBox="0 0 34 26" aria-hidden="true"><path d="M2 14.5C9.5 8.2 18.6 7.6 30.6 12.4M22.4 4.6C25.8 7 28.7 9.6 31.4 12.7 27.4 15 24.2 17.6 21.6 21.2" /></svg>
        <figure class="comes"><Portrait face={next.face} look={LOOKS.fine} /><figcaption>{next.name}</figcaption></figure>
      </li>)}</ul>
    </div>}
    <div class="result-actions">
      {gone.length > 0 && <p class="waiting">{gone.length === 1 ? `${gone[0]} left. Invite someone to take their place.` : `${gone.length} players left. Invite others to take their places.`}</p>}
      {host ? <button type="button" class="button main" disabled={!everyone} onClick={() => session.send({ t: 'start' })}>Play again</button>
        : session.seat.value === null && !room.line.includes(session.me.value) ? <button type="button" class="button main" onClick={() => session.send({ t: 'line', join: true })}>{everyone ? 'Play next' : 'Take the place'}</button>
        : everyone && <p class="waiting">Waiting for {session.person(room.host)?.name ?? 'the host'} to start the next game</p>}
      <div class="pair">
        {everyone ? <button type="button" class="button second" onClick={onClose}>View boards</button> : <Invite code={room.code} />}
        {host ? <button type="button" class="button second" onClick={() => session.send({ t: 'lobby' })}>Lobby</button> : <button type="button" class="button second" onClick={onLeave}>Leave</button>}
      </div>
    </div>
  </section>
}
