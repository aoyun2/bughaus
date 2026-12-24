import { LogOut, RotateCcw, SlidersHorizontal } from 'lucide-preact'
import { seatsOf, teamOf, type Team } from '../../shared/seats'
import type { Session } from '../session'
import { END_NAMES } from './copy'

export function Result({ session, onLeave }: { session: Session; onLeave: () => void }) {
  const room = session.room.value!, outcome = session.match?.outcome
  if (!outcome) return null
  const seat = session.seat.value, mine: Team | null = seat === null ? null : teamOf(seat), order: Team[] = mine === 1 ? [1, 0] : [0, 1]
  const names = (team: Team) => seatsOf(team).map(s => session.at(s)?.name ?? '').join(' & ')
  const title = room.champion !== null ? (room.champion === mine ? 'You won the series' : `${names(room.champion)} won the series`)
    : outcome.winner === null ? 'Draw' : mine === null ? `${names(outcome.winner)} won` : outcome.winner === mine ? 'You won' : 'You lost'
  const host = session.isHost.value, everyone = [0, 1, 2, 3].every(s => session.at(s as 0)?.online), grades = session.grades.value
  return <div class="result" data-solid role="dialog" aria-label="Result" data-won={outcome.winner !== null && outcome.winner === mine}>
    <h1>{title}</h1>
    <p>{END_NAMES[outcome.reason]}{session.match!.config.ends === 'both' && `, ${session.match!.score().map(n => String(n).replace('.5', '½').replace(/^0½/, '½')).join('–')}`}</p>
    <div class="score">
      {order.map(team => <div key={team} data-won={outcome.winner === team}>
        <strong>{room.series[team]}</strong>
        <ul>{seatsOf(team).map(s => {
          const { great, brilliant } = grades[s]
          return <li key={s}><bdi>{session.at(s)?.name}</bdi>{brilliant > 0 && <em data-grade="brilliant" title="Brilliant moves">!! {brilliant}</em>}{great > 0 && <em title="Great moves">! {great}</em>}</li>
        })}</ul>
      </div>)}
    </div>
    <div class="result-actions">
      {host && <button type="button" class="primary" data-confirm disabled={!everyone} onClick={() => session.send({ t: 'start' })}><RotateCcw />{everyone ? 'Play again' : 'Waiting for players'}</button>}
      {host ? <button type="button" class="chip" onClick={() => session.send({ t: 'lobby' })}><SlidersHorizontal />Room</button>
        : <p class="waiting"><i class="puck" />Waiting for {session.person(room.host)?.name ?? 'the host'}</p>}
      <button type="button" class="chip" onClick={onLeave}><LogOut />Leave</button>
    </div>
  </div>
}
