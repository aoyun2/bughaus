import { useEffect, useState } from 'preact/hooks'
import type { GameSummary } from '../../shared/account'
import { clockLabel, VARIANT_NAMES } from '../../shared/config'
import { teamOf } from '../../shared/seats'
import { createAccount, deleteAccount, gamesBefore, signedIn, signIn, signOut } from '../account'
import { name } from '../identity'
import { Refused } from '../net/link'
import { tell } from './App'
import { Portrait } from './Critter'
import { Sheet } from './parts'

const failed = (error: unknown) => tell(error instanceof Refused ? error.message : 'Could not reach the server')

/** Making an account, signing in and out. */
export function AccountSheet({ onChange, onClose }: { /** Someone signed in, which can change their name and character. */ onChange: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [sure, ask] = useState(false)
  const run = (what: () => Promise<unknown>, then: () => void) => async () => {
    setBusy(true)
    try { if (await what() !== false) then() } catch (error) { failed(error) }
    setBusy(false)
  }
  const done = () => { onChange(); onClose() }
  return <Sheet title={signedIn.value ? name.value : 'Account'} onClose={onClose}><div class="sheet-body account">
    {signedIn.value ? <>
      <button type="button" class="button" disabled={busy} onClick={run(signOut, onClose)}>Sign out</button>
      <button type="button" class="button" disabled={busy} data-asked={sure} onClick={() => { if (!sure) return ask(true); void run(deleteAccount, onClose)() }}>{sure ? 'Delete it for good?' : 'Delete account'}</button>
    </> : <>
      <p>With an account, your name, piece and games are the same on every device. You sign in with your face, your fingerprint or your screen lock.</p>
      {name.value && <button type="button" class="button main" disabled={busy} onClick={run(createAccount, done)}>Create account</button>}
      <button type="button" class="button second" disabled={busy} onClick={run(signIn, done)}>Sign in</button>
    </>}
  </div></Sheet>
}

const DAY = 86_400_000
/** "Today 14:05", "Yesterday 9:30" or "24 Dec", the way people in the reader's country write it. */
function when(at: number) {
  const date = new Date(at), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY)
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return days === 0 ? `Today ${time}` : days === 1 ? `Yesterday ${time}` : date.toLocaleDateString([], { day: 'numeric', month: 'short', ...(days > 300 ? { year: 'numeric' } : {}) })
}

const names = (players: GameSummary['players']) => players.map(p => p.name).join(' and ')

/** One finished game: how it ended for this person, who played with whom, and the clock. */
function Finished({ game: { winner, seat, players, config, ended } }: { game: GameSummary }) {
  const own = teamOf(seat), mates = players.filter(p => p.seat !== seat && teamOf(p.seat) === own), others = players.filter(p => teamOf(p.seat) !== own)
  return <li data-result={winner === null ? 'draw' : winner === own ? 'won' : 'lost'}>
    <b>{winner === null ? 'Draw' : winner === own ? 'Won' : 'Lost'}</b>
    <span class="with">{mates.map(p => <Portrait key={p.seat} face={p.face} />)}</span>
    <div><span>With {names(mates)}</span><span>Against {names(others)}</span><small>{when(ended)}, {clockLabel(config)}{config.variant === 'standard' ? '' : ` ${VARIANT_NAMES[config.variant]}`}</small></div>
  </li>
}

/** The games someone has finished, the newest first. */
export function GamesSheet({ onClose }: { onClose: () => void }) {
  const [games, setGames] = useState<GameSummary[] | null>(null), [more, setMore] = useState(false)
  const load = async (before?: number) => {
    try {
      const page = await gamesBefore(before)
      setGames(now => [...now ?? [], ...page])
      setMore(page.length === 30)
    } catch (error) { failed(error); if (!before) onClose() }
  }
  useEffect(() => { void load() }, [])
  return <Sheet title="Your games" onClose={onClose}><div class="sheet-body games">
    {games?.length === 0 && <p>You haven’t finished a game yet.</p>}
    <ul>{games?.map(game => <Finished key={game.id} game={game} />)}</ul>
    {more && <button type="button" class="button second" onClick={() => void load(games!.at(-1)!.ended)}>Older games</button>}
  </div></Sheet>
}
