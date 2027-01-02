import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Color, Role } from '../../shared/board'
import { pieceUrl } from '../board/theme'
import { teamOf, type Seat } from '../../shared/seats'
import type { Rect } from '../scene/layout'
import type { Session } from '../session'
import { settings } from '../settings'
import { INKED, MARKS } from '../logo'

/** The annotator's mark for a brilliant move, in pen. With the name it is the logo. */
export const Brilliant = () => <svg class="brilliant" viewBox={`0 0 ${MARKS.width} ${MARKS.height}`} aria-hidden="true">
  {INKED.bars.map((bar, i) => <g key={bar} fill="currentColor"><path class="bar-mark" d={bar} /><path class="dot-mark" d={INKED.dots[i]} /></g>)}
</svg>

export const PieceIcon = ({ color, role }: { color: Color; role: Role }) =>
  <img class="piece-icon" src={pieceUrl(settings.value.pieces, color, role)} alt="" draggable={false} />

/** Attributes that put something where the layout says: on the screen, or on the tilted plane, whose transform the stage sets. */
export const place = (rect: Rect, leans: boolean) => (leans ? { style: px({ ...rect, x: 0, y: 0 }), 'data-lean': `${rect.x},${rect.y}` } : { style: px(rect) })

const px = ({ x, y, width, height }: Rect) => ({ left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` })

/** Letters get narrower first, and then smaller, down to this share of their size. */
const NARROW = 62, SMALLEST = .54
/** Someone's name, on one line and never cut off while it can be made to fit. The element around it says how much room there is. */
export function Name({ children, least = 0 }: { children?: string; /** The smallest its letters may be, in px, even if the end is cut off then. */ least?: number }) {
  const element = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = element.current!, around = [node.parentElement!, node.parentElement!.parentElement!], room = () => around.map(e => getComputedStyle(e).width).join()
    let seen = ''
    const measure = () => {
      node.style.fontStretch = node.style.fontSize = ''
      // In fractions of a pixel, because a name that is too wide by less than one is cut off all the same.
      const width = () => parseFloat(getComputedStyle(node).width), space = width(), most = parseFloat(getComputedStyle(node).fontStretch)
      // Out of the layout, it is as wide as its letters, also where that is less than the space.
      node.style.position = 'absolute'
      node.style.width = 'max-content'
      /** How wide the name is with letters this wide. */
      const at = (stretch: number) => { node.style.fontStretch = `${stretch}%`; return width() }
      const full = width(), narrow = full > space ? at(NARROW) : full
      if (narrow > space) node.style.fontSize = `${Math.max(SMALLEST, least / parseFloat(getComputedStyle(node).fontSize), Math.floor(space / narrow * 100) / 100 - .01)}em`
      else if (full > space) {
        let stretch = Math.floor(NARROW + (most - NARROW) * (space - narrow) / (full - narrow))
        while (stretch > NARROW && at(stretch) > space) stretch--
      }
      node.style.position = node.style.width = ''
    }
    // What is measured again is the room there is, not the change that fitting the name made.
    const fit = () => { if (room() !== seen) { measure(); seen = room() } }
    const watch = new ResizeObserver(fit)
    for (const e of around) watch.observe(e)
    fit()
    void document.fonts.ready.then(() => { seen = ''; fit() })
    return () => watch.disconnect()
  }, [children])
  return <bdi class="fits" ref={element}>{children}</bdi>
}

/** Icons from Lucide in ink, in their order on the sheet, eight to a row. */
const ICONS = ['chat', 'flag', 'menu', 'settings', 'close', 'plus', 'copy', 'more', 'user', 'eye', 'smile', 'crown', 'shuffle', 'volume', 'mute', 'flip', 'leave', 'back', 'next', 'check', 'play', 'again', 'board', 'friends', 'pass', 'swap'] as const
type IconName = (typeof ICONS)[number]
export const Icon = ({ name }: { name: IconName }) => { const at = ICONS.indexOf(name); return <i class={`icon icon-${name}`} aria-hidden="true" style={{ '--x': at % 8, '--y': Math.floor(at / 8) }} /> }

/** At the foot of whoever is ready. */
export const Tick = () => { const line = 'M3.6 12.4C6.3 14.4 8.4 16.9 9.8 20 12.3 13.4 15.8 8 21 3.8'; return <svg class="tick" viewBox="0 0 24 24" role="img" aria-label="Ready"><path d={line} /><path d={line} /></svg> }

const HEART = 'M12.4 21.4C8.2 17.9 2.6 14 2.3 8.7 2.1 5 4.6 2.7 7.4 2.9 9.7 3 11.4 4.4 12.1 6.6 13 4 14.9 2.4 17.3 2.6 20.3 2.8 22 5.3 21.7 8.5 21.2 13.7 16.4 17.5 12.4 21.4Z'
/** Who a message goes to: the heart that marks teammates, or two people. */
export const Readers = ({ team }: { team: boolean }) => <svg class="readers" data-team={team} viewBox="0 0 24 24" aria-hidden="true">{team ? <path d={HEART} /> : <path d="M12.6 9.2C12.5 11.3 11 12.6 9.1 12.5 7.2 12.4 5.9 11 6 9 6.1 6.9 7.6 5.6 9.5 5.7 11.4 5.8 12.7 7.2 12.6 9.2ZM2.3 20.3C2.7 16.9 5.3 15 9 15.1 12.9 15.2 15.5 17 15.8 20.2M15.6 5.5C17.5 5.5 18.8 6.9 18.7 8.9 18.6 10.8 17.3 12.1 15.5 12.2M17.9 15.2C20.2 15.9 21.6 17.6 21.8 20" />}</svg>

/** Hangs by the head of whoever is on this player's team. Nobody needs telling about themselves. */
export const Mate = ({ session, seat }: { session: Session; seat: Seat }) => {
  const own = session.seat.value
  return own === null || seat === own || teamOf(seat) !== teamOf(own) ? null
    : <svg class="mate" viewBox="0 0 24 24" role="img" aria-label="On your team"><path d={HEART} /></svg>
}

/** A row of choices with one selected. */
export function Choices<T extends string | number | boolean>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: { value: T; label: ComponentChildren; name?: string }[]; onChange: (value: T) => void; disabled?: boolean
}) {
  return <div class="choices" role="radiogroup" aria-label={label}>
    {options.map(option => <button key={String(option.value)} type="button" role="radio" aria-checked={option.value === value} aria-label={option.name}
      disabled={disabled} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>
}

export function Switch({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <button type="button" class="switch" role="switch" aria-checked={value} aria-label={label} disabled={disabled} onClick={() => onChange(!value)}></button>
}

/** A question mark that explains the setting it is next to, over the setting below it, or over the one above near the end of a list. */
export function Help({ name, children }: { name: string; children: ComponentChildren }) {
  const [open, setOpen] = useState<'below' | 'above' | null>(null), button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (event: Event) => { if (!(event.target as Element).closest?.('.tip') && !button.current?.contains(event.target as Node)) setOpen(null) }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(null) } }
    addEventListener('pointerdown', away, true); addEventListener('keydown', key, true)
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', key, true) }
  }, [open])
  const toggle = () => {
    const row = button.current!.closest('.rule, .slider')!.getBoundingClientRect(), list = button.current!.closest('.sheet-body')!.getBoundingClientRect()
    setOpen(open ? null : list.bottom - row.bottom > 104 ? 'below' : 'above')
  }
  return <><button type="button" class="help" ref={button} aria-label={`About ${name}`} aria-expanded={open !== null} onClick={toggle}>?</button>{open && <span class="tip" role="tooltip" data-at={open}>{children}</span>}</>
}

/** Picks from a list of steps, which need not be evenly spaced. It reports a value when the thumb is let go. */
export function Slider({ label, help, text, steps, value, onChange, disabled }: { label: string; help?: string; text: (value: number) => string; steps: readonly number[]; value: number; onChange: (value: number) => void; disabled?: boolean }) {
  const [moving, move] = useState<number | null>(null), found = steps.findIndex(step => step >= value)
  const at = moving ?? (found < 0 ? steps.length - 1 : found), words = text(moving === null ? value : steps[moving])
  return <div class="slider">
    <span class="named">{label}{help && <Help name={label}>{help}</Help>}</span><output>{words}</output>
    <input type="range" aria-label={label} min={0} max={steps.length - 1} step={1} value={at} disabled={disabled} aria-valuetext={words} style={{ '--level': at / (steps.length - 1) }}
      onInput={event => move(Number(event.currentTarget.value))} onChange={event => { move(null); onChange(steps[Number(event.currentTarget.value)]) }} />
  </div>
}

/** A panel in place of the page. It comes up from below and goes back down. Escape and a click outside close it. */
export function Sheet({ title, onClose, children, kind = '' }: { title: string; onClose: () => void; children: ComponentChildren; kind?: string }) {
  const panel = useRef<HTMLDivElement>(null), closing = useRef(false)
  const close = () => {
    if (closing.current) return
    closing.current = true
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose()
    // Nothing can be opened until this is gone, because what closes it would close that too.
    const page = document.getElementById('root')!, done = () => { page.style.pointerEvents = ''; onClose() }
    page.style.pointerEvents = 'none'
    panel.current!.parentElement!.animate([{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' }).finished.then(done, done)
  }
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    // A field that asked for focus gets it; otherwise the panel does, so the keyboard starts inside it.
    if (!panel.current?.contains(before)) (panel.current?.querySelector<HTMLElement>('[autofocus]') ?? panel.current)?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); close() }
      if (event.key !== 'Tab') return
      // The page behind is out of reach, so after the last control comes the first.
      const all = panel.current!.querySelectorAll<HTMLElement>('button:enabled, input:enabled, a'), end = event.shiftKey ? all[0] : all[all.length - 1], at = document.activeElement
      if (at === end || !panel.current!.contains(at) || (event.shiftKey && at === panel.current)) { event.preventDefault(); all[event.shiftKey ? all.length - 1 : 0].focus() }
    }
    addEventListener('keydown', key)
    return () => { removeEventListener('keydown', key); before?.focus?.() }
  }, [])
  return <div class={`sheet-backdrop ${kind}`} data-solid onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
      <header><h2>{title}</h2><button type="button" class="icon-button" aria-label="Close" onClick={close}><Icon name="close" /></button></header>
      {children}
    </div>
  </div>
}
