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

/** Line icons on a 24 px grid, from Lucide. */
const ICONS = {
  chat: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719',
  flag: 'M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528',
  menu: 'M4 5h16M4 12h16M4 19h16',
  settings: 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  close: 'M18 6 6 18M6 6l12 12',
  plus: 'M5 12h14M12 5v14',
  copy: 'M11 6l1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13M13 18l-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11M9 15l6-6',
  more: 'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
  user: 'M7 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M20 21a8 8 0 0 0-16 0',
  eye: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  smile: 'M15 10V9M16.472 15a6 6 0 0 1-8.943 0M9 10V9M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0',
  crown: 'M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294zM5 21h14',
  shuffle: 'M18 14l4 4-4 4M18 2l4 4-4 4M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22M2 6h1.972a4 4 0 0 1 3.6 2.2M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45',
  volume: 'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298zM16 9a5 5 0 0 1 0 6M19.364 18.364a9 9 0 0 0 0-12.728',
  mute: 'M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298zM16.5 14.5l5-5M16.5 9.5l5 5',
  flip: 'M21 16l-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16',
  leave: 'M16 17l5-5-5-5M21 12H9M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4',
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
