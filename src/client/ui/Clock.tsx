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
 * A seat's clock. It writes to the page directly, so a running clock never re-renders anything. A card shows its text twice, dark on the
 * row and light on the block of time that is left; `over` is the clock on that block, which it also cuts to size.
 */
export function Clock({ session, seat, over }: { session: Session; seat: Seat; over?: boolean }) {
  const element = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let shown = '', cut = -1, previous = Infinity
    const update = () => {
      const { match } = session, node = element.current, config = session.room.value?.config
      if (!node) return
      const card = node.closest('.card')
      const block = (share: number) => {
        if (!over || share === cut) return
        cut = share
        node.closest<HTMLElement>('.over')!.style.clipPath = `inset(0 0 0 ${100 - share}%)`
      }
      if (!match) {
        const text = config ? clockText(startingClock(config, seat)) : ''
        if (text !== shown) node.textContent = shown = text
        card?.removeAttribute('data-running'); card?.removeAttribute('data-low')
        return block(0)
      }
      const now = session.now(), left = match.clock(seat, now), board = boardOf(seat)
      const running = now >= match.state.startsAt && match.isRunning(board) && match.boards[board].turn === colorOf(seat), text = clockText(left)
      if (text !== shown) node.textContent = shown = text
      block(Math.round(Math.min(1, left / startingClock(match.config, seat)) * 400) / 4)
      if (over) return
      node.toggleAttribute('data-running', running); node.toggleAttribute('data-low', left < WARN)
      card?.toggleAttribute('data-running', running); card?.toggleAttribute('data-low', left < WARN)
      if (seat === session.seat.value && running && settings.value.lowTime && match.config.time * 1000 > WARN * 1.5 && previous >= WARN && left < WARN && previous !== Infinity) play('lowTime')
      previous = left
    }
    update()
    return every(update)
  }, [session, seat])
  return <span class={over ? 'time' : 'time clock'} ref={element} role={over ? undefined : 'timer'} aria-live="off" />
}
