import { useEffect, useRef } from 'preact/hooks'
import { startingClock } from '../../shared/config'
import { colorOf, boardOf, type Seat } from '../../shared/seats'
import { play } from '../audio/sound'
import type { Session } from '../session'
import { settings } from '../settings'

const updates = new Set<() => void>()
let timer = 0
function every(update: () => void) {
  updates.add(update)
  timer ||= window.setInterval(() => { for (const run of updates) run() }, 50)
  return () => { updates.delete(update); if (!updates.size) { clearInterval(timer); timer = 0 } }
}

const LOW = 20_000
export const WARN = 10_000

export function clockText(ms: number): string {
  if (ms < LOW) return `${Math.floor(ms / 1000)}.${Math.floor(ms / 100) % 10}`
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * A seat's clock. It writes to the page directly, so a running clock never re-renders anything. It also
 * tells the nameplate how much of the time is gone, for the bar behind it.
 */
export function Clock({ session, seat }: { session: Session; seat: Seat }) {
  const element = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let shown = '', cut = -1, previous = Infinity
    const update = () => {
      const { match } = session, node = element.current, config = match?.config ?? session.room.value?.config
      if (!node || !config) return
      const now = session.now(), left = match ? match.clock(seat, now) : startingClock(config), board = boardOf(seat), text = clockText(left)
      if (text !== shown) node.textContent = shown = text
      const card = node.closest<HTMLElement>('.card')!, share = Math.round(Math.min(1, left / startingClock(config)) * 1000) / 1000, running = match !== null && now >= match.state.startsAt && match.isRunning(board) && match.boards[board].turn === colorOf(seat), low = left < WARN
      if (share !== cut) card.style.setProperty('--gone', String(1 - (cut = share)))
      card.toggleAttribute('data-running', running); card.toggleAttribute('data-low', low)
      if (seat === session.seat.value && running && settings.value.lowTime && config.time * 1000 > WARN * 1.5 && previous >= WARN && low && previous !== Infinity) play('lowTime')
      previous = left
    }
    update()
    return every(update)
  }, [session, seat])
  return <span class="time" ref={element} role="timer" aria-live="off" />
}
