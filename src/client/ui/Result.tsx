import { swaps } from '../../shared/line'
import { boardOf, SEATS, seatsOf, teamOf, type Team } from '../../shared/seats'
import type { Session } from '../session'
import { END_NAMES } from './copy'
import { Portrait } from './Critter'

const points = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n))

const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

export function Result({ session, onLeave, onClose }: { session: Session; onLeave: () => void; onClose: () => void }) {
  const room = session.room.value!, outcome = session.match?.outcome
  if (!outcome) return null
  const seat = session.seat.value, mine: Team | null = seat === null ? null : teamOf(seat), order: Team[] = mine === 1 ? [1, 0] : [0, 1]
  const names = (team: Team) => seatsOf(team).map(s => session.at(s)?.name ?? '').join(' and ')
  const title = room.champion !== null ? (room.champion === mine ? 'You won the series' : `${names(room.champion)} won the series`)
    : outcome.winner === null ? 'Draw' : mine === null ? `${names(outcome.winner)} won` : outcome.winner === mine ? 'You won' : 'You lost'
  const host = session.isHost.value, coming = swaps(room), everyone = SEATS.every(s => session.at(s)?.online || coming.some(c => c.seat === s)), grades = session.grades.value
  // On a single board the player it happened to is named.
  const loser = outcome.winner === null || outcome.board === null ? undefined : seatsOf((1 - outcome.winner) as Team).find(s => boardOf(s) === outcome.board)
  const ending = loser === undefined ? END_NAMES[outcome.reason] : `${session.at(loser)?.name ?? 'A player'} ${{ time: 'ran out of time', resign: 'resigned', left: 'left', mate: 'was checkmated' }[outcome.reason as 'mate']}`
  const leaving = coming.flatMap(c => c.out?.name ?? [])
  const boards = session.match!.config.ends === 'both' ? `, ${order.map(team => points(session.match!.score()[team])).join('–')} on boards` : ''
  return <section class="result" data-mate={outcome.reason === 'mate'} data-solid aria-label="Result" data-won={outcome.winner !== null && outcome.winner === mine}>
    <div class="result-head"><h1>{title}</h1><p>{ending}{boards}</p></div>
    <ul class="score">{order.map(team => <li key={team} data-side={team === order[0] ? 'us' : 'them'}>
      <strong>{room.series[team]}</strong>
      <div class="faces">{seatsOf(team).map(s => <Portrait key={s} face={session.at(s)?.face ?? 0} mood={outcome.winner === null ? undefined : outcome.winner === team ? 'won' : 'lost'} />)}</div>
      {seatsOf(team).map(s => {
        const { great, brilliant } = grades[s]
        return <span key={s}>{session.at(s)?.name}{brilliant > 0 && <em title="Brilliant moves">{brilliant}!!</em>}{great > 0 && <em title="Great moves">{great}!</em>}</span>
      })}
    </li>)}</ul>
    {coming.length > 0 && <p class="coming"><b>Next game:</b> {listed(coming.map(c => c.in.name))} in{leaving.length > 0 && `, ${listed(leaving)} out`}</p>}
    <div class="result-actions">
      {host ? <button type="button" class="button main" onClick={() => session.send({ t: everyone ? 'start' : 'lobby' })}>{everyone ? 'Play again' : 'Fill the empty seat'}</button>
        : <p class="waiting">Waiting for {session.person(room.host)?.name ?? 'the host'} to start the next game</p>}
      <div class="pair">
        <button type="button" class="button second" onClick={onClose}>View boards</button>
        {host ? <button type="button" class="button second" onClick={() => session.send({ t: 'lobby' })}>Change rules</button> : <button type="button" class="button second" onClick={onLeave}>Leave</button>}
      </div>
    </div>
  </section>
}
