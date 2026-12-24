import { boardOf, seatsOf, teamOf, type Team } from '../../shared/seats'
import type { Session } from '../session'
import { END_NAMES } from './copy'

const points = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n))

export function Result({ session, onLeave, onClose }: { session: Session; onLeave: () => void; onClose: () => void }) {
  const room = session.room.value!, outcome = session.match?.outcome
  if (!outcome) return null
  const seat = session.seat.value, mine: Team | null = seat === null ? null : teamOf(seat), order: Team[] = mine === 1 ? [1, 0] : [0, 1]
  const names = (team: Team) => seatsOf(team).map(s => session.at(s)?.name ?? '').join(' and ')
  const title = room.champion !== null ? (room.champion === mine ? 'You won the series' : `${names(room.champion)} won the series`)
    : outcome.winner === null ? 'Draw' : mine === null ? `${names(outcome.winner)} won` : outcome.winner === mine ? 'You won' : 'You lost'
  const host = session.isHost.value, everyone = ([0, 1, 2, 3] as const).every(s => session.at(s)?.online), grades = session.grades.value
  // On a single board the player it happened to is named.
  const loser = outcome.winner === null || outcome.board === null ? undefined : seatsOf((1 - outcome.winner) as Team).find(s => boardOf(s) === outcome.board)
  const ending = loser === undefined ? END_NAMES[outcome.reason] : `${session.at(loser)?.name} ${{ time: 'ran out of time', resign: 'resigned', mate: 'was checkmated' }[outcome.reason as 'mate']}`
  const boards = session.match!.config.ends === 'both' ? `, ${order.map(team => points(session.match!.score()[team])).join('–')} on boards` : ''
  return <section class="result" data-solid aria-label="Result" data-won={outcome.winner !== null && outcome.winner === mine}>
    <div class="result-head"><h1>{title}</h1><p>{ending}{boards}</p></div>
    <ul class="score">{order.map(team => <li key={team} data-side={team === order[0] ? 'us' : 'them'}>
      <strong>{room.series[team]}</strong>
      {seatsOf(team).map(s => {
        const { great, brilliant } = grades[s]
        return <span key={s}>{session.at(s)?.name}{brilliant > 0 && <em title="Brilliant moves">{brilliant}!!</em>}{great > 0 && <em title="Great moves">{great}!</em>}</span>
      })}
    </li>)}</ul>
    <div class="result-actions">
      {host ? <button type="button" class="button" disabled={!everyone} onClick={() => session.send({ t: 'start' })}>{everyone ? 'Play again' : 'Waiting for players'}</button>
        : <p class="waiting">Waiting for {session.person(room.host)?.name ?? 'the host'} to start the next game</p>}
      <div class="pair">
        <button type="button" class="button second" onClick={onClose}>View boards</button>
        {host ? <button type="button" class="button second" onClick={() => session.send({ t: 'lobby' })}>Change rules</button> : <button type="button" class="button second" onClick={onLeave}>Leave</button>}
      </div>
    </div>
  </section>
}
