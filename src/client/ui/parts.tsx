import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Color, Role } from '../../shared/board'
import { pieceUrl } from '../board/theme'
import type { Rect } from '../scene/layout'
import { settings } from '../settings'
import { MARKS } from '../logo'

/** The annotator's mark for a brilliant move, in pen. With the name it is the logo. */
export const Brilliant = () => <svg class="brilliant" viewBox={`0 0 ${MARKS.width} ${MARKS.height}`} aria-hidden="true">
  <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-width={MARKS.weight}>{MARKS.bars.map(bar => <path key={bar} d={bar} />)}</g>
  {MARKS.dots.map(([x, y]) => <circle key={x} cx={x} cy={y} r={MARKS.dot} fill="currentColor" />)}
</svg>

export const PieceIcon = ({ color, role }: { color: Color; role: Role }) =>
  <img class="piece-icon" src={pieceUrl(settings.value.pieces, color, role)} alt="" draggable={false} />

/** Attributes that put something where the layout says: on the screen, or on the tilted plane, whose transform the stage sets. */
export const place = (rect: Rect, leans: boolean) => (leans ? { style: px({ ...rect, x: 0, y: 0 }), 'data-lean': `${rect.x},${rect.y}` } : { style: px(rect) })

const px = ({ x, y, width, height }: Rect) => ({ left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` })

/** Line icons on a 24 px grid. */
const ICONS = {
  chat: 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-5 4v-4.050A2.5 2.5 0 0 1 4 13.5z',
  flag: 'M5 21V4M5 4.5c4-2.5 8 2.5 14 0v9.5c-6 2.5-10-2.5-14 0',
  menu: 'M4 7h16M4 12h16M4 17h16',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM8 14.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  bot: 'M5 9h14v10H5zM12 9V5M9.5 13.5v1M14.5 13.5v1M12 5v-.01',
  more: 'M6 12v.01M12 12v.01M18 12v.01',
} as const
export type IconName = keyof typeof ICONS
export const Icon = ({ name }: { name: IconName }) => <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>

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

/** Picks from a list of steps, which need not be evenly spaced. It reports a value when the thumb is let go. */
export function Slider({ label, text, steps, value, onChange, disabled }: { label: string; text: (value: number) => string; steps: readonly number[]; value: number; onChange: (value: number) => void; disabled?: boolean }) {
  const [moving, move] = useState<number | null>(null), found = steps.findIndex(step => step >= value)
  const at = moving ?? (found < 0 ? steps.length - 1 : found), words = text(moving === null ? value : steps[moving])
  return <label class="slider">
    <span>{label}</span><output>{words}</output>
    <input type="range" min={0} max={steps.length - 1} step={1} value={at} disabled={disabled} aria-valuetext={words} style={{ '--level': at / (steps.length - 1) }}
      onInput={event => move(Number(event.currentTarget.value))} onChange={event => { move(null); onChange(steps[Number(event.currentTarget.value)]) }} />
  </label>
}

/** A panel over the page. Escape and a click outside close it. */
export function Sheet({ title, onClose, children, kind = '' }: { title: string; onClose: () => void; children: ComponentChildren; kind?: string }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    // A field that asked for focus gets it; otherwise the panel does, so the keyboard starts inside it.
    if (!panel.current?.contains(before)) (panel.current?.querySelector<HTMLElement>('[autofocus]') ?? panel.current)?.focus()
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    addEventListener('keydown', key, true)
    return () => { removeEventListener('keydown', key, true); before?.focus?.() }
  }, [])
  return <div class={`sheet-backdrop ${kind}`} data-solid onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
      <header><h2>{title}</h2><button type="button" class="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
      {children}
    </div>
  </div>
}
