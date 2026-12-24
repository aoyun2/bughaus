import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Color, Role } from '../../shared/board'
import { pieceUrl } from '../board/theme'
import type { Rect } from '../scene/layout'
import { settings } from '../settings'

/** The annotator's mark for a brilliant move, in pen. With the name it is the logo. */
export const Brilliant = () => <svg class="brilliant" viewBox="0 0 62 94" aria-hidden="true">
  <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="12"><path d="M23 8c-1 17-4 33-8 49" /><path d="M53 6c-2 18-5 35-10 52" /></g>
  <circle cx="11" cy="82" r="7.5" fill="currentColor" /><circle cx="38" cy="83" r="7.5" fill="currentColor" />
</svg>

export const PieceIcon = ({ color, role }: { color: Color; role: Role }) =>
  <img class="piece-icon" src={pieceUrl(settings.value.pieces, color, role)} alt="" draggable={false} />

/** Inline position for something the scene's layout has placed. */
export const px = ({ x, y, width, height }: Rect) => ({ left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` })

/** Line icons on a 24 px grid. */
const ICONS = {
  ask: 'M7 20h10M12 4a3 3 0 0 1 1.7 5.5L15.5 17h-7l1.8-7.5A3 3 0 0 1 12 4z',
  smile: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v.01M15 9.5v.01',
  chat: 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-5 4v-4.050A2.5 2.5 0 0 1 4 13.5z',
  flag: 'M5 21V4M5 4.5c4-2.5 8 2.5 14 0v9.5c-6 2.5-10-2.5-14 0',
  menu: 'M4 7h16M4 12h16M4 17h16',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM8 14.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  bot: 'M5 9h14v10H5zM12 9V5M9.5 13.5v1M14.5 13.5v1M12 5v-.01',
  more: 'M6 12v.01M12 12v.01M18 12v.01',
  swap: 'M7 4v15M7 19l-3-3M7 19l3-3M17 20V5M17 5l-3 3M17 5l3 3',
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
    panel.current?.focus()
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    addEventListener('keydown', key, true)
    return () => { removeEventListener('keydown', key, true); before?.focus?.() }
  }, [])
  return <div class={`sheet-backdrop ${kind}`} data-solid onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
      <header><h2><span>{title}</span></h2><button type="button" class="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
      {children}
    </div>
  </div>
}
