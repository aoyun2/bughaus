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

/** A seat's clock. It writes to the page directly, so a running clock never re-renders anything. Under it is a line in ink that gets shorter with the time. */
export function Clock({ session, seat }: { session: Session; seat: Seat }) {
  const element = useRef<HTMLSpanElement>(null), line = useRef<SVGSVGElement>(null)
  useEffect(() => {
    let shown = '', drawn = -1, previous = Infinity
    const update = () => {
      const { match } = session, node = element.current, config = session.room.value?.config
      if (!node) return
      if (!match) {
        const text = config ? clockText(startingClock(config, seat)) : ''
        if (text !== shown) node.textContent = shown = text
        node.removeAttribute('data-running'); node.removeAttribute('data-low')
        return
      }
      const now = session.now(), left = match.clock(seat, now), board = boardOf(seat)
      const running = now >= match.state.startsAt && match.isRunning(board) && match.boards[board].turn === colorOf(seat)
      const text = clockText(left)
      if (text !== shown) node.textContent = shown = text
      node.toggleAttribute('data-running', running)
      node.toggleAttribute('data-low', left < WARN)
      if (seat === session.seat.value && running && settings.value.lowTime && match.config.time * 1000 > WARN * 1.5 && previous >= WARN && left < WARN && previous !== Infinity) play('lowTime')
      previous = left
      // The share of their time that is left, for the line under it.
      const share = Math.round(Math.min(1, left / startingClock(match.config, seat)) * 250) / 2.5
      if (share !== drawn && line.current) { line.current.style.clipPath = `inset(-9px ${100 - share}% -9px 0)`; drawn = share }
    }
    update()
    return every(update)
  }, [session, seat])
  return <><span class="clock" ref={element} role="timer" aria-live="off" /><svg class="time-left" ref={line} viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><path d="M1 3.6C14 1.8 27 2 42 3.1S74 4.6 99 2.4" /></svg></>
}
